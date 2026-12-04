package mock

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
)

// execute runs a script on the terminal and returns the finished session's logs.
func execute(f *fake, catalogName, sql string) session {
	f.t.Helper()
	started := send[sessionStarted](f, http.MethodPost, "/terminal/catalogs/"+catalogName+"/execute", map[string]string{"sql": sql})
	require.NotEmpty(f.t, started.SessionID)
	return get[session](f, "/terminal/"+started.SessionID+"/logs")
}

// the statements below are what createAlterQuery in the optimization service produces
func TestTerminalAlter(t *testing.T) {
	f := newFake(t)
	row := func(search string) tableRow { return get[page[tableRow]](f, "/tables?search="+search).List[0] }
	before := get[overviewSummary](f, "/overview/summary").Health
	require.True(t, row("shop.orders").OptimizingEnabled)
	require.True(t, row("shop.orders").CleanupEnabled)

	t.Run("switching optimizing off shows in every read", func(t *testing.T) {
		logs := execute(f, olakeCatalog, "ALTER TABLE shop.orders SET TBLPROPERTIES ('self-optimizing.enabled'='false', 'self-optimizing.minor.trigger.cron'='*/30 * * * *');")
		assert.Equal(t, sessionFinished, logs.LogStatus)
		assert.NotEmpty(t, logs.Logs)

		assert.False(t, row("shop.orders").OptimizingEnabled)
		assert.Equal(t, before.OptimizingOff+1, get[overviewSummary](f, "/overview/summary").Health.OptimizingOff)
		props := get[tableDetails](f, ordersPath+"/details").Properties
		assert.Equal(t, "false", props[constants.OptEnableOptimization])
		assert.Equal(t, "*/30 * * * *", props[constants.OptMinorCron])
		assert.Equal(t, "0 2 * * *", props[constants.OptMajorCron], "properties not named stay as they were")
		assert.Equal(t, 5, get[page[tableRow]](f, "/tables?optimizing=false&catalog=analytics_prod,customer_dev").Total, "other tables are untouched")
	})

	t.Run("one script alters several tables", func(t *testing.T) {
		logs := execute(f, olakeCatalog, "ALTER TABLE shop.orders SET TBLPROPERTIES ('self-optimizing.enabled'='true');\n"+
			"ALTER TABLE shop.customers SET TBLPROPERTIES ('self-optimizing.enabled'='false');")
		assert.Equal(t, sessionFinished, logs.LogStatus)
		assert.True(t, row("shop.orders").OptimizingEnabled)
		assert.False(t, row("shop.customers").OptimizingEnabled)
	})

	t.Run("cleanup follows snapshot-expire.enabled, else the cron", func(t *testing.T) {
		execute(f, olakeCatalog, "ALTER TABLE shop.orders SET TBLPROPERTIES ('snapshot-expire.enabled'='false');")
		assert.False(t, row("shop.orders").CleanupEnabled)
		execute(f, olakeCatalog, "ALTER TABLE shop.orders SET TBLPROPERTIES ('snapshot-expire.enabled'='', 'snapshot-expire.trigger.cron'='0 */12 * * *');")
		assert.True(t, row("shop.orders").CleanupEnabled)
		execute(f, olakeCatalog, "ALTER TABLE shop.orders SET TBLPROPERTIES ('snapshot-expire.trigger.cron'='');")
		assert.False(t, row("shop.orders").CleanupEnabled)
	})

	t.Run("a larger target size makes more files small", func(t *testing.T) {
		score := *row("events.clickstream").HealthScore
		execute(f, olakeCatalog, "ALTER TABLE events.clickstream SET TBLPROPERTIES ('self-optimizing.target-size'='1073741824');")
		assert.Less(t, *row("events.clickstream").HealthScore, score)
	})

	t.Run("failures are reported by the logs call", func(t *testing.T) {
		logs := execute(f, olakeCatalog, "ALTER TABLE shop.nope SET TBLPROPERTIES ('self-optimizing.enabled'='true');")
		assert.Equal(t, sessionFailed, logs.LogStatus)
		assert.Contains(t, logs.Logs[len(logs.Logs)-1], "Table does not exist: shop.nope")

		assert.Equal(t, sessionFailed, execute(f, olakeCatalog, "DROP TABLE shop.orders;").LogStatus)
		// a table of another catalog is not visible from this one
		assert.Equal(t, sessionFailed, execute(f, "customer_dev", "ALTER TABLE shop.orders SET TBLPROPERTIES ('a'='b');").LogStatus)
		assert.Equal(t, codeNotFound, f.call(http.MethodPost, "/terminal/catalogs/nope/execute", map[string]string{"sql": "x"}).Code)
	})
}

func TestCatalogs(t *testing.T) {
	f := newFake(t)
	names := func() []string {
		var list []string
		for _, c := range get[[]catalogMeta](f, "/catalogs") {
			list = append(list, c.CatalogName)
		}
		return list
	}
	require.Equal(t, []string{olakeCatalog, "analytics_prod", "customer_dev"}, names())

	t.Run("seed", func(t *testing.T) {
		list := get[[]catalogMeta](f, "/catalogs")
		assert.Equal(t, "true", list[0].CatalogProperties[constants.OptOLakeCreated], "the OLake catalog is marked")
		for _, c := range list {
			assert.Regexp(t, `^\d\d [A-Z][a-z]{2} \d{4}$`, c.CatalogProperties[constants.OptCreatedAt])
			assert.NotEmpty(t, c.CatalogProperties[constants.OptOLakeCatalogType])
			assert.NotEmpty(t, c.CatalogType)
			assert.NotNil(t, c.StorageConfigs)
			assert.NotNil(t, c.AuthConfigs)
		}
		assert.Equal(t, []string{"finance", "marketing", "product"}, get[[]string](f, "/catalogs/analytics_prod/databases"))
		assert.Equal(t, []tableMeta{{Name: "orders", Type: "ICEBERG"}, {Name: "order_items", Type: "ICEBERG"}}, get[[]tableMeta](f, "/catalogs/olake_iceberg/databases/shop/tables?keywords=ORDER"))
		assert.Empty(t, get[[]tableMeta](f, "/catalogs/olake_iceberg/databases/nope/tables"))
	})

	t.Run("create, update, delete", func(t *testing.T) {
		registration := catalog{Name: "lab", Type: "rest", OptimizerGroup: optimizerGroup, TableFormatList: []string{"ICEBERG"},
			Properties: map[string]string{"uri": "http://rest:8181", constants.OptCreatedAt: "04 Dec 2026"}}
		assert.JSONEq(t, "null", string(f.call(http.MethodPost, "/catalogs", registration).Result))
		assert.Equal(t, []string{olakeCatalog, "analytics_prod", "customer_dev", "lab"}, names())
		assert.Equal(t, codeBadRequest, f.call(http.MethodPost, "/catalogs", registration).Code, "the name is taken")
		assert.Equal(t, codeBadRequest, f.call(http.MethodPost, "/catalogs", catalog{}).Code, "a catalog needs a name")

		created := get[catalog](f, "/catalogs/lab")
		assert.Equal(t, "http://rest:8181", created.Properties["uri"])
		assert.NotNil(t, created.StorageConfig, "maps the BFF writes into are never null")
		assert.NotNil(t, created.TableProperties)
		assert.Empty(t, get[[]string](f, "/catalogs/lab/databases"))
		assert.Equal(t, 4, get[overviewSummary](f, "/overview/summary").CatalogCnt)

		registration.Type = "glue"
		registration.Properties["uri"] = "http://other:8181"
		send[any](f, http.MethodPut, "/catalogs/lab", registration)
		updated := get[catalog](f, "/catalogs/lab")
		assert.Equal(t, "glue", updated.Type)
		assert.Equal(t, "http://other:8181", updated.Properties["uri"])
		assert.Equal(t, codeNotFound, f.call(http.MethodPut, "/catalogs/nope", registration).Code)

		send[any](f, http.MethodDelete, "/catalogs/lab", nil)
		assert.Equal(t, codeNotFound, f.call(http.MethodGet, "/catalogs/lab", nil).Code)
		assert.Equal(t, codeNotFound, f.call(http.MethodDelete, "/catalogs/lab", nil).Code)
	})

	t.Run("deleting a catalog drops its tables", func(t *testing.T) {
		gone := get[page[tableRow]](f, "/tables?catalog=customer_dev").Total
		require.Positive(t, gone)
		send[any](f, http.MethodDelete, "/catalogs/customer_dev", nil)

		assert.Equal(t, []string{olakeCatalog, "analytics_prod"}, names())
		assert.Zero(t, get[page[tableRow]](f, "/tables?catalog=customer_dev").Total)
		summary := get[overviewSummary](f, "/overview/summary")
		assert.Equal(t, 2, summary.CatalogCnt)
		assert.Equal(t, len(profiles)-gone, summary.TableCnt)
		assert.Equal(t, codeNotFound, f.call(http.MethodGet, "/tables/catalogs/customer_dev/dbs/sales/tables/payments/details", nil).Code)
	})
}
