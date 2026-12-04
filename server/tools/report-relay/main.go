// Command report-relay is a local stand-in for OLake's hosted report relay
// (analytics.olake.io/report). OLake servers send issue reports to it, and it posts them to a
// Slack channel. It is also the reference for how the hosted relay should behave.
//
// A report arrives in two requests:
//
//  1. POST /report with report.json. The relay posts a summary message, attaches report.json in
//     the message's thread, and answers with an upload token.
//  2. POST /report/files with the run's files as a gzipped tar, the token in the X-OLake-Report-Token
//     header and a Content-Length. The relay streams the archive into the same thread.
//
// The token is signed, so the relay keeps no state between the two requests. Set
// RELAY_SIGNING_KEY to keep tokens valid across restarts and between relay instances.
//
// It needs a Slack app with the chat:write and files:write bot scopes, invited to the channel.
//
//	SLACK_BOT_TOKEN=xoxb-... SLACK_CHANNEL_ID=C0123456789 go run ./tools/report-relay
//
// Then point OLake at it with OLAKE_REPORT_URL=http://localhost:9999/report.
// When OLake runs in Docker, use http://host.docker.internal:9999/report instead.
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	// maxReportBytes bounds report.json. The run's files go in the archive, not here.
	maxReportBytes = 1 << 20
	// maxArchiveBytes is Slack's limit for one file.
	maxArchiveBytes = 1 << 30
	slackAPI        = "https://slack.com/api/"
	// Slack rejects a section block whose text is longer than 3000 characters.
	maxSectionText = 2900
	// tokenTTL bounds how long after report.json its archive may follow. The server uploads it
	// right away; the margin covers retries and a large archive being built.
	tokenTTL    = 2 * time.Hour
	tokenHeader = "X-OLake-Report-Token"
)

// report holds the fields the summary message shows. report.json itself is attached in full.
type report struct {
	ID                 string `json:"id"`
	Group              string `json:"group"`
	Operation          string `json:"operation"`
	RunID              string `json:"run_id"`
	Status             string `json:"status"`
	ErrorMessage       string `json:"error_message"`
	TelemetryUserID    string `json:"telemetry_user_id"`
	OLakeUIVersion     string `json:"olake_ui_version"`
	Deployment         string `json:"deployment"`
	StorageMode        string `json:"storage_mode"`
	GitOpsMode         string `json:"gitops_mode"`
	SourceType         string `json:"source_type"`
	SourceVersion      string `json:"source_version"`
	DestinationType    string `json:"destination_type"`
	DestinationVersion string `json:"destination_version"`
	CatalogType        string `json:"catalog_type"`
	ConnectorImage     string `json:"connector_image"`
	Flow               string `json:"flow"`
	JobID              int    `json:"job_id"`
	JobName            string `json:"job_name"`
	Contact            string `json:"contact"`
}

type relay struct {
	token      string
	channel    string
	signingKey []byte
	client     *http.Client
	// uploadClient has no overall timeout: an archive can take minutes to stream to Slack.
	uploadClient *http.Client
}

func main() {
	token := os.Getenv("SLACK_BOT_TOKEN")
	channel := os.Getenv("SLACK_CHANNEL_ID")
	if token == "" || channel == "" {
		log.Fatal("set SLACK_BOT_TOKEN (xoxb-...) and SLACK_CHANNEL_ID (C...)")
	}
	addr := os.Getenv("RELAY_ADDR")
	if addr == "" {
		addr = ":9999"
	}

	signingKey := []byte(os.Getenv("RELAY_SIGNING_KEY"))
	if len(signingKey) == 0 {
		signingKey = make([]byte, 32)
		if _, err := rand.Read(signingKey); err != nil {
			log.Fatalf("failed to create a signing key: %s", err)
		}
		log.Print("RELAY_SIGNING_KEY is not set: upload tokens stop working when the relay restarts")
	}

	r := &relay{
		token:        token,
		channel:      channel,
		signingKey:   signingKey,
		client:       &http.Client{Timeout: 30 * time.Second},
		uploadClient: &http.Client{},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /report", r.handleReport)
	mux.HandleFunc("POST /report/files", r.handleFiles)

	log.Printf("report relay listening on %s, posting to channel %s", addr, channel)
	server := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(server.ListenAndServe())
}

// handleReport posts the summary and report.json, and answers 2xx only when both reached Slack.
func (r *relay) handleReport(w http.ResponseWriter, req *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, req.Body, maxReportBytes))
	if err != nil {
		if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
			http.Error(w, "report too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "failed to read report", http.StatusBadRequest)
		return
	}

	var rep report
	if err := json.Unmarshal(body, &rep); err != nil || rep.ID == "" || rep.Group == "" {
		http.Error(w, "invalid report", http.StatusBadRequest)
		return
	}

	// Pretty-print the file so it reads well in Slack's preview.
	var pretty bytes.Buffer
	if err := json.Indent(&pretty, body, "", "  "); err != nil {
		http.Error(w, "invalid report", http.StatusBadRequest)
		return
	}

	ctx := req.Context()
	threadTS, err := r.postSummary(ctx, &rep)
	if err != nil {
		log.Printf("report %s: summary failed: %s", rep.ID, err)
		http.Error(w, "failed to post report", http.StatusBadGateway)
		return
	}
	filename := "olake-report-" + rep.ID + ".json"
	if err := r.upload(ctx, r.client, filename, bytes.NewReader(pretty.Bytes()), int64(pretty.Len()), threadTS); err != nil {
		log.Printf("report %s: report.json upload failed: %s", rep.ID, err)
		http.Error(w, "failed to attach report", http.StatusBadGateway)
		return
	}

	log.Printf("report %s posted (%s %s, %d bytes)", rep.ID, rep.Group, rep.Operation, len(body))
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"upload_token": r.signToken(rep.ID, threadTS, time.Now())})
}

// handleFiles streams the run's archive into the report's thread, without holding it in memory.
func (r *relay) handleFiles(w http.ResponseWriter, req *http.Request) {
	id, threadTS, err := r.verifyToken(req.Header.Get(tokenHeader), time.Now())
	if err != nil {
		http.Error(w, "invalid upload token", http.StatusUnauthorized)
		return
	}
	// Slack needs the length before the bytes.
	if req.ContentLength <= 0 {
		http.Error(w, "Content-Length is required", http.StatusLengthRequired)
		return
	}
	if req.ContentLength > maxArchiveBytes {
		http.Error(w, "archive too large", http.StatusRequestEntityTooLarge)
		return
	}

	filename := "olake-report-" + id + "-files.tar.gz"
	if err := r.upload(req.Context(), r.uploadClient, filename, req.Body, req.ContentLength, threadTS); err != nil {
		log.Printf("report %s: archive upload failed: %s", id, err)
		http.Error(w, "failed to attach the files", http.StatusBadGateway)
		return
	}

	log.Printf("report %s: files attached (%d bytes)", id, req.ContentLength)
	w.WriteHeader(http.StatusOK)
}

// signToken binds the report ID and its thread, so an archive can only join the thread of a report
// this relay posted, and only for tokenTTL.
func (r *relay) signToken(id, threadTS string, now time.Time) string {
	payload := id + "|" + threadTS + "|" + strconv.FormatInt(now.Add(tokenTTL).Unix(), 10)
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + r.sign(payload)
}

func (r *relay) verifyToken(token string, now time.Time) (id, threadTS string, err error) {
	encoded, signature, ok := strings.Cut(token, ".")
	if !ok {
		return "", "", errors.New("malformed token")
	}
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return "", "", errors.New("malformed token")
	}
	payload := string(raw)
	if !hmac.Equal([]byte(signature), []byte(r.sign(payload))) {
		return "", "", errors.New("bad signature")
	}
	parts := strings.Split(payload, "|")
	if len(parts) != 3 {
		return "", "", errors.New("malformed token")
	}
	expires, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || now.Unix() > expires {
		return "", "", errors.New("expired token")
	}
	return parts[0], parts[1], nil
}

func (r *relay) sign(payload string) string {
	mac := hmac.New(sha256.New, r.signingKey)
	mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// groupLabels, operationLabels and flowLabels turn report codes into words for the summary. An unknown
// code is shown as it is, so a newer OLake can send a new code before the relay learns its label.
var (
	groupLabels = map[string]string{
		"check":    "Test connection",
		"discover": "Discover",
		"sync":     "Sync",
	}
	operationLabels = map[string]string{
		"source_check":      "Source test connection",
		"destination_check": "Destination test connection",
		"discover":          "Discover",
		"stream_difference": "Stream difference",
		"sync":              "Sync",
		"clear_destination": "Clear destination",
	}
	flowLabels = map[string]string{
		"create":      "Create connector",
		"edit":        "Edit connector",
		"job_create":  "Create job",
		"job_edit":    "Edit job",
		"job_history": "Job history",
	}
	deploymentLabels = map[string]string{
		"docker":     "Docker",
		"kubernetes": "Kubernetes",
	}
)

// postSummary posts the summary message and returns its timestamp, which the uploads use to land
// in the message's thread. Details are one bullet per line; empty details are left out.
func (r *relay) postSummary(ctx context.Context, rep *report) (string, error) {
	// The operation names what failed on its own, such as "Source test connection failed". The group
	// stands in for a report without one.
	failed := labelOr(operationLabels, rep.Operation)
	if failed == "" {
		failed = labelOr(groupLabels, rep.Group)
	}
	title := failed + " failed: " + connectors(rep)

	var lines []string
	bullet := func(label, value string) {
		if value = strings.TrimSpace(value); value != "" {
			lines = append(lines, "• *"+label+":* "+value)
		}
	}
	bullet("Error group", labelOr(groupLabels, rep.Group))
	bullet("Operation", labelOr(operationLabels, rep.Operation))
	bullet("Status", code(rep.Status))
	bullet("Page", labelOr(flowLabels, rep.Flow))
	if rep.JobID > 0 {
		bullet("Job", fmt.Sprintf("%s (ID %d)", rep.JobName, rep.JobID))
	}
	bullet("Source", versioned(rep.SourceType, rep.SourceVersion))
	destination := versioned(rep.DestinationType, rep.DestinationVersion)
	if rep.CatalogType != "" {
		destination += " (" + rep.CatalogType + " catalog)"
	}
	bullet("Destination", destination)
	bullet("Connector image", code(rep.ConnectorImage))
	version := rep.OLakeUIVersion
	if version == "" {
		version = "unknown"
	}
	bullet("OLake UI", version)
	bullet("Deployment", labelOr(deploymentLabels, rep.Deployment))
	bullet("Storage", strings.ToUpper(rep.StorageMode))
	bullet("GitOps", rep.GitOpsMode)
	bullet("Run ID", code(rep.RunID))
	bullet("Report ID", code(rep.ID))
	bullet("Telemetry user ID", code(rep.TelemetryUserID))
	bullet("Contact", clip(rep.Contact, 200))

	blocks := []any{
		map[string]any{"type": "header", "text": map[string]string{"type": "plain_text", "text": clip(title, 150)}},
		section(strings.Join(lines, "\n")),
		section("*Error*\n```" + clip(codeSafe(rep.ErrorMessage), maxSectionText-20) + "```"),
	}

	var resp struct {
		TS string `json:"ts"`
	}
	err := r.callJSON(ctx, "chat.postMessage", map[string]any{
		"channel": r.channel,
		"text":    title, // notification and accessibility fallback
		"blocks":  blocks,
	}, &resp)
	return resp.TS, err
}

// upload attaches a file with Slack's external upload flow: get an upload URL for the file's
// length, stream the bytes, then complete the upload into the thread.
func (r *relay) upload(ctx context.Context, client *http.Client, filename string, content io.Reader, length int64, threadTS string) error {
	var target struct {
		UploadURL string `json:"upload_url"`
		FileID    string `json:"file_id"`
	}
	if err := r.callForm(ctx, "files.getUploadURLExternal", url.Values{
		"filename": {filename},
		"length":   {strconv.FormatInt(length, 10)},
	}, &target); err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target.UploadURL, io.NopCloser(content))
	if err != nil {
		return err
	}
	req.ContentLength = length
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("upload bytes: %w", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("upload bytes: status %s", resp.Status)
	}

	files, _ := json.Marshal([]map[string]string{{"id": target.FileID, "title": filename}})
	return r.callForm(ctx, "files.completeUploadExternal", url.Values{
		"files":      {string(files)},
		"channel_id": {r.channel},
		"thread_ts":  {threadTS},
	}, nil)
}

func (r *relay) callJSON(ctx context.Context, method string, payload, out any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return r.call(ctx, method, "application/json; charset=utf-8", bytes.NewReader(body), out)
}

func (r *relay) callForm(ctx context.Context, method string, form url.Values, out any) error {
	return r.call(ctx, method, "application/x-www-form-urlencoded", strings.NewReader(form.Encode()), out)
}

// call runs a Slack Web API method. Slack answers 200 even on failure, with ok=false and an error
// code such as not_in_channel or missing_scope.
func (r *relay) call(ctx context.Context, method, contentType string, body io.Reader, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, slackAPI+method, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+r.token)
	req.Header.Set("Content-Type", contentType)

	resp, err := r.client.Do(req)
	if err != nil {
		return fmt.Errorf("%s: %w", method, err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("%s: read response: %w", method, err)
	}
	var status struct {
		OK    bool   `json:"ok"`
		Error string `json:"error"`
	}
	if err := json.Unmarshal(raw, &status); err != nil {
		return fmt.Errorf("%s: status %s, invalid response", method, resp.Status)
	}
	if !status.OK {
		return fmt.Errorf("%s: %s", method, status.Error)
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

// connectors names the connectors of a report for its title, such as "postgres → iceberg".
func connectors(rep *report) string {
	switch {
	case rep.SourceType != "" && rep.DestinationType != "" && rep.Group != "check":
		return rep.SourceType + " → " + rep.DestinationType
	case rep.Operation == "destination_check":
		return versioned(rep.DestinationType, rep.DestinationVersion)
	case rep.SourceType != "":
		return versioned(rep.SourceType, rep.SourceVersion)
	}
	return "unknown connector"
}

func versioned(name, version string) string {
	if name == "" {
		return ""
	}
	if version == "" {
		return name
	}
	return name + " " + version
}

func code(text string) string {
	if text == "" {
		return ""
	}
	return "`" + text + "`"
}

func section(text string) map[string]any {
	return map[string]any{"type": "section", "text": map[string]string{"type": "mrkdwn", "text": text}}
}

func clip(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit-1]) + "…"
}

// codeSafe stops an error that contains ``` from closing the code block early.
func codeSafe(text string) string {
	if text == "" {
		return "(empty)"
	}
	return strings.ReplaceAll(text, "```", "'''")
}

func labelOr(labels map[string]string, code string) string {
	if label, ok := labels[code]; ok {
		return label
	}
	return code
}
