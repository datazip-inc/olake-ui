package mock

import (
	"hash/fnv"
	"math/rand/v2"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
)

// fusion is the fake service: catalogs and tables built once at start and changed afterwards only
// by the calls that write (terminal ALTER, catalog CRUD, health refresh), so the UI sees its own writes.
type fusion struct {
	now   func() time.Time
	start time.Time // everything is anchored here, so the simulated 7 days always end at server start

	mu       sync.RWMutex
	catalogs []*catalog
	tables   []*table
	sessions map[string]*session
}

func newFusion(now func() time.Time) *fusion {
	start := now().Truncate(time.Minute)
	f := &fusion{now: now, start: start, catalogs: seedCatalogs(start), sessions: map[string]*session{}}
	for i := range profiles {
		f.tables = append(f.tables, newTable(i+1, &profiles[i], f.catalog(profiles[i].catalog), start))
	}
	return f
}

// table is one Iceberg table with its simulated last 7 days.
type table struct {
	id                int
	catalog, db, name string
	p                 *profile // read-only seed
	props             map[string]string
	columns           []column
	location          string
	created           time.Time
	seed              uint64
	rng               *rand.Rand

	cur    counts  // live counters, as of the last commit or run
	points []point // one per committed snapshot, oldest first
	runs   []*run  // oldest first
	// index of the first point the health job scored; len(points) while the table was never checked
	firstChecked int
	checkedAt    time.Time
}

func newTable(id int, p *profile, cat *catalog, start time.Time) *table {
	hash := fnv.New64a()
	_, _ = hash.Write([]byte(p.catalog + "." + p.db + "." + p.table))
	seed := hash.Sum64()
	rng := rand.New(rand.NewPCG(seed, seed>>1)) // #nosec G404 -- mock data must be the same on every start, it needs no crypto randomness

	t := &table{
		id: id, catalog: p.catalog, db: p.db, name: p.table, p: p,
		props:    p.properties(seed),
		columns:  parseColumns(p.columns),
		location: cat.warehouse() + "/" + p.db + "/" + p.table,
		seed:     seed,
		rng:      rng,
	}
	t.created = start.AddDate(0, 0, -30-t.rng.IntN(300)).Truncate(time.Hour)
	t.simulate(start)
	return t
}

func (t *table) fullName() string { return t.catalog + "." + t.db + "." + t.name }

func (t *table) last() *point { return &t.points[len(t.points)-1] }

func (t *table) checked() bool { return t.firstChecked < len(t.points) }

func (t *table) optimizingEnabled() bool {
	return t.props[constants.OptEnableOptimization] == "true"
}

// cleanupEnabled follows Fusion's rule, like isSnapshotExpiryEnabled in the optimization service:
// snapshot-expire.enabled decides when set, otherwise expiry is on exactly when a cron is set.
func (t *table) cleanupEnabled() bool {
	if enabled := t.props[constants.OptSnapshotExpireEnabled]; enabled != "" {
		return enabled == "true"
	}
	return t.props[constants.OptSnapshotExpireCron] != ""
}

func (t *table) olakeCreated() bool {
	_, ok := t.props["olake_2pc"]
	return ok
}

func (f *fusion) catalog(name string) *catalog {
	for _, c := range f.catalogs {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func (f *fusion) table(catalogName, db, name string) *table {
	for _, t := range f.tables {
		if t.catalog == catalogName && t.db == db && t.name == name {
			return t
		}
	}
	return nil
}

// run finds a run by its process id across all tables; ids are unique in the whole service.
func (f *fusion) run(processID string) (*table, *run) {
	for _, t := range f.tables {
		for _, r := range t.runs {
			if r.id == processID {
				return t, r
			}
		}
	}
	return nil, nil
}

// read and write take the store lock around a handler, so handlers never lock themselves.
func (f *fusion) read(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		f.mu.RLock()
		defer f.mu.RUnlock()
		h(w, r)
	}
}

func (f *fusion) write(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		h(w, r)
	}
}

type tableHandler func(w http.ResponseWriter, r *http.Request, t *table)

// onTable resolves the {catalog}/{db}/{table} path of the per-table routes.
func (f *fusion) onTable(h tableHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		catalogName, db, name := r.PathValue("catalog"), r.PathValue("db"), r.PathValue("table")
		t := f.table(catalogName, db, name)
		if t == nil {
			fail(w, codeNotFound, "table %s not found", strings.Join([]string{catalogName, db, name}, "."))
			return
		}
		h(w, r, t)
	}
}
