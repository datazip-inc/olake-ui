package etl

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
)

// relayStub stands in for OLake's report relay. appconfig is loaded once per test binary, so
// TestMain points OLAKE_REPORT_URL at it before any test runs.
var relayStub = struct {
	sync.Mutex
	status int
	bodies [][]byte
}{status: http.StatusOK}

func TestMain(m *testing.M) {
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		relayStub.Lock()
		defer relayStub.Unlock()
		relayStub.bodies = append(relayStub.bodies, body)
		w.WriteHeader(relayStub.status)
	}))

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
	os.Setenv("OLAKE_REPORT_URL", relay.URL)
	os.Setenv("TELEMETRY_DISABLED", "true")

	code := m.Run()
	relay.Close()
	os.RemoveAll(dir)
	os.Exit(code)
}

func reportRequest() *dto.ReportRequest {
	return &dto.ReportRequest{
		Kind:             dto.ReportKindDestinationTestConnection,
		ConnectorType:    "iceberg",
		ConnectorVersion: "v0.2.7",
		Config:           dto.JSONConfig(`{"type":"ICEBERG","writer":{"catalog_type":"glue","iceberg_s3_path":"s3://acme/warehouse","s3_secret_key":"wJalrXUtnFEMI","s3_access_key":"AKIAABCDEFGHIJKLMNOP"}}`),
		ErrorMessage:     "failed to create glue catalog with key wJalrXUtnFEMI: AccessDenied",
		Logs: []dto.ReportLogEntry{
			{Level: "info", Message: "using access key AKIAABCDEFGHIJKLMNOP"},
			{Level: "error", Message: "AccessDenied: s3://acme/warehouse"},
		},
		// Set, so the tests never look up the default driver in a container registry.
		SourceType: "postgres",
		Flow:       "job_create",
		Attempt:    2,
		Note:       "Using an instance role",
		Contact:    "jane@example.com",
	}
}

func TestBuildReportMasksCredentials(t *testing.T) {
	report, err := Service{}.BuildReport(context.Background(), reportRequest())
	if err != nil {
		t.Fatalf("BuildReport returned error: %s", err)
	}

	encoded, _ := json.Marshal(report)
	got := string(encoded)
	for _, secret := range []string{"wJalrXUtnFEMI", "AKIAABCDEFGHIJKLMNOP"} {
		if strings.Contains(got, secret) {
			t.Errorf("report still contains %q: %s", secret, got)
		}
	}
	if !strings.Contains(got, "s3://acme/warehouse") {
		t.Errorf("report lost the warehouse path: %s", got)
	}
	if report.TestDriver != "postgres" {
		t.Errorf("TestDriver = %q, want postgres", report.TestDriver)
	}
	if report.CatalogType != "glue" {
		t.Errorf("CatalogType = %q, want glue", report.CatalogType)
	}
	if report.ID != "" || report.CreatedAt != "" {
		t.Errorf("preview must not carry an ID or creation time, got %q %q", report.ID, report.CreatedAt)
	}
}

func TestBuildReportKeepsLastLogEntries(t *testing.T) {
	req := reportRequest()
	req.Logs = make([]dto.ReportLogEntry, reportMaxLogEntries+5)
	for i := range req.Logs {
		req.Logs[i] = dto.ReportLogEntry{Level: "info", Message: "line"}
	}
	req.Logs[len(req.Logs)-1].Message = "the failure"

	report, err := Service{}.BuildReport(context.Background(), req)
	if err != nil {
		t.Fatalf("BuildReport returned error: %s", err)
	}
	if len(report.Logs) != reportMaxLogEntries {
		t.Fatalf("got %d log entries, want %d", len(report.Logs), reportMaxLogEntries)
	}
	if report.Logs[len(report.Logs)-1].Message != "the failure" {
		t.Errorf("last log entry = %q, want the failure", report.Logs[len(report.Logs)-1].Message)
	}
}

func TestBuildReportRejectsInvalidConfig(t *testing.T) {
	req := reportRequest()
	req.Config = "{not json"
	if _, err := (Service{}).BuildReport(context.Background(), req); err == nil {
		t.Fatal("expected an error for an invalid config")
	}
}

func TestSendReport(t *testing.T) {
	report, err := Service{}.BuildReport(context.Background(), reportRequest())
	if err != nil {
		t.Fatalf("BuildReport returned error: %s", err)
	}

	relayStub.Lock()
	relayStub.status = http.StatusOK
	relayStub.bodies = nil
	relayStub.Unlock()

	id, err := Service{}.SendReport(context.Background(), report)
	if err != nil {
		t.Fatalf("SendReport returned error: %s", err)
	}
	if !strings.HasPrefix(id, "rpt_") {
		t.Errorf("report id = %q, want rpt_ prefix", id)
	}

	relayStub.Lock()
	bodies := relayStub.bodies
	relayStub.Unlock()
	if len(bodies) != 1 {
		t.Fatalf("relay received %d reports, want 1", len(bodies))
	}
	var sent dto.Report
	if err := json.Unmarshal(bodies[0], &sent); err != nil {
		t.Fatalf("relay received invalid JSON: %s", err)
	}
	if sent.ID != id || sent.CreatedAt == "" {
		t.Errorf("sent report id %q created_at %q, want id %q and a creation time", sent.ID, sent.CreatedAt, id)
	}
	if strings.Contains(string(bodies[0]), "wJalrXUtnFEMI") {
		t.Errorf("relay received an unmasked secret: %s", bodies[0])
	}
}

func TestSendReportRelayRejects(t *testing.T) {
	report, err := Service{}.BuildReport(context.Background(), reportRequest())
	if err != nil {
		t.Fatalf("BuildReport returned error: %s", err)
	}

	relayStub.Lock()
	relayStub.status = http.StatusTooManyRequests
	relayStub.Unlock()
	t.Cleanup(func() {
		relayStub.Lock()
		relayStub.status = http.StatusOK
		relayStub.Unlock()
	})

	if _, err := (Service{}).SendReport(context.Background(), report); err == nil {
		t.Fatal("expected an error when the relay rejects the report")
	}
}
