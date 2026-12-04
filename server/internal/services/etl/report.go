package etl

import (
	"archive/tar"
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/services/temporal"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/redact"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
	enumspb "go.temporal.io/api/enums/v1"
	workflowpb "go.temporal.io/api/workflow/v1"
	workflowservice "go.temporal.io/api/workflowservice/v1"
)

const (
	reportRelayTimeout      = 10 * time.Second
	reportRelayErrorBodyLen = 512
	// The archive holds whole logs, which can be large, so its upload gets far longer than the
	// report itself.
	reportUploadTimeout  = 30 * time.Minute
	reportUploadAttempts = 3
	reportUploadBackoff  = 5 * time.Second
	reportRecentRuns     = 5
	// reportTokenHeader carries the token the relay returned for the report, which lets the
	// archive join the report's Slack thread.
	reportTokenHeader = "X-OLake-Report-Token"
)

// reportTemporal is what a report reads from Temporal. *temporal.Temporal implements it.
type reportTemporal interface {
	DescribeWorkflow(ctx context.Context, workflowID string) (*workflowpb.WorkflowExecutionInfo, error)
	OperationFailureMessage(ctx context.Context, operationID string) string
	ListWorkflow(ctx context.Context, req *workflowservice.ListWorkflowExecutionsRequest) (*workflowservice.ListWorkflowExecutionsResponse, error)
}

// reporter sends issue reports to OLake's relay, which posts them to the maintainers' Slack. A
// report goes in two steps: report.json, which the user waits for, then a gzipped tar of the run's masked
// configs and logs, which is uploaded in the background.
type reporter struct {
	temporal reportTemporal
	loadJob  func(id int) (*models.Job, error)
	relayURL string
	client   *http.Client
	// uploadClient has no overall timeout, since an archive can take minutes to upload. Each
	// upload is bounded by its context instead.
	uploadClient *http.Client
	// uploadMu runs one archive upload at a time, so several reports do not saturate the
	// user's network.
	uploadMu      sync.Mutex
	uploadBackoff time.Duration
	// pending counts uploads still running, so tests can wait for them.
	pending sync.WaitGroup
}

func newReporter(temporalClient reportTemporal, loadJob func(id int) (*models.Job, error)) *reporter {
	return &reporter{
		temporal:      temporalClient,
		loadJob:       loadJob,
		relayURL:      appconfig.Load().ReportURL,
		client:        &http.Client{Timeout: reportRelayTimeout},
		uploadClient:  &http.Client{},
		uploadBackoff: reportUploadBackoff,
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
	// from every other file and from the error message.
	secrets []string
}

// SendReport sends a report on a failed run and returns its ID. It returns once OLake has
// received report.json; the run's files follow in the background.
func (s Service) SendReport(ctx context.Context, projectID string, req *dto.ReportRequest) (string, error) {
	return s.reports.send(ctx, projectID, req)
}

func (r *reporter) send(ctx context.Context, projectID string, req *dto.ReportRequest) (string, error) {
	run, err := r.collect(ctx, projectID, req)
	if err != nil {
		return "", err
	}

	id, err := newReportID()
	if err != nil {
		return "", fmt.Errorf("failed to create report id: %s", err)
	}
	run.report.ID = id
	run.report.CreatedAt = time.Now().UTC().Format(time.RFC3339)

	token, err := r.postReport(ctx, run.report)
	if err != nil {
		return "", err
	}

	// If the server restarts while this upload runs, the archive is lost: OLake keeps only the
	// summary and report.json, and the user is not told. That is accepted, since a report is best
	// effort and a persistent upload queue is not worth its cost.
	r.pending.Add(1)
	go func() {
		defer r.pending.Done()
		r.uploadArchive(run, token)
	}()

	return id, nil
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
			Flow:               req.Flow,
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
	report.ConnectorImage = connectorImage(report)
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

	// A check that ran and could not connect completes; its output says why.
	if info.GetStatus() == enumspb.WORKFLOW_EXECUTION_STATUS_COMPLETED {
		report.Status = "connection_failed"
		report.ErrorMessage = checkOutputMessage(ctx, path.Join(req.RunID, "output.json"))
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
	report.Discover.StreamCount = discoveredStreamCount(ctx, req.RunID)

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

	job, err := r.loadJob(req.JobID)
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
		AdvancedSettings: maskedSettings(utils.StringValue(job.AdvancedSettings)),
		RecentRuns:       r.recentRuns(ctx, projectID, job.ID),
	}

	if err := run.readFiles(ctx, utils.WorkflowHash(req.RunID), map[string]string{
		"source.json":      "source_config.json",
		"destination.json": "destination_config.json",
	}); err != nil {
		return err
	}
	// The worker writes the configs when the run starts. A run that failed before that still needs
	// them, as evidence and to know which credentials to remove from its logs, so the job's own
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
	report.Status = workflowStatus(info.GetStatus())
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
		return workflowStatus(info.GetStatus()), ""
	}
	return "workflow_failed", r.temporal.OperationFailureMessage(ctx, operationID)
}

// recentRuns lists the job's latest runs. A failed lookup leaves them out rather than failing the
// report.
func (r *reporter) recentRuns(ctx context.Context, projectID string, jobID int) []dto.ReportRun {
	resp, err := r.temporal.ListWorkflow(ctx, &workflowservice.ListWorkflowExecutionsRequest{
		Query:    fmt.Sprintf("WorkflowId BETWEEN 'sync-%s-%d-' AND 'sync-%s-%d-z'", projectID, jobID, projectID, jobID),
		PageSize: reportRecentRuns,
	})
	if err != nil {
		logger.Warnf("report on job %d: failed to list recent runs: %s", jobID, err)
		return nil
	}

	executions := resp.GetExecutions()
	slices.SortFunc(executions, func(a, b *workflowpb.WorkflowExecutionInfo) int {
		return b.GetStartTime().AsTime().Compare(a.GetStartTime().AsTime())
	})
	runs := make([]dto.ReportRun, 0, min(len(executions), reportRecentRuns))
	for _, execution := range executions[:min(len(executions), reportRecentRuns)] {
		operation := dto.ReportOperationSync
		if syncWorkflowOperationType(execution) == temporal.ClearDestination {
			operation = dto.ReportOperationClearDestination
		}
		runs = append(runs, dto.ReportRun{
			Operation: operation,
			Status:    workflowStatus(execution.GetStatus()),
			StartTime: execution.GetStartTime().AsTime().UTC().Format(time.RFC3339),
		})
	}
	return runs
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
// join the secrets removed from every other file. An empty or invalid config is left out.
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

// checkOutputMessage reads why a check that ran could not connect.
func checkOutputMessage(ctx context.Context, relPath string) string {
	raw, err := storage.ReadFile(ctx, relPath)
	if err != nil {
		return ""
	}
	var output struct {
		ConnectionStatus struct {
			Message string `json:"message"`
		} `json:"connectionStatus"`
	}
	if err := json.Unmarshal(raw, &output); err != nil {
		return ""
	}
	return output.ConnectionStatus.Message
}

// discoveredStreamCount counts the streams a discover wrote, when it got that far.
func discoveredStreamCount(ctx context.Context, dir string) *int {
	for _, name := range []string{constants.AvailableStreamsFile, constants.StreamsFile} {
		raw, err := storage.ReadFile(ctx, path.Join(dir, name))
		if err != nil {
			continue
		}
		var catalog struct {
			Streams []json.RawMessage `json:"streams"`
		}
		if err := json.Unmarshal(raw, &catalog); err != nil {
			continue
		}
		count := len(catalog.Streams)
		return &count
	}
	return nil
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

// openRunFile opens a run file for reading. In S3 mode the object is read whole; log chunks are
// bounded in size.
func openRunFile(ctx context.Context, relPath string) (io.ReadCloser, error) {
	if storage.Mode() == constants.StorageModeS3 {
		body, err := storage.ReadFile(ctx, relPath)
		if err != nil {
			return nil, err
		}
		return io.NopCloser(bytes.NewReader(body)), nil
	}
	return os.Open(filepath.Join(constants.DefaultConfigDir, relPath))
}

// postReport sends report.json to the relay and returns the token that lets the archive join the
// report's thread.
func (r *reporter) postReport(ctx context.Context, report *dto.Report) (string, error) {
	body, err := json.Marshal(report)
	if err != nil {
		return "", fmt.Errorf("failed to encode report: %s", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.relayURL, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("failed to create report request: %s", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := r.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to reach OLake: %s", err)
	}
	defer resp.Body.Close()

	if err := relayError(resp); err != nil {
		return "", err
	}

	var accepted struct {
		UploadToken string `json:"upload_token"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&accepted); err != nil || accepted.UploadToken == "" {
		return "", fmt.Errorf("OLake accepted the report but returned no upload token")
	}
	return accepted.UploadToken, nil
}

// uploadArchive builds the run's archive and uploads it to the report's thread, retrying on
// failure. It runs in the background, so a final failure is only logged.
func (r *reporter) uploadArchive(run *reportRun, token string) {
	r.uploadMu.Lock()
	defer r.uploadMu.Unlock()

	// The request that sent the report has returned, so the upload has its own context.
	ctx, cancel := context.WithTimeout(context.Background(), reportUploadTimeout)
	defer cancel()

	id := run.report.ID
	archive, err := os.CreateTemp("", "olake-report-*.tar.gz")
	if err != nil {
		logger.Errorf("report %s: failed to create the archive: %s", id, err)
		return
	}
	defer func() {
		_ = archive.Close()
		_ = os.Remove(archive.Name())
	}()

	if err := writeArchive(ctx, run, archive); err != nil {
		logger.Errorf("report %s: failed to build the archive: %s", id, err)
		return
	}
	size, err := archive.Seek(0, io.SeekCurrent)
	if err != nil {
		logger.Errorf("report %s: failed to size the archive: %s", id, err)
		return
	}

	for attempt := 1; ; attempt++ {
		err = r.postArchive(ctx, archive, size, token)
		if err == nil {
			logger.Infof("report %s: uploaded the run's files (%d bytes)", id, size)
			return
		}
		if attempt == reportUploadAttempts {
			break
		}
		logger.Warnf("report %s: archive upload attempt %d failed, retrying: %s", id, attempt, err)
		select {
		case <-ctx.Done():
			logger.Errorf("report %s: archive upload timed out: %s", id, err)
			return
		case <-time.After(time.Duration(attempt) * r.uploadBackoff):
		}
	}
	logger.Errorf("report %s: failed to upload the run's files after %d attempts: %s", id, reportUploadAttempts, err)
}

func (r *reporter) postArchive(ctx context.Context, archive *os.File, size int64, token string) error {
	if _, err := archive.Seek(0, io.SeekStart); err != nil {
		return err
	}
	// The relay needs the length up front for Slack, so the body is the sized file.
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.relayURL+"/files", io.NopCloser(archive))
	if err != nil {
		return err
	}
	req.ContentLength = size
	req.Header.Set("Content-Type", "application/gzip")
	req.Header.Set(reportTokenHeader, token)

	resp, err := r.uploadClient.Do(req)
	if err != nil {
		return fmt.Errorf("failed to reach OLake: %s", err)
	}
	defer resp.Body.Close()
	return relayError(resp)
}

func relayError(resp *http.Response) error {
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, reportRelayErrorBodyLen))
	return fmt.Errorf("OLake rejected the report, status: %s, response: %s", resp.Status, body)
}

// writeArchive writes the run's masked configs and its other files, with credentials removed, as
// a gzipped tar, the same format as the job log download. Each file is masked line by line into a
// temporary file first, because a tar header needs the entry's size, so a large log is never held
// in memory.
func writeArchive(ctx context.Context, run *reportRun, w io.Writer) error {
	gz := gzip.NewWriter(w)
	tw := tar.NewWriter(gz)
	now := time.Now()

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

	for _, name := range run.files {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := addMaskedFile(ctx, tw, path.Join(run.dir, name), name, run.secrets, now); err != nil {
			return err
		}
	}

	if err := tw.Close(); err != nil {
		return err
	}
	return gz.Close()
}

func addMaskedFile(ctx context.Context, tw *tar.Writer, relPath, name string, secrets []string, modTime time.Time) error {
	file, err := openRunFile(ctx, relPath)
	if err != nil {
		// Log retention can remove a file after the report listed it.
		logger.Warnf("report: leaving out %s: %s", relPath, err)
		return nil
	}
	defer file.Close()

	masked, err := os.CreateTemp("", "olake-report-entry-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = masked.Close()
		_ = os.Remove(masked.Name())
	}()

	reader := bufio.NewReader(file)
	for {
		line, readErr := reader.ReadString('\n')
		if line != "" {
			if _, err := masked.WriteString(redact.Text(line, secrets)); err != nil {
				return err
			}
		}
		if errors.Is(readErr, io.EOF) {
			break
		}
		if readErr != nil {
			return fmt.Errorf("failed to read %s: %s", relPath, readErr)
		}
	}

	size, err := masked.Seek(0, io.SeekCurrent)
	if err != nil {
		return err
	}
	if _, err := masked.Seek(0, io.SeekStart); err != nil {
		return err
	}
	return addArchiveEntry(tw, name, masked, size, modTime)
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
		return fmt.Errorf("failed to write %s to the archive: %s", name, err)
	}
	return nil
}

// connectorImage names the image the worker ran: the source driver, tagged with the version of
// the connector under test. A destination check runs in a source driver tagged with the
// destination's version.
func connectorImage(report *dto.Report) string {
	version := report.SourceVersion
	if report.Operation == dto.ReportOperationDestinationCheck {
		version = report.DestinationVersion
	}
	if report.SourceType == "" || version == "" {
		return ""
	}
	return fmt.Sprintf("olakego/source-%s:%s", report.SourceType, version)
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

// workflowStatus names a Temporal workflow status in a report, such as timed_out.
func workflowStatus(status enumspb.WorkflowExecutionStatus) string {
	switch status {
	case enumspb.WORKFLOW_EXECUTION_STATUS_RUNNING:
		return "running"
	case enumspb.WORKFLOW_EXECUTION_STATUS_COMPLETED:
		return "completed"
	case enumspb.WORKFLOW_EXECUTION_STATUS_FAILED:
		return "failed"
	case enumspb.WORKFLOW_EXECUTION_STATUS_CANCELED:
		return "canceled"
	case enumspb.WORKFLOW_EXECUTION_STATUS_TERMINATED:
		return "terminated"
	case enumspb.WORKFLOW_EXECUTION_STATUS_CONTINUED_AS_NEW:
		return "continued_as_new"
	case enumspb.WORKFLOW_EXECUTION_STATUS_TIMED_OUT:
		return "timed_out"
	}
	return "unknown"
}

// catalogType reads writer.catalog_type from an Iceberg destination config. Parquet has none.
func catalogType(config any) string {
	root, _ := config.(map[string]any)
	writer, _ := root["writer"].(map[string]any)
	catalog, _ := writer["catalog_type"].(string)
	return catalog
}

// maskedSettings parses a job's advanced settings, masking any credential the same way as a
// connector config.
func maskedSettings(raw string) any {
	if raw == "" {
		return nil
	}
	settings, _, err := redact.Config(raw)
	if err != nil {
		return nil
	}
	return settings
}

func newReportID() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "rpt_" + hex.EncodeToString(buf), nil
}
