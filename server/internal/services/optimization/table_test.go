package optimization

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

// fakeFusion serves one process per status filter, keyed by the status query param
// ("" is the unfiltered latest run), and counts requests.
func fakeFusion(t *testing.T, byStatus map[string]string, calls *int) *Service {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*calls++
		list := byStatus[r.URL.Query().Get("status")]
		if list == "" {
			list = "[]"
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"code":200,"message":"ok","result":{"list":%s}}`, list)
	}))
	t.Cleanup(srv.Close)
	return &Service{baseURL: srv.URL, apiKey: "key", apiSecret: "secret", client: srv.Client()}
}

func process(status string, finishTime int64, id string) string {
	return fmt.Sprintf(`[{"status":%q,"finishTime":%d,"processId":%q}]`, status, finishTime, id)
}

func TestFetchLatestProcessInfoSkippedDoesNotHideRealRun(t *testing.T) {
	calls := 0
	s := fakeFusion(t, map[string]string{
		"":        process("SKIPPED", 300, "skip-1"),
		"SUCCESS": process("SUCCESS", 100, "ok-1"),
		"FAILED":  process("FAILED", 200, "fail-1"),
	}, &calls)

	info, err := s.fetchLatestProcessInfo(context.Background(), "cat", "db", "tbl", "FULL")
	if err != nil {
		t.Fatal(err)
	}
	if info.Status != "FAILED" || info.RunID != "fail-1" {
		t.Fatalf("expected latest real run FAILED/fail-1, got %s/%s", info.Status, info.RunID)
	}
	if info.LatestSkipped == nil || info.LatestSkipped.RunID != "skip-1" {
		t.Fatalf("expected latest skipped attached, got %+v", info.LatestSkipped)
	}
	if calls != 3 {
		t.Fatalf("expected 3 requests, got %d", calls)
	}
}

func TestFetchLatestProcessInfoAllSkippedStaysSkipped(t *testing.T) {
	calls := 0
	s := fakeFusion(t, map[string]string{
		"": process("SKIPPED", 300, "skip-1"),
	}, &calls)

	info, err := s.fetchLatestProcessInfo(context.Background(), "cat", "db", "tbl", "FULL")
	if err != nil {
		t.Fatal(err)
	}
	if info.Status != "SKIPPED" || info.LatestSkipped != nil {
		t.Fatalf("expected plain SKIPPED, got %+v", info)
	}
}

func TestFetchLatestProcessInfoRealLatestMakesOneRequest(t *testing.T) {
	for _, status := range []string{"SUCCESS", "FAILED", "RUNNING"} {
		calls := 0
		s := fakeFusion(t, map[string]string{
			"": process(status, 100, "run-1"),
		}, &calls)

		info, err := s.fetchLatestProcessInfo(context.Background(), "cat", "db", "tbl", "FULL")
		if err != nil {
			t.Fatal(err)
		}
		if info.Status != status {
			t.Fatalf("expected %s, got %s", status, info.Status)
		}
		if calls != 1 {
			t.Fatalf("%s: expected 1 request, got %d", status, calls)
		}
	}
}

func TestFetchLatestProcessInfoExpirySkippedMakesOneRequest(t *testing.T) {
	calls := 0
	s := fakeFusion(t, map[string]string{
		"": process("SKIPPED", 300, "skip-1"),
	}, &calls)

	info, err := s.fetchLatestProcessInfo(context.Background(), "cat", "db", "tbl", "EXPIRY")
	if err != nil {
		t.Fatal(err)
	}
	if info.Status != "SKIPPED" || calls != 1 {
		t.Fatalf("expected SKIPPED with 1 request, got %s with %d", info.Status, calls)
	}
}
