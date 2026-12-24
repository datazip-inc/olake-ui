package optimization

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestCreateAlterQuery(t *testing.T) {
	tests := []struct {
		name       string
		database   string
		table      string
		properties map[string]string
		want       string
	}{
		{
			name:       "plain names",
			database:   "sales",
			table:      "orders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "name with a dash and a reserved word",
			database:   "raw-data",
			table:      "order",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `raw-data`.`order` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "nested namespace",
			database:   "a.b",
			table:      "orders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `a`.`b`.`orders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "backtick in a name",
			database:   "sales",
			table:      "or`ders",
			properties: map[string]string{"self-optimizing.enabled": "true"},
			want:       "ALTER TABLE `sales`.`or``ders` SET TBLPROPERTIES ('self-optimizing.enabled'='true');",
		},
		{
			name:       "single quote and backslash in a value",
			database:   "sales",
			table:      "orders",
			properties: map[string]string{"snapshot.keep.duration": `7'd\`},
			want:       "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES ('snapshot.keep.duration'='7\\'d\\\\');",
		},
		{
			name:     "keys in sorted order",
			database: "sales",
			table:    "orders",
			properties: map[string]string{
				"snapshot-expire.enabled":            "true",
				"self-optimizing.minor.trigger.cron": "0 * * * *",
				"self-optimizing.enabled":            "true",
				"self-optimizing.target-size":        "134217728",
				"snapshot.keep.min-count":            "5",
				"self-optimizing.major.trigger.cron": "",
				"self-optimizing.full.trigger.cron":  "0 0 * * 0",
				"snapshot-expire.trigger.cron":       "0 2 * * *",
				"snapshot.keep.duration":             "7d",
			},
			want: "ALTER TABLE `sales`.`orders` SET TBLPROPERTIES (" +
				"'self-optimizing.enabled'='true', " +
				"'self-optimizing.full.trigger.cron'='0 0 * * 0', " +
				"'self-optimizing.major.trigger.cron'='', " +
				"'self-optimizing.minor.trigger.cron'='0 * * * *', " +
				"'self-optimizing.target-size'='134217728', " +
				"'snapshot-expire.enabled'='true', " +
				"'snapshot-expire.trigger.cron'='0 2 * * *', " +
				"'snapshot.keep.duration'='7d', " +
				"'snapshot.keep.min-count'='5');",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, createAlterQuery(tt.database, tt.table, tt.properties))
		})
	}
}

// a Service that calls a test server in place of Fusion
func newTestService(t *testing.T, handler http.HandlerFunc) *Service {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	// already logged in, so a call goes straight to the handler
	return &Service{baseURL: server.URL, client: server.Client(), apiKey: "test", apiSecret: "test"}
}

func TestRefreshTables(t *testing.T) {
	tables := make([]string, 10)
	for i := range tables {
		tables[i] = fmt.Sprintf("table_%d", i)
	}

	t.Run("refreshes every table", func(t *testing.T) {
		var calls atomic.Int64
		s := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			assert.Equal(t, http.MethodPost, r.Method)
			assert.Regexp(t, `^/api/ams/v1/tables/catalogs/lake/dbs/sales/tables/table_\d/refresh$`, r.URL.EscapedPath())
			_, _ = w.Write([]byte(`{"code":200,"message":"success"}`))
		})

		s.refreshTables(context.Background(), tableRefreshPhaseTimeout, "lake", "sales", tables)

		assert.EqualValues(t, len(tables), calls.Load())
	})

	t.Run("stops at the limit and skips the tables not reached", func(t *testing.T) {
		var calls atomic.Int64
		// a stuck Fusion: a call ends only when the caller gives up
		s := newTestService(t, func(_ http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			<-r.Context().Done()
		})

		start := time.Now()
		s.refreshTables(context.Background(), time.Second, "lake", "sales", tables)

		// without the limit: 3 rounds of tableRefreshTimeout, and a call for every table
		assert.Less(t, time.Since(start), tableRefreshTimeout)
		assert.EqualValues(t, tableRefreshWorkers, calls.Load())
	})
}
