package mock

import (
	"cmp"
	"encoding/json"
	"maps"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
)

// tablePath is the per-table route prefix of a /tables row.
func tablePath(row *tableRow) string {
	return "/tables/catalogs/" + row.Catalog + "/dbs/" + row.DB + "/tables/" + row.Table
}

func TestDetails(t *testing.T) {
	f := newFake(t)
	details := get[tableDetails](f, ordersPath+"/details")

	assert.Equal(t, "ICEBERG", details.TableType)
	assert.Equal(t, tableIdentifier{Catalog: olakeCatalog, Database: "shop", TableName: "orders"}, details.TableIdentifier)
	assert.Equal(t, "s3://warehouse/olake_iceberg/shop/orders", details.BaseLocation)
	require.NotEmpty(t, details.Schema)
	for i, field := range details.Schema {
		assert.Equal(t, i+1, field.FieldID, "field ids count from 1")
		assert.NotEmpty(t, field.Type)
	}
	assert.Equal(t, []partitionField{{Field: "created_at_day", SourceField: "created_at", Transform: "day", FieldID: 1000, SourceFieldID: 6}}, details.PartitionColumnList)

	// the Fusion keys the Configuration tab reads and writes, plus ordinary Iceberg ones
	for _, key := range []string{
		constants.OptEnableOptimization, constants.OptMinorCron, constants.OptMajorCron, constants.OptFullCron, constants.OptTargetFileSize,
		constants.OptSnapshotExpireEnabled, constants.OptSnapshotExpireCron, constants.OptSnapshotKeepDuration, constants.OptSnapshotKeepMinCount,
		"olake_2pc", "format-version", "write.format.default", "write.delete.mode",
	} {
		assert.Contains(t, details.Properties, key)
	}
	assert.Equal(t, "134217728", details.Properties[constants.OptTargetFileSize])
	for _, key := range []string{constants.OptMinorCron, constants.OptMajorCron, constants.OptFullCron, constants.OptSnapshotExpireCron} {
		assert.Len(t, strings.Fields(details.Properties[key]), 5, "%s is a 5-field cron", key)
	}

	// only OLake's own tables carry its commit marker
	external := get[tableDetails](f, slowPath+"/details")
	assert.NotContains(t, external.Properties, "olake_2pc")

	// the legacy block the BFF's tables route still reads agrees with the new section
	assert.Equal(t, *details.Health.Score, details.TableSummary.HealthScore)
	assert.Equal(t, details.TableSummary.File, details.BaseMetrics.FileCount)
	assert.Equal(t, details.Health.Table.DataFiles+details.Health.Table.EqualityDeleteFiles+details.Health.Table.PositionDeleteFiles, details.BaseMetrics.FileCount)
	assert.Positive(t, details.BaseMetrics.LastCommitTime)
	assert.Regexp(t, `^\d+\.\d\d(KB|MB|GB|TB)$`, details.BaseMetrics.TotalSize)
}

// every checked table: the health section is whole and its points add up
func TestHealthSection(t *testing.T) {
	f := newFake(t)
	store := newFusion(func() time.Time { return testStart })
	rows := allTables(f)

	for i := range rows {
		row := &rows[i]
		if row.HealthScore == nil {
			continue
		}
		t.Run(name(row), func(t *testing.T) {
			resp := f.call(http.MethodGet, tablePath(row)+"/details", nil)
			var raw struct {
				Health json.RawMessage `json:"health"`
			}
			require.NoError(t, json.Unmarshal(resp.Result, &raw))
			assert.Equal(t, healthKeys, keysOf(t, raw.Health))
			var shape struct {
				Checks []json.RawMessage `json:"checks"`
				Table  json.RawMessage   `json:"table"`
			}
			require.NoError(t, json.Unmarshal(raw.Health, &shape))
			for _, check := range shape.Checks {
				assert.Equal(t, checkKeys, keysOf(t, check))
			}
			assert.Equal(t, []string{"dataFiles", "dataSize", "equalityDeleteFiles", "positionDeleteFiles", "smallFiles"}, keysOf(t, shape.Table))

			var health healthSection
			require.NoError(t, json.Unmarshal(raw.Health, &health))
			assert.Equal(t, *row.HealthScore, *health.Score, "the list and the detail page show one score")
			assert.Equal(t, row.HealthStatus, health.Status)
			assert.Equal(t, row.DataSize, health.Table.DataSize)
			assert.LessOrEqual(t, health.Table.SmallFiles, health.Table.DataFiles)

			require.Len(t, health.Checks, checkCount)
			lost := 0
			for j, check := range health.Checks {
				assert.Equal(t, []string{checkFragments, checkUndersized, checkEqualityDeletes, checkPositionDeletes, checkSnapshotBuildup}[j], check.Check)
				assert.Contains(t, []string{levelOK, levelWarning, levelCritical}, check.Status)
				assert.GreaterOrEqual(t, check.PointsLost, 0)
				if check.Check == checkSnapshotBuildup {
					assert.Equal(t, check.Value, math.Trunc(check.Value), "snapshot buildup is a count")
				} else {
					assert.True(t, check.Value >= 0 && check.Value <= 1, "%s value %v is a 0-1 ratio", check.Check, check.Value)
				}
				assert.Equal(t, check.Check == checkUndersized, check.WarningLimit == nil, "only undersized files have no warning limit")
				assert.NotEmpty(t, check.Reason)
				lost += check.PointsLost
			}
			// all five checks are returned, so the rows account for every point
			assert.Equal(t, 100-*health.Score, lost)
		})
	}

	// the seed has a table that loses points to snapshot buildup, and its row says so
	sales := store.table("analytics_prod", "finance", "sales")
	buildup := assess(&sales.last().c, sizesOf(sales.props)).checks[idxBuildup]
	assert.Equal(t, levelWarning, buildup.Status)
	assert.GreaterOrEqual(t, buildup.PointsLost, 1)
	assert.Contains(t, buildup.Reason, "warning limit is 1,000")
}

func TestNotDetermined(t *testing.T) {
	f := newFake(t)
	resp := f.call(http.MethodGet, uncheckedPath+"/details", nil)
	var raw struct {
		Health json.RawMessage `json:"health"`
	}
	require.NoError(t, json.Unmarshal(resp.Result, &raw))
	assert.JSONEq(t, `{"score":null,"status":"NOT_DETERMINED","snapshotId":null,"checkedAt":null,"checks":[],"table":null}`, string(raw.Health))

	row := get[page[tableRow]](f, "/tables?search=chat_transcripts").List[0]
	assert.Nil(t, row.HealthScore)
	assert.Equal(t, tierNotDetermined, row.HealthStatus)
	assert.Positive(t, row.DataSize)

	// never checked: no history, though the table has snapshots; the legacy score reads -1 as today
	assert.Empty(t, get[healthHistory](f, uncheckedPath+"/health-history").Points)
	assert.Positive(t, get[page[snapshot]](f, uncheckedPath+"/snapshots").Total)
	assert.Equal(t, -1, get[tableDetails](f, uncheckedPath+"/details").TableSummary.HealthScore)
}

func TestHealthHistory(t *testing.T) {
	f := newFake(t)

	t.Run("days", func(t *testing.T) {
		for _, days := range []string{"0", "2", "5", "30", "-1", "week"} {
			resp := f.call(http.MethodGet, ordersPath+"/health-history?days="+days, nil)
			assert.Equal(t, codeBadRequest, resp.Code, "days=%s", days)
		}
		week := get[healthHistory](f, ordersPath+"/health-history")
		assert.Equal(t, week, get[healthHistory](f, ordersPath+"/health-history?days=7"), "7 days is the default")

		previous := 0
		for _, days := range []int{1, 3, 7} {
			history := get[healthHistory](f, ordersPath+"/health-history?days="+strconv.Itoa(days))
			since := millis(testStart.Truncate(time.Minute).AddDate(0, 0, -days))
			require.NotEmpty(t, history.Points)
			assert.GreaterOrEqual(t, history.Points[0].TS, since)
			assert.Less(t, history.Points[0].TS, since+(2*time.Minute).Milliseconds(), "the range is full")
			assert.Greater(t, len(history.Points), previous, "a longer range has more points")
			previous = len(history.Points)
		}
	})

	t.Run("points", func(t *testing.T) {
		history := get[healthHistory](f, ordersPath+"/health-history?days=7")
		// a commit a minute for 7 days, like the design's "10,071 committed snapshots"
		assert.InDelta(t, 7*24*60, len(history.Points), 60)
		assert.Equal(t, healthRules, history.Rules)

		runs := 0
		for i := range history.Points {
			pt := &history.Points[i]
			if i > 0 {
				assert.GreaterOrEqual(t, pt.TS, history.Points[i-1].TS, "oldest first")
			}
			assert.True(t, pt.Score >= 0 && pt.Score <= 100)
			if pt.Run == nil {
				require.Equal(t, producerIngestion, pt.Producer)
				require.Contains(t, []string{opAppend, opOverwrite}, pt.Operation)
				require.Zero(t, pt.DeletedFiles)
				continue
			}
			runs++
			require.Equal(t, producerOptimize, pt.Producer)
			require.Equal(t, opReplace, pt.Operation)
			require.Positive(t, pt.DeletedFiles)
		}
		assert.Positive(t, runs)

		// the current health is the last point
		details := get[tableDetails](f, ordersPath+"/details")
		last := history.Points[len(history.Points)-1]
		assert.Equal(t, *details.Health.Score, last.Score)
		assert.Equal(t, *details.Health.SnapshotID, last.SnapshotID)
		assert.Equal(t, details.Health.Checks[0].Value, last.Checks.Fragments)
		assert.Equal(t, details.BaseMetrics.LastCommitTime, last.TS)
	})

	t.Run("failed runs", func(t *testing.T) {
		// orders has been failing for 2 days: the score sinks and the failures are counted, not drawn
		history := get[healthHistory](f, ordersPath+"/health-history?days=7")
		failed := get[page[processInfo]](f, ordersPath+"/optimizing-processes?status=FAILED&type=MINOR,MAJOR,FULL&days=7&pageSize=500")
		assert.Equal(t, failed.Total, history.FailedRuns)
		assert.GreaterOrEqual(t, history.FailedRuns, 8)

		first, last := history.Points[0].Score, history.Points[len(history.Points)-1].Score
		assert.Less(t, last, 80)
		assert.Less(t, last, first-20, "the score sank")
		twoDaysAgo := millis(testStart.Add(-48 * time.Hour))
		for i := range history.Points {
			if pt := &history.Points[i]; pt.Run != nil {
				assert.Less(t, pt.TS, twoDaysAgo, "no compaction committed while runs fail")
			}
		}
	})
}

// a run's before / after agree with the history point it committed and with the point before it
func TestRunsMatchHistory(t *testing.T) {
	f := newFake(t)
	rows := allTables(f)

	checked := 0
	for i := range rows {
		row := &rows[i]
		history := get[healthHistory](f, tablePath(row)+"/health-history?days=7")
		for j := range history.Points {
			pt := &history.Points[j]
			if pt.Run == nil || j == 0 {
				continue
			}
			checked++
			result := get[page[processInfo]](f, tablePath(row)+"/optimizing-processes?processId="+pt.Run.ProcessID)
			require.Equal(t, 1, result.Total)
			proc, previous := result.List[0], &history.Points[j-1]
			require.Equal(t, pt.Run.Type, proc.OptimizingType)
			require.Equal(t, statusSuccess, proc.Status)
			require.NotNil(t, proc.Before)
			require.NotNil(t, proc.After)

			require.Equal(t, pt.Run.Before, fileTotalsOf(proc.Before))
			require.Equal(t, pt.Run.After, fileTotalsOf(proc.After))
			require.Equal(t, previous.SnapshotID, proc.Before.SnapshotID)
			require.Equal(t, previous.Score, proc.Before.Score)
			require.Equal(t, previous.Records, proc.Before.Records)
			require.Equal(t, pt.SnapshotID, proc.After.SnapshotID)
			require.Equal(t, pt.Score, proc.After.Score)
			require.Equal(t, pt.Records, proc.After.Records)
			require.Equal(t, proc.FinishTime, pt.TS, "the run commits when it finishes")
			require.Equal(t, proc.Before.DataFiles-pt.DeletedFiles+pt.AddedFiles, proc.After.DataFiles)
		}
	}
	assert.Greater(t, checked, 100)
}

func TestRuns(t *testing.T) {
	f := newFake(t)
	list := func(path, query string) page[processInfo] {
		return get[page[processInfo]](f, path+"/optimizing-processes?pageSize=500&"+query)
	}

	t.Run("filters", func(t *testing.T) {
		all := list(ordersPath, "")
		require.NotEmpty(t, all.List)
		for i := 1; i < len(all.List); i++ {
			assert.GreaterOrEqual(t, all.List[i-1].StartTime, all.List[i].StartTime, "newest first")
		}

		cases := []struct {
			query string
			keep  func(*processInfo) bool
		}{
			{"type=MINOR", func(p *processInfo) bool { return p.OptimizingType == kindMinor }},
			{"type=EXPIRY", func(p *processInfo) bool { return p.OptimizingType == kindExpiry }},
			{"type=MINOR,MAJOR,FULL", func(p *processInfo) bool { return p.OptimizingType != kindExpiry }},
			{"status=FAILED", func(p *processInfo) bool { return p.Status == statusFailed }},
			{"type=MAJOR&status=SUCCESS", func(p *processInfo) bool { return p.OptimizingType == kindMajor && p.Status == statusSuccess }},
			{"days=1", func(p *processInfo) bool {
				return p.StartTime >= millis(testStart.Truncate(time.Minute).AddDate(0, 0, -1))
			}},
			{"days=30", func(*processInfo) bool { return true }},
		}
		for _, tc := range cases {
			want := 0
			for i := range all.List {
				if tc.keep(&all.List[i]) {
					want++
				}
			}
			got := list(ordersPath, tc.query)
			assert.Positive(t, got.Total, tc.query)
			assert.Equal(t, want, got.Total, tc.query)
			for i := range got.List {
				assert.True(t, tc.keep(&got.List[i]), tc.query)
			}
		}

		// what the BFF's tables route asks for: the latest run of one type
		latest := get[page[processInfo]](f, ordersPath+"/optimizing-processes?type=MINOR&page=1&pageSize=1")
		require.Len(t, latest.List, 1)
		assert.Equal(t, list(ordersPath, "type=MINOR").List[0], latest.List[0])
		second := get[page[processInfo]](f, ordersPath+"/optimizing-processes?type=MINOR&page=2&pageSize=1")
		assert.Equal(t, list(ordersPath, "type=MINOR").List[1], second.List[0])
	})

	t.Run("validation", func(t *testing.T) {
		for query, code := range map[string]int{
			"type=COMPACT": codeBadRequest, "type=MINOR,nope": codeBadRequest, "days=0": codeBadRequest, "days=x": codeBadRequest, "page=0": codeBadRequest,
			"processId=1": codeNotFound,
		} {
			assert.Equal(t, code, f.call(http.MethodGet, ordersPath+"/optimizing-processes?"+query, nil).Code, query)
		}
		// a run id of another table is unknown here
		other := list(contactsPath, "").List[0].ProcessID
		assert.Equal(t, codeNotFound, f.call(http.MethodGet, ordersPath+"/optimizing-processes?processId="+other, nil).Code)
	})

	t.Run("rows by status", func(t *testing.T) {
		seen := map[string]int{}
		for _, path := range []string{ordersPath, contactsPath} {
			runs := list(path, "")
			for i := range runs.List {
				proc := &runs.List[i]
				seen[proc.Status]++
				assert.Equal(t, proc.FinishTime-proc.StartTime, proc.Duration)
				assert.Zero(t, proc.RunningTasks)
				assert.NotNil(t, proc.Summary)
				switch proc.Status {
				case statusSuccess:
					// only a compaction has totals before and after; an expiry run has neither
					assert.Equal(t, proc.OptimizingType != kindExpiry, proc.Before != nil)
					assert.Equal(t, proc.OptimizingType != kindExpiry, proc.After != nil)
					assert.Nil(t, proc.FailReason)
					assert.Equal(t, proc.TotalTasks, proc.SuccessTasks)
					assert.Positive(t, proc.Duration)
				case statusFailed:
					assert.Nil(t, proc.Before)
					assert.Nil(t, proc.After)
					require.NotNil(t, proc.FailReason)
					assert.NotEmpty(t, *proc.FailReason)
					assert.Less(t, proc.SuccessTasks, proc.TotalTasks)
				case statusSkipped:
					assert.Nil(t, proc.Before)
					assert.Nil(t, proc.After)
					assert.Zero(t, proc.Duration)
					require.NotNil(t, proc.FailReason)
					assert.Regexp(t, `^cron fired for MINOR but snapshot unchanged since last (MINOR|MAJOR|FULL) optimization — no new data to process$`, *proc.FailReason)
					assert.Equal(t, map[string]string{"skipReason": *proc.FailReason, "optimizingType": proc.OptimizingType}, proc.Summary)
				default:
					t.Errorf("unexpected status %s", proc.Status)
				}
			}
		}
		assert.Positive(t, seen[statusSuccess])
		assert.Positive(t, seen[statusFailed], "orders has failing runs")
		assert.Positive(t, seen[statusSkipped], "contacts is quiet, its crons fire with nothing to do")
	})

	t.Run("before and after carry the contract's totals, or null", func(t *testing.T) {
		var runs struct {
			List []struct {
				Type   string          `json:"optimizingType"`
				Status string          `json:"status"`
				Before json.RawMessage `json:"before"`
				After  json.RawMessage `json:"after"`
			} `json:"list"`
		}
		require.NoError(t, json.Unmarshal(f.call(http.MethodGet, ordersPath+"/optimizing-processes?pageSize=500", nil).Result, &runs))
		for _, proc := range runs.List {
			if proc.Status != statusSuccess || proc.Type == kindExpiry {
				assert.JSONEq(t, "null", string(proc.Before))
				assert.JSONEq(t, "null", string(proc.After))
				continue
			}
			assert.Equal(t, totalsKeys, keysOf(t, proc.Before))
			assert.Equal(t, totalsKeys, keysOf(t, proc.After))
		}
	})

	t.Run("an expiry run has its counts in the summary and no before or after", func(t *testing.T) {
		expiry := list(ordersPath, "type=EXPIRY").List[0]
		assert.Nil(t, expiry.Before)
		assert.Nil(t, expiry.After)
		assert.Equal(t, []string{"snapshotsBefore", "snapshotsExpired", "snapshotsRetained"}, slices.Sorted(maps.Keys(expiry.Summary)))
	})

	t.Run("last runs of the list are the latest run of each type, as it is", func(t *testing.T) {
		row := get[page[tableRow]](f, "/tables?search=crm.contacts").List[0]
		// the quiet table: its last lite firing was skipped, and that is what the chip shows
		latestMinor := list(contactsPath, "type=MINOR").List[0]
		require.NotNil(t, row.LastRuns.Minor)
		assert.Equal(t, statusSkipped, row.LastRuns.Minor.Status)
		assert.Equal(t, latestMinor.ProcessID, row.LastRuns.Minor.ProcessID)
		require.NotNil(t, row.LastRuns.Minor.FinishTime)
		assert.Equal(t, latestMinor.FinishTime, *row.LastRuns.Minor.FinishTime)
		for kind, got := range map[string]*lastRun{kindMajor: row.LastRuns.Major, kindFull: row.LastRuns.Full, kindExpiry: row.LastRuns.Expiry} {
			require.NotNil(t, got, kind)
			assert.NotEmpty(t, got.ProcessID, kind)
		}

		off := get[page[tableRow]](f, "/tables?search=finance.sales").List[0]
		assert.Equal(t, lastRuns{}, off.LastRuns, "nothing is scheduled on a table with optimizing and cleanup off")
		orders := get[page[tableRow]](f, "/tables?search=shop.orders").List[0]
		assert.Equal(t, statusFailed, orders.LastRuns.Minor.Status)
		assert.Equal(t, statusSuccess, orders.LastRuns.Expiry.Status, "expiry is not a compaction, it keeps working")
	})

	t.Run("a run in flight has no finish time and can be cancelled", func(t *testing.T) {
		customersPath := "/tables/catalogs/olake_iceberg/dbs/shop/tables/customers"
		running := get[page[tableRow]](f, "/tables?search=shop.customers").List[0].LastRuns.Minor
		require.NotNil(t, running)
		assert.Equal(t, statusRunning, running.Status)
		assert.Nil(t, running.FinishTime)

		proc := list(customersPath, "processId="+running.ProcessID).List[0]
		assert.Equal(t, statusRunning, proc.Status)
		assert.Positive(t, proc.Duration, "a running process has been going since it started")
		assert.Positive(t, proc.RunningTasks)
		assert.Nil(t, proc.Before)

		assert.Equal(t, codeOK, f.call(http.MethodPost, customersPath+"/optimizing-processes/"+running.ProcessID+"/cancel", nil).Code)
		closed := get[page[tableRow]](f, "/tables?search=shop.customers").List[0].LastRuns.Minor
		assert.Equal(t, statusClosed, closed.Status)
		assert.NotNil(t, closed.FinishTime)
		assert.Equal(t, codeNotFound, f.call(http.MethodPost, customersPath+"/optimizing-processes/42/cancel", nil).Code)
	})
}

func TestRefresh(t *testing.T) {
	f := newFake(t)

	t.Run("checks the table now", func(t *testing.T) {
		before := get[tableDetails](f, ordersPath+"/details").Health
		history := get[healthHistory](f, ordersPath+"/health-history?days=1")
		snapshots := get[page[snapshot]](f, ordersPath+"/snapshots?pageSize=1")

		f.now = testStart.Add(9 * time.Minute)
		resp := f.call(http.MethodPost, ordersPath+"/health/refresh", nil)
		require.Equal(t, codeOK, resp.Code)
		var raw struct {
			Health json.RawMessage `json:"health"`
		}
		require.NoError(t, json.Unmarshal(resp.Result, &raw))
		assert.Equal(t, healthKeys, keysOf(t, raw.Health), "same shape as the health section of /details")

		var refreshed refreshResult
		require.NoError(t, json.Unmarshal(resp.Result, &refreshed))
		assert.False(t, refreshed.Refreshing)
		require.NotNil(t, refreshed.Health)
		assert.Equal(t, millis(f.now), *refreshed.Health.CheckedAt)
		assert.Greater(t, *refreshed.Health.CheckedAt, *before.CheckedAt)
		assert.NotEqual(t, *before.SnapshotID, *refreshed.Health.SnapshotID, "a new commit was checked")
		assert.Greater(t, refreshed.Health.Table.DataFiles, before.Table.DataFiles)

		// the other reads see the same new state
		assert.Equal(t, *refreshed.Health, get[tableDetails](f, ordersPath+"/details").Health)
		after := get[healthHistory](f, ordersPath+"/health-history?days=1")
		require.Len(t, after.Points, len(history.Points)+1)
		assert.Equal(t, *refreshed.Health.SnapshotID, after.Points[len(after.Points)-1].SnapshotID)
		assert.Equal(t, snapshots.Total+1, get[page[snapshot]](f, ordersPath+"/snapshots?pageSize=1").Total)
	})

	t.Run("a very large table is still checking", func(t *testing.T) {
		before := get[tableDetails](f, slowPath+"/details").Health
		resp := f.call(http.MethodPost, slowPath+"/health/refresh", nil)
		assert.JSONEq(t, `{"refreshing":true,"health":null}`, string(resp.Result))
		assert.Equal(t, before, get[tableDetails](f, slowPath+"/details").Health, "what is shown stays as it was")
	})

	t.Run("a table never checked gets its first score", func(t *testing.T) {
		refreshed := send[refreshResult](f, http.MethodPost, uncheckedPath+"/health/refresh", nil)
		require.NotNil(t, refreshed.Health)
		require.NotNil(t, refreshed.Health.Score)
		assert.NotEqual(t, tierNotDetermined, refreshed.Health.Status)
		assert.Len(t, refreshed.Health.Checks, checkCount)
		assert.Len(t, get[healthHistory](f, uncheckedPath+"/health-history").Points, 1)

		row := get[page[tableRow]](f, "/tables?search=chat_transcripts").List[0]
		assert.Equal(t, refreshed.Health.Status, row.HealthStatus)
		summary := get[overviewSummary](f, "/overview/summary").Health
		assert.Equal(t, len(profiles), summary.Healthy+summary.Warning+summary.Critical, "every table is in a tier now")
	})
}

func TestFiles(t *testing.T) {
	f := newFake(t)
	health := get[tableDetails](f, ordersPath+"/details").Health.Table
	total := int(health.DataFiles + health.EqualityDeleteFiles + health.PositionDeleteFiles)

	first := get[page[fileInfo]](f, ordersPath+"/partitions/all/files")
	assert.Equal(t, total, first.Total, "every live file is listed")
	assert.Len(t, first.List, 20, "20 is the default page")

	// walk the whole listing in big pages
	types, small, seen := map[string]int{}, 0, map[string]bool{}
	for pageNo := 1; ; pageNo++ {
		result := get[page[fileInfo]](f, ordersPath+"/partitions/anything/files?pageSize=1000&page="+strconv.Itoa(pageNo))
		if len(result.List) == 0 {
			break
		}
		for i := range result.List {
			file := &result.List[i]
			types[file.FileType]++
			seen[file.Path] = true
			if file.FileType == fileTypeData && file.FileSize <= 96*mb {
				small++
			}
			require.Positive(t, file.FileSize)
			require.Positive(t, file.Records)
			require.Equal(t, strconv.FormatInt(file.CommitTime, 10), file.CommitID)
			require.True(t, strings.HasPrefix(file.Path, "s3://warehouse/olake_iceberg/shop/orders/data/"+file.Partition+"/"), file.Path)
			require.True(t, strings.HasSuffix(file.Path, "/"+file.File), file.Path)
			require.Regexp(t, `^created_at_day=\d{4}-\d\d-\d\d$`, file.Partition)
			require.Nil(t, file.Operation)
		}
	}
	assert.Equal(t, map[string]int{
		fileTypeData: int(health.DataFiles), fileTypeEqDelete: int(health.EqualityDeleteFiles), fileTypePosDelete: int(health.PositionDeleteFiles),
	}, types)
	assert.Equal(t, int(health.SmallFiles), small, "sizes stay in the band the health counted them in")
	assert.Len(t, seen, total, "paths are unique")
	assert.Equal(t, first, get[page[fileInfo]](f, ordersPath+"/partitions/all/files"), "the listing is stable between calls")

	// the Size sort icon: the whole list is ordered before the page is cut
	for _, order := range []string{"", orderDesc, orderAsc} {
		sorted := get[page[fileInfo]](f, ordersPath+"/partitions/all/files?sort=fileSize&pageSize=200&page=2&order="+order)
		assert.Equal(t, first.Total, sorted.Total)
		require.Len(t, sorted.List, 200)
		assert.True(t, slices.IsSortedFunc(sorted.List, func(a, b fileInfo) int {
			if order == orderAsc {
				return cmp.Compare(a.FileSize, b.FileSize)
			}
			return cmp.Compare(b.FileSize, a.FileSize)
		}), "order=%q", order)
	}
	largest := get[page[fileInfo]](f, ordersPath+"/partitions/all/files?sort=fileSize&pageSize=1").List[0]
	smallest := get[page[fileInfo]](f, ordersPath+"/partitions/all/files?sort=fileSize&order=asc&pageSize=1").List[0]
	assert.Greater(t, largest.FileSize, smallest.FileSize)
	assert.Equal(t, codeBadRequest, f.call(http.MethodGet, ordersPath+"/partitions/all/files?sort=records", nil).Code)
	assert.Equal(t, codeBadRequest, f.call(http.MethodGet, ordersPath+"/partitions/all/files?sort=fileSize&order=up", nil).Code)

	// with specId only the path's partition is listed
	partition := first.List[0].Partition
	one := get[page[fileInfo]](f, ordersPath+"/partitions/"+partition+"/files?specId=0&pageSize=1000")
	assert.Positive(t, one.Total)
	assert.Less(t, one.Total, total)
	for i := range one.List {
		assert.Equal(t, partition, one.List[i].Partition)
	}
	assert.Zero(t, get[page[fileInfo]](f, ordersPath+"/partitions/all/files?specId=0").Total, "no partition is called all")
}

func TestSnapshots(t *testing.T) {
	f := newFake(t)
	history := get[healthHistory](f, contactsPath+"/health-history?days=7")
	snapshots := get[page[snapshot]](f, contactsPath+"/snapshots?page=1&pageSize=500")

	assert.Equal(t, len(history.Points), snapshots.Total, "one point per snapshot of the week")
	assert.Len(t, get[page[snapshot]](f, contactsPath+"/snapshots").List, 20, "20 is the default page")
	for i := range snapshots.List {
		row, pt := &snapshots.List[i], &history.Points[len(history.Points)-1-i]
		require.Equal(t, pt.SnapshotID, row.SnapshotID, "newest first, the same snapshots as the history")
		require.Equal(t, pt.TS, row.CommitTime)
		require.Equal(t, pt.Operation, row.Operation)
		require.Equal(t, pt.Producer, row.Producer)
		require.Equal(t, strconv.FormatInt(pt.AddedFiles, 10), row.Summary["added-data-files"])
		require.Equal(t, strconv.FormatInt(pt.DeletedFiles, 10), row.Summary["deleted-data-files"])
		require.Equal(t, strconv.FormatInt(pt.Records, 10), row.Summary["total-records"])
		require.Equal(t, pt.Records, row.Records)
		require.Equal(t, strconv.FormatInt(row.FileCount, 10), row.FilesSummaryForChart.TotalFiles)
	}
	// what today's metrics modal reads off the latest snapshot
	latest := get[page[snapshot]](f, contactsPath+"/snapshots?page=1&pageSize=1").List[0]
	assert.Equal(t, latest.Summary["total-data-files"], latest.FilesSummaryForChart.DataFiles)
	assert.Equal(t, latest.Summary["total-delete-files"], latest.FilesSummaryForChart.DeleteFiles)
}

func TestProcessLogs(t *testing.T) {
	f := newFake(t)
	latest := func(query string) processInfo {
		return get[page[processInfo]](f, ordersPath+"/optimizing-processes?pageSize=1&"+query).List[0]
	}
	entries := func(logs *processLogs) []logEntry {
		all := append([]logEntry{}, logs.DriverLog.Content...)
		for _, task := range logs.TaskLogs {
			all = append(all, task.Content...)
		}
		return all
	}

	t.Run("a successful run", func(t *testing.T) {
		proc := latest("status=SUCCESS&type=MINOR")
		logs := get[processLogs](f, "/logs/process/"+proc.ProcessID)
		require.True(t, logs.Exists)
		require.True(t, logs.DriverLog.Exists)
		assert.GreaterOrEqual(t, len(logs.DriverLog.Content), 8)
		assert.NotEmpty(t, logs.TaskLogs)
		for _, task := range logs.TaskLogs {
			assert.NotEmpty(t, task.TaskID)
			assert.True(t, task.Exists)
		}
		for _, entry := range entries(&logs) {
			assert.Equal(t, logInfo, entry.Level)
			assert.Empty(t, entry.StackTrace)
			assert.Equal(t, proc.ProcessID, entry.ProcessID)
			at, err := time.Parse(time.RFC3339, entry.Time)
			require.NoError(t, err, "time is ISO-8601")
			assert.Equal(t, time.UTC, at.Location())
			assert.True(t, at.UnixMilli() >= proc.StartTime && at.UnixMilli() <= proc.FinishTime, "lines fall inside the run")
		}
	})

	t.Run("a failed run has errors with a stack trace", func(t *testing.T) {
		proc := latest("status=FAILED")
		logs := get[processLogs](f, "/logs/process/"+proc.ProcessID)
		errors := 0
		for _, entry := range entries(&logs) {
			if entry.Level == logError {
				errors++
				assert.Contains(t, entry.StackTrace, "\n\tat ")
				assert.Contains(t, entry.Message, *proc.FailReason)
			}
		}
		assert.GreaterOrEqual(t, errors, 2, "in the driver log and in the failing task's log")
	})

	t.Run("an expiry run has one log and no tasks", func(t *testing.T) {
		logs := get[processLogs](f, "/logs/process/"+latest("type=EXPIRY").ProcessID)
		assert.True(t, logs.Exists)
		assert.NotEmpty(t, logs.DriverLog.Content)
		assert.Empty(t, logs.TaskLogs)
	})

	t.Run("an unknown run", func(t *testing.T) {
		resp := f.call(http.MethodGet, "/logs/process/42", nil)
		assert.JSONEq(t, `{"processId":"42","exists":false,"message":"Process log directory not found","driverLog":null,"taskLogs":[]}`, string(resp.Result))
	})

	t.Run("downloads are files, not envelopes", func(t *testing.T) {
		proc := latest("status=SUCCESS&type=MINOR")
		for path, contentType := range map[string]string{"/file/driver": "text/plain; charset=UTF-8", "/file/1": "text/plain; charset=UTF-8", "/download": "application/x-tar"} {
			req, err := http.NewRequest(http.MethodGet, "http://fusion.mock/api/ams/v1/logs/process/"+proc.ProcessID+path, http.NoBody)
			require.NoError(t, err)
			resp, err := f.rt.RoundTrip(req)
			require.NoError(t, err)
			assert.Equal(t, contentType, resp.Header.Get("Content-Type"))
			assert.Contains(t, resp.Header.Get("Content-Disposition"), "attachment")
			assert.Positive(t, resp.ContentLength)
			require.NoError(t, resp.Body.Close())
		}
	})
}
