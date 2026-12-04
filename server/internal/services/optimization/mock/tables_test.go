package mock

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func allTables(f *fake) []tableRow {
	return get[page[tableRow]](f, "/tables?pageSize=500&include=problems").List
}

func name(row *tableRow) string { return row.Catalog + "." + row.DB + "." + row.Table }

func TestListTablesFilters(t *testing.T) {
	f := newFake(t)
	all := allTables(f)
	require.Len(t, all, len(profiles))

	cases := []struct {
		name, query string
		keep        func(row *tableRow) bool
	}{
		{"no filter", "", func(*tableRow) bool { return true }},
		{"one status", "status=CRITICAL", func(row *tableRow) bool { return row.HealthStatus == levelCritical }},
		{"two statuses", "status=CRITICAL,WARNING", func(row *tableRow) bool { return row.HealthStatus == levelCritical || row.HealthStatus == levelWarning }},
		{"catalog", "catalog=olake_iceberg", func(row *tableRow) bool { return row.Catalog == olakeCatalog }},
		{"two catalogs, one unknown", "catalog=customer_dev,nope", func(row *tableRow) bool { return row.Catalog == "customer_dev" }},
		{"unknown catalog", "catalog=nope", func(*tableRow) bool { return false }},
		{"search is case-insensitive on db.table", "search=SHOP.ORD", func(row *tableRow) bool { return strings.HasPrefix(row.DB+"."+row.Table, "shop.ord") }},
		{"search on the table name", "search=events", func(row *tableRow) bool { return strings.Contains(row.DB+"."+row.Table, "events") }},
		{"optimizing on", "optimizing=true", func(row *tableRow) bool { return row.OptimizingEnabled }},
		{"optimizing off", "optimizing=false", func(row *tableRow) bool { return !row.OptimizingEnabled }},
		{"olake tables", "source=olake", func(row *tableRow) bool { return row.OlakeCreated }},
		{"external tables", "source=external", func(row *tableRow) bool { return !row.OlakeCreated }},
		{"filters combine", "catalog=analytics_prod&optimizing=true&status=HEALTHY",
			func(row *tableRow) bool {
				return row.Catalog == "analytics_prod" && row.OptimizingEnabled && row.HealthStatus == tierHealthy
			}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var want []string
			for i := range all {
				if tc.keep(&all[i]) {
					want = append(want, name(&all[i]))
				}
			}
			result := get[page[tableRow]](f, "/tables?pageSize=500&"+tc.query)
			got := make([]string, 0, len(result.List))
			for i := range result.List {
				got = append(got, name(&result.List[i]))
			}
			assert.Equal(t, len(want), result.Total)
			assert.ElementsMatch(t, want, got)
			if tc.name != "unknown catalog" {
				assert.NotEmpty(t, got, "the seed has rows for every filter")
			}
		})
	}
}

func TestListTablesSort(t *testing.T) {
	f := newFake(t)
	list := func(query string) []tableRow { return get[page[tableRow]](f, "/tables?pageSize=500&"+query).List }

	// every pair of neighbours is in the asked order; equal keys fall back to catalog.db.table
	ordered := func(t *testing.T, rows []tableRow, key func(*tableRow) int64, descending bool) {
		t.Helper()
		for i := 1; i < len(rows); i++ {
			a, b := &rows[i-1], &rows[i]
			if key(a) == key(b) {
				assert.Less(t, name(a), name(b), "ties sort by name")
				continue
			}
			assert.Equal(t, descending, key(a) > key(b), "%s before %s", name(a), name(b))
		}
	}
	score := func(row *tableRow) int64 { return int64(*row.HealthScore) }
	size := func(row *tableRow) int64 { return row.DataSize }

	// tables the health job has not checked have no score and always come last
	checked := func(t *testing.T, rows []tableRow) []tableRow {
		t.Helper()
		last := rows[len(rows)-1]
		assert.Equal(t, tierNotDetermined, last.HealthStatus)
		assert.Nil(t, last.HealthScore)
		for i := range rows[:len(rows)-1] {
			require.NotNil(t, rows[i].HealthScore, name(&rows[i]))
		}
		return rows[:len(rows)-1]
	}

	t.Run("default is worst first", func(t *testing.T) {
		rows := list("")
		ordered(t, checked(t, rows), score, false)
		assert.Equal(t, levelCritical, rows[0].HealthStatus)
		assert.Equal(t, rows, list("sort=healthScore&order=asc"))
	})
	t.Run("best first keeps unchecked tables last", func(t *testing.T) {
		ordered(t, checked(t, list("sort=healthScore&order=desc")), score, true)
	})
	t.Run("smallest first", func(t *testing.T) {
		ordered(t, list("sort=dataSize"), size, false)
	})
	t.Run("largest first", func(t *testing.T) {
		ordered(t, list("sort=dataSize&order=desc"), size, true)
	})
}

func TestListTablesPaging(t *testing.T) {
	f := newFake(t)
	all := get[page[tableRow]](f, "/tables?pageSize=500")

	var paged []tableRow
	for pageNo := 1; ; pageNo++ {
		result := get[page[tableRow]](f, "/tables?pageSize=5&page="+strconv.Itoa(pageNo))
		assert.Equal(t, all.Total, result.Total)
		if len(result.List) == 0 {
			break
		}
		assert.LessOrEqual(t, len(result.List), 5)
		paged = append(paged, result.List...)
	}
	assert.Equal(t, all.List, paged, "pages are stable and cover the whole list")

	assert.Len(t, get[page[tableRow]](f, "/tables").List, len(profiles), "the default page size of 50 holds the whole seed")
	assert.JSONEq(t, `{"list":[],"total":16}`, string(f.call(http.MethodGet, "/tables?page=9", nil).Result), "a page past the end is an empty list, not null")
}

func TestListTablesProblems(t *testing.T) {
	f := newFake(t)

	// the Overview's Action required card
	card := get[page[tableRow]](f, "/tables?status=CRITICAL,WARNING&sort=healthScore&order=asc&include=problems&page=1&pageSize=5")
	require.Len(t, card.List, 5)
	assert.Equal(t, 7, card.Total)
	for i := range card.List {
		row := &card.List[i]
		require.NotNil(t, row.Problems, name(row))
		assert.NotEmpty(t, *row.Problems, "%s is %s for a reason", name(row), row.HealthStatus)
		assert.Subset(t, []string{checkFragments, checkUndersized, checkEqualityDeletes, checkPositionDeletes, checkSnapshotBuildup}, *row.Problems)
	}

	// problems are the Warning and Critical checks of /details, critical ones first
	details := get[tableDetails](f, ordersPath+"/details")
	var critical, warning []string
	for _, check := range details.Health.Checks {
		switch check.Status {
		case levelCritical:
			critical = append(critical, check.Check)
		case levelWarning:
			warning = append(warning, check.Check)
		}
	}
	orders := get[page[tableRow]](f, "/tables?search=shop.orders&include=problems").List[0]
	require.Len(t, *orders.Problems, len(critical)+len(warning))
	assert.ElementsMatch(t, critical, (*orders.Problems)[:len(critical)])
	assert.ElementsMatch(t, warning, (*orders.Problems)[len(critical):])

	// without include=problems the key is absent, with it a healthy row carries a list too
	assert.NotContains(t, string(f.call(http.MethodGet, "/tables", nil).Result), `"problems"`)
	all := allTables(f)
	for i := range all {
		assert.NotNil(t, all[i].Problems, name(&all[i]))
	}
}

func TestListTablesValidation(t *testing.T) {
	f := newFake(t)
	for _, query := range []string{
		"status=BAD", "status=HEALTHY,BAD", "status=NOT_DETERMINED", "sort=name", "order=up", "source=fusion", "include=everything",
		"optimizing=maybe", "pageSize=501", "pageSize=0", "pageSize=abc", "page=0", "page=-1",
	} {
		t.Run(query, func(t *testing.T) {
			resp := f.call(http.MethodGet, "/tables?"+query, nil)
			assert.Equal(t, codeBadRequest, resp.Code)
			assert.Contains(t, resp.Message, "invalid")
		})
	}
	assert.Equal(t, codeOK, f.call(http.MethodGet, "/tables?pageSize=500", nil).Code, "500 is the largest page")
}

// the Overview tiles and the Tables list count the same tables
func TestSummaryMatchesList(t *testing.T) {
	f := newFake(t)
	all := allTables(f)

	for _, query := range []string{"", "catalog=olake_iceberg", "catalog=analytics_prod,customer_dev", "catalog=nope"} {
		t.Run("catalog filter "+query, func(t *testing.T) {
			rows := get[page[tableRow]](f, "/tables?pageSize=500&"+query).List
			catalogs, tiers, off, size := map[string]bool{}, map[string]int{}, 0, int64(0)
			for i := range rows {
				catalogs[rows[i].Catalog] = true
				tiers[rows[i].HealthStatus]++
				size += rows[i].DataSize
				if !rows[i].OptimizingEnabled {
					off++
				}
			}

			summary := get[overviewSummary](f, "/overview/summary?"+query)
			assert.Equal(t, len(catalogs), summary.CatalogCnt)
			assert.Equal(t, len(rows), summary.TableCnt)
			assert.Equal(t, size, summary.TableTotalSize)
			assert.Equal(t, tiers[tierHealthy], summary.Health.Healthy)
			assert.Equal(t, tiers[levelWarning], summary.Health.Warning)
			assert.Equal(t, tiers[levelCritical], summary.Health.Critical)
			assert.Equal(t, off, summary.Health.OptimizingOff)
			if len(rows) == 0 {
				assert.Nil(t, summary.Health.CheckedAt)
				return
			}
			require.NotNil(t, summary.Health.CheckedAt)
			assert.LessOrEqual(t, *summary.Health.CheckedAt, millis(testStart))
			assert.Greater(t, *summary.Health.CheckedAt, millis(testStart.AddDate(0, 0, -1)), "every table is checked at least once a day")
		})
	}

	// the seed the UI is designed against: 3 catalogs, 16 tables, about 2.5 TB
	summary := get[overviewSummary](f, "/overview/summary")
	assert.Equal(t, overviewHealth{Healthy: 8, Warning: 4, Critical: 3, OptimizingOff: 5, CheckedAt: summary.Health.CheckedAt}, summary.Health)
	assert.Equal(t, 3, summary.CatalogCnt)
	assert.Len(t, all, 16)
	assert.InDelta(t, 2.5, float64(summary.TableTotalSize)/(1<<40), 0.5, "lake size in TB")
}
