// Command report-relay is a local stand-in for OLake's hosted report relay
// (analytics.olake.io/report). OLake servers send issue reports to it, and it posts them to a
// Slack channel: a short summary message, then the full report as a JSON file in that message's
// thread. It is also the reference for how the hosted relay should behave.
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
	// maxReportBytes bounds a report. OLake's own caps keep a report under about 1 MB.
	maxReportBytes = 2 << 20
	slackAPI       = "https://slack.com/api/"
	// Slack rejects a section block whose text is longer than 3000 characters.
	maxSectionText = 2900
)

// report holds the fields the summary message shows. The full report, every field included, is
// uploaded as a file.
type report struct {
	ID               string `json:"id"`
	Kind             string `json:"kind"`
	InstallID        string `json:"install_id"`
	OLakeUIVersion   string `json:"olake_ui_version"`
	Deployment       string `json:"deployment"`
	StorageMode      string `json:"storage_mode"`
	ConnectorType    string `json:"connector_type"`
	ConnectorVersion string `json:"connector_version"`
	CatalogType      string `json:"catalog_type"`
	Flow             string `json:"flow"`
	TestDriver       string `json:"test_driver"`
	Attempt          int    `json:"attempt"`
	ErrorMessage     string `json:"error_message"`
	Note             string `json:"note"`
	Contact          string `json:"contact"`
}

type relay struct {
	token   string
	channel string
	client  *http.Client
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

	r := &relay{token: token, channel: channel, client: &http.Client{Timeout: 30 * time.Second}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /report", r.handleReport)

	log.Printf("report relay listening on %s, posting to channel %s", addr, channel)
	server := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(server.ListenAndServe())
}

// handleReport answers 2xx only when both the summary and the file reached Slack, so OLake never
// reports success for a report that lost its logs.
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
	if err := json.Unmarshal(body, &rep); err != nil || rep.ID == "" || rep.Kind == "" {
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
	if err := r.uploadReport(ctx, &rep, pretty.Bytes(), threadTS); err != nil {
		log.Printf("report %s: file upload failed: %s", rep.ID, err)
		http.Error(w, "failed to attach report", http.StatusBadGateway)
		return
	}

	log.Printf("report %s posted (%s %s, %d bytes)", rep.ID, rep.ConnectorType, rep.ConnectorVersion, len(body))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"ok":true}`))
}

// kindTitles, kindSides and flowLabels turn report codes into words for the summary. An unknown code is
// shown as it is, so a newer OLake can send a new kind before the relay learns its label.
var (
	kindTitles = map[string]string{
		"destination_test_connection": "Destination test connection failed",
	}
	// kindSides names the side of the connector a report is about, which labels the connector
	// and its version: "Destination version" here, "Source version" for future source reports.
	kindSides = map[string]string{
		"destination_test_connection": "Destination",
	}
	flowLabels = map[string]string{
		"create":     "Create destination",
		"edit":       "Edit destination",
		"job_create": "Create job",
	}
	deploymentLabels = map[string]string{
		"docker":     "Docker",
		"kubernetes": "Kubernetes",
	}
)

// postSummary posts the summary message and returns its timestamp, which the file upload uses to
// land in the message's thread. Details are one bullet per line; empty details are left out.
func (r *relay) postSummary(ctx context.Context, rep *report) (string, error) {
	title := fmt.Sprintf("%s: %s %s", labelOr(kindTitles, rep.Kind), rep.ConnectorType, rep.ConnectorVersion)
	if rep.CatalogType != "" {
		title += " (" + rep.CatalogType + " catalog)"
	}

	version := rep.OLakeUIVersion
	if version == "" {
		version = "unknown"
	}

	var lines []string
	bullet := func(label, value string) {
		if value = strings.TrimSpace(value); value != "" {
			lines = append(lines, "• *"+label+":* "+value)
		}
	}
	bullet("Page", labelOr(flowLabels, rep.Flow))
	bullet("OLake UI", version)
	bullet("Deployment", labelOr(deploymentLabels, rep.Deployment))
	bullet("Storage", strings.ToUpper(rep.StorageMode))
	bullet("Failed tests on this page", strconv.Itoa(rep.Attempt))

	side, ok := kindSides[rep.Kind]
	if !ok {
		side = "Connector"
	}
	connector := rep.ConnectorType
	if rep.CatalogType != "" {
		connector += " (" + rep.CatalogType + " catalog)"
	}
	bullet(side, connector)
	bullet(side+" version", "`"+rep.ConnectorVersion+"`")

	// A test runs in image source-<driver>:<connector version>. During job creation the driver is
	// the job's source; on the destination pages there is none, so OLake picks a default driver.
	if rep.TestDriver != "" {
		from := "OLake default driver, no source on this page"
		if rep.Flow == "job_create" {
			from = "job source driver"
		}
		bullet("Test image", "`source-"+rep.TestDriver+":"+rep.ConnectorVersion+"` ("+from+")")
	}
	bullet("Report ID", "`"+rep.ID+"`")
	if rep.InstallID != "" {
		bullet("Install ID", "`"+rep.InstallID+"`")
	}
	bullet("Contact", clip(rep.Contact, 200))
	bullet("Trying to do", clip(strings.Join(strings.Fields(rep.Note), " "), 1000))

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

// uploadReport attaches the full report with Slack's external upload flow: get an upload URL,
// send the bytes, then complete the upload into the summary's thread.
func (r *relay) uploadReport(ctx context.Context, rep *report, content []byte, threadTS string) error {
	filename := "olake-report-" + rep.ID + ".json"

	var upload struct {
		UploadURL string `json:"upload_url"`
		FileID    string `json:"file_id"`
	}
	if err := r.callForm(ctx, "files.getUploadURLExternal", url.Values{
		"filename": {filename},
		"length":   {strconv.Itoa(len(content))},
	}, &upload); err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, upload.UploadURL, bytes.NewReader(content))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := r.client.Do(req)
	if err != nil {
		return fmt.Errorf("upload bytes: %w", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("upload bytes: status %s", resp.Status)
	}

	files, _ := json.Marshal([]map[string]string{{"id": upload.FileID, "title": filename}})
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
