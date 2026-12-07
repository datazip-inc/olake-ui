package optimization

import (
	"testing"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
)

func TestMapCatalogPropertiesBigLakeForwardsGCPCredentials(t *testing.T) {
	config := &models.Config{
		CatalogType:           "biglake",
		RestCatalogURL:        "https://biglake.googleapis.com/iceberg/v1/restcatalog",
		IcebergS3Path:         "gs://bucket",
		GCPServiceAccountJSON: `{"type":"service_account"}`,
		GCPAuthScopes:         "https://www.googleapis.com/auth/cloud-platform",
		GCPProjectID:          "my-project",
	}
	props := map[string]string{}
	mapCatalogProperties(config, props)

	want := map[string]string{
		constants.OptGCPServiceAccountJSON: `{"type":"service_account"}`,
		constants.OptGCPAuthScopes:         "https://www.googleapis.com/auth/cloud-platform",
		constants.OptGCPUserProjectHeader:  "my-project",
		"rest.auth.type":                   "org.apache.iceberg.gcp.auth.GoogleAuthManager",
		"uri":                              "https://biglake.googleapis.com/iceberg/v1/restcatalog",
		"warehouse":                        "gs://bucket",
		constants.OptOLakeCatalogType:      "biglake",
	}
	for k, v := range want {
		if props[k] != v {
			t.Errorf("property %q = %q, want %q", k, props[k], v)
		}
	}
}

func TestMapCatalogPropertiesNonBigLakeHasNoGCPCredentials(t *testing.T) {
	config := &models.Config{
		CatalogType:           "polaris",
		RestCatalogURL:        "https://polaris",
		GCPServiceAccountJSON: `{"type":"service_account"}`,
	}
	props := map[string]string{}
	mapCatalogProperties(config, props)

	if _, ok := props[constants.OptGCPServiceAccountJSON]; ok {
		t.Errorf("non-BigLake catalog must not get the GCP service account key")
	}
}

func TestMapCatalogToDestBigLakeReadsGCPFields(t *testing.T) {
	catalog := &dto.CatalogRequest{
		Name: "bl",
		Type: "rest",
		Properties: map[string]string{
			constants.OptOLakeCatalogType:      "biglake",
			constants.OptGCPServiceAccountJSON: "********",
			constants.OptGCPAuthScopes:         "scope-a",
			constants.OptGCPUserProjectHeader:  "my-project",
			"uri":                              "https://biglake",
		},
	}
	config, err := mapCatalogToDest(catalog)
	if err != nil {
		t.Fatal(err)
	}
	if config.GCPServiceAccountJSON != "********" || config.GCPAuthScopes != "scope-a" ||
		config.GCPProjectID != "my-project" {
		t.Errorf("unexpected GCP fields: %+v", config)
	}
}
