package mock

import (
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	historyDays   = 7
	historyWindow = historyDays * 24 * time.Hour
	// how long the run in flight has been going when the server starts
	runningFor = 3 * time.Minute

	producerIngestion = "INGESTION"
	producerOptimize  = "OPTIMIZE"
	opAppend          = "append"
	opOverwrite       = "overwrite"
	opReplace         = "replace"

	// rough sizes of one delete row, to turn delete rows into delete file bytes
	eqDeleteRowBytes  = 24
	posDeleteRowBytes = 12
)

// point is one committed snapshot together with the health stored for it. The health history, the
// snapshot list and the runs' before / after are all read from these, so they cannot disagree.
type point struct {
	at         time.Time
	snapshotID int64
	operation  string
	producer   string
	c          counts
	score      int
	// what this snapshot changed
	addedFiles, deletedFiles int64 // data files
	addedDeleteFiles         int64
	addedRecords, addedBytes int64
	run                      *run // the compaction run that committed it, nil for ingestion
}

func (pt *point) id() string { return strconv.FormatInt(pt.snapshotID, 10) }

// simulate replays the last 7 days: an ingestion commit every commitEvery and the scheduled runs
// in between. It leaves the table with its points, runs and current counters.
func (t *table) simulate(now time.Time) {
	p := t.p
	t.cur = p.startCounts(sizesOf(t.props))
	plans := t.planRuns(now.Add(-historyWindow), now)

	// the last commit lands a little before now, the first one just inside the window
	lag := time.Duration(t.rng.Int64N(int64(p.commitEvery/time.Second))) * time.Second
	commits := int64((historyWindow - lag) / p.commitEvery)
	first := now.Add(-lag - time.Duration(commits)*p.commitEvery)
	quietFrom := now.Add(-time.Duration(p.quietLastHours) * time.Hour)

	var state runState
	next := 0
	for at := first; !at.After(now); at = at.Add(p.commitEvery) {
		for ; next < len(plans) && plans[next].finish().Before(at); next++ {
			t.execute(&plans[next], &state)
		}
		if p.quietLastHours > 0 && at.After(quietFrom) {
			continue
		}
		t.ingest(at)
		state.commits++
	}
	for ; next < len(plans); next++ {
		t.execute(&plans[next], &state)
	}
	if p.running {
		t.beginRun(kindMinor, now.Add(-runningFor))
	}

	if p.unchecked {
		t.firstChecked = len(t.points)
		return
	}
	// the health job scores a new snapshot within a minute; delete rows and snapshot age are
	// re-read from metadata once a day, so a table without writes is still checked daily
	t.checkedAt = t.last().at.Add(time.Duration(20+t.rng.IntN(35)) * time.Second)
	if t.checkedAt.After(now) {
		t.checkedAt = now
	}
	for now.Sub(t.checkedAt) > 24*time.Hour {
		t.checkedAt = t.checkedAt.Add(24 * time.Hour)
	}
}

// beginRun adds a run that started at the given time and has not finished.
func (t *table) beginRun(kind string, start time.Time) {
	r := &run{id: runID(start, t.id, kind), kind: kind, start: start}
	r.begin(t.cur.plannedInput(kind))
	t.runs = append(t.runs, r)
}

// seconds, table and type make a run id unique across the service
func runID(start time.Time, tableID int, kind string) string {
	return strconv.FormatInt(start.Unix()*1000+int64(tableID*10+levelOfKind(kind)), 10)
}

// startCounts builds the table as it was 7 days ago from the profile's shares.
func (p *profile) startCounts(sz sizes) counts {
	total := int64(p.sizeGB * gb)
	fragmentBytes := int64(float64(total) * p.fragmentShare)
	undersizedBytes := int64(float64(total) * p.undersizedShare)

	var c counts
	c.write(fragmentBytes, int64(p.fragmentMB*mb), sz)
	c.write(undersizedBytes, sz.target*3/8, sz)
	c.write(total-fragmentBytes-undersizedBytes, sz.target*15/16, sz)
	c.records = total / p.rowBytes
	c.eqDeleteRows = int64(float64(c.records) * p.eqStart)
	c.posDeleteRows = int64(float64(c.records) * p.posStart)
	if c.eqDeleteRows > 0 {
		c.eqDeleteFiles = 1 + c.eqDeleteRows/500_000
	}
	if c.posDeleteRows > 0 {
		c.posDeleteFiles = 1 + c.posDeleteRows/2_000_000
	}
	c.expirable = p.expirableStart
	return c
}

// add puts n files of fileSize into the size band they belong to.
func (c *counts) add(n, fileSize int64, sz sizes) {
	switch {
	case fileSize <= sz.fragment:
		c.fragments += n
		c.fragmentBytes += n * fileSize
	case fileSize <= sz.minTarget:
		c.undersized += n
		c.undersizedBytes += n * fileSize
	default:
		c.fullFiles += n
		c.fullBytes += n * fileSize
	}
}

// write stores bytes as files of fileSize plus one smaller file for the remainder, and returns
// how many files that made.
func (c *counts) write(bytes, fileSize int64, sz sizes) int64 {
	if bytes <= 0 || fileSize <= 0 {
		return 0
	}
	files := bytes / fileSize
	c.add(files, fileSize, sz)
	if rest := bytes % fileSize; rest > 0 {
		c.add(1, rest, sz)
		files++
	}
	return files
}

func (c *counts) deleteBytes() int64 {
	return c.eqDeleteRows*eqDeleteRowBytes + c.posDeleteRows*posDeleteRowBytes
}

// ingest is one ingestion commit: new small data files and, on tables with updates, delete files.
func (t *table) ingest(at time.Time) {
	p, sz := t.p, sizesOf(t.props)
	c := &t.cur

	files := int64(p.files)
	if t.rng.Float64() < p.files-float64(files) {
		files++
	}
	files = max(files, 1)
	fileSize := int64(p.fileMB * (0.85 + 0.3*t.rng.Float64()) * mb)
	c.add(files, fileSize, sz)

	pt := point{at: at, operation: opAppend, producer: producerIngestion, addedFiles: files, addedBytes: files * fileSize}
	pt.addedRecords = pt.addedBytes / p.rowBytes
	c.records += pt.addedRecords

	// deletes grow with the table: a share of all rows per day, spread over the day's commits
	perCommit := float64(p.commitEvery) / float64(24*time.Hour)
	if p.eqPerDay > 0 {
		c.eqDeleteRows += int64(float64(c.records) * p.eqPerDay * perCommit)
		c.eqDeleteFiles++
		pt.addedDeleteFiles++
	}
	if p.posPerDay > 0 {
		c.posDeleteRows += int64(float64(c.records) * p.posPerDay * perCommit)
		c.posDeleteFiles++
		pt.addedDeleteFiles++
	}
	if pt.addedDeleteFiles > 0 {
		pt.operation = opOverwrite
	}
	t.record(&pt)
}

// record commits the current counters as a new snapshot and scores it. Every new snapshot pushes
// one old snapshot past the keep time.
func (t *table) record(pt *point) {
	t.cur.expirable++
	pt.c = t.cur
	pt.score = t.cur.score(sizesOf(t.props).target)
	pt.snapshotID = 1e18 + t.rng.Int64N(8e18)
	t.points = append(t.points, *pt)
}

// plan is one cron firing, decided before the replay starts.
type plan struct {
	kind       string
	start      time.Time
	duration   time.Duration
	failReason string // set when the run is going to fail
}

func (pl *plan) finish() time.Time { return pl.start.Add(pl.duration) }

// runState is what decides whether a cron firing has anything to do.
type runState struct {
	commits  int    // ingestion commits so far
	covered  int    // commits at the time of the last run that did work
	lastKind string // that run's type
}

var failReasons = []string{
	"optimizer task failed: java.lang.OutOfMemoryError: Java heap space",
	"failed to commit optimizing process: org.apache.iceberg.exceptions.CommitFailedException: Cannot commit: stale table metadata",
	"optimizer task failed: software.amazon.awssdk.services.s3.model.S3Exception: Access Denied (Service: S3, Status Code: 403)",
}

// planRuns lists the cron firings in (from, to] with their durations. When two compaction crons
// fire in the same minute Fusion schedules only the higher level, so does this.
func (t *table) planRuns(from, to time.Time) []plan {
	p := t.p
	var plans []plan
	if p.optimizing {
		taken := map[int64]bool{}
		for _, job := range []struct{ kind, cron string }{{kindFull, p.full}, {kindMajor, p.major}, {kindMinor, p.minor}} {
			for _, at := range firings(job.cron, from, to) {
				if !taken[at.Unix()] {
					taken[at.Unix()] = true
					plans = append(plans, plan{kind: job.kind, start: at})
				}
			}
		}
	}
	if p.cleanup {
		for _, at := range firings(p.expiry, from, to) {
			plans = append(plans, plan{kind: kindExpiry, start: at})
		}
	}
	sort.SliceStable(plans, func(i, j int) bool { return plans[i].start.Before(plans[j].start) })

	// durations stay under half an hour so runs never overlap the next firing
	failFrom := to.Add(-time.Duration(p.failLastHours) * time.Hour)
	reason := failReasons[t.id%len(failReasons)]
	kept := plans[:0]
	for i := range plans {
		pl := &plans[i]
		switch pl.kind {
		case kindMinor:
			pl.duration = time.Duration(35+t.rng.IntN(200)) * time.Second
		case kindMajor:
			pl.duration = time.Duration(120+t.rng.IntN(600)) * time.Second
		case kindFull:
			pl.duration = time.Duration(480+t.rng.IntN(1020)) * time.Second
		default:
			pl.duration = time.Duration(3+t.rng.IntN(20)) * time.Second
		}
		failing := (p.failLastHours > 0 && !pl.start.Before(failFrom)) || (p.failFull && pl.kind == kindFull)
		if failing && pl.kind != kindExpiry {
			pl.failReason = reason
			pl.duration = time.Duration(30+t.rng.IntN(40)) * time.Second
		}
		// a run still in flight at start-up is left out
		if !pl.finish().After(to) {
			kept = append(kept, *pl)
		}
	}
	return kept
}

// execute applies one planned run at its finish time.
func (t *table) execute(pl *plan, state *runState) {
	if len(t.points) == 0 {
		return
	}
	r := &run{
		id:     runID(pl.start, t.id, pl.kind),
		kind:   pl.kind,
		start:  pl.start,
		finish: pl.finish(),
	}
	switch {
	case pl.kind == kindExpiry:
		t.expire(r)
	case pl.failReason != "":
		r.fail(pl.failReason, t.cur.plannedInput(pl.kind))
	case state.commits == state.covered && levelOfKind(pl.kind) <= levelOfKind(state.lastKind):
		r.skip(state.lastKind)
	default:
		// nothing to rewrite: Fusion plans no process, so there is no row
		if !t.compact(r) {
			return
		}
		state.covered, state.lastKind = state.commits, pl.kind
	}
	t.runs = append(t.runs, r)
}

// compact runs one compaction on the live counters and commits its replace snapshot.
func (t *table) compact(r *run) bool {
	sz := sizesOf(t.props)
	share := t.p.minorShare
	if share == 0 {
		share = 0.9 + 0.08*t.rng.Float64()
	}
	before := t.totals()

	var rw rewrite
	switch r.kind {
	case kindMinor:
		t.cur.minor(&rw, sz, share)
	case kindMajor:
		t.cur.major(&rw, sz, share)
	default:
		t.cur.full(&rw, sz)
	}
	if rw.inFiles+rw.eqFiles+rw.posFiles == 0 {
		return false
	}

	t.record(&point{
		at: r.finish, operation: opReplace, producer: producerOptimize,
		addedFiles: rw.outFiles, deletedFiles: rw.inFiles, addedDeleteFiles: rw.outDeleteFiles, addedBytes: rw.outBytes, run: r,
	})
	r.succeed(&rw, before, t.totals(), t.p.rowBytes)
	return true
}

// expire is a snapshot expiry run: it commits nothing, it only clears the snapshots past the keep time.
func (t *table) expire(r *run) {
	expired := t.cur.expirable
	retained := int64(historyWindow / t.p.commitEvery)
	t.cur.expirable = 0

	// expiry rewrites no file and commits no snapshot of its own, so it has no before / after:
	// what it did is in the summary
	r.status = statusSuccess
	r.tasks, r.successTasks = 1, 1
	r.summary = map[string]string{
		"snapshotsBefore":   strconv.FormatInt(retained+expired, 10),
		"snapshotsRetained": strconv.FormatInt(retained, 10),
		"snapshotsExpired":  strconv.FormatInt(expired, 10),
	}
}

// totals are the table totals at the latest snapshot, the before / after of a run.
func (t *table) totals() *runTotals {
	pt := t.last()
	return &runTotals{
		Score: pt.score, SnapshotID: pt.id(),
		DataFiles: pt.c.dataFiles(), SmallFiles: pt.c.smallFiles(), DataSize: pt.c.dataBytes(),
		EqualityDeleteFiles: pt.c.eqDeleteFiles, PositionDeleteFiles: pt.c.posDeleteFiles, Records: pt.c.records,
	}
}

// plannedInput is what a run of this type would read: fragments for a lite run, undersized files
// too for a medium one, everything for a full one.
func (c *counts) plannedInput(kind string) fileStats {
	files, size := c.fragments+c.eqDeleteFiles+c.posDeleteFiles, c.fragmentBytes+c.deleteBytes()
	if kind != kindMinor {
		files += c.undersized
		size += c.undersizedBytes
	}
	if kind == kindFull {
		files += c.fullFiles
		size += c.fullBytes
	}
	return statsOf(files, size)
}

// rewrite is what one compaction read and wrote.
type rewrite struct {
	inFiles, inBytes              int64 // data files rewritten
	outFiles, outBytes            int64
	eqFiles, eqRows               int64 // delete files consumed
	posFiles, posRows             int64
	outDeleteFiles, outDeleteRows int64
}

// take removes a share of one size band and returns what was removed; fewer than two files are
// not worth a rewrite.
func take(files, bytes *int64, share float64) (n, size int64) {
	n = int64(float64(*files) * share)
	if n < 2 {
		return 0, 0
	}
	size = *bytes
	if n < *files {
		size = *bytes / *files * n
	}
	*files -= n
	*bytes -= size
	return n, size
}

// minor (Lite) merges fragments and turns equality deletes into position deletes. It reaches only
// share of them: a lite run works on the partitions it picks.
func (c *counts) minor(rw *rewrite, sz sizes, share float64) {
	if n, size := take(&c.fragments, &c.fragmentBytes, share); n > 0 {
		// most merged bytes fill target-size files; the rest ends up as medium files, because a
		// partition rarely has enough fragments for a whole file
		medium := size * 3 / 10
		rw.inFiles += n
		rw.inBytes += size
		rw.outFiles += c.write(size-medium, sz.target, sz) + c.write(medium, sz.target*3/8, sz)
		rw.outBytes += size
	}
	if c.eqDeleteFiles > 0 {
		files := max(int64(float64(c.eqDeleteFiles)*share), 1)
		rows := c.eqDeleteRows / c.eqDeleteFiles * files
		if files == c.eqDeleteFiles {
			rows = c.eqDeleteRows
		}
		written := max(files/8, 1)
		c.eqDeleteFiles -= files
		c.eqDeleteRows -= rows
		c.posDeleteFiles += written
		c.posDeleteRows += rows
		rw.eqFiles += files
		rw.eqRows += rows
		rw.outDeleteFiles += written
		rw.outDeleteRows += rows
	}
}

// major (Medium) does a lite run's work and also merges undersized files and applies the position
// deletes, by rewriting the files they point into.
func (c *counts) major(rw *rewrite, sz sizes, share float64) {
	if n, size := take(&c.undersized, &c.undersizedBytes, 0.95); n > 0 {
		rw.inFiles += n
		rw.inBytes += size
		rw.outFiles += c.write(size, sz.target, sz)
		rw.outBytes += size
	}
	if c.posDeleteFiles > 0 && c.fullFiles > 0 {
		deleted := ratio(c.posDeleteRows, c.records)
		touched := min(max(int64(float64(c.fullFiles)*4*deleted), 1), c.fullFiles)
		size := c.fullBytes
		if touched < c.fullFiles {
			size = c.fullBytes / c.fullFiles * touched
		}
		dropped := min(int64(float64(c.dataBytes())*deleted), size/2)
		c.fullFiles -= touched
		c.fullBytes -= size
		rw.inFiles += touched
		rw.inBytes += size
		rw.outFiles += c.write(size-dropped, sz.target, sz)
		rw.outBytes += size - dropped
		rw.posFiles, rw.posRows = c.posDeleteFiles, c.posDeleteRows
		c.records -= min(c.posDeleteRows, c.records/2)
		c.posDeleteFiles, c.posDeleteRows = 0, 0
	}
	c.minor(rw, sz, share)
}

// full rewrites the whole table at the target size and drops every deleted row.
func (c *counts) full(rw *rewrite, sz sizes) {
	deleted := min(c.eqDeleteRows+c.posDeleteRows, c.records/2)
	kept := c.dataBytes() - int64(float64(c.dataBytes())*ratio(deleted, c.records))
	*rw = rewrite{
		inFiles: c.dataFiles(), inBytes: c.dataBytes(),
		eqFiles: c.eqDeleteFiles, eqRows: c.eqDeleteRows, posFiles: c.posDeleteFiles, posRows: c.posDeleteRows,
		outBytes: kept,
	}
	*c = counts{records: c.records - deleted, expirable: c.expirable}
	rw.outFiles = c.write(kept, sz.target, sz)
}

// cronField is one field of the cron subset the seeded tables use: any value, a step or one value.
type cronField struct{ step, value int }

func parseCronField(spec string) (cronField, bool) {
	if spec == "*" {
		return cronField{value: -1}, true
	}
	if rest, ok := strings.CutPrefix(spec, "*/"); ok {
		step, err := strconv.Atoi(rest)
		return cronField{step: step, value: -1}, err == nil && step > 0
	}
	value, err := strconv.Atoi(spec)
	return cronField{value: value}, err == nil
}

func (f cronField) matches(v int) bool {
	if f.step > 0 {
		return v%f.step == 0
	}
	return f.value < 0 || f.value == v
}

// firings returns the minutes in (from, to] at which a "minute hour * * weekday" cron fires, in
// UTC. Crons outside that subset never fire here.
func firings(cron string, from, to time.Time) []time.Time {
	fields := strings.Fields(cron)
	if len(fields) != 5 || fields[2] != "*" || fields[3] != "*" {
		return nil
	}
	minute, okMinute := parseCronField(fields[0])
	hour, okHour := parseCronField(fields[1])
	weekday, okWeekday := parseCronField(fields[4])
	if !okMinute || !okHour || !okWeekday {
		return nil
	}

	var times []time.Time
	for at := from.UTC().Truncate(time.Minute).Add(time.Minute); !at.After(to); at = at.Add(time.Minute) {
		if minute.matches(at.Minute()) && hour.matches(at.Hour()) && weekday.matches(int(at.Weekday())) {
			times = append(times, at)
		}
	}
	return times
}
