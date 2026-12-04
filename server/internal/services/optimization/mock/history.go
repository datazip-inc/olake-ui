package mock

import (
	"net/http"
	"sort"
	"time"
)

// healthHistory is GET .../{table}/health-history (API 4).
type healthHistory struct {
	Rules      rules          `json:"rules"`
	FailedRuns int            `json:"failedRuns"`
	Points     []historyPoint `json:"points"`
}

// historyPoint is the health at one checked snapshot.
type historyPoint struct {
	TS           int64       `json:"ts"`
	SnapshotID   string      `json:"snapshotId"`
	Operation    string      `json:"operation"`
	Producer     string      `json:"producer"`
	Score        int         `json:"score"`
	Checks       checkValues `json:"checks"`
	AddedFiles   int64       `json:"addedFiles"`
	DeletedFiles int64       `json:"deletedFiles"`
	Records      int64       `json:"records"`
	Run          *pointRun   `json:"run"`
}

// checkValues are the five check values at one snapshot: ratios, and a count for buildup.
type checkValues struct {
	Fragments       float64 `json:"FRAGMENTS"`
	Undersized      float64 `json:"UNDERSIZED_FILES"`
	EqualityDeletes float64 `json:"EQUALITY_DELETES"`
	PositionDeletes float64 `json:"POSITION_DELETES"`
	SnapshotBuildup int64   `json:"SNAPSHOT_BUILDUP"`
}

// pointRun marks a snapshot a compaction committed, with what the run changed.
type pointRun struct {
	ProcessID string     `json:"processId"`
	Type      string     `json:"type"`
	Before    fileTotals `json:"before"`
	After     fileTotals `json:"after"`
}

type fileTotals struct {
	DataFiles  int64 `json:"dataFiles"`
	SmallFiles int64 `json:"smallFiles"`
	DataSize   int64 `json:"dataSize"`
}

func fileTotalsOf(totals *runTotals) fileTotals {
	return fileTotals{DataFiles: totals.DataFiles, SmallFiles: totals.SmallFiles, DataSize: totals.DataSize}
}

func (pt *point) history() historyPoint {
	values := pt.c.values()
	hp := historyPoint{
		TS: millis(pt.at), SnapshotID: pt.id(), Operation: pt.operation, Producer: pt.producer, Score: pt.score,
		Checks: checkValues{
			Fragments: round4(values[idxFragments]), Undersized: round4(values[idxUndersized]),
			EqualityDeletes: round4(values[idxEquality]), PositionDeletes: round4(values[idxPosition]),
			SnapshotBuildup: pt.c.expirable,
		},
		AddedFiles: pt.addedFiles, DeletedFiles: pt.deletedFiles, Records: pt.c.records,
	}
	if pt.run != nil {
		hp.Run = &pointRun{
			ProcessID: pt.run.id, Type: pt.run.kind,
			Before: fileTotalsOf(pt.run.before), After: fileTotalsOf(pt.run.after),
		}
	}
	return hp
}

// API 4: one point per checked snapshot over the last 1, 3 or 7 days, oldest first. The range
// ends at server start, where the simulated week ends.
func (f *fusion) getHealthHistory(w http.ResponseWriter, r *http.Request, t *table) {
	days, err := intParam(r.URL.Query(), "days", historyDays)
	if err != nil || (days != 1 && days != 3 && days != historyDays) {
		fail(w, codeBadRequest, "invalid days: %s (1, 3 or 7)", r.URL.Query().Get("days"))
		return
	}
	since := f.start.Add(-time.Duration(days) * 24 * time.Hour)

	history := healthHistory{Rules: healthRules, Points: []historyPoint{}}
	// failed compaction runs commit nothing, so they have no point and are only counted
	for _, proc := range t.runs {
		if proc.status == statusFailed && proc.kind != kindExpiry && !proc.start.Before(since) {
			history.FailedRuns++
		}
	}
	from := sort.Search(len(t.points), func(i int) bool { return !t.points[i].at.Before(since) })
	for i := max(from, t.firstChecked); i < len(t.points); i++ {
		history.Points = append(history.Points, t.points[i].history())
	}
	ok(w, history)
}
