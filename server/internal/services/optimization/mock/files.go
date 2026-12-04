package mock

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"time"
)

const (
	fileTypeData      = "BASE_FILE"
	fileTypeEqDelete  = "EQ_DELETE_FILE"
	fileTypePosDelete = "POS_DELETE_FILE"

	sortFileSize = "fileSize"
	orderAsc     = "asc"
	orderDesc    = "desc"
)

// fileInfo is Fusion's PartitionFileBaseInfo plus the contract's records.
type fileInfo struct {
	CommitID   string  `json:"commitId"`
	FileType   string  `json:"fileType"`
	CommitTime int64   `json:"commitTime"`
	Size       string  `json:"size"`
	Partition  string  `json:"partition"`
	SpecID     int     `json:"specId"`
	Path       string  `json:"path"`
	File       string  `json:"file"`
	FileSize   int64   `json:"fileSize"`
	Operation  *string `json:"operation"`
	Records    int64   `json:"records"`
}

// fileBand is a run of live files of one kind in the listing: count files averaging size bytes,
// each kept inside [lo, hi], written within the last days days.
type fileBand struct {
	fileType    string
	count, size int64
	lo, hi      int64
	days        uint64
	bytesPerRow int64
	nameSuffix  string
}

// fileBands lays the table's live files out in a fixed order: data files from the smallest band
// up, then equality and position delete files. Files are never materialised; file i is derived
// from the counters, so even 100,000 files cost nothing until a page asks for them.
func (t *table) fileBands() []fileBand {
	c, sz := &t.last().c, sizesOf(t.props)
	average := func(bytes, files int64) int64 { return bytes / max(files, 1) }
	return []fileBand{
		{fileType: fileTypeData, count: c.fragments, size: average(c.fragmentBytes, c.fragments), lo: 4 << 10, hi: sz.fragment, days: 3, bytesPerRow: t.p.rowBytes},
		{fileType: fileTypeData, count: c.undersized, size: average(c.undersizedBytes, c.undersized), lo: sz.fragment + 1, hi: sz.minTarget, days: 14, bytesPerRow: t.p.rowBytes},
		{fileType: fileTypeData, count: c.fullFiles, size: average(c.fullBytes, c.fullFiles), lo: sz.minTarget + 1, hi: sz.target * 5 / 4, days: 90, bytesPerRow: t.p.rowBytes},
		{fileType: fileTypeEqDelete, count: c.eqDeleteFiles, size: average(c.eqDeleteRows*eqDeleteRowBytes, c.eqDeleteFiles), lo: 1 << 10, hi: 64 << 20, days: 2, bytesPerRow: eqDeleteRowBytes, nameSuffix: "-deletes"},
		{fileType: fileTypePosDelete, count: c.posDeleteFiles, size: average(c.posDeleteRows*posDeleteRowBytes, c.posDeleteFiles), lo: 1 << 10, hi: 64 << 20, days: 2, bytesPerRow: posDeleteRowBytes, nameSuffix: "-deletes"},
	}
}

// mix is splitmix64: a cheap, stable hash that gives file i the same size and name on every call.
func mix(x uint64) uint64 {
	x += 0x9e3779b97f4a7c15
	x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9
	x = (x ^ (x >> 27)) * 0x94d049bb133111eb
	return x ^ (x >> 31)
}

// bandOf finds the band the index-th live file falls in.
func bandOf(bands []fileBand, index int64) *fileBand {
	band := &bands[0]
	offset := index
	for i := range bands {
		if band = &bands[i]; offset < band.count {
			break
		}
		offset -= band.count
	}
	return band
}

// fileSize is the size of the index-th live file: 0.6 to 1.4 times its band's average, kept
// inside the band.
func (t *table) fileSize(bands []fileBand, index int64) int64 {
	band := bandOf(bands, index)
	hash := mix(t.seed + uint64(index))
	return min(max(int64(float64(band.size)*(0.6+0.8*float64(hash>>11)/(1<<53))), band.lo), band.hi)
}

// file derives the index-th live file of the table.
func (t *table) file(bands []fileBand, index int64) fileInfo {
	band := bandOf(bands, index)
	hash := mix(t.seed + uint64(index))
	size := t.fileSize(bands, index)
	age := time.Duration(hash>>20%(band.days*86400)) * time.Second
	commit := t.last().at.Add(-age).UTC()
	partition := fmt.Sprintf("%s=%s", t.partition().Field, commit.Format(time.DateOnly))
	name := fmt.Sprintf("%05d-%08x%s.parquet", index%100000, uint32(hash), band.nameSuffix)

	return fileInfo{
		CommitID:   strconv.FormatInt(millis(commit), 10),
		FileType:   band.fileType,
		CommitTime: millis(commit),
		Size:       formatBytes(size),
		Partition:  partition,
		Path:       fmt.Sprintf("%s/data/%s/%s", t.location, partition, name),
		File:       name,
		FileSize:   size,
		Records:    max(size/band.bytesPerRow, 1),
	}
}

// fileOrder returns the file indexes in listing order: as laid out, or by size when sorted.
// Only the sizes are worked out for the sort, so a page of a large table stays cheap.
func (t *table) fileOrder(bands []fileBand, total int64, descending, sorted bool) []int64 {
	order := make([]int64, total)
	for i := range order {
		order[i] = int64(i)
	}
	if !sorted {
		return order
	}
	sizes := make([]int64, total)
	for i := range sizes {
		sizes[i] = t.fileSize(bands, int64(i))
	}
	// ties keep the layout order, so pages stay stable
	sort.SliceStable(order, func(a, b int) bool {
		if descending {
			return sizes[order[a]] > sizes[order[b]]
		}
		return sizes[order[a]] < sizes[order[b]]
	})
	return order
}

// API 7: GET .../{table}/partitions/{partition}/files. Without specId the path's partition is
// ignored and the whole table is listed; with it only that partition's files are. sort=fileSize
// orders the list by size before the page is cut, largest first unless order=asc.
func (f *fusion) listFiles(w http.ResponseWriter, r *http.Request, t *table) {
	q := r.URL.Query()
	pageNo, size, err := paging(q, 20, 0)
	if err != nil {
		fail(w, codeBadRequest, "%s", err)
		return
	}
	sortBy, order := q.Get("sort"), q.Get("order")
	if sortBy != "" && sortBy != sortFileSize {
		fail(w, codeBadRequest, "invalid sort: %s", sortBy)
		return
	}
	if order != "" && order != orderAsc && order != orderDesc {
		fail(w, codeBadRequest, "invalid order: %s", order)
		return
	}

	bands := t.fileBands()
	var total int64
	for i := range bands {
		total += bands[i].count
	}
	indexes := t.fileOrder(bands, total, order != orderAsc, sortBy == sortFileSize)

	if q.Get("specId") == "" {
		from, to := window(len(indexes), pageNo, size)
		list := make([]fileInfo, 0, to-from)
		for _, index := range indexes[from:to] {
			list = append(list, t.file(bands, index))
		}
		ok(w, page[fileInfo]{List: list, Total: len(indexes)})
		return
	}

	// one partition: there is no index per partition, so walk the files and keep its own
	var matched []fileInfo
	for _, index := range indexes {
		if file := t.file(bands, index); file.Partition == r.PathValue("partition") {
			matched = append(matched, file)
		}
	}
	ok(w, pageOf(matched, pageNo, size))
}
