package mock

import (
	"fmt"
	"net/http"
	"slices"
	"sort"
	"strings"
)

const (
	sortHealthScore = "healthScore"
	sortDataSize    = "dataSize"
	sourceOLake     = "olake"
	sourceExternal  = "external"
	includeProblems = "problems"
	maxPageSize     = 500
)

// tableRow is one row of GET /tables (API 2).
type tableRow struct {
	Catalog           string `json:"catalog"`
	DB                string `json:"db"`
	Table             string `json:"table"`
	HealthScore       *int   `json:"healthScore"`
	HealthStatus      string `json:"healthStatus"`
	DataSize          int64  `json:"dataSize"`
	OlakeCreated      bool   `json:"olakeCreated"`
	OptimizingEnabled bool   `json:"optimizingEnabled"`
	// contract gap: API 2 has no field for snapshot expiry, but the design's Tables page has a
	// Cleanup toggle per row. Until the contract names one, the mock sends it as cleanupEnabled.
	CleanupEnabled bool     `json:"cleanupEnabled"`
	LastRuns       lastRuns `json:"lastRuns"`
	// only with include=problems
	Problems *[]string `json:"problems,omitempty"`
}

// lastRuns holds the latest run per job, null when the job never ran.
type lastRuns struct {
	Minor  *lastRun `json:"minor"`
	Major  *lastRun `json:"major"`
	Full   *lastRun `json:"full"`
	Expiry *lastRun `json:"expiry"`
}

// lastRun is the latest run of one type as it is, whatever its status. The finish time is null
// while it runs; the process id is what cancelling or opening the run needs.
type lastRun struct {
	Status     string `json:"status"`
	FinishTime *int64 `json:"finishTime"`
	ProcessID  string `json:"processId"`
}

// health is the table's stored health: the assessment of the last checked snapshot, nil while the
// health job has not looked at the table yet.
func (t *table) health() *assessment {
	if !t.checked() {
		return nil
	}
	a := assess(&t.last().c, sizesOf(t.props))
	return &a
}

func (t *table) row(withProblems bool) tableRow {
	row := tableRow{
		Catalog: t.catalog, DB: t.db, Table: t.name,
		HealthStatus:      tierNotDetermined,
		DataSize:          t.last().c.dataBytes(),
		OlakeCreated:      t.olakeCreated(),
		OptimizingEnabled: t.optimizingEnabled(),
		CleanupEnabled:    t.cleanupEnabled(),
	}
	row.LastRuns = lastRuns{
		Minor: t.lastRun(kindMinor), Major: t.lastRun(kindMajor), Full: t.lastRun(kindFull), Expiry: t.lastRun(kindExpiry),
	}
	h := t.health()
	if h != nil {
		row.HealthScore, row.HealthStatus = &h.score, h.tier
	}
	if withProblems {
		problems := []string{}
		if h != nil {
			problems = h.problems()
		}
		row.Problems = &problems
	}
	return row
}

// lastRun returns the newest run of a kind, skipped and running ones included.
func (t *table) lastRun(kind string) *lastRun {
	for i := len(t.runs) - 1; i >= 0; i-- {
		r := t.runs[i]
		if r.kind != kind {
			continue
		}
		last := &lastRun{Status: r.status, ProcessID: r.id}
		if r.status != statusRunning {
			finished := millis(r.finish)
			last.FinishTime = &finished
		}
		return last
	}
	return nil
}

// problems are the checks that are Warning or Critical, worst first.
func (a *assessment) problems() []string {
	flagged := make([]checkResult, 0, len(a.checks))
	for i := range a.checks {
		if a.checks[i].Status != levelOK {
			flagged = append(flagged, a.checks[i])
		}
	}
	sort.SliceStable(flagged, func(i, j int) bool {
		if flagged[i].Status != flagged[j].Status {
			return flagged[i].Status == levelCritical
		}
		return flagged[i].PointsLost > flagged[j].PointsLost
	})
	names := make([]string, len(flagged))
	for i := range flagged {
		names[i] = flagged[i].Check
	}
	return names
}

// tableFilter is the validated query of GET /tables.
type tableFilter struct {
	catalogs, statuses []string
	search             string
	optimizing         *bool
	source             string
	sortBy             string
	descending         bool
	problems           bool
}

func parseTableFilter(r *http.Request) (*tableFilter, error) {
	q := r.URL.Query()
	filter := &tableFilter{
		catalogs: listParam(q, "catalog"),
		statuses: listParam(q, "status"),
		search:   strings.ToLower(strings.TrimSpace(q.Get("search"))),
		source:   q.Get("source"),
		sortBy:   q.Get("sort"),
	}
	for _, status := range filter.statuses {
		if !slices.Contains([]string{tierHealthy, levelWarning, levelCritical}, status) {
			return nil, fmt.Errorf("invalid status: %s", status)
		}
	}
	switch q.Get("optimizing") {
	case "":
	case "true", "false":
		enabled := q.Get("optimizing") == "true"
		filter.optimizing = &enabled
	default:
		return nil, fmt.Errorf("invalid optimizing: %s", q.Get("optimizing"))
	}
	if !slices.Contains([]string{"", sourceOLake, sourceExternal}, filter.source) {
		return nil, fmt.Errorf("invalid source: %s", filter.source)
	}
	if filter.sortBy == "" {
		filter.sortBy = sortHealthScore
	}
	if filter.sortBy != sortHealthScore && filter.sortBy != sortDataSize {
		return nil, fmt.Errorf("invalid sort: %s", filter.sortBy)
	}
	switch q.Get("order") {
	case "", "asc":
	case "desc":
		filter.descending = true
	default:
		return nil, fmt.Errorf("invalid order: %s", q.Get("order"))
	}
	switch q.Get("include") {
	case "":
	case includeProblems:
		filter.problems = true
	default:
		return nil, fmt.Errorf("invalid include: %s", q.Get("include"))
	}
	return filter, nil
}

func (filter *tableFilter) matches(row *tableRow) bool {
	switch {
	case len(filter.catalogs) > 0 && !slices.Contains(filter.catalogs, row.Catalog):
		return false
	case filter.search != "" && !strings.Contains(strings.ToLower(row.DB+"."+row.Table), filter.search):
		return false
	case len(filter.statuses) > 0 && !slices.Contains(filter.statuses, row.HealthStatus):
		return false
	case filter.optimizing != nil && *filter.optimizing != row.OptimizingEnabled:
		return false
	case filter.source == sourceOLake && !row.OlakeCreated, filter.source == sourceExternal && row.OlakeCreated:
		return false
	}
	return true
}

// less orders two rows: by score or size in the asked direction, tables not checked yet last, and
// ties by catalog.db.table so pages stay stable.
func (filter *tableFilter) less(a, b *tableRow) bool {
	byName := a.Catalog+"."+a.DB+"."+a.Table < b.Catalog+"."+b.DB+"."+b.Table
	x, y := a.DataSize, b.DataSize
	if filter.sortBy == sortHealthScore {
		if a.HealthScore == nil || b.HealthScore == nil {
			if (a.HealthScore == nil) != (b.HealthScore == nil) {
				return b.HealthScore == nil
			}
			return byName
		}
		x, y = int64(*a.HealthScore), int64(*b.HealthScore)
	}
	if x == y {
		return byName
	}
	if filter.descending {
		return x > y
	}
	return x < y
}

// API 2: GET /tables, one paged list across every catalog.
func (f *fusion) listTables(w http.ResponseWriter, r *http.Request) {
	pageNo, size, err := paging(r.URL.Query(), 50, maxPageSize)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}
	filter, err := parseTableFilter(r)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}

	rows := make([]tableRow, 0, len(f.tables))
	for _, t := range f.tables {
		if row := t.row(filter.problems); filter.matches(&row) {
			rows = append(rows, row)
		}
	}
	sort.Slice(rows, func(i, j int) bool { return filter.less(&rows[i], &rows[j]) })
	ok(w, pageOf(rows, pageNo, size))
}
