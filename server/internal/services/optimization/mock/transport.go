// Package mock is a temporary in-process fake of Fusion, the optimization service. It serves
// generated dev data for the table health / observability contract (API_CONTRACT.md) so the UI can
// be built and checked end to end before Fusion implements that contract.
//
// It plugs in as the http.RoundTripper of the optimization Service, so handlers, routes and the
// piggy-backing proxy run exactly as in production and only the network hop is replaced. Enable it
// with ENABLE_OPTIMIZATION=true and OPTIMIZATION_MOCK=true; no Fusion URL or credentials are needed.
// The data is built at start-up, lives in memory and is lost on restart. Once Fusion serves the
// contract, switch the flag off and delete this package.
package mock

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	codeOK         = http.StatusOK
	codeBadRequest = http.StatusBadRequest
	codeNotFound   = http.StatusNotFound
)

type transport struct {
	mux *http.ServeMux
}

// NewTransport returns a RoundTripper that answers Fusion requests from in-memory mock data
// anchored to the current time.
func NewTransport() http.RoundTripper {
	return newTransport(time.Now)
}

// the clock is injectable so tests get the same data on every run
func newTransport(now func() time.Time) *transport {
	return &transport{mux: newFusion(now).routes()}
}

func (t *transport) RoundTrip(req *http.Request) (*http.Response, error) {
	rec := &recorder{header: http.Header{}, status: http.StatusOK}
	t.mux.ServeHTTP(rec, req)
	// a RoundTripper owns the request body and must close it
	if req.Body != nil {
		_ = req.Body.Close()
	}

	return &http.Response{
		Status:        fmt.Sprintf("%d %s", rec.status, http.StatusText(rec.status)),
		StatusCode:    rec.status,
		Proto:         "HTTP/1.1",
		ProtoMajor:    1,
		ProtoMinor:    1,
		Header:        rec.header,
		Body:          io.NopCloser(&rec.body),
		ContentLength: int64(rec.body.Len()),
		Request:       req,
	}, nil
}

// recorder is the http.ResponseWriter the handlers write to; RoundTrip turns it into a response.
type recorder struct {
	header http.Header
	body   bytes.Buffer
	status int
}

func (r *recorder) Header() http.Header         { return r.header }
func (r *recorder) Write(p []byte) (int, error) { return r.body.Write(p) }
func (r *recorder) WriteHeader(status int)      { r.status = status }

// Fusion's envelopes: every answer is HTTP 200 and the real status travels in the body's code.
type envelope struct {
	Message string `json:"message"`
	Code    int    `json:"code"`
	Result  any    `json:"result"`
}

type errorEnvelope struct {
	Message   string `json:"message"`
	Code      int    `json:"code"`
	RequestID string `json:"requestId"`
}

// PageResult in Fusion
type page[T any] struct {
	List  []T `json:"list"`
	Total int `json:"total"`
}

func writeJSON(w http.ResponseWriter, body any) {
	data, err := json.Marshal(body)
	if err != nil {
		http.Error(w, fmt.Sprintf("mock fusion: failed to encode response: %s", err), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(data)
}

func ok(w http.ResponseWriter, result any) {
	writeJSON(w, envelope{Message: "success", Code: codeOK, Result: result})
}

func fail(w http.ResponseWriter, code int, format string, args ...any) {
	writeJSON(w, errorEnvelope{Message: fmt.Sprintf(format, args...), Code: code})
}

func notFound(w http.ResponseWriter, r *http.Request) {
	fail(w, codeNotFound, "mock fusion: no route for %s %s", r.Method, r.URL.Path)
}

// listParam reads a comma separated query parameter; nil means the parameter was not sent.
func listParam(q url.Values, name string) []string {
	var values []string
	for _, v := range strings.Split(q.Get(name), ",") {
		if v = strings.TrimSpace(v); v != "" {
			values = append(values, v)
		}
	}
	return values
}

// intParam reads a positive integer query parameter, def when it is not sent.
func intParam(q url.Values, name string, def int) (int, error) {
	raw := q.Get(name)
	if raw == "" {
		return def, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 1 {
		return 0, fmt.Errorf("invalid %s: %s", name, raw)
	}
	return value, nil
}

// paging reads page and pageSize; maxSize 0 leaves the page size uncapped.
func paging(q url.Values, defSize, maxSize int) (pageNo, size int, err error) {
	if pageNo, err = intParam(q, "page", 1); err != nil {
		return 0, 0, err
	}
	if size, err = intParam(q, "pageSize", defSize); err != nil {
		return 0, 0, err
	}
	if maxSize > 0 && size > maxSize {
		return 0, 0, fmt.Errorf("invalid pageSize: %d is over the limit of %d", size, maxSize)
	}
	return pageNo, size, nil
}

// window returns the [from, to) index range of one page over total items.
func window(total, pageNo, size int) (from, to int) {
	from = min((pageNo-1)*size, total)
	return from, min(from+size, total)
}

// pageOf cuts one page out of items; the list is never null in JSON.
func pageOf[T any](items []T, pageNo, size int) page[T] {
	from, to := window(len(items), pageNo, size)
	list := make([]T, to-from)
	copy(list, items[from:to])
	return page[T]{List: list, Total: len(items)}
}

func millis(t time.Time) int64 {
	return t.UnixMilli()
}

// formatBytes renders a size the way Fusion's dashboard API does, e.g. 7.09KB or 24.30MB.
func formatBytes(size int64) string {
	units := []string{"B", "KB", "MB", "GB", "TB"}
	value, unit := float64(size), 0
	for value >= 1024 && unit < len(units)-1 {
		value /= 1024
		unit++
	}
	if unit == 0 {
		return strconv.FormatInt(size, 10) + units[0]
	}
	return strconv.FormatFloat(value, 'f', 2, 64) + units[unit]
}
