package mock

import (
	"net/http"
	"slices"
)

// overviewSummary is GET /overview/summary (API 1): today's counts plus the health block.
type overviewSummary struct {
	CatalogCnt     int            `json:"catalogCnt"`
	TableCnt       int            `json:"tableCnt"`
	TableTotalSize int64          `json:"tableTotalSize"`
	TotalCPU       int            `json:"totalCpu"`
	TotalMemory    int            `json:"totalMemory"`
	Health         overviewHealth `json:"health"`
}

type overviewHealth struct {
	Healthy       int `json:"healthy"`
	Warning       int `json:"warning"`
	Critical      int `json:"critical"`
	OptimizingOff int `json:"optimizingOff"`
	// the oldest check among the counted tables, null when none was checked yet
	CheckedAt *int64 `json:"checkedAt"`
}

// API 1: every count covers only the catalogs in ?catalog= when it is sent.
func (f *fusion) getOverviewSummary(w http.ResponseWriter, r *http.Request) {
	only := listParam(r.URL.Query(), "catalog")
	included := func(name string) bool { return len(only) == 0 || slices.Contains(only, name) }

	// the optimizer group's resources; existing fields the UI does not draw
	summary := overviewSummary{TotalCPU: 16, TotalMemory: 65536}
	for _, c := range f.catalogs {
		if included(c.Name) {
			summary.CatalogCnt++
		}
	}
	for _, t := range f.tables {
		if !included(t.catalog) {
			continue
		}
		summary.TableCnt++
		summary.TableTotalSize += t.last().c.dataBytes()
		if !t.optimizingEnabled() {
			summary.Health.OptimizingOff++
		}
		h := t.health()
		if h == nil {
			continue
		}
		switch h.tier {
		case tierHealthy:
			summary.Health.Healthy++
		case levelWarning:
			summary.Health.Warning++
		default:
			summary.Health.Critical++
		}
		if checkedAt := millis(t.checkedAt); summary.Health.CheckedAt == nil || checkedAt < *summary.Health.CheckedAt {
			summary.Health.CheckedAt = &checkedAt
		}
	}
	ok(w, summary)
}
