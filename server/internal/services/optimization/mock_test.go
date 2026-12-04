package optimization

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
)

// With OPTIMIZATION_MOCK the Service is the production one with only its HTTP transport swapped,
// so these run the real request path (signing, envelope parsing, error mapping) against the mock.

func TestMockServiceDoInto(t *testing.T) {
	s := newMockService(0)
	ctx := context.Background()
	assert.Equal(t, constants.OptMaxTimeout, s.client.Timeout, "no timeout configured falls back to the default")

	var details struct {
		TableIdentifier struct {
			TableName string `json:"tableName"`
		} `json:"tableIdentifier"`
		Properties map[string]string `json:"properties"`
		Health     struct {
			Score  *int   `json:"score"`
			Status string `json:"status"`
		} `json:"health"`
	}
	path := "/api/ams/v1/tables/catalogs/olake_iceberg/dbs/shop/tables/orders/details"
	require.NoError(t, s.DoInto(ctx, http.MethodGet, path, url.Values{}, nil, &details))
	assert.Equal(t, "orders", details.TableIdentifier.TableName)
	assert.Equal(t, "true", details.Properties[constants.OptEnableOptimization])
	require.NotNil(t, details.Health.Score)
	assert.NotEmpty(t, details.Health.Status)

	// query parameters reach the mock next to the apiKey and signature the client adds
	var tables struct {
		Total int `json:"total"`
		List  []struct {
			HealthStatus string `json:"healthStatus"`
		} `json:"list"`
	}
	require.NoError(t, s.DoInto(ctx, http.MethodGet, "/api/ams/v1/tables", url.Values{"status": {"CRITICAL"}, "pageSize": {"2"}}, nil, &tables))
	require.Len(t, tables.List, 2)
	assert.Greater(t, tables.Total, 2)
	assert.Equal(t, "CRITICAL", tables.List[0].HealthStatus)

	// the mock answers HTTP 200 with the status in the body, like Fusion; parseResponse turns it into an HTTPError
	for path, status := range map[string]int{
		"/api/ams/v1/tables/catalogs/olake_iceberg/dbs/shop/tables/nope/details": http.StatusNotFound,
		"/api/ams/v1/not-a-route":      http.StatusNotFound,
		"/api/ams/v1/tables?sort=name": http.StatusBadRequest,
	} {
		parsed, err := url.Parse(path)
		require.NoError(t, err)
		err = s.DoInto(ctx, http.MethodGet, parsed.Path, parsed.Query(), nil, &details)
		var httpErr *HTTPError
		require.True(t, errors.As(err, &httpErr), "%s: %v", path, err)
		assert.Equal(t, status, httpErr.StatusCode, path)
		assert.NotEmpty(t, httpErr.Error())
	}

	require.NoError(t, s.DoExec(ctx, http.MethodPut, constants.OptPathTelemetryInstallID, url.Values{}, map[string]string{"install_id": "abc"}))
}

func TestMockServicePiggyBacking(t *testing.T) {
	s := newMockService(0)
	ctx := context.Background()

	body, status, headers, err := s.PiggyBacking(ctx, http.MethodGet, "/api/ams/v1/overview/summary", url.Values{"catalog": {"olake_iceberg"}}, nil)
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "application/json", headers.Get("Content-Type"))

	// the handler re-wraps this envelope; an error code in it becomes the HTTP status
	var envelope dto.OptimizationResponse
	require.NoError(t, json.Unmarshal(body, &envelope))
	assert.Equal(t, http.StatusOK, envelope.Code)
	var summary struct {
		CatalogCnt int `json:"catalogCnt"`
		TableCnt   int `json:"tableCnt"`
	}
	require.NoError(t, json.Unmarshal(envelope.Result, &summary))
	assert.Equal(t, 1, summary.CatalogCnt)
	assert.Positive(t, summary.TableCnt)

	// a POST with a body, as the UI's health refresh and cancel calls arrive
	path := "/api/ams/v1/tables/catalogs/olake_iceberg/dbs/shop/tables/orders/health/refresh"
	body, _, _, err = s.PiggyBacking(ctx, http.MethodPost, path, url.Values{}, json.RawMessage(`{}`))
	require.NoError(t, err)
	require.NoError(t, json.Unmarshal(body, &envelope))
	assert.Equal(t, http.StatusOK, envelope.Code)
	assert.Contains(t, string(envelope.Result), `"refreshing":false`)

	body, status, _, err = s.PiggyBacking(ctx, http.MethodGet, "/api/ams/v1/nope", url.Values{}, nil)
	require.NoError(t, err, "an unknown route is still HTTP 200 upstream")
	assert.Equal(t, http.StatusOK, status)
	require.NoError(t, json.Unmarshal(body, &envelope))
	assert.Equal(t, http.StatusNotFound, envelope.Code)
	assert.Equal(t, "mock fusion: no route for GET /api/ams/v1/nope", envelope.Message)
}

// the BFF's own optimization routes, unchanged, on top of the mock
func TestMockServiceExistingCalls(t *testing.T) {
	s := newMockService(0)
	ctx := context.Background()

	tables, err := s.GetTablesWithDetails(ctx, "olake_iceberg", "shop")
	require.NoError(t, err)
	require.Len(t, tables.Tables, 3)
	orders := tables.Tables[0]
	assert.Equal(t, "orders", orders.Name)
	assert.True(t, orders.OLakeCreated)
	assert.True(t, orders.Enabled)
	assert.True(t, orders.SnapshotExpiryEnabled)
	assert.NotEmpty(t, orders.TotalSize)
	assert.Positive(t, orders.HealthScore)
	require.NotNil(t, orders.Minor)
	assert.NotEmpty(t, orders.Minor.RunID)
	require.NotNil(t, orders.Expiry)

	// the Status toggle: one terminal ALTER, then the next read shows it
	off := "false"
	config := &dto.OptimizationTableConfig{Tables: []string{"orders"}}
	config.SQLInput.EnabledForOptimization = &off
	result, err := s.SetProperties(ctx, "olake_iceberg", "shop", config)
	require.NoError(t, err)
	assert.True(t, result.Success)
	tables, err = s.GetTablesWithDetails(ctx, "olake_iceberg", "shop")
	require.NoError(t, err)
	assert.False(t, tables.Tables[0].Enabled)
	assert.True(t, tables.Tables[1].Enabled, "only the named table changed")

	catalog, err := s.GetCatalog(ctx, "customer_dev")
	require.NoError(t, err)
	assert.Equal(t, "customer_dev", catalog.CatalogName)
	assert.Equal(t, "rest", string(catalog.CatalogType))
	assert.NotEmpty(t, catalog.RestCatalogURL)

	deleted, err := s.DeleteCatalog(ctx, "customer_dev")
	require.NoError(t, err)
	assert.Equal(t, "customer_dev", deleted)
	_, err = s.GetCatalog(ctx, "customer_dev")
	var httpErr *HTTPError
	require.True(t, errors.As(err, &httpErr))
	assert.Equal(t, http.StatusNotFound, httpErr.StatusCode)
}
