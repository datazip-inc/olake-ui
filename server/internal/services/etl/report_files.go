package etl

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/redact"
)

// Sizes of a report's files. The relay accepts at most 30 MiB of files in one report, and checks
// that each one is plain text.
const (
	// reportMaxBytes is also in the message of constants.ErrReportTooLarge.
	reportMaxBytes = 30 << 20
	// reportMaxLineBytes cuts longer log lines. A discover logs the whole catalog on one line, which
	// can be hundreds of MB, and the catalog is not part of a report.
	reportMaxLineBytes = 64 << 10

	// A sync's connector log can reach hundreds of MB, so a report has its head, a few windows from
	// the middle and its tail. A failure is usually near the end.
	excerptHeadBytes   = 2 << 20
	excerptTailBytes   = 8 << 20
	excerptWindowBytes = 512 << 10
	excerptWindows     = 3

	// File names in the report, as the relay posts them.
	reportConnectorLogName = "olake.log"
	reportWorkerLogName    = "worker.log"
	reportStateName        = "state.json"
)

// reportFile is one plain text file of a report.
type reportFile struct {
	name    string
	content []byte
}

// buildFiles reads the run's files that go in the report: report.json, the masked configs, stats,
// state and the logs. Credentials found in the configs are removed from the logs.
func buildFiles(ctx context.Context, run *reportRun, reportJSON []byte) ([]reportFile, error) {
	files := []reportFile{{name: reportFileName, content: reportJSON}}

	configNames := make([]string, 0, len(run.configs))
	for name := range run.configs {
		configNames = append(configNames, name)
	}
	slices.Sort(configNames)
	for _, name := range configNames {
		config, err := json.MarshalIndent(run.configs[name], "", "  ")
		if err != nil {
			return nil, fmt.Errorf("failed to encode %s: %s", name, err)
		}
		files = append(files, reportFile{name: name, content: config})
	}

	var connectorLog, workerLog []string
	for _, name := range run.files {
		switch {
		case strings.HasPrefix(name, "logs/sync_"):
			connectorLog = append(connectorLog, name)
		case strings.HasPrefix(name, "logs/"):
			workerLog = append(workerLog, name)
		default:
			content, err := storage.ReadFile(ctx, path.Join(run.dir, name))
			if err != nil {
				// Retention can remove a file after the report listed it.
				logger.Warnf("report: leaving out %s: %s", name, err)
				continue
			}
			if len(content) == 0 {
				// The relay refuses a report with an empty file, so leave it out, as an empty log is.
				continue
			}
			files = append(files, reportFile{name: name, content: content})
		}
	}

	logs := []struct {
		name    string
		parts   []string
		excerpt bool
	}{
		// The connector log can outgrow a report: a sync's reaches hundreds of MB, and a discover over a
		// large catalog logs several lines per table. A log that fits in the excerpt arrives whole.
		{reportConnectorLogName, connectorLog, true},
		{reportWorkerLogName, workerLog, false},
	}
	for _, log := range logs {
		if len(log.parts) == 0 {
			continue
		}
		content, err := readLog(ctx, run.dir, logParts(log.parts), log.excerpt)
		if err != nil {
			return nil, fmt.Errorf("failed to read %s: %w", log.name, err)
		}
		if len(content) > 0 {
			files = append(files, reportFile{name: log.name, content: []byte(redact.Text(string(content), run.secrets))})
		}
	}

	total := 0
	for i := range files {
		files[i].content = plainText(string(files[i].content))
		total += len(files[i].content)
	}
	if total > reportMaxBytes {
		return nil, constants.ErrReportTooLarge
	}
	return files, nil
}

// plainText makes text valid UTF-8 without control characters other than tab, line feed and
// carriage return, which the relay requires. A log can hold any byte a source row had, and logs
// read from pod output can hold terminal color codes. Invalid bytes become U+FFFD, and a control
// character is written out as its JSON escape, such as \u001b, so the evidence stays readable, a
// JSON file stays valid JSON, and nothing can drive the terminal of whoever prints the log.
func plainText(text string) []byte {
	text = strings.ToValidUTF8(text, "\uFFFD")
	out := make([]byte, 0, len(text))
	for _, r := range text {
		if unicode.IsControl(r) && r != '\t' && r != '\n' && r != '\r' {
			out = fmt.Appendf(out, "\\u%04x", r)
			continue
		}
		out = utf8.AppendRune(out, r)
	}
	return out
}

// logParts orders the files of one log, oldest first. Each sync folder holds lumberjack's rotated
// backups (olake-<time>.log.gz) and the live olake.log on NFS, or numbered chunks on S3. Names sort
// by time within a folder, except that the live file is the newest.
func logParts(names []string) []string {
	isLive := func(name string) bool {
		base := path.Base(name)
		return base == constants.SyncLogFileName || base == constants.WorkerLogFileName
	}
	sorted := slices.Clone(names)
	slices.SortFunc(sorted, func(a, b string) int {
		if dirA, dirB := path.Dir(a), path.Dir(b); dirA != dirB {
			return strings.Compare(dirA, dirB)
		}
		if isLive(a) != isLive(b) {
			if isLive(a) {
				return 1
			}
			return -1
		}
		return strings.Compare(a, b)
	})
	return sorted
}

// readLog reads a log from its parts in order, with lines over reportMaxLineBytes cut. With excerpt
// it keeps the head, a few windows from the middle and the tail; otherwise it keeps all of the log,
// up to what a report can hold.
func readLog(ctx context.Context, dir string, parts []string, excerpt bool) ([]byte, error) {
	var sink lineSink = &wholeLog{}
	if excerpt {
		sink = newLogExcerpt()
	}
	// A line that runs across two parts stays whole: its first half has no newline, so the second
	// half joins it.
	for _, part := range parts {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if err := readLogPart(ctx, path.Join(dir, part), sink); err != nil {
			return nil, err
		}
	}
	return sink.bytes(), nil
}

// readLogPart feeds one part of a log to sink. A part that is gone or unreadable is left out, and a
// part that fails partway through keeps the lines read before the error.
func readLogPart(ctx context.Context, relPath string, sink lineSink) error {
	file, size, err := openRunFile(ctx, relPath)
	if err != nil {
		logger.Warnf("report: leaving out %s: %s", relPath, err)
		return nil
	}
	defer file.Close()
	// A live log grows while it is read, so only the size it had when opened is read.
	reader := io.LimitReader(file, size)
	if strings.HasSuffix(relPath, ".gz") {
		gz, err := gzip.NewReader(reader)
		if err != nil {
			logger.Warnf("report: leaving out %s: %s", relPath, err)
			return nil
		}
		defer gz.Close()
		reader = gz
	}
	if err := readLines(reader, sink); err != nil {
		// A gzipped backup is cut short when the connector is killed while compressing it, and a read
		// can fail partway through. Failing the report would fail every retry too, so keep what was
		// read. Only a report that grows too large, or a cancelled one, fails.
		if errors.Is(err, constants.ErrReportTooLarge) || ctx.Err() != nil {
			return err
		}
		logger.Warnf("report: keeping what was read of %s: %s", relPath, err)
	}
	return nil
}

// lineSink takes a log's lines. A line keeps its newline; original is how many bytes it had in the
// log before it was cut.
type lineSink interface {
	add(line []byte, original int64) error
	bytes() []byte
}

// readLines feeds every line of r to sink, cutting lines longer than reportMaxLineBytes.
func readLines(r io.Reader, sink lineSink) error {
	br := bufio.NewReaderSize(r, reportMaxLineBytes)
	for {
		line, err := br.ReadSlice('\n')
		if errors.Is(err, bufio.ErrBufferFull) {
			// The rest of the line is skipped and only counted.
			kept := slices.Clone(line)
			skipped := int64(0)
			for errors.Is(err, bufio.ErrBufferFull) {
				var rest []byte
				rest, err = br.ReadSlice('\n')
				skipped += int64(len(rest))
			}
			if err != nil && !errors.Is(err, io.EOF) {
				return err
			}
			kept = fmt.Appendf(kept, " ... [OLake report: cut %d bytes from this line]\n", skipped)
			if addErr := sink.add(kept, int64(len(line))+skipped); addErr != nil {
				return addErr
			}
			if errors.Is(err, io.EOF) {
				return nil
			}
			continue
		}
		if len(line) > 0 {
			if addErr := sink.add(slices.Clone(line), int64(len(line))); addErr != nil {
				return addErr
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// wholeLog keeps every line, up to what a report can hold.
type wholeLog struct{ buf bytes.Buffer }

func (w *wholeLog) add(line []byte, _ int64) error {
	if w.buf.Len()+len(line) > reportMaxBytes {
		return constants.ErrReportTooLarge
	}
	w.buf.Write(line)
	return nil
}

func (w *wholeLog) bytes() []byte { return w.buf.Bytes() }

// logBlock is a run of whole lines, about excerptWindowBytes long, and where it was in the log.
type logBlock struct {
	start, end int64
	buf        []byte
}

// logExcerpt keeps a log's head, its tail and a few windows from the middle, in one pass and without
// knowing the log's size beforehand. Past the head, lines are grouped into blocks. The newest blocks
// that fit in excerptTailBytes are the tail; each older block leaves the tail in turn, and every
// stride-th one is kept as a sample. When the samples pass twice excerptWindows, every other one is
// dropped and the stride doubles, so the samples stay evenly spread over the middle.
type logExcerpt struct {
	offset   int64
	head     []byte
	headEnd  int64
	headDone bool

	block   logBlock
	tail    []logBlock
	tailLen int

	samples []logBlock
	stride  int
	left    int
}

func newLogExcerpt() *logExcerpt {
	return &logExcerpt{stride: 1}
}

func (e *logExcerpt) add(line []byte, original int64) error {
	start := e.offset
	e.offset += original
	if !e.headDone {
		if len(e.head)+len(line) <= excerptHeadBytes {
			e.head = append(e.head, line...)
			e.headEnd = e.offset
			return nil
		}
		e.headDone = true
	}

	if len(e.block.buf) == 0 {
		e.block.start = start
	}
	e.block.buf = append(e.block.buf, line...)
	e.block.end = e.offset
	if len(e.block.buf) >= excerptWindowBytes {
		e.pushTail(e.block)
		e.block = logBlock{}
	}
	return nil
}

func (e *logExcerpt) pushTail(block logBlock) {
	e.tail = append(e.tail, block)
	e.tailLen += len(block.buf)
	for len(e.tail) > 1 && e.tailLen-len(e.tail[0].buf) >= excerptTailBytes {
		oldest := e.tail[0]
		e.tail = e.tail[1:]
		e.tailLen -= len(oldest.buf)
		e.sample(oldest)
	}
}

func (e *logExcerpt) sample(block logBlock) {
	if e.left%e.stride == 0 {
		e.samples = append(e.samples, block)
	}
	e.left++
	if len(e.samples) > 2*excerptWindows {
		kept := e.samples[:0]
		for i := 0; i < len(e.samples); i += 2 {
			kept = append(kept, e.samples[i])
		}
		e.samples = kept
		e.stride *= 2
	}
}

// bytes writes the head, the chosen middle windows and the tail, with a line that says how much of
// the log was left out wherever something was.
func (e *logExcerpt) bytes() []byte {
	if len(e.block.buf) > 0 {
		e.tail = append(e.tail, e.block)
		e.block = logBlock{}
	}

	var out bytes.Buffer
	out.Write(e.head)
	written := e.headEnd
	writeBlock := func(block logBlock) {
		if block.start > written {
			fmt.Fprintf(&out, "----- OLake report: %d bytes of this log left out -----\n", block.start-written)
		}
		out.Write(block.buf)
		written = block.end
	}
	for _, block := range e.windows() {
		writeBlock(block)
	}
	for _, block := range e.tail {
		writeBlock(block)
	}
	return out.Bytes()
}

// windows picks excerptWindows samples spread evenly over the middle of the log.
func (e *logExcerpt) windows() []logBlock {
	if len(e.samples) <= excerptWindows {
		return e.samples
	}
	picked := make([]logBlock, 0, excerptWindows)
	for i := 1; i <= excerptWindows; i++ {
		picked = append(picked, e.samples[i*len(e.samples)/(excerptWindows+1)])
	}
	return picked
}
