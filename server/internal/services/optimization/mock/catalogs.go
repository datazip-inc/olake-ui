package mock

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
)

// catalogMeta is one row of GET /catalogs.
type catalogMeta struct {
	CatalogName       string            `json:"catalogName"`
	CatalogType       string            `json:"catalogType"`
	StorageConfigs    map[string]string `json:"storageConfigs"`
	AuthConfigs       map[string]string `json:"authConfigs"`
	CatalogProperties map[string]string `json:"catalogProperties"`
}

// tableMeta is one row of the per-database table list.
type tableMeta struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

func (f *fusion) listCatalogs(w http.ResponseWriter, _ *http.Request) {
	list := make([]catalogMeta, 0, len(f.catalogs))
	for _, c := range f.catalogs {
		list = append(list, catalogMeta{
			CatalogName: c.Name, CatalogType: c.Type,
			StorageConfigs: c.StorageConfig, AuthConfigs: c.AuthConfig, CatalogProperties: c.Properties,
		})
	}
	ok(w, list)
}

// onCatalog resolves the {catalog} path value of the catalog routes.
func (f *fusion) onCatalog(h func(w http.ResponseWriter, r *http.Request, c *catalog)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c := f.catalog(r.PathValue("catalog"))
		if c == nil {
			fail(w, codeNotFound, "catalog %s not found", r.PathValue("catalog"))
			return
		}
		h(w, r, c)
	}
}

func (f *fusion) getCatalog(w http.ResponseWriter, _ *http.Request, c *catalog) {
	ok(w, c)
}

// decodeCatalog reads a catalog registration and fills the maps the BFF expects to be non-null.
func decodeCatalog(r *http.Request) (*catalog, error) {
	var c catalog
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		return nil, err
	}
	for _, config := range []*map[string]string{&c.StorageConfig, &c.AuthConfig, &c.Properties, &c.TableProperties} {
		if *config == nil {
			*config = map[string]string{}
		}
	}
	return &c, nil
}

func (f *fusion) createCatalog(w http.ResponseWriter, r *http.Request) {
	c, err := decodeCatalog(r)
	if err != nil || c.Name == "" {
		fail(w, codeBadRequest, "invalid catalog registration")
		return
	}
	if f.catalog(c.Name) != nil {
		fail(w, codeBadRequest, "catalog %s already exists", c.Name)
		return
	}
	f.catalogs = append(f.catalogs, c)
	ok(w, nil)
}

func (f *fusion) updateCatalog(w http.ResponseWriter, r *http.Request, c *catalog) {
	updated, err := decodeCatalog(r)
	if err != nil {
		fail(w, codeBadRequest, "invalid catalog registration")
		return
	}
	// the path names the catalog; a catalog cannot be renamed
	updated.Name = c.Name
	*c = *updated
	ok(w, nil)
}

// deleteCatalog also drops the catalog's tables, like unregistering it in Fusion does.
func (f *fusion) deleteCatalog(w http.ResponseWriter, _ *http.Request, c *catalog) {
	f.catalogs = slices.DeleteFunc(f.catalogs, func(other *catalog) bool { return other == c })
	f.tables = slices.DeleteFunc(f.tables, func(t *table) bool { return t.catalog == c.Name })
	ok(w, nil)
}

func (f *fusion) listDatabases(w http.ResponseWriter, _ *http.Request, c *catalog) {
	databases := []string{}
	for _, t := range f.tables {
		if t.catalog == c.Name && !slices.Contains(databases, t.db) {
			databases = append(databases, t.db)
		}
	}
	ok(w, databases)
}

// the per-database list the contract replaces with GET /tables; the BFF's own tables route still calls it
func (f *fusion) listDatabaseTables(w http.ResponseWriter, r *http.Request, c *catalog) {
	keywords := strings.ToLower(r.URL.Query().Get("keywords"))
	tables := []tableMeta{}
	for _, t := range f.tables {
		if t.catalog == c.Name && t.db == r.PathValue("db") && strings.Contains(strings.ToLower(t.name), keywords) {
			tables = append(tables, tableMeta{Name: t.name, Type: "ICEBERG"})
		}
	}
	ok(w, tables)
}
