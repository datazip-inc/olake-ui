package mock

import (
	"net/http"
	"strconv"
)

// snapshot is one row of GET .../{table}/snapshots, in today's shape.
type snapshot struct {
	SnapshotID             string            `json:"snapshotId"`
	FileCount              int64             `json:"fileCount"`
	FileSize               string            `json:"fileSize"`
	Records                int64             `json:"records"`
	CommitTime             int64             `json:"commitTime"`
	Operation              string            `json:"operation"`
	Producer               string            `json:"producer"`
	Summary                map[string]string `json:"summary"`
	RecordsSummaryForChart recordsChart      `json:"recordsSummaryForChart"`
	FilesSummaryForChart   filesChart        `json:"filesSummaryForChart"`
	OriginalFileSize       int64             `json:"originalFileSize"`
}

type recordsChart struct {
	TotalRecords     string `json:"total-records"`
	EqDeleteRecords  string `json:"eq-delete-records"`
	PosDeleteRecords string `json:"pos-delete-records"`
}

type filesChart struct {
	DeleteFiles string `json:"delete-files"`
	TotalFiles  string `json:"total-files"`
	DataFiles   string `json:"data-files"`
}

func (pt *point) snapshot() snapshot {
	n := func(v int64) string { return strconv.FormatInt(v, 10) }
	c := &pt.c
	deleteFiles := c.eqDeleteFiles + c.posDeleteFiles
	engine := "olake"
	if pt.producer == producerOptimize {
		engine = "spark"
	}

	return snapshot{
		SnapshotID: pt.id(),
		FileCount:  c.dataFiles() + deleteFiles,
		FileSize:   formatBytes(pt.addedBytes),
		Records:    c.records,
		CommitTime: millis(pt.at),
		Operation:  pt.operation,
		Producer:   pt.producer,
		// the Iceberg snapshot summary; Fusion renders its sizes as text
		Summary: map[string]string{
			"added-data-files":        n(pt.addedFiles),
			"deleted-data-files":      n(pt.deletedFiles),
			"added-records":           n(pt.addedRecords),
			"added-delete-files":      n(pt.addedDeleteFiles),
			"added-files-size":        formatBytes(pt.addedBytes),
			"total-records":           n(c.records),
			"total-data-files":        n(c.dataFiles()),
			"total-delete-files":      n(deleteFiles),
			"total-position-deletes":  n(c.posDeleteRows),
			"total-equality-deletes":  n(c.eqDeleteRows),
			"total-files-size":        formatBytes(c.dataBytes() + c.deleteBytes()),
			"changed-partition-count": "1",
			"engine-name":             engine,
		},
		RecordsSummaryForChart: recordsChart{TotalRecords: n(c.records), EqDeleteRecords: n(c.eqDeleteRows), PosDeleteRecords: n(c.posDeleteRows)},
		FilesSummaryForChart:   filesChart{DeleteFiles: n(deleteFiles), TotalFiles: n(c.dataFiles() + deleteFiles), DataFiles: n(c.dataFiles())},
		OriginalFileSize:       pt.addedBytes,
	}
}

// API 7: GET .../{table}/snapshots, newest first. The list is the simulated week's commits: older
// snapshots are past the 7 day keep time.
func (f *fusion) listSnapshots(w http.ResponseWriter, r *http.Request, t *table) {
	pageNo, size, err := paging(r.URL.Query(), 20, 0)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}
	total := len(t.points)
	from, to := window(total, pageNo, size)
	list := make([]snapshot, 0, to-from)
	for i := from; i < to; i++ {
		list = append(list, t.points[total-1-i].snapshot())
	}
	ok(w, page[snapshot]{List: list, Total: total})
}
