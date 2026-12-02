package etl

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"runtime"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/redact"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
)

const (
	// A test connection log is short; the last lines hold the failure. These caps keep a report
	// readable in Slack and bound what the relay accepts.
	reportMaxLogEntries     = 200
	reportMaxLogMessageLen  = 4000
	reportMaxErrorLen       = 8000
	reportRelayTimeout      = 10 * time.Second
	reportRelayErrorBodyLen = 512
)

var reportHTTPClient = &http.Client{Timeout: reportRelayTimeout}

// BuildReport returns the report exactly as it would be sent, with every credential masked. It is
// used for the preview the user sees before sending.
func (s Service) BuildReport(ctx context.Context, req *dto.ReportRequest) (*dto.Report, error) {
	config, secrets, err := redact.Config(req.Config.String())
	if err != nil {
		return nil, fmt.Errorf("config is not valid JSON: %s", err)
	}

	logs := req.Logs
	if len(logs) > reportMaxLogEntries {
		logs = logs[len(logs)-reportMaxLogEntries:]
	}
	maskedLogs := make([]dto.ReportLogEntry, len(logs))
	for i, entry := range logs {
		maskedLogs[i] = dto.ReportLogEntry{
			Level:   entry.Level,
			Time:    entry.Time,
			Message: truncate(redact.Text(entry.Message, secrets), reportMaxLogMessageLen),
		}
	}

	return &dto.Report{
		Kind:             req.Kind,
		InstallID:        telemetry.EnsureUserID(ctx),
		OLakeUIVersion:   constants.AppVersion,
		Deployment:       constants.ExecutorEnvironment,
		StorageMode:      storage.Mode(),
		OS:               runtime.GOOS,
		Arch:             runtime.GOARCH,
		ConnectorType:    req.ConnectorType,
		ConnectorVersion: req.ConnectorVersion,
		CatalogType:      catalogType(config),
		Flow:             req.Flow,
		TestDriver:       testDriver(ctx, req.SourceType),
		Attempt:          req.Attempt,
		ErrorMessage:     truncate(redact.Text(req.ErrorMessage, secrets), reportMaxErrorLen),
		Logs:             maskedLogs,
		Config:           config,
		Note:             redact.Text(req.Note, secrets),
		Contact:          req.Contact,
	}, nil
}

// SendReport posts a report built by BuildReport to OLake's relay, which forwards it to the
// maintainers. It assigns and returns the report ID so the user can quote it.
func (s Service) SendReport(ctx context.Context, report *dto.Report) (string, error) {
	id, err := newReportID()
	if err != nil {
		return "", fmt.Errorf("failed to create report id: %s", err)
	}
	report.ID = id
	report.CreatedAt = time.Now().UTC().Format(time.RFC3339)

	body, err := json.Marshal(report)
	if err != nil {
		return "", fmt.Errorf("failed to encode report: %s", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, appconfig.Load().ReportURL, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("failed to create report request: %s", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := reportHTTPClient.Do(httpReq)
	if err != nil {
		return "", fmt.Errorf("failed to reach OLake: %s", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, reportRelayErrorBodyLen))
		return "", fmt.Errorf("OLake rejected the report, status: %s, response: %s", resp.Status, respBody)
	}

	return id, nil
}

// testDriver names the source driver whose image runs a destination test connection, resolved the
// same way TestDestinationConnection does. A failed lookup leaves it empty rather than failing the
// report.
func testDriver(ctx context.Context, sourceType string) string {
	if sourceType != "" {
		return sourceType
	}
	_, driver, err := utils.GetDriverImageTags(ctx, "", true)
	if err != nil {
		return ""
	}
	return driver
}

// catalogType reads writer.catalog_type from an Iceberg destination config. Parquet has none.
func catalogType(config any) string {
	root, _ := config.(map[string]any)
	writer, _ := root["writer"].(map[string]any)
	catalog, _ := writer["catalog_type"].(string)
	return catalog
}

func newReportID() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "rpt_" + hex.EncodeToString(buf), nil
}

func truncate(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit]) + "... (truncated)"
}
