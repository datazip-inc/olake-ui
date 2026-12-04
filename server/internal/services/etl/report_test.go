package etl

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/services/temporal"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	commonpb "go.temporal.io/api/common/v1"
	enumspb "go.temporal.io/api/enums/v1"
	workflowpb "go.temporal.io/api/workflow/v1"
	workflowservice "go.temporal.io/api/workflowservice/v1"
	"go.temporal.io/sdk/converter"
	"google.golang.org/protobuf/types/known/timestamppb"
)

const (
	testProject = "123"
	testSecret  = "wJalrXUtnFEMI"
)

func TestMain(m *testing.M) {
	// appconfig reads ./config/app.yaml relative to the working directory.
	dir, err := os.MkdirTemp("", "olake-report-test")
	if err != nil {
		panic(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "config"), 0o755); err != nil {
		panic(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "config", "app.yaml"), []byte("APP_NAME: olake-server\n"), 0o600); err != nil {
		panic(err)
	}
	if err := os.Chdir(dir); err != nil {
		panic(err)
	}
	os.Setenv("TELEMETRY_DISABLED", "true")

	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}

// relayStub stands in for OLake's report relay: it records report.json and the archive.
type relayStub struct {
	server *httptest.Server

	mu          sync.Mutex
	reportCode  int
	filesFails  int // archive uploads to fail before one succeeds
	report      []byte
	archive     []byte
	archiveHits int
}

func newRelayStub(t *testing.T) *relayStub {
	t.Helper()
	stub := &relayStub{reportCode: http.StatusOK}
	stub.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		stub.mu.Lock()
		defer stub.mu.Unlock()

		switch r.URL.Path {
		case "/report":
			stub.report = body
			w.WriteHeader(stub.reportCode)
			_, _ = w.Write([]byte(`{"upload_token":"token-1"}`))
		case "/report/files":
			stub.archiveHits++
			if r.Header.Get(reportTokenHeader) != "token-1" || r.ContentLength != int64(len(body)) {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			if stub.filesFails > 0 {
				stub.filesFails--
				w.WriteHeader(http.StatusBadGateway)
				return
			}
			stub.archive = body
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(stub.server.Close)
	return stub
}

// sentReport returns report.json as the relay received it.
func (s *relayStub) sentReport(t *testing.T) dto.Report {
	t.Helper()
	s.mu.Lock()
	defer s.mu.Unlock()
	var report dto.Report
	if err := json.Unmarshal(s.report, &report); err != nil {
		t.Fatalf("relay received invalid report.json: %s: %s", err, s.report)
	}
	return report
}

// archiveFiles returns the archive's files by name.
func (s *relayStub) archiveFiles(t *testing.T) map[string]string {
	t.Helper()
	s.mu.Lock()
	defer s.mu.Unlock()
	gz, err := gzip.NewReader(bytes.NewReader(s.archive))
	if err != nil {
		t.Fatalf("relay received an archive that is not gzip: %s", err)
	}
	reader := tar.NewReader(gz)
	files := map[string]string{}
	for {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			return files
		}
		if err != nil {
			t.Fatalf("relay received an invalid tar: %s", err)
		}
		content, _ := io.ReadAll(reader)
		files[header.Name] = string(content)
	}
}

type temporalStub struct {
	info    *workflowpb.WorkflowExecutionInfo
	failure string
	runs    []*workflowpb.WorkflowExecutionInfo
}

func (s *temporalStub) DescribeWorkflow(context.Context, string) (*workflowpb.WorkflowExecutionInfo, error) {
	if s.info == nil {
		return nil, errors.New("workflow not found")
	}
	return s.info, nil
}

func (s *temporalStub) OperationFailureMessage(context.Context, string) string {
	return s.failure
}

func (s *temporalStub) ListWorkflow(context.Context, *workflowservice.ListWorkflowExecutionsRequest) (*workflowservice.ListWorkflowExecutionsResponse, error) {
	return &workflowservice.ListWorkflowExecutionsResponse{Executions: s.runs}, nil
}

func newTestReporter(relay *relayStub, temporalClient reportTemporal, jobs map[int]*models.Job) *reporter {
	return &reporter{
		temporal: temporalClient,
		loadJob: func(id int) (*models.Job, error) {
			if job, ok := jobs[id]; ok {
				return job, nil
			}
			return nil, constants.ErrJobNotFound
		},
		relayURL:      relay.server.URL + "/report",
		client:        relay.server.Client(),
		uploadClient:  relay.server.Client(),
		uploadBackoff: time.Millisecond,
	}
}

// writeRun writes a run directory under the config dir and removes it when the test ends.
func writeRun(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	root := filepath.Join(constants.DefaultConfigDir, dir)
	t.Cleanup(func() { os.RemoveAll(root) })
	for name, content := range files {
		filePath := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filePath, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func newOperationID(t *testing.T, kind temporal.OperationKind) string {
	t.Helper()
	id, err := temporal.NewOperationID(kind, testProject)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func closedRun(status enumspb.WorkflowExecutionStatus) *workflowpb.WorkflowExecutionInfo {
	start := time.Date(2026, 11, 27, 10, 0, 0, 0, time.UTC)
	return &workflowpb.WorkflowExecutionInfo{
		Status:    status,
		StartTime: timestamppb.New(start),
		CloseTime: timestamppb.New(start.Add(5 * time.Minute)),
	}
}

const destinationConfig = `{"type":"ICEBERG","writer":{"catalog_type":"glue","iceberg_s3_path":"s3://acme/warehouse","s3_secret_key":"` + testSecret + `"}}`

func TestSendCheckReport(t *testing.T) {
	relay := newRelayStub(t)
	runID := newOperationID(t, temporal.OperationTestConnection)
	writeRun(t, runID, map[string]string{
		"config.json":                    destinationConfig,
		"output.json":                    `{"connectionStatus":{"status":"FAILED","message":"AccessDenied for key ` + testSecret + `"},"type":"CONNECTION_STATUS"}`,
		"user_id.txt":                    "install-1",
		"telemetry.json":                 `{}`,
		"logs/worker.log":                `{"level":"info","message":"running container"}` + "\n",
		"logs/sync_2026-11-27/olake.log": `{"level":"error","message":"secret_key=` + testSecret + ` rejected"}` + "\n" + `{"level":"info","message":"last line without newline"}`,
	})
	r := newTestReporter(relay, &temporalStub{info: closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_COMPLETED)}, nil)

	id, err := r.send(context.Background(), testProject, &dto.ReportRequest{
		Group:              dto.ReportGroupCheck,
		RunID:              runID,
		Flow:               "create",
		Operation:          dto.ReportOperationDestinationCheck,
		SourceType:         "postgres",
		DestinationType:    "iceberg",
		DestinationVersion: "v0.2.7",
	})
	if err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	report := relay.sentReport(t)
	if report.ID != id || !strings.HasPrefix(id, "rpt_") || report.CreatedAt == "" {
		t.Errorf("report id %q created_at %q, want rpt_ id %q and a creation time", report.ID, report.CreatedAt, id)
	}
	if report.Status != "connection_failed" || report.Operation != dto.ReportOperationDestinationCheck {
		t.Errorf("status %q operation %q, want connection_failed destination_check", report.Status, report.Operation)
	}
	if report.ErrorMessage != "AccessDenied for key ***" {
		t.Errorf("error message = %q, want the masked check output", report.ErrorMessage)
	}
	if report.CatalogType != "glue" {
		t.Errorf("catalog type = %q, want glue", report.CatalogType)
	}
	// TestMain disables telemetry, which must leave the telemetry user ID out.
	if report.TelemetryUserID != "" {
		t.Errorf("telemetry user ID = %q, want none with telemetry disabled", report.TelemetryUserID)
	}
	if report.ConnectorImage != "olakego/source-postgres:v0.2.7" {
		t.Errorf("connector image = %q", report.ConnectorImage)
	}

	files := relay.archiveFiles(t)
	for _, name := range []string{"destination_config.json", "output.json", "logs/worker.log", "logs/sync_2026-11-27/olake.log"} {
		if _, ok := files[name]; !ok {
			t.Errorf("archive is missing %s, has %v", name, keys(files))
		}
	}
	for _, name := range []string{"config.json", "user_id.txt", "telemetry.json"} {
		if _, ok := files[name]; ok {
			t.Errorf("archive must not contain %s", name)
		}
	}
	if !strings.Contains(files["destination_config.json"], "s3://acme/warehouse") {
		t.Errorf("masked config lost the warehouse path: %s", files["destination_config.json"])
	}
	if !strings.HasSuffix(files["logs/sync_2026-11-27/olake.log"], "last line without newline\"}") {
		t.Errorf("log lost its last line: %q", files["logs/sync_2026-11-27/olake.log"])
	}

	encoded, _ := json.Marshal(report)
	everything := string(encoded) + strings.Join(values(files), "")
	if strings.Contains(everything, testSecret) {
		t.Errorf("report or archive still contains the secret")
	}
}

func TestSendDiscoverReport(t *testing.T) {
	relay := newRelayStub(t)
	runID := newOperationID(t, temporal.OperationStreamDifference)
	writeRun(t, runID, map[string]string{
		"destination.json":               destinationConfig,
		"old_selected_streams.json":      `{}`,
		"difference_streams.json":        `{}`,
		"logs/sync_2026-11-27/olake.log": `{"level":"error","message":"boom"}` + "\n",
	})
	stub := &temporalStub{
		info:    closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_FAILED),
		failure: "exit code 1: secret " + testSecret,
	}
	r := newTestReporter(relay, stub, nil)

	if _, err := r.send(context.Background(), testProject, &dto.ReportRequest{
		Group:              dto.ReportGroupDiscover,
		RunID:              runID,
		Flow:               "job_edit",
		SourceType:         "postgres",
		SourceVersion:      "v0.2.7",
		JobID:              42,
		MaxDiscoverThreads: 50,
	}); err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	report := relay.sentReport(t)
	if report.Operation != dto.ReportOperationStreamDifference || report.Status != "workflow_failed" {
		t.Errorf("operation %q status %q, want stream_difference workflow_failed", report.Operation, report.Status)
	}
	if report.ErrorMessage != "exit code 1: secret ***" {
		t.Errorf("error message = %q, want the masked workflow failure", report.ErrorMessage)
	}
	if report.Discover == nil || report.Discover.MaxDiscoverThreads != 50 || report.Discover.StreamCount != nil {
		t.Errorf("discover details = %+v, want 50 threads and no stream count", report.Discover)
	}

	files := relay.archiveFiles(t)
	for _, name := range []string{"destination_config.json", "old_selected_streams.json", "difference_streams.json"} {
		if _, ok := files[name]; !ok {
			t.Errorf("archive is missing %s, has %v", name, keys(files))
		}
	}
}

func TestSendSyncReport(t *testing.T) {
	relay := newRelayStub(t)
	runID := "sync-" + testProject + "-7-2026-11-27T10:00:00Z"
	writeRun(t, utils.WorkflowHash(runID), map[string]string{
		"source.json":                    `{"host":"db.acme.internal","password":"` + testSecret + `"}`,
		"destination.json":               destinationConfig,
		"state.json":                     `{"streams":[]}`,
		"stats.json":                     `{"Synced Records":10}`,
		"selected_streams.json":          `{}`,
		"logs/worker.log":                `{"level":"error","message":"sync failed"}` + "\n",
		"logs/sync_2026-11-27/olake.log": `{"level":"error","message":"auth failed for ` + testSecret + `"}` + "\n",
	})

	clearRun := closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_COMPLETED)
	payload, _ := converter.GetDefaultDataConverter().ToPayload(string(temporal.ClearDestination))
	clearRun.SearchAttributes = &commonpb.SearchAttributes{IndexedFields: map[string]*commonpb.Payload{"OperationType": payload}}
	clearRun.StartTime = timestamppb.New(time.Date(2026, 11, 26, 0, 0, 0, 0, time.UTC))

	stub := &temporalStub{
		info:    closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_FAILED),
		failure: "sync failed: authentication",
		runs:    []*workflowpb.WorkflowExecutionInfo{clearRun, closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_FAILED)},
	}
	settings := `{"max_discover_threads":10}`
	jobs := map[int]*models.Job{7: {
		ID:               7,
		Name:             "orders",
		ProjectID:        testProject,
		Frequency:        "0 * * * *",
		AdvancedSettings: &settings,
		Source:           &models.Source{Type: "postgres", Version: "v0.2.7"},
		Destination:      &models.Destination{DestType: "iceberg", Version: "v0.2.7"},
	}}
	r := newTestReporter(relay, stub, jobs)

	if _, err := r.send(context.Background(), testProject, &dto.ReportRequest{
		Group: dto.ReportGroupSync,
		RunID: runID,
		Flow:  "job_history",
		JobID: 7,
	}); err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	report := relay.sentReport(t)
	if report.Operation != dto.ReportOperationSync || report.Status != "failed" || report.ErrorMessage != "sync failed: authentication" {
		t.Errorf("operation %q status %q error %q", report.Operation, report.Status, report.ErrorMessage)
	}
	if report.SourceType != "postgres" || report.DestinationType != "iceberg" || report.JobName != "orders" {
		t.Errorf("job details not read from the job: %+v", report)
	}
	if report.Sync == nil || report.Sync.Runtime != "5m0s" || report.Sync.Frequency != "0 * * * *" {
		t.Fatalf("sync details = %+v", report.Sync)
	}
	if len(report.Sync.RecentRuns) != 2 || report.Sync.RecentRuns[1].Operation != dto.ReportOperationClearDestination {
		t.Errorf("recent runs = %+v, want 2, the older a clear_destination", report.Sync.RecentRuns)
	}

	files := relay.archiveFiles(t)
	for _, name := range []string{"source_config.json", "destination_config.json", "state.json", "stats.json", "selected_streams.json", "logs/worker.log", "logs/sync_2026-11-27/olake.log"} {
		if _, ok := files[name]; !ok {
			t.Errorf("archive is missing %s, has %v", name, keys(files))
		}
	}
	if strings.Contains(strings.Join(values(files), ""), testSecret) {
		t.Errorf("archive still contains the secret")
	}
}

func TestSyncReportFallsBackToJobConfigs(t *testing.T) {
	relay := newRelayStub(t)
	runID := "sync-" + testProject + "-7-2026-11-28T10:00:00Z"
	// The run failed before the worker wrote its configs.
	writeRun(t, utils.WorkflowHash(runID), map[string]string{
		"logs/worker.log": `{"level":"error","message":"auth failed with password ` + testSecret + `"}` + "\n",
	})
	jobs := map[int]*models.Job{7: {
		ID:          7,
		ProjectID:   testProject,
		Source:      &models.Source{Type: "mongodb", Version: "v1.2.3", Config: `{"hosts":["db:27017"],"password":"` + testSecret + `"}`},
		Destination: &models.Destination{DestType: "iceberg", Version: "v1.2.3", Config: destinationConfig},
	}}
	r := newTestReporter(relay, &temporalStub{info: closedRun(enumspb.WORKFLOW_EXECUTION_STATUS_FAILED)}, jobs)

	if _, err := r.send(context.Background(), testProject, &dto.ReportRequest{
		Group: dto.ReportGroupSync,
		RunID: runID,
		Flow:  "job_history",
		JobID: 7,
	}); err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	files := relay.archiveFiles(t)
	if !strings.Contains(files["source_config.json"], "db:27017") || files["destination_config.json"] == "" {
		t.Errorf("archive lacks the job's configs: %v", keys(files))
	}
	if got := files["logs/worker.log"]; strings.Contains(got, testSecret) || !strings.Contains(got, "***") {
		t.Errorf("worker.log was not masked with the job's credentials: %q", got)
	}
	if relay.sentReport(t).CatalogType != "glue" {
		t.Errorf("catalog type not read from the job's destination")
	}
}

func TestSendReportRejectsRunsItCannotRead(t *testing.T) {
	relay := newRelayStub(t)
	checkID := newOperationID(t, temporal.OperationTestConnection)
	writeRun(t, checkID, map[string]string{"config.json": `{}`})
	otherProject, err := temporal.NewOperationID(temporal.OperationTestConnection, "456")
	if err != nil {
		t.Fatal(err)
	}
	jobs := map[int]*models.Job{
		7: {ID: 7, ProjectID: testProject},
		8: {ID: 8, ProjectID: "456"},
	}
	r := newTestReporter(relay, &temporalStub{}, jobs)

	tests := []struct {
		name string
		req  dto.ReportRequest
		want error
	}{
		{"check without operation", dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: checkID}, constants.ErrInvalidReport},
		{"check of another project", dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: otherProject, Operation: dto.ReportOperationSourceCheck}, constants.ErrReportRunNotFound},
		{"discover named by a check id", dto.ReportRequest{Group: dto.ReportGroupDiscover, RunID: checkID}, constants.ErrInvalidReport},
		{"path in the run id", dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: "../../etc", Operation: dto.ReportOperationSourceCheck}, constants.ErrInvalidReport},
		{"check whose files are gone", dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: newOperationID(t, temporal.OperationTestConnection), Operation: dto.ReportOperationSourceCheck}, constants.ErrReportRunNotFound},
		{"sync without job", dto.ReportRequest{Group: dto.ReportGroupSync, RunID: "sync-123-7-x"}, constants.ErrInvalidReport},
		{"sync run of another job", dto.ReportRequest{Group: dto.ReportGroupSync, RunID: "sync-123-9-x", JobID: 7}, constants.ErrInvalidReport},
		{"sync of another project's job", dto.ReportRequest{Group: dto.ReportGroupSync, RunID: "sync-123-8-x", JobID: 8}, constants.ErrReportRunNotFound},
		{"sync of a missing job", dto.ReportRequest{Group: dto.ReportGroupSync, RunID: "sync-123-5-x", JobID: 5}, constants.ErrReportRunNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := r.send(context.Background(), testProject, &tt.req)
			if !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
		})
	}
	if relay.report != nil {
		t.Errorf("relay received a report for an invalid request")
	}
}

func TestSendReportUsesPageErrorWithoutTemporal(t *testing.T) {
	relay := newRelayStub(t)
	runID := newOperationID(t, temporal.OperationTestConnection)
	writeRun(t, runID, map[string]string{"config.json": `{"password":"` + testSecret + `"}`})
	r := newTestReporter(relay, &temporalStub{}, nil)

	if _, err := r.send(context.Background(), testProject, &dto.ReportRequest{
		Group:        dto.ReportGroupCheck,
		RunID:        runID,
		Operation:    dto.ReportOperationSourceCheck,
		SourceType:   "postgres",
		ErrorMessage: "connection refused, password " + testSecret,
	}); err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	report := relay.sentReport(t)
	if report.Status != "unknown" || report.ErrorMessage != "connection refused, password ***" {
		t.Errorf("status %q error %q, want unknown and the masked page error", report.Status, report.ErrorMessage)
	}
}

func TestSendReportRelayRejects(t *testing.T) {
	relay := newRelayStub(t)
	relay.reportCode = http.StatusTooManyRequests
	runID := newOperationID(t, temporal.OperationTestConnection)
	writeRun(t, runID, map[string]string{"config.json": `{}`})
	r := newTestReporter(relay, &temporalStub{}, nil)

	_, err := r.send(context.Background(), testProject, &dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: runID, Operation: dto.ReportOperationSourceCheck})
	if err == nil {
		t.Fatal("expected an error when the relay rejects the report")
	}
	r.pending.Wait()
	if relay.archiveHits != 0 {
		t.Errorf("archive was uploaded for a rejected report")
	}
}

func TestArchiveUploadRetries(t *testing.T) {
	relay := newRelayStub(t)
	relay.filesFails = reportUploadAttempts - 1
	runID := newOperationID(t, temporal.OperationTestConnection)
	writeRun(t, runID, map[string]string{"config.json": `{}`, "logs/worker.log": "line\n"})
	r := newTestReporter(relay, &temporalStub{}, nil)

	if _, err := r.send(context.Background(), testProject, &dto.ReportRequest{Group: dto.ReportGroupCheck, RunID: runID, Operation: dto.ReportOperationSourceCheck}); err != nil {
		t.Fatalf("send returned error: %s", err)
	}
	r.pending.Wait()

	if relay.archiveHits != reportUploadAttempts {
		t.Errorf("archive uploads = %d, want %d", relay.archiveHits, reportUploadAttempts)
	}
	if _, ok := relay.archiveFiles(t)["logs/worker.log"]; !ok {
		t.Errorf("archive did not arrive after retries")
	}
}

func TestWorkflowStatus(t *testing.T) {
	if got := workflowStatus(enumspb.WORKFLOW_EXECUTION_STATUS_TIMED_OUT); got != "timed_out" {
		t.Errorf("workflowStatus(TIMED_OUT) = %q, want timed_out", got)
	}
}

func keys(files map[string]string) []string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	return names
}

func values(files map[string]string) []string {
	contents := make([]string, 0, len(files))
	for _, content := range files {
		contents = append(contents, content)
	}
	return contents
}
