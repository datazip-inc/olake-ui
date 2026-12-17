package etl

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/database"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/services/temporal"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/redact"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
	enumspb "go.temporal.io/api/enums/v1"
	workflowpb "go.temporal.io/api/workflow/v1"
)

const (
	// reportRelayTimeout bounds each call to the relay. The run's files go to Slack directly, not
	// through the relay, so its calls are small.
	reportRelayTimeout = 30 * time.Second
	// reportPartBytes is Slack's limit for one file. A larger archive is split into parts of this
	// size; rejoin them with cat. Only logs stored in S3 can need this: logs on NFS are rotated and
	// stay well under 1 GB.
	reportPartBytes = 1 << 30
	// reportFileName is report.json's name inside the archive. The same report also goes to the
	// relay, which builds the Slack message from it.
	reportFileName    = "report.json"
	reportArchiveName = "olake-run-files.tar.gz"
	// A file upload is retried on a dropped connection or a server error. The relay's ticket lasts
	// 15 minutes, longer than ReportSendTimeout, so retries cannot outlive it.
	reportUploadAttempts = 3
	reportUploadBackoff  = 2 * time.Second
)

// reporter sends issue reports to OLake's relay, which posts them to the maintainers' Slack. A
// report is one gzipped tar of report.json, the run's masked configs and its logs. The relay hands
// out Slack upload URLs, the archive goes to them directly, and the relay then posts one message,
// built from the report, with the archive attached. Sending returns once that message is posted.
type reporter struct {
	db       *database.Database
	temporal *temporal.Temporal
	// relayURL is the relay's base URL; its endpoints are /start and /finish below it.
	relayURL string
	client   *http.Client
	// uploadClient has no overall timeout, since the run's files can take minutes to upload. The
	// request's context bounds each upload instead.
	uploadClient *http.Client
}

func newReporter(db *database.Database, temporalClient *temporal.Temporal) *reporter {
	return &reporter{
		db:           db,
		temporal:     temporalClient,
		relayURL:     strings.TrimSuffix(appconfig.Load().ReportURL, "/"),
		client:       &http.Client{Timeout: reportRelayTimeout},
		uploadClient: &http.Client{},
	}
}

// reportRun is a failed run, read and masked, ready to send.
type reportRun struct {
	report *dto.Report
	// dir is the run's directory, relative to the config dir shared with the worker.
	dir string
	// files are the run's files that go in the archive, relative to dir.
	files []string
	// configs are the run's masked connector configs, by archive name. They are written to the
	// archive in place of the run's own config files.
	configs map[string]any
	// secrets are the credential values found in the configs, longest first. They are removed
	// from the error message, which a connector can echo them in.
	secrets []string
}

// reportFile is one file uploaded to Slack: the archive, or one of its parts.
type reportFile struct {
	name    string
	content io.ReaderAt
	offset  int64
	size    int64
}

// SendReport sends a report on a failed run. It returns once the report, with the run's files, is
// posted, so the user knows it arrived whole, and gives the report's ID.
func (s Service) SendReport(ctx context.Context, projectID string, req *dto.ReportRequest) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, constants.ReportSendTimeout)
	defer cancel()
	return s.reports.send(ctx, projectID, req)
}

func (r *reporter) send(ctx context.Context, projectID string, req *dto.ReportRequest) (string, error) {
	run, err := r.collect(ctx, projectID, req)
	if err != nil {
		return "", err
	}
	run.report.ReportID = utils.ULID()
	run.report.CreatedAt = time.Now().UTC().Format(time.RFC3339)

	// Indented, so it reads well when the archive is opened.
	reportJSON, err := json.MarshalIndent(run.report, "", "  ")
	if err != nil {
		return "", fmt.Errorf("failed to encode report: %s", err)
	}

	archive, err := os.CreateTemp("", "olake-report-*.tar.gz")
	if err != nil {
		return "", fmt.Errorf("failed to create the archive: %s", err)
	}
	defer func() {
		_ = archive.Close()
		_ = os.Remove(archive.Name())
	}()
	if err := writeArchive(ctx, run, reportJSON, archive); err != nil {
		return "", fmt.Errorf("failed to build the archive of the run's files: %s", err)
	}
	archiveSize, err := archive.Seek(0, io.SeekCurrent)
	if err != nil {
		return "", fmt.Errorf("failed to size the archive: %s", err)
	}

	parts := archiveParts(archive, archiveSize)
	ticket, uploadURLs, err := r.startReport(ctx, parts)
	if err != nil {
		return "", err
	}
	for i, file := range parts {
		if err := r.uploadFile(ctx, uploadURLs[i], file); err != nil {
			return "", err
		}
	}
	if err := r.callRelay(ctx, "/finish", map[string]any{"ticket": ticket, "report": run.report}, nil); err != nil {
		return "", err
	}

	logger.Infof("report %s on %s run %s: sent with %d bytes of run files in %d parts", run.report.ReportID, run.report.Group, run.report.RunID, archiveSize, len(parts))
	return run.report.ReportID, nil
}

// archiveParts splits the archive into files Slack accepts. An archive within the limit is one
// file; a larger one becomes numbered parts that rejoin with cat.
func archiveParts(archive io.ReaderAt, size int64) []reportFile {
	count := int((size + reportPartBytes - 1) / reportPartBytes)
	if count == 1 {
		return []reportFile{{name: reportArchiveName, content: archive, size: size}}
	}
	parts := make([]reportFile, 0, count)
	for i := range count {
		offset := int64(i) * reportPartBytes
		parts = append(parts, reportFile{
			name:    fmt.Sprintf("%s.part-%03d", reportArchiveName, i+1),
			content: archive,
			offset:  offset,
			size:    min(reportPartBytes, size-offset),
		})
	}
	return parts
}

// collect validates the request against the run it names and reads what the report needs.
func (r *reporter) collect(ctx context.Context, projectID string, req *dto.ReportRequest) (*reportRun, error) {
	run := &reportRun{
		report: &dto.Report{
			Group:              req.Group,
			RunID:              req.RunID,
			TelemetryUserID:    telemetry.EnsureUserID(ctx),
			OLakeUIVersion:     constants.AppVersion,
			Deployment:         constants.ExecutorEnvironment,
			StorageMode:        storage.Mode(),
			GitOpsMode:         appconfig.Load().GitOpsMode,
			OS:                 runtime.GOOS,
			Arch:               runtime.GOARCH,
			SourceType:         req.SourceType,
			SourceVersion:      req.SourceVersion,
			DestinationType:    req.DestinationType,
			DestinationVersion: req.DestinationVersion,
			UIFlow:             req.UIFlow,
			JobID:              req.JobID,
			JobName:            req.JobName,
			Contact:            req.Contact,
		},
		configs: map[string]any{},
	}

	var err error
	switch req.Group {
	case dto.ReportGroupCheck:
		err = r.collectCheck(ctx, projectID, req, run)
	case dto.ReportGroupDiscover:
		err = r.collectDiscover(ctx, projectID, req, run)
	case dto.ReportGroupSync:
		err = r.collectSync(ctx, projectID, req, run)
	default:
		err = fmt.Errorf("%w: unknown group %q", constants.ErrInvalidReport, req.Group)
	}
	if err != nil {
		return nil, err
	}

	report := run.report
	if report.ErrorMessage == "" {
		report.ErrorMessage = req.ErrorMessage
	}
	report.ErrorMessage = redact.Text(report.ErrorMessage, run.secrets)
	return run, nil
}

func (r *reporter) collectCheck(ctx context.Context, projectID string, req *dto.ReportRequest, run *reportRun) error {
	if _, err := validateOperation(req.RunID, projectID, temporal.OperationTestConnection); err != nil {
		return err
	}
	if req.Operation == "" {
		return fmt.Errorf("%w: operation is required for a check report", constants.ErrInvalidReport)
	}
	report := run.report
	report.Operation = req.Operation

	// A destination check runs in a source driver's image. On the destination pages there is no
	// source, so the server picked its default driver, the same way it does here.
	isDestination := req.Operation == dto.ReportOperationDestinationCheck
	if isDestination && report.SourceType == "" {
		if _, driver, err := utils.GetDriverImageTags(ctx, "", true); err == nil {
			report.SourceType = driver
		}
	}

	configName := "source_config.json"
	if isDestination {
		configName = "destination_config.json"
	}
	if err := run.readFiles(ctx, req.RunID, map[string]string{"config.json": configName}); err != nil {
		return err
	}

	info, err := r.temporal.DescribeWorkflow(ctx, req.RunID)
	if err != nil {
		logger.Warnf("report on check %s: failed to read the run from Temporal: %s", req.RunID, err)
		report.Status = "unknown"
		return nil
	}

	// A check that ran completes whether or not it connected; its output has the result, read
	// the same way the UI reads it.
	if info.GetStatus() == enumspb.WORKFLOW_EXECUTION_STATUS_COMPLETED {
		report.Status, report.ErrorMessage = checkOutcome(ctx, path.Join(req.RunID, "output.json"))
		return nil
	}
	report.Status, report.ErrorMessage = r.operationOutcome(ctx, req.RunID, info)
	return nil
}

func (r *reporter) collectDiscover(ctx context.Context, projectID string, req *dto.ReportRequest, run *reportRun) error {
	kind, err := validateOperation(req.RunID, projectID, temporal.OperationDiscoverCatalog, temporal.OperationStreamDifference)
	if err != nil {
		return err
	}

	report := run.report
	report.Operation = dto.ReportOperationDiscover
	if kind == temporal.OperationStreamDifference {
		report.Operation = dto.ReportOperationStreamDifference
	}
	report.Discover = &dto.ReportDiscover{
		MaxDiscoverThreads: req.MaxDiscoverThreads,
		TargetQueryEngines: req.TargetQueryEngines,
	}

	if err := run.readFiles(ctx, req.RunID, map[string]string{
		"config.json":      "source_config.json",
		"destination.json": "destination_config.json",
	}); err != nil {
		return err
	}

	info, err := r.temporal.DescribeWorkflow(ctx, req.RunID)
	if err != nil {
		logger.Warnf("report on discover %s: failed to read the run from Temporal: %s", req.RunID, err)
		report.Status = "unknown"
		return nil
	}
	report.Status, report.ErrorMessage = r.operationOutcome(ctx, req.RunID, info)
	return nil
}

func (r *reporter) collectSync(ctx context.Context, projectID string, req *dto.ReportRequest, run *reportRun) error {
	if req.JobID <= 0 {
		return fmt.Errorf("%w: job_id is required for a sync report", constants.ErrInvalidReport)
	}
	// The workflow ID names the job, so a report can only read runs of the job it names.
	if jobID, ok := utils.ExtractJobIDFromWorkflowID(req.RunID, projectID); !ok || jobID != req.JobID {
		return fmt.Errorf("%w: run %q is not a run of job %d", constants.ErrInvalidReport, req.RunID, req.JobID)
	}

	job, err := r.db.GetJobByID(req.JobID, true)
	if err != nil {
		if errors.Is(err, constants.ErrJobNotFound) {
			return fmt.Errorf("%w: %s", constants.ErrReportRunNotFound, err)
		}
		return fmt.Errorf("failed to read job: %s", err)
	}
	if job.ProjectID != projectID {
		return fmt.Errorf("%w: job %d", constants.ErrReportRunNotFound, req.JobID)
	}

	report := run.report
	report.JobName = job.Name
	if job.Source != nil {
		report.SourceType = job.Source.Type
		report.SourceVersion = job.Source.Version
	}
	if job.Destination != nil {
		report.DestinationType = job.Destination.DestType
		report.DestinationVersion = job.Destination.Version
	}
	report.Sync = &dto.ReportSync{
		Frequency:        job.Frequency,
		AdvancedSettings: advancedSettings(utils.StringValue(job.AdvancedSettings)),
	}

	if err := run.readFiles(ctx, utils.WorkflowHash(req.RunID), map[string]string{
		"source.json":      "source_config.json",
		"destination.json": "destination_config.json",
	}); err != nil {
		return err
	}
	// The worker writes the configs when the run starts. A run that failed before that still needs
	// them, as evidence and to know which credentials to remove from the error, so the job's own
	// configs stand in.
	if _, ok := run.configs["source_config.json"]; !ok && job.Source != nil {
		run.addConfig("source_config.json", job.Source.Config)
	}
	if _, ok := run.configs["destination_config.json"]; !ok && job.Destination != nil {
		run.addConfig("destination_config.json", job.Destination.Config)
	}

	report.Operation = dto.ReportOperationSync
	info, err := r.temporal.DescribeWorkflow(ctx, req.RunID)
	if err != nil {
		logger.Warnf("report on sync %s: failed to read the run from Temporal: %s", req.RunID, err)
		report.Status = "unknown"
		return nil
	}
	if syncWorkflowOperationType(info) == temporal.ClearDestination {
		report.Operation = dto.ReportOperationClearDestination
	}
	report.Status = workflowStatus(info)
	start := info.GetStartTime().AsTime().UTC()
	report.Sync.StartTime = start.Format(time.RFC3339)
	if info.GetCloseTime() != nil {
		closed := info.GetCloseTime().AsTime().UTC()
		report.Sync.CloseTime = closed.Format(time.RFC3339)
		report.Sync.Runtime = closed.Sub(start).Round(time.Second).String()
	}
	if isClosedUnsuccessfully(info.GetStatus()) {
		report.ErrorMessage = r.temporal.OperationFailureMessage(ctx, req.RunID)
	}
	return nil
}

// validateOperation checks that an operation ID is well formed, of one of the given kinds, and
// issued for the project, and returns its kind. A valid ID is also safe to use as a directory name.
func validateOperation(operationID, projectID string, kinds ...temporal.OperationKind) (temporal.OperationKind, error) {
	kind, operationProject, err := temporal.ParseOperationID(operationID)
	if err != nil {
		return "", fmt.Errorf("%w: %s", constants.ErrInvalidReport, err)
	}
	if !slices.Contains(kinds, kind) {
		return "", fmt.Errorf("%w: run %q is not a %s run", constants.ErrInvalidReport, operationID, kinds[0])
	}
	if operationProject != projectID {
		return "", fmt.Errorf("%w: %s", constants.ErrReportRunNotFound, operationID)
	}
	return kind, nil
}

// operationOutcome reports a check or discover workflow's status and, when it failed, why.
func (r *reporter) operationOutcome(ctx context.Context, operationID string, info *workflowpb.WorkflowExecutionInfo) (string, string) {
	if !isClosedUnsuccessfully(info.GetStatus()) {
		return workflowStatus(info), ""
	}
	return "workflow_failed", r.temporal.OperationFailureMessage(ctx, operationID)
}

// readFiles lists the run's files and reads its connector configs, which configNames maps to
// their names in the archive. A run without any file does not exist, or log retention removed it.
func (run *reportRun) readFiles(ctx context.Context, dir string, configNames map[string]string) error {
	run.dir = dir
	files, err := listRunFiles(ctx, dir)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("%w: %s", constants.ErrReportRunNotFound, dir)
		}
		return fmt.Errorf("failed to list the run's files: %s", err)
	}
	if len(files) == 0 {
		return fmt.Errorf("%w: %s", constants.ErrReportRunNotFound, dir)
	}

	for _, file := range files {
		if archiveName, isConfig := configNames[file]; isConfig {
			run.addConfig(archiveName, readConfig(ctx, path.Join(dir, file)))
			continue
		}
		if isArchivedRunFile(file) {
			run.files = append(run.files, file)
		}
	}
	return nil
}

// addConfig masks a connector config and adds it to the archive under archiveName. Its credentials
// join the secrets removed from the error message. An empty or invalid config is left out.
func (run *reportRun) addConfig(archiveName, config string) {
	if config == "" {
		return
	}
	masked, secrets, err := redact.Config(config)
	if err != nil {
		logger.Warnf("report: %s is not a JSON config, leaving it out: %s", archiveName, err)
		return
	}
	run.configs[archiveName] = masked
	for _, secret := range secrets {
		if !slices.Contains(run.secrets, secret) {
			run.secrets = append(run.secrets, secret)
		}
	}
	// Longest first, so a secret that contains another one is removed whole.
	slices.SortFunc(run.secrets, func(a, b string) int { return len(b) - len(a) })

	if archiveName == "destination_config.json" {
		run.report.CatalogType = catalogType(masked)
	}
}

// isArchivedRunFile reports whether a run file goes in the archive. Configs are added masked and
// separately; user_id.txt and telemetry.json are left out.
func isArchivedRunFile(name string) bool {
	switch {
	case strings.HasPrefix(name, "logs/"):
		return true
	case name == "output.json", name == "state.json", name == "stats.json":
		return true
	// streams.json, available_streams.json, selected_streams.json and the stream difference's
	// old_, new_ and difference_ variants.
	case !strings.Contains(name, "/") && strings.HasSuffix(name, "streams.json"):
		return true
	}
	return false
}

// readConfig reads a connector config from a run's files. The server encrypts the configs it
// writes when an encryption key is set; Decrypt returns any other config unchanged.
func readConfig(ctx context.Context, relPath string) string {
	raw, err := storage.ReadFile(ctx, relPath)
	if err != nil {
		logger.Warnf("report: failed to read %s: %s", relPath, err)
		return ""
	}
	config := string(raw)
	if decrypted, err := utils.Decrypt(config); err == nil {
		config = decrypted
	}
	return config
}

// checkOutcome reads a completed check's result, such as connection_failed, and its message. A
// check without a readable result is reported as unknown.
func checkOutcome(ctx context.Context, relPath string) (string, string) {
	raw, err := storage.ReadFile(ctx, relPath)
	if err != nil {
		return "unknown", ""
	}
	var output map[string]any
	if err := json.Unmarshal(raw, &output); err != nil {
		return "unknown", ""
	}
	result, err := temporal.DecodeConnectionStatus(output)
	if err != nil {
		return "unknown", ""
	}
	status, _ := result["status"].(string)
	message, _ := result["message"].(string)
	return "connection_" + strings.ToLower(status), message
}

// listRunFiles lists every file under a run's directory, relative to it.
func listRunFiles(ctx context.Context, dir string) ([]string, error) {
	if storage.Mode() == constants.StorageModeS3 {
		objects, err := storage.ListAllObjectRelPaths(ctx, dir)
		if err != nil {
			return nil, err
		}
		files := make([]string, 0, len(objects))
		for _, object := range objects {
			if name, ok := strings.CutPrefix(object, strings.TrimSuffix(dir, "/")+"/"); ok && name != "" {
				files = append(files, name)
			}
		}
		return files, nil
	}

	root := filepath.Join(constants.DefaultConfigDir, dir)
	files := []string{}
	err := filepath.WalkDir(root, func(filePath string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(root, filePath)
		if err != nil {
			return err
		}
		files = append(files, filepath.ToSlash(rel))
		return nil
	})
	return files, err
}

// openRunFile opens a run file for reading and returns its size. In S3 mode the object is read
// whole; log chunks are bounded in size.
func openRunFile(ctx context.Context, relPath string) (io.ReadCloser, int64, error) {
	if storage.Mode() == constants.StorageModeS3 {
		body, err := storage.ReadFile(ctx, relPath)
		if err != nil {
			return nil, 0, err
		}
		return io.NopCloser(bytes.NewReader(body)), int64(len(body)), nil
	}
	file, err := os.Open(filepath.Join(constants.DefaultConfigDir, relPath))
	if err != nil {
		return nil, 0, err
	}
	info, err := file.Stat()
	if err != nil {
		_ = file.Close()
		return nil, 0, err
	}
	return file, info.Size(), nil
}

// startReport tells the relay which files the report has and returns its ticket and an upload URL
// for each file, in the same order.
func (r *reporter) startReport(ctx context.Context, files []reportFile) (string, []string, error) {
	type fileSpec struct {
		Name string `json:"name"`
		Size int64  `json:"size"`
	}
	specs := make([]fileSpec, len(files))
	for i, file := range files {
		specs[i] = fileSpec{Name: file.name, Size: file.size}
	}

	var started struct {
		Ticket  string `json:"ticket"`
		Uploads []struct {
			UploadURL string `json:"upload_url"`
		} `json:"uploads"`
	}
	if err := r.callRelay(ctx, "/start", map[string]any{"files": specs}, &started); err != nil {
		return "", nil, err
	}
	if len(started.Uploads) != len(files) {
		return "", nil, fmt.Errorf("OLake returned %d upload URLs for %d files", len(started.Uploads), len(files))
	}
	urls := make([]string, len(started.Uploads))
	for i, upload := range started.Uploads {
		urls[i] = upload.UploadURL
	}
	return started.Ticket, urls, nil
}

// uploadFile sends a file's bytes to its Slack upload URL, which needs no token. A dropped
// connection or a server error is retried. The error names the host, since a firewall that blocks
// it is the likely cause.
func (r *reporter) uploadFile(ctx context.Context, uploadURL string, file reportFile) error {
	for attempt := 1; ; attempt++ {
		retry, err := r.uploadOnce(ctx, uploadURL, file)
		if err == nil {
			return nil
		}
		if !retry || attempt == reportUploadAttempts {
			return err
		}
		logger.Warnf("report: upload attempt %d of %s failed, retrying: %s", attempt, file.name, err)
		select {
		case <-ctx.Done():
			return err
		case <-time.After(time.Duration(attempt) * reportUploadBackoff):
		}
	}
}

// uploadOnce makes one upload attempt and reports whether a failure is worth retrying.
func (r *reporter) uploadOnce(ctx context.Context, uploadURL string, file reportFile) (bool, error) {
	newBody := func() io.ReadCloser { return io.NopCloser(io.NewSectionReader(file.content, file.offset, file.size)) }
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, newBody())
	if err != nil {
		return false, fmt.Errorf("failed to create the upload of %s: %s", file.name, withoutURL(err))
	}
	req.ContentLength = file.size
	// Lets the transport replay the body when a reused connection drops before the upload starts.
	req.GetBody = func() (io.ReadCloser, error) { return newBody(), nil }
	req.Header.Set("Content-Type", "application/octet-stream")

	resp, err := r.uploadClient.Do(req)
	if err != nil {
		return ctx.Err() == nil, fmt.Errorf("failed to upload %s to %s: %s", file.name, req.URL.Host, withoutURL(err))
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		retry := resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= http.StatusInternalServerError
		return retry, fmt.Errorf("failed to upload %s to %s, status: %s", file.name, req.URL.Host, resp.Status)
	}
	return false, nil
}

// withoutURL drops the URL that *url.Error adds to its cause. An upload URL lets anyone write to
// the reserved file until it expires, so it must reach neither the logs nor the API's answer.
func withoutURL(err error) error {
	if urlErr, ok := errors.AsType[*url.Error](err); ok {
		return urlErr.Err
	}
	return err
}

// callRelay posts payload as JSON to one of the relay's endpoints and decodes its answer into out,
// when out is not nil.
func (r *reporter) callRelay(ctx context.Context, endpoint string, payload, out any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to encode the request to OLake: %s", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.relayURL+endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("failed to create the request to OLake: %s", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := r.client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to reach OLake at %s: %s", req.URL.Host, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		// The relay explains every rejection in {"error": "..."}.
		var rejected struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&rejected)
		return fmt.Errorf("OLake rejected the report, status: %s: %s", resp.Status, rejected.Error)
	}
	if out == nil {
		return nil
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return fmt.Errorf("failed to read OLake's answer: %s", err)
	}
	return nil
}

// writeArchive writes report.json, the run's masked configs and its other files as a gzipped tar,
// the same format as the job log download. Only the configs hold credentials; logs and the run's
// other files go in as they are.
func writeArchive(ctx context.Context, run *reportRun, reportJSON []byte, w io.Writer) error {
	gz := gzip.NewWriter(w)
	tw := tar.NewWriter(gz)
	now := time.Now()

	if err := addArchiveEntry(tw, reportFileName, bytes.NewReader(reportJSON), int64(len(reportJSON)), now); err != nil {
		return err
	}

	configNames := make([]string, 0, len(run.configs))
	for name := range run.configs {
		configNames = append(configNames, name)
	}
	slices.Sort(configNames)
	for _, name := range configNames {
		config, err := json.MarshalIndent(run.configs[name], "", "  ")
		if err != nil {
			return err
		}
		if err := addArchiveEntry(tw, name, bytes.NewReader(config), int64(len(config)), now); err != nil {
			return err
		}
	}

	// Run files are copied as they are. A log that is still being written grows while it is read,
	// so only the size it had when opened is copied.
	for _, name := range run.files {
		if err := ctx.Err(); err != nil {
			return err
		}
		file, size, err := openRunFile(ctx, path.Join(run.dir, name))
		if err != nil {
			// Retention can remove a file after the report listed it.
			logger.Warnf("report: leaving out %s: %s", name, err)
			continue
		}
		err = addArchiveEntry(tw, name, contextReader{ctx: ctx, r: io.LimitReader(file, size)}, size, now)
		_ = file.Close()
		if err != nil {
			return err
		}
	}

	if err := tw.Close(); err != nil {
		return err
	}
	return gz.Close()
}

// contextReader stops a long copy, such as a large log, once ctx is done, for example when the
// user's request goes away.
type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (c contextReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}

func addArchiveEntry(tw *tar.Writer, name string, content io.Reader, size int64, modTime time.Time) error {
	if err := tw.WriteHeader(&tar.Header{
		Name:    name,
		Size:    size,
		Mode:    0o644,
		ModTime: modTime,
	}); err != nil {
		return fmt.Errorf("failed to write the archive header for %s: %s", name, err)
	}
	if _, err := io.Copy(tw, content); err != nil {
		return fmt.Errorf("failed to write %s to the archive: %w", name, err)
	}
	return nil
}

func isClosedUnsuccessfully(status enumspb.WorkflowExecutionStatus) bool {
	switch status {
	case enumspb.WORKFLOW_EXECUTION_STATUS_FAILED,
		enumspb.WORKFLOW_EXECUTION_STATUS_TIMED_OUT,
		enumspb.WORKFLOW_EXECUTION_STATUS_TERMINATED,
		enumspb.WORKFLOW_EXECUTION_STATUS_CANCELED:
		return true
	}
	return false
}

// workflowStatus names a Temporal workflow status in a report, such as failed or timedout.
func workflowStatus(info *workflowpb.WorkflowExecutionInfo) string {
	return strings.ToLower(info.GetStatus().String())
}

// catalogType reads writer.catalog_type from an Iceberg destination config. Parquet has none.
func catalogType(config any) string {
	root, _ := config.(map[string]any)
	writer, _ := root["writer"].(map[string]any)
	catalog, _ := writer["catalog_type"].(string)
	return catalog
}

// advancedSettings parses a job's advanced settings, which hold no credentials. Unset or
// unreadable settings are left out.
func advancedSettings(raw string) *dto.AdvancedSettings {
	if raw == "" {
		return nil
	}
	var settings dto.AdvancedSettings
	if err := json.Unmarshal([]byte(raw), &settings); err != nil {
		return nil
	}
	return &settings
}
