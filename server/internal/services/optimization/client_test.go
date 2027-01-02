package optimization

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestCatalogNameIsEscaped(t *testing.T) {
	for _, name := range []string{"lake", "a b", "a%zz", "a?b", "a#b", "a/b"} {
		t.Run(name, func(t *testing.T) {
			var got string
			s := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
				got = r.URL.Path // decoded, as Fusion reads it
				_, _ = w.Write([]byte(`{"code":200,"message":"success"}`))
			})

			_, err := s.DeleteCatalog(context.Background(), name)

			assert.NoError(t, err)
			assert.Equal(t, "/api/ams/v1/catalogs/"+name, got)
		})
	}
}

// The request URL holds Fusion's apiKey and signature, and the handlers answer with the error's text.
func TestRequestErrorHasNoCredentials(t *testing.T) {
	server := httptest.NewServer(http.NotFoundHandler())
	server.Close() // Fusion is down
	s := &Service{baseURL: server.URL, client: server.Client(), apiKey: "secret-key", apiSecret: "test"}

	for name, path := range map[string]string{
		"fusion is down": "/api/ams/v1/catalogs/lake",
		"invalid path":   "/api/ams/v1/catalogs/a%zz",
	} {
		t.Run(name, func(t *testing.T) {
			err := s.DoExec(context.Background(), http.MethodGet, path, url.Values{}, nil)

			assert.Error(t, err)
			assert.NotContains(t, err.Error(), "secret-key")
			assert.NotContains(t, err.Error(), "signature")
		})
	}
}
