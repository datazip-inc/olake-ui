package etl

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/prometheus/client_golang/prometheus"
)

func TestRenamedJobLeavesNoOldStatsSeries(t *testing.T) {
	m := newMetricsCollector(nil, nil, "")
	for _, jobName := range []string{"orders", "orders-v2"} {
		m.commit([]metricsRow{{
			labels: prometheus.Labels{
				"job_id": "1", "job_name": jobName, "source_name": "pg", "destination_name": "lake",
			},
			workflowID: "sync-123-1",
			stats:      &syncStats{Records: 10, Bytes: 20, CPURatio: 0.5, Memory: 30},
		}})
	}

	rec := httptest.NewRecorder()
	m.handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/metrics", http.NoBody))
	body := rec.Body.String()

	if strings.Contains(body, `job_name="orders"`) {
		t.Errorf("series with the old job name are still exposed:\n%s", body)
	}
	if got := strings.Count(body, `job_name="orders-v2"`); got != 7 {
		t.Errorf("series with the new job name = %d, want 7:\n%s", got, body)
	}
}
