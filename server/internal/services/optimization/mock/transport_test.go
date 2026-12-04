package mock

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	ordersPath   = "/tables/catalogs/olake_iceberg/dbs/shop/tables/orders"
	contactsPath = "/tables/catalogs/olake_iceberg/dbs/crm/tables/contacts"
	// the table health refresh never finishes on, and the one the health job has not checked yet
	slowPath      = "/tables/catalogs/analytics_prod/dbs/product/tables/page_views"
	uncheckedPath = "/tables/catalogs/customer_dev/dbs/support/tables/chat_transcripts"
)

// a Friday morning; every test builds its data from this instant
var testStart = time.Date(2026, 12, 4, 10, 17, 30, 0, time.UTC)

// fake is a mock Fusion with a clock the test controls.
type fake struct {
	t   *testing.T
	rt  http.RoundTripper
	now time.Time
}

func newFake(t *testing.T) *fake {
	t.Helper()
	f := &fake{t: t, now: testStart}
	f.rt = newTransport(func() time.Time { return f.now })
	return f
}

// response is Fusion's envelope as the BFF reads it.
type response struct {
	Message string          `json:"message"`
	Code    int             `json:"code"`
	Result  json.RawMessage `json:"result"`
}

// call sends one request the way the optimization client does: auth query params and a JSON body.
func (f *fake) call(method, path string, body any) response {
	f.t.Helper()
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		require.NoError(f.t, err)
		reader = bytes.NewReader(data)
	}
	separator := "?"
	if strings.Contains(path, "?") {
		separator = "&"
	}
	req, err := http.NewRequest(method, "http://fusion.mock/api/ams/v1"+path+separator+"apiKey=k&signature=s", reader)
	require.NoError(f.t, err)

	resp, err := f.rt.RoundTrip(req)
	require.NoError(f.t, err)
	defer resp.Body.Close()
	require.Equal(f.t, http.StatusOK, resp.StatusCode, "fusion answers every request with HTTP 200")

	var decoded response
	require.NoError(f.t, json.NewDecoder(resp.Body).Decode(&decoded), "%s %s", method, path)
	return decoded
}

// get calls a route that must succeed and decodes its result.
func get[T any](f *fake, path string) T {
	f.t.Helper()
	return send[T](f, http.MethodGet, path, nil)
}

func send[T any](f *fake, method, path string, body any) T {
	f.t.Helper()
	resp := f.call(method, path, body)
	require.Equal(f.t, codeOK, resp.Code, "%s %s: %s", method, path, resp.Message)
	var result T
	require.NoError(f.t, json.Unmarshal(resp.Result, &result), "%s %s", method, path)
	return result
}

// keysOf lists the keys of a JSON object, sorted, to pin a response's shape.
func keysOf(t *testing.T, raw json.RawMessage) []string {
	t.Helper()
	var object map[string]json.RawMessage
	require.NoError(t, json.Unmarshal(raw, &object), "not a JSON object: %s", raw)
	keys := make([]string, 0, len(object))
	for key := range object {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func sorted(keys ...string) []string {
	sort.Strings(keys)
	return keys
}

type rawPage struct {
	List  []json.RawMessage `json:"list"`
	Total int               `json:"total"`
}

var (
	runKeys = []string{"after", "before", "catalogName", "dbName", "duration", "failReason", "finishTime", "inputFiles", "optimizingType", "outputFiles",
		"processId", "runningTasks", "startTime", "status", "successTasks", "summary", "tableId", "tableName", "totalTasks"}
	totalsKeys = []string{"dataFiles", "dataSize", "equalityDeleteFiles", "positionDeleteFiles", "records", "score", "smallFiles", "snapshotId"}
	checkKeys  = []string{"check", "criticalLimit", "pointsLost", "reason", "status", "value", "warningLimit"}
	healthKeys = []string{"checkedAt", "checks", "score", "snapshotId", "status", "table"}
)

// every route answers code 200 with the fields the contract and today's consumers read
func TestRoutes(t *testing.T) {
	f := newFake(t)
	firstRun := get[page[processInfo]](f, ordersPath+"/optimizing-processes?status=SUCCESS&type=MINOR&pageSize=1").List[0]

	object := func(want ...string) func(*testing.T, json.RawMessage) {
		return func(t *testing.T, raw json.RawMessage) { assert.Equal(t, sorted(want...), keysOf(t, raw)) }
	}
	// a paged result whose rows carry exactly these keys
	paged := func(want ...string) func(*testing.T, json.RawMessage) {
		return func(t *testing.T, raw json.RawMessage) {
			var result rawPage
			require.NoError(t, json.Unmarshal(raw, &result))
			require.NotEmpty(t, result.List)
			assert.GreaterOrEqual(t, result.Total, len(result.List))
			assert.Equal(t, sorted(want...), keysOf(t, result.List[0]))
		}
	}
	// a plain array whose items carry exactly these keys
	array := func(want ...string) func(*testing.T, json.RawMessage) {
		return func(t *testing.T, raw json.RawMessage) {
			var list []json.RawMessage
			require.NoError(t, json.Unmarshal(raw, &list))
			require.NotEmpty(t, list)
			assert.Equal(t, sorted(want...), keysOf(t, list[0]))
		}
	}
	null := func(t *testing.T, raw json.RawMessage) { assert.JSONEq(t, "null", string(raw)) }

	routes := []struct {
		name, method, path string
		body               any
		check              func(*testing.T, json.RawMessage)
	}{
		{"overview summary", http.MethodGet, "/overview/summary", nil, object("catalogCnt", "tableCnt", "tableTotalSize", "totalCpu", "totalMemory", "health")},
		{"tables", http.MethodGet, "/tables", nil,
			paged("catalog", "db", "table", "healthScore", "healthStatus", "dataSize", "olakeCreated", "optimizingEnabled", "cleanupEnabled", "lastRuns")},
		{"tables with problems", http.MethodGet, "/tables?include=problems", nil,
			paged("catalog", "db", "table", "healthScore", "healthStatus", "dataSize", "olakeCreated", "optimizingEnabled", "cleanupEnabled", "lastRuns", "problems")},
		{"details", http.MethodGet, ordersPath + "/details", nil,
			object("tableType", "tableIdentifier", "schema", "pkList", "partitionColumnList", "properties", "baseMetrics", "tableSummary", "baseLocation", "createTime", "comment", "health")},
		{"health history", http.MethodGet, ordersPath + "/health-history?days=1", nil, object("rules", "failedRuns", "points")},
		{"runs", http.MethodGet, ordersPath + "/optimizing-processes?type=MINOR,MAJOR,FULL&days=30&page=1&pageSize=3", nil, paged(runKeys...)},
		{"one run", http.MethodGet, ordersPath + "/optimizing-processes?processId=" + firstRun.ProcessID, nil, paged(runKeys...)},
		{"cancel run", http.MethodPost, ordersPath + "/optimizing-processes/" + firstRun.ProcessID + "/cancel", nil, null},
		{"health refresh", http.MethodPost, ordersPath + "/health/refresh", nil, object("refreshing", "health")},
		{"files", http.MethodGet, ordersPath + "/partitions/all/files?page=1&pageSize=5", nil,
			paged("commitId", "fileType", "commitTime", "size", "partition", "specId", "path", "file", "fileSize", "operation", "records")},
		{"snapshots", http.MethodGet, ordersPath + "/snapshots?page=1&pageSize=2", nil,
			paged("snapshotId", "fileCount", "fileSize", "records", "commitTime", "operation", "producer", "summary", "recordsSummaryForChart", "filesSummaryForChart", "originalFileSize")},
		{"catalogs", http.MethodGet, "/catalogs", nil, array("catalogName", "catalogType", "storageConfigs", "authConfigs", "catalogProperties")},
		{"catalog", http.MethodGet, "/catalogs/olake_iceberg", nil,
			object("name", "type", "optimizerGroup", "tableFormatList", "storageConfig", "authConfig", "properties", "tableProperties")},
		{"create catalog", http.MethodPost, "/catalogs", map[string]any{"name": "scratch", "type": "rest"}, null},
		{"update catalog", http.MethodPut, "/catalogs/scratch", map[string]any{"name": "scratch", "type": "glue"}, null},
		{"delete catalog", http.MethodDelete, "/catalogs/scratch", nil, null},
		{"databases", http.MethodGet, "/catalogs/olake_iceberg/databases", nil,
			func(t *testing.T, raw json.RawMessage) { assert.JSONEq(t, `["shop","crm","events"]`, string(raw)) }},
		{"database tables", http.MethodGet, "/catalogs/olake_iceberg/databases/shop/tables?keywords=", nil, array("name", "type")},
		{"terminal execute", http.MethodPost, "/terminal/catalogs/olake_iceberg/execute",
			map[string]string{"sql": "ALTER TABLE shop.orders SET TBLPROPERTIES ('self-optimizing.enabled'='true');"}, object("sessionId")},
		{"terminal logs", http.MethodGet, "/terminal/mock-session-1/logs", nil, object("logStatus", "logs")},
		{"telemetry install id", http.MethodPut, "/telemetry/install-id", map[string]string{"install_id": "abc"}, null},
		{"process logs", http.MethodGet, "/logs/process/" + firstRun.ProcessID, nil, object("processId", "exists", "driverLog", "taskLogs")},
	}
	for _, route := range routes {
		t.Run(route.name, func(t *testing.T) {
			resp := f.call(route.method, route.path, route.body)
			require.Equal(t, codeOK, resp.Code, resp.Message)
			assert.Equal(t, "success", resp.Message)
			route.check(t, resp.Result)
		})
	}
}

func TestErrors(t *testing.T) {
	f := newFake(t)
	cases := []struct {
		name, method, path string
		code               int
		message            string
	}{
		{"unknown path", http.MethodGet, "/optimizers", codeNotFound, "mock fusion: no route for GET /api/ams/v1/optimizers"},
		{"wrong method", http.MethodDelete, "/tables", codeNotFound, "mock fusion: no route for DELETE /api/ams/v1/tables"},
		{"unknown table", http.MethodGet, "/tables/catalogs/olake_iceberg/dbs/shop/tables/nope/details", codeNotFound, "table olake_iceberg.shop.nope not found"},
		{"unknown catalog", http.MethodGet, "/catalogs/nope", codeNotFound, "catalog nope not found"},
		{"unknown session", http.MethodGet, "/terminal/nope/logs", codeNotFound, "terminal session nope not found"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resp := f.call(tc.method, tc.path, nil)
			assert.Equal(t, tc.code, resp.Code)
			assert.Equal(t, tc.message, resp.Message)
			assert.Empty(t, resp.Result)
		})
	}
}

// two fakes started at the same instant serve byte-identical data
func TestDeterminism(t *testing.T) {
	a, b := newFake(t), newFake(t)
	for _, path := range []string{"/tables?pageSize=500&include=problems", "/overview/summary", ordersPath + "/details",
		contactsPath + "/health-history", contactsPath + "/optimizing-processes?pageSize=500", ordersPath + "/partitions/all/files", ordersPath + "/snapshots"} {
		assert.Equal(t, string(a.call(http.MethodGet, path, nil).Result), string(b.call(http.MethodGet, path, nil).Result), path)
	}
}

// reads and writes from many goroutines must not race (run with -race)
func TestConcurrentUse(t *testing.T) {
	f := newFake(t)
	roundTrip := func(method, path string) {
		req, err := http.NewRequest(method, "http://fusion.mock/api/ams/v1"+path, http.NoBody)
		if !assert.NoError(t, err) {
			return
		}
		resp, err := f.rt.RoundTrip(req)
		if assert.NoError(t, err) {
			assert.NoError(t, resp.Body.Close())
		}
	}

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if i%2 == 0 {
				roundTrip(http.MethodPost, contactsPath+"/health/refresh")
				return
			}
			roundTrip(http.MethodGet, "/tables")
			roundTrip(http.MethodGet, contactsPath+"/health-history?days=1")
		}()
	}
	wg.Wait()
}
