package etl

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime/multipart"
	"net/http"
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
	// reportFileName is report.json's name among the report's files. The same report also goes to
	// the relay as a field, and the relay builds the Slack message from it.
	reportFileName = "report.json"
	// reportSendPath is the relay's endpoint, below its base URL.
	reportSendPath = "/send"
)

// reporter sends issue reports to OLake's relay, which posts them to the maintainers' Slack. A
// report is report.json, the run's masked configs, stats and state, and its logs, all plain text.
// The relay uploads them to Slack itself and posts one message, built from the report, with the
// files attached. Sending returns once that message is posted.
type reporter struct {
	db       *database.Database
	temporal *temporal.Temporal
	// relayURL is the relay's base URL; its endpoint is reportSendPath below it.
	relayURL string
	// client has no overall timeout, since a report's files can take a while to send. The
	// request's context bounds each call instead.
	client *http.Client
}

func newReporter(db *database.Database, temporalClient *temporal.Temporal) *reporter {
	return &reporter{
		db:       db,
		temporal: temporalClient,
		relayURL: strings.TrimSuffix(appconfig.Load().ReportURL, "/"),
		client:   &http.Client{},
	}
}

// reportRun is a failed run, read and masked, ready to send.
type reportRun struct {
	report *dto.Report
	// dir is the run's directory, relative to the config dir shared with the worker.
	dir string
	// files are the run's files that go in the report, relative to dir.
	files []string
	// configs are the run's masked connector configs, by file name in the report. They go in place
	// of the run's own config files.
	configs map[string]any
	// secrets are the credential values found in the configs, longest first. They are removed
	// from the error message and the logs, which a connector can echo them in.
	secrets []string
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

	reportJSON, err := json.MarshalIndent(run.report, "", "  ")
	if err != nil {
		return "", fmt.Errorf("failed to encode report: %s", err)
	}

	files, err := buildFiles(ctx, run, reportJSON)
	if err != nil {
		return "", fmt.Errorf("failed to read the run's files: %w", err)
	}
	if err := r.post(ctx, reportJSON, files); err != nil {
		return "", err
	}

	total := 0
	for _, file := range files {
		total += len(file.content)
	}
	logger.Infof("report %s on %s run %s: sent with %d files, %d bytes", run.report.ReportID, run.report.Group, run.report.RunID, len(files), total)
	return run.report.ReportID, nil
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
// their names in the report. A run without any file does not exist, or log retention removed it.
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
		if fileName, isConfig := configNames[file]; isConfig {
			run.addConfig(fileName, readConfig(ctx, path.Join(dir, file)))
			continue
		}
		if isReportedRunFile(file) {
			run.files = append(run.files, file)
		}
	}
	return nil
}

// addConfig masks a connector config and adds it to the report under fileName. Its credentials
// join the secrets removed from the error message. An empty or invalid config is left out.
func (run *reportRun) addConfig(fileName, config string) {
	if config == "" {
		return
	}
	masked, secrets, err := redact.Config(config)
	if err != nil {
		logger.Warnf("report: %s is not a JSON config, leaving it out: %s", fileName, err)
		return
	}
	run.configs[fileName] = masked
	for _, secret := range secrets {
		if !slices.Contains(run.secrets, secret) {
			run.secrets = append(run.secrets, secret)
		}
	}
	// Longest first, so a secret that contains another one is removed whole.
	slices.SortFunc(run.secrets, func(a, b string) int { return len(b) - len(a) })

	if fileName == "destination_config.json" {
		run.report.CatalogType = catalogType(masked)
	}
}

// isReportedRunFile reports whether a run file goes in the report. Configs are added masked and
// separately. The catalog files (streams.json and its variants) are left out: they can be hundreds
// of MB and are rarely the cause. output.json is left out since the connector log has the same
// check result, and report.json its status and error. user_id.txt and telemetry.json are left out too.
func isReportedRunFile(name string) bool {
	switch {
	case strings.HasPrefix(name, "logs/"):
		return true
	case name == reportStateName, name == "stats.json":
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

// post sends the report and its files to the relay as multipart/form-data, and returns once the
// relay has posted them.
func (r *reporter) post(ctx context.Context, reportJSON []byte, files []reportFile) error {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if err := form.WriteField("report", string(reportJSON)); err != nil {
		return fmt.Errorf("failed to encode the report: %s", err)
	}
	for _, file := range files {
		part, err := form.CreateFormFile("file", file.name)
		if err != nil {
			return fmt.Errorf("failed to encode %s: %s", file.name, err)
		}
		if _, err := part.Write(file.content); err != nil {
			return fmt.Errorf("failed to encode %s: %s", file.name, err)
		}
	}
	if err := form.Close(); err != nil {
		return fmt.Errorf("failed to encode the report: %s", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.relayURL+reportSendPath, &body)
	if err != nil {
		return fmt.Errorf("failed to create the request to OLake: %s", err)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())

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
