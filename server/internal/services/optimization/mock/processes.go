package mock

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"time"
)

// Fusion's process types and statuses
const (
	kindMinor  = "MINOR"
	kindMajor  = "MAJOR"
	kindFull   = "FULL"
	kindExpiry = "EXPIRY"

	statusSuccess = "SUCCESS"
	statusFailed  = "FAILED"
	statusSkipped = "SKIPPED"
	statusRunning = "RUNNING"
	statusClosed  = "CLOSED" // cancelled
)

var runKinds = []string{kindMinor, kindMajor, kindFull, kindExpiry}

// levelOfKind orders the run types: a higher compaction level covers the work of the lower ones.
func levelOfKind(kind string) int {
	return slices.Index(runKinds, kind) + 1
}

// run is one row of the optimizing-processes list: a compaction or a snapshot expiry.
type run struct {
	id            string
	kind          string
	status        string
	start, finish time.Time
	failReason    string // why it failed, or why it was skipped
	tasks         int
	successTasks  int
	input, output fileStats
	summary       map[string]string
	before, after *runTotals // only on a compaction that succeeded
}

// FilesStatistics in Fusion
type fileStats struct {
	FileCnt     int64 `json:"fileCnt"`
	TotalSize   int64 `json:"totalSize"`
	AverageSize int64 `json:"averageSize"`
}

func statsOf(files, size int64) fileStats {
	stats := fileStats{FileCnt: files, TotalSize: size}
	if files > 0 {
		stats.AverageSize = size / files
	}
	return stats
}

// runTotals are the score and table totals before or after a run (API 5).
type runTotals struct {
	Score               int    `json:"score"`
	SnapshotID          string `json:"snapshotId"`
	DataFiles           int64  `json:"dataFiles"`
	SmallFiles          int64  `json:"smallFiles"`
	DataSize            int64  `json:"dataSize"`
	EqualityDeleteFiles int64  `json:"equalityDeleteFiles"`
	PositionDeleteFiles int64  `json:"positionDeleteFiles"`
	Records             int64  `json:"records"`
}

func (r *run) succeed(rw *rewrite, before, after *runTotals, rowBytes int64) {
	inDeleteBytes := rw.eqRows*eqDeleteRowBytes + rw.posRows*posDeleteRowBytes
	outDeleteBytes := rw.outDeleteRows * posDeleteRowBytes

	r.status = statusSuccess
	r.before, r.after = before, after
	r.input = statsOf(rw.inFiles+rw.eqFiles+rw.posFiles, rw.inBytes+inDeleteBytes)
	r.output = statsOf(rw.outFiles+rw.outDeleteFiles, rw.outBytes+outDeleteBytes)
	r.tasks = int(min(max(r.input.FileCnt/40, 1), 48))
	r.successTasks = r.tasks
	n := func(v int64) string { return strconv.FormatInt(v, 10) }
	r.summary = map[string]string{
		"input-data-files(rewrite)":     n(rw.inFiles),
		"input-data-size(rewrite)":      n(rw.inBytes),
		"input-data-records(rewrite)":   n(rw.inBytes / rowBytes),
		"input-equality-delete-files":   n(rw.eqFiles),
		"input-equality-delete-size":    n(rw.eqRows * eqDeleteRowBytes),
		"input-equality-delete-records": n(rw.eqRows),
		"input-position-delete-files":   n(rw.posFiles),
		"input-position-delete-size":    n(rw.posRows * posDeleteRowBytes),
		"input-position-delete-records": n(rw.posRows),
		"output-data-files":             n(rw.outFiles),
		"output-data-size":              n(rw.outBytes),
		"output-data-records":           n(rw.outBytes / rowBytes),
		"output-delete-files":           n(rw.outDeleteFiles),
		"output-delete-size":            n(outDeleteBytes),
		"output-delete-records":         n(rw.outDeleteRows),
	}
}

// fail leaves the table untouched: a failed run got as far as planning its input and commits nothing.
func (r *run) fail(reason string, planned fileStats) {
	r.status = statusFailed
	r.failReason = reason
	r.input = planned
	r.tasks = int(min(max(planned.FileCnt/40, 2), 48))
	r.successTasks = r.tasks - 1
	r.summary = map[string]string{}
}

// skip is the row Fusion records when a cron fires and no snapshot arrived since the last run
// that covers it.
func (r *run) skip(lastKind string) {
	r.status = statusSkipped
	r.finish = r.start
	r.failReason = fmt.Sprintf("cron fired for %s but snapshot unchanged since last %s optimization — no new data to process", r.kind, lastKind)
	r.summary = map[string]string{"skipReason": r.failReason, "optimizingType": r.kind}
}

// processInfo is Fusion's OptimizingProcessInfo plus the contract's before / after.
type processInfo struct {
	TableID        int               `json:"tableId"`
	CatalogName    string            `json:"catalogName"`
	DBName         string            `json:"dbName"`
	TableName      string            `json:"tableName"`
	ProcessID      string            `json:"processId"`
	OptimizingType string            `json:"optimizingType"`
	Status         string            `json:"status"`
	StartTime      int64             `json:"startTime"`
	FinishTime     int64             `json:"finishTime"`
	Duration       int64             `json:"duration"`
	FailReason     *string           `json:"failReason"`
	TotalTasks     int               `json:"totalTasks"`
	SuccessTasks   int               `json:"successTasks"`
	RunningTasks   int               `json:"runningTasks"`
	InputFiles     fileStats         `json:"inputFiles"`
	OutputFiles    fileStats         `json:"outputFiles"`
	Summary        map[string]string `json:"summary"`
	Before         *runTotals        `json:"before"`
	After          *runTotals        `json:"after"`
}

// processInfo renders a run; now is only read for a run still in flight, whose duration is the
// time since it started.
func (t *table) processInfo(r *run, now time.Time) processInfo {
	info := processInfo{
		TableID: t.id, CatalogName: t.catalog, DBName: t.db, TableName: t.name,
		ProcessID: r.id, OptimizingType: r.kind, Status: r.status,
		StartTime: millis(r.start), FinishTime: millis(r.finish), Duration: r.finish.Sub(r.start).Milliseconds(),
		TotalTasks: r.tasks, SuccessTasks: r.successTasks,
		InputFiles: r.input, OutputFiles: r.output, Summary: r.summary,
		Before: r.before, After: r.after,
	}
	if r.status == statusRunning {
		info.FinishTime, info.Duration = 0, now.Sub(r.start).Milliseconds()
		info.RunningTasks = r.tasks - r.successTasks
	}
	if r.failReason != "" {
		info.FailReason = &r.failReason
	}
	return info
}

// API 5: GET .../{table}/optimizing-processes, newest first.
func (f *fusion) listProcesses(w http.ResponseWriter, r *http.Request, t *table) {
	q := r.URL.Query()
	pageNo, size, err := paging(q, 20, 0)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}
	kinds := listParam(q, "type")
	for _, kind := range kinds {
		if !slices.Contains(runKinds, kind) {
			fail(w, codeBadRequest, "invalid type: %s", kind)
			return
		}
	}
	statuses := listParam(q, "status")
	days, err := intParam(q, "days", 0)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}
	since := f.start.Add(-time.Duration(days) * 24 * time.Hour)

	if processID := q.Get("processId"); processID != "" {
		for _, proc := range t.runs {
			if proc.id == processID {
				ok(w, page[processInfo]{List: []processInfo{t.processInfo(proc, f.now())}, Total: 1})
				return
			}
		}
		fail(w, codeNotFound, "optimizing process %s not found for table %s", processID, t.fullName())
		return
	}

	var matched []*run
	for i := len(t.runs) - 1; i >= 0; i-- {
		proc := t.runs[i]
		if (len(kinds) == 0 || slices.Contains(kinds, proc.kind)) &&
			(len(statuses) == 0 || slices.Contains(statuses, proc.status)) &&
			(days == 0 || !proc.start.Before(since)) {
			matched = append(matched, proc)
		}
	}

	from, to := window(len(matched), pageNo, size)
	list := make([]processInfo, 0, to-from)
	for _, proc := range matched[from:to] {
		list = append(list, t.processInfo(proc, f.now()))
	}
	ok(w, page[processInfo]{List: list, Total: len(matched)})
}

// begin marks a run still in flight: its input is planned and some of its tasks are done.
func (r *run) begin(planned fileStats) {
	r.status = statusRunning
	r.input = planned
	r.tasks = int(min(max(planned.FileCnt/40, 2), 48))
	r.successTasks = r.tasks / 2
	r.summary = map[string]string{}
}

// cancel closes a run in flight, as Fusion does; any other run is left as it is.
func (f *fusion) cancelProcess(w http.ResponseWriter, r *http.Request, t *table) {
	processID := r.PathValue("processId")
	for _, proc := range t.runs {
		if proc.id != processID {
			continue
		}
		if proc.status == statusRunning {
			proc.status, proc.finish = statusClosed, f.now()
			proc.failReason = "cancelled by user"
		}
		ok(w, nil)
		return
	}
	fail(w, codeNotFound, "optimizing process %s not found for table %s", processID, t.fullName())
}
