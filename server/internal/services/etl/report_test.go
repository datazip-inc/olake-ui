package etl

import (
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// logLines returns n numbered log lines of 100 bytes each, starting at line first.
func logLines(first, n int) string {
	var b strings.Builder
	b.Grow(n * 100)
	for i := first; i < first+n; i++ {
		prefix := fmt.Sprintf("line %09d ", i)
		b.WriteString(prefix)
		b.WriteString(strings.Repeat("x", 99-len(prefix)))
		b.WriteByte('\n')
	}
	return b.String()
}

func gzipped(t *testing.T, text string) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	_, err := gz.Write([]byte(text))
	require.NoError(t, err)
	require.NoError(t, gz.Close())
	return buf.Bytes()
}

// cutShort drops the gzip trailer, as a backup left half written when its compression is killed.
func cutShort(gz []byte) []byte {
	return gz[:len(gz)-4]
}

// runDir makes a run directory under the config dir, which openRunFile reads from, and writes the
// given files to it. It returns the directory relative to the config dir.
func runDir(t *testing.T, files map[string][]byte) string {
	t.Helper()
	require.NoError(t, os.MkdirAll(constants.DefaultConfigDir, 0o755))
	root, err := os.MkdirTemp(constants.DefaultConfigDir, "report-test-")
	require.NoError(t, err)
	t.Cleanup(func() { _ = os.RemoveAll(root) })
	for name, content := range files {
		full := filepath.Join(root, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(full), 0o755))
		require.NoError(t, os.WriteFile(full, content, 0o644))
	}
	return filepath.Base(root)
}

func TestReadLog(t *testing.T) {
	longLine := "start " + strings.Repeat("y", 3*reportMaxLineBytes) + " end\n"
	tests := []struct {
		name    string
		files   map[string][]byte
		parts   []string
		excerpt bool
		want    string
		wantErr error
	}{
		{
			name: "rotated backups and the live log, oldest first",
			files: map[string][]byte{
				"logs/sync_1/olake-2026-12-01T10-00-00.000.log.gz": gzipped(t, logLines(0, 2)),
				"logs/sync_1/olake-2026-12-01T11-00-00.000.log.gz": gzipped(t, logLines(2, 2)),
				"logs/sync_1/olake.log":                            []byte(logLines(4, 2)),
			},
			parts: []string{"logs/sync_1/olake.log", "logs/sync_1/olake-2026-12-01T11-00-00.000.log.gz", "logs/sync_1/olake-2026-12-01T10-00-00.000.log.gz"},
			want:  logLines(0, 6),
		},
		{
			name: "a line that runs across two parts stays whole",
			files: map[string][]byte{
				"logs/worker/worker-000001-a.log": []byte("first\nsecond li"),
				"logs/worker/worker-000002-b.log": []byte("ne\nthird\n"),
			},
			parts: []string{"logs/worker/worker-000002-b.log", "logs/worker/worker-000001-a.log"},
			want:  "first\nsecond line\nthird\n",
		},
		{
			name: "a gzipped part cut short keeps the lines read from it",
			files: map[string][]byte{
				"logs/sync_1/olake-2026-12-01T10-00-00.000.log.gz": gzipped(t, logLines(0, 2)),
				"logs/sync_1/olake-2026-12-01T11-00-00.000.log.gz": cutShort(gzipped(t, logLines(2, 2))),
				"logs/sync_1/olake.log":                            []byte(logLines(4, 2)),
			},
			parts: []string{"logs/sync_1/olake.log", "logs/sync_1/olake-2026-12-01T11-00-00.000.log.gz", "logs/sync_1/olake-2026-12-01T10-00-00.000.log.gz"},
			want:  logLines(0, 6),
		},
		{
			name:  "a part removed after it was listed is left out",
			files: map[string][]byte{"logs/worker.log": []byte(logLines(0, 3))},
			parts: []string{"logs/gone.log", "logs/worker.log"},
			want:  logLines(0, 3),
		},
		{
			name:  "a line over the limit is cut",
			files: map[string][]byte{"logs/sync_1/olake.log": []byte(logLines(0, 1) + longLine + logLines(1, 1))},
			parts: []string{"logs/sync_1/olake.log"},
			want: logLines(0, 1) + longLine[:reportMaxLineBytes] +
				fmt.Sprintf(" ... [OLake report: cut %d bytes from this line]\n", len(longLine)-reportMaxLineBytes) + logLines(1, 1),
		},
		{
			name:  "a log without a final newline keeps its last line",
			files: map[string][]byte{"logs/worker.log": []byte("first\nlast")},
			parts: []string{"logs/worker.log"},
			want:  "first\nlast",
		},
		{
			name:    "a small log is whole in an excerpt",
			files:   map[string][]byte{"logs/sync_1/olake.log": []byte(logLines(0, 1000))},
			parts:   []string{"logs/sync_1/olake.log"},
			excerpt: true,
			want:    logLines(0, 1000),
		},
		{
			name:    "a whole log over what a report holds",
			files:   map[string][]byte{"logs/worker.log": []byte(logLines(0, reportMaxBytes/100+1))},
			parts:   []string{"logs/worker.log"},
			wantErr: constants.ErrReportTooLarge,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := runDir(t, tt.files)
			got, err := readLog(context.Background(), dir, logParts(tt.parts), tt.excerpt)
			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.want, string(got))
		})
	}
}

func TestLogExcerpt(t *testing.T) {
	const lineBytes = 100
	tests := []struct {
		name  string
		lines int
		// wantWhole is set when the excerpt is the whole log.
		wantWhole bool
	}{
		{name: "within the head", lines: excerptHeadBytes / lineBytes, wantWhole: true},
		{name: "within the head and tail", lines: (excerptHeadBytes + excerptTailBytes) / lineBytes, wantWhole: true},
		// The few blocks between the head and the tail all fit as middle windows.
		{name: "just past the head and tail", lines: (excerptHeadBytes+excerptTailBytes)/lineBytes + 10000, wantWhole: true},
		{name: "a 20 MB log", lines: 20 << 20 / lineBytes},
		{name: "a 100 MB log", lines: 100 << 20 / lineBytes},
		{name: "a 600 MB log", lines: 600 << 20 / lineBytes},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			excerpt := newLogExcerpt()
			for i := range tt.lines {
				line := []byte(logLines(i, 1))
				require.NoError(t, excerpt.add(line, int64(len(line))))
			}
			got := string(excerpt.bytes())

			if tt.wantWhole {
				assert.Equal(t, logLines(0, tt.lines), got)
				return
			}

			assert.True(t, strings.HasPrefix(got, logLines(0, excerptHeadBytes/lineBytes)), "starts with the head")
			assert.True(t, strings.HasSuffix(got, logLines(tt.lines-excerptTailBytes/lineBytes, excerptTailBytes/lineBytes)), "ends with the tail")
			maxBytes := excerptHeadBytes + excerptTailBytes + (excerptWindows+1)*excerptWindowBytes + (excerptWindows+1)*100
			assert.LessOrEqual(t, len(got), maxBytes)

			// Every gap is marked, and what is left out adds up to what the log had beyond the excerpt.
			var leftOut, lines, markers int
			for line := range strings.SplitSeq(strings.TrimSuffix(got, "\n"), "\n") {
				var n int
				if _, err := fmt.Sscanf(line, "----- OLake report: %d bytes of this log left out -----", &n); err == nil {
					leftOut += n
					markers++
					continue
				}
				lines++
			}
			assert.Equal(t, tt.lines*lineBytes, leftOut+lines*lineBytes)
			assert.GreaterOrEqual(t, markers, 1)
			assert.LessOrEqual(t, markers, excerptWindows+1)

			// The middle windows spread over the log, not only next to the head or the tail.
			if tt.lines >= 100<<20/lineBytes {
				assert.Equal(t, excerptWindows+1, markers, "the head, each middle window and the tail are apart")
				var first []int
				for _, part := range strings.Split(got, "-----\n")[1 : excerptWindows+1] {
					var n int
					_, err := fmt.Sscanf(part, "line %d", &n)
					require.NoError(t, err)
					first = append(first, n)
				}
				for i, n := range first {
					assert.InDelta(t, float64(tt.lines)*float64(i+1)/float64(excerptWindows+1), float64(n), float64(tt.lines)/8,
						"window %d starts near its share of the log", i)
				}
			}
		})
	}
}

func TestLogParts(t *testing.T) {
	tests := []struct {
		name  string
		names []string
		want  []string
	}{
		{
			name:  "rotated backups by time, then the live log",
			names: []string{"logs/sync_1/olake.log", "logs/sync_1/olake-2026-12-02T00-00-00.000.log.gz", "logs/sync_1/olake-2026-12-01T00-00-00.000.log.gz"},
			want:  []string{"logs/sync_1/olake-2026-12-01T00-00-00.000.log.gz", "logs/sync_1/olake-2026-12-02T00-00-00.000.log.gz", "logs/sync_1/olake.log"},
		},
		{
			name:  "S3 chunks by number",
			names: []string{"logs/worker/worker-000002-b.log", "logs/worker/worker-000010-c.log", "logs/worker/worker-000001-a.log"},
			want:  []string{"logs/worker/worker-000001-a.log", "logs/worker/worker-000002-b.log", "logs/worker/worker-000010-c.log"},
		},
		{
			name:  "sync folders in order",
			names: []string{"logs/sync_2/olake.log", "logs/sync_1/olake.log"},
			want:  []string{"logs/sync_1/olake.log", "logs/sync_2/olake.log"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, logParts(tt.names))
		})
	}
}

func TestBuildFiles(t *testing.T) {
	const secret = "S3cretPassw0rd-123"
	largeState := `{"streams":[{"stream":"orders","state":{"chunks":[` + strings.Repeat(`{"min":1,"max":2},`, 300000) + `{"min":2,"max":3}]}}]}`
	tests := []struct {
		name       string
		group      string
		reportJSON string
		configs    map[string]any
		files      map[string][]byte
		wantFiles  map[string]string
	}{
		{
			name:  "a large state is sent whole, chunks included",
			group: dto.ReportGroupSync,
			files: map[string][]byte{
				"state.json":            []byte(largeState),
				"logs/sync_1/olake.log": []byte("ok\n"),
			},
			wantFiles: map[string]string{"state.json": largeState, "olake.log": "ok\n"},
		},
		{
			name:  "a discover log too large to send whole is cut to an excerpt",
			group: dto.ReportGroupDiscover,
			files: map[string][]byte{"logs/sync_1/olake.log": []byte(logLines(0, (reportMaxBytes+excerptHeadBytes)/100))},
		},
		{
			name:  "catalog files and output.json stay out, and secrets are masked in the logs",
			group: dto.ReportGroupDiscover,
			files: map[string][]byte{
				"streams.json":           []byte(`{"streams":[]}`),
				"available_streams.json": []byte(`{"streams":[]}`),
				"stats.json":             []byte(`{"note":"` + secret + `"}`),
				"output.json":            []byte(`{"type":"CONNECTION_STATUS"}`),
				"logs/sync_1/olake.log":  []byte("password=" + secret + "\n"),
				"logs/worker.log":        []byte("w\n"),
			},
			wantFiles: map[string]string{"stats.json": `{"note":"` + secret + `"}`, "olake.log": "password=***\n", "worker.log": "w\n"},
		},
		{
			// A password such as "postgres" or "5432" can equal a value that report.json or a config
			// holds in the clear. Masking it there would break the JSON and give the password away.
			name:       "report.json and the configs are not masked again",
			group:      dto.ReportGroupSync,
			reportJSON: `{"source_type":"` + secret + `"}`,
			configs:    map[string]any{"source.json": map[string]any{"database": secret}},
			files:      map[string][]byte{"logs/sync_1/olake.log": []byte(secret + "\n")},
			wantFiles:  map[string]string{"source.json": "{\n  \"database\": \"" + secret + "\"\n}", "olake.log": "***\n"},
		},
		{
			name:  "empty files are left out",
			group: dto.ReportGroupSync,
			files: map[string][]byte{
				"stats.json":            {},
				"state.json":            {},
				"logs/sync_1/olake.log": []byte("ok\n"),
				"logs/worker.log":       {},
			},
			wantFiles: map[string]string{"olake.log": "ok\n"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := runDir(t, tt.files)
			reportJSON := cmp.Or(tt.reportJSON, `{"report_id":"x"}`)
			run := &reportRun{report: &dto.Report{Group: tt.group}, dir: dir, configs: tt.configs, secrets: []string{secret}}
			for name := range tt.files {
				if isReportedRunFile(name) {
					run.files = append(run.files, name)
				}
			}
			files, err := buildFiles(context.Background(), run, []byte(reportJSON))
			require.NoError(t, err)

			got := map[string]string{}
			for _, file := range files {
				got[file.name] = string(file.content)
			}
			assert.Equal(t, reportJSON, got[reportFileName])
			delete(got, reportFileName)
			if tt.wantFiles == nil {
				log := got[reportConnectorLogName]
				assert.LessOrEqual(t, len(log), excerptHeadBytes+excerptTailBytes+(excerptWindows+1)*(excerptWindowBytes+100))
				assert.Contains(t, log, "bytes of this log left out")
				return
			}
			assert.Equal(t, tt.wantFiles, got)
		})
	}
}

func TestPlainText(t *testing.T) {
	tests := []struct {
		name string
		text string
		want string
	}{
		{name: "text stays as it is", text: "é ✓ 🚀\tok\r\n", want: "é ✓ 🚀\tok\r\n"},
		{name: "invalid UTF-8 is replaced", text: "a\xffb\xc0", want: "a\uFFFDb\uFFFD"},
		{name: "a NUL byte is written out", text: "a\x00b", want: `a\u0000b`},
		{name: "terminal color codes are written out", text: "\x1b[31mred\x1b[0m", want: `\u001b[31mred\u001b[0m`},
		{name: "DEL, form feed and C1 controls are written out", text: "a\x7fb\fc\u0085d", want: `a\u007fb\u000cc\u0085d`},
		{name: "JSON with a raw control character stays valid JSON", text: "{\"cursor\":\"a\x7fb\u009bc\"}", want: `{"cursor":"a\u007fb\u009bc"}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := plainText(tt.text)
			assert.Equal(t, tt.want, string(got))
			if strings.HasPrefix(tt.text, "{") {
				assert.True(t, json.Valid(got), "still valid JSON")
			}
		})
	}
}

func TestPost(t *testing.T) {
	reportJSON := []byte(`{"report_id":"01ABC"}`)
	files := []reportFile{
		{name: "report.json", content: reportJSON},
		{name: "olake.log", content: []byte(logLines(0, 3))},
	}
	tests := []struct {
		name    string
		status  int
		answer  string
		wantErr string
	}{
		{name: "posted", status: http.StatusNoContent},
		{name: "rejected", status: http.StatusBadRequest, answer: `{"error":"file olake.log is not UTF-8 text"}`, wantErr: "OLake rejected the report, status: 400 Bad Request: file olake.log is not UTF-8 text"},
		{name: "rate limited", status: http.StatusTooManyRequests, answer: `{"error":"too many reports, try again in a minute"}`, wantErr: "too many reports"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				assert.Equal(t, http.MethodPost, req.Method)
				assert.Equal(t, "/report"+reportSendPath, req.URL.Path)
				require.NoError(t, req.ParseMultipartForm(32<<20))
				assert.Equal(t, string(reportJSON), req.FormValue("report"))
				parts := req.MultipartForm.File["file"]
				require.Len(t, parts, len(files))
				for i, part := range parts {
					assert.Equal(t, files[i].name, part.Filename)
					f, err := part.Open()
					require.NoError(t, err)
					content, err := io.ReadAll(f)
					require.NoError(t, err)
					assert.Equal(t, files[i].content, content)
				}
				w.WriteHeader(tt.status)
				_, _ = w.Write([]byte(tt.answer))
			}))
			defer server.Close()

			r := &reporter{relayURL: server.URL + "/report", client: server.Client()}
			err := r.post(context.Background(), reportJSON, files)
			if tt.wantErr == "" {
				require.NoError(t, err)
				return
			}
			require.Error(t, err)
			assert.Contains(t, err.Error(), tt.wantErr)
		})
	}
}
