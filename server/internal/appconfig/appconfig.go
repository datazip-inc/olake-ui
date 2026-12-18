package appconfig

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/moby/moby/client"
	"github.com/spf13/viper"
)

type Config struct {
	AppName                        string
	HTTPPort                       string
	HTTPReadHeaderTimeout          time.Duration
	HTTPReadTimeout                time.Duration
	HTTPWriteTimeout               time.Duration
	HTTPIdleTimeout                time.Duration
	RunMode                        string
	MaxMemory                      int64
	MaxUploadSize                  int64
	PostgresDSN                    string
	EncryptionKey                  string
	OlakePostgresUser              string
	OlakePostgresPassword          string
	OlakePostgresHost              string
	OlakePostgresPort              string
	OlakePostgresDBName            string
	OlakePostgresSSLMode           string
	LogsDir                        string
	SessionOn                      bool
	TemporalAddress                string
	TemporalNamespace              string
	TemporalEnableTLS              bool
	TemporalAPIKey                 string
	TemporalExternal               bool
	TemporalTaskQueue              string
	ContainerRegistryBase          string
	ContainerRegistryUsername      string
	ContainerRegistryPassword      string
	ContainerRegistryInsecure      bool
	ContainerRegistryTLSSkipVerify bool
	ContainerRegistryCACert        string
	MetricsEnabled                 bool
	EnableIngestion                bool // false = Fusion-only install: no Temporal, no ingestion routes
	EnableOptimization             bool
	OptimizationGroup              string
	OptimizationBaseURL            string
	OptimizationUsername           string
	OptimizationPassword           string
	OptimizationRequestTimeout     time.Duration
	GitOpsMode                     string // "kubernetes" or "file"; empty disables GitOps
	PodNamespace                   string // namespace Kubernetes mode watches
	GitOpsFileDir                  string // file based configuration for olake; defaults to /etc/olake/gitops
	GitOpsStateFile                string // file mode status; defaults to OLAKE_GITOPS_FILE_DIR/.olake-gitops-state.json
	GitOpsSecretsRefreshInterval   time.Duration
	GitOpsSecretsAWSRegion         string
	GitOpsSecretsAWSAccessKeyID    string
	GitOpsSecretsAWSSecretKey      string
	GitOpsSecretsGCPProject        string
	GitOpsSecretsAzureTenantID     string
	GitOpsSecretsAzureClientID     string
	GitOpsSecretsAzureClientSecret string
	OlakeStorageMode               string
	OlakeS3Bucket                  string
	OlakeS3Region                  string
	OlakeS3Prefix                  string
	OlakeS3AccessKeyID             string
	OlakeS3SecretAccessKey         string
	OlakeS3Endpoint                string
	ReportURL                      string // OLake relay that forwards issue reports to the maintainers
}

// load reads config/app.yaml and the environment once, on first use, so importing this package
// has no side effects.
var load = sync.OnceValue(loadConfig)

func Load() Config {
	return load()
}

func loadConfig() Config {
	v := viper.New()

	// Auto-detect RUN_MODE default based on execution environment.
	// KUBERNETES_SERVICE_HOST is automatically injected into every pod by Kubernetes.
	// Priority: RUN_MODE env var > app.yaml > this default.
	if os.Getenv("KUBERNETES_SERVICE_HOST") != "" {
		v.SetDefault("RUN_MODE", "staging")
	} else {
		v.SetDefault("RUN_MODE", "dev")
	}

	// Prometheus /metrics is on by default; METRICS_ENABLED=false turns the route off.
	v.SetDefault("METRICS_ENABLED", true)

	// Ingestion is on unless ENABLE_INGESTION=false (Fusion-only installs). The default matters for
	// config files written before this setting existed.
	v.SetDefault("ENABLE_INGESTION", true)

	// GitOps file mode reads manifests from here; mount them at this path.
	v.SetDefault("OLAKE_GITOPS_FILE_DIR", "/etc/olake/gitops")

	// Resources whose config has secret references are re-checked this often for rotated secrets.
	v.SetDefault("OLAKE_GITOPS_SECRETS_REFRESH_INTERVAL", "1h")

	// Issue reports go to OLake's relay, which posts them to the maintainers' Slack channel.
	v.SetDefault("OLAKE_REPORT_URL", "https://analytics.olake.io/report")

	// Note: config priority: env variables -> file (app.yaml)
	v.SetConfigFile("./config/app.yaml")
	if err := v.ReadInConfig(); err != nil {
		// The path is relative to the working directory, which for a test is its package's folder,
		// where there is no config file. Tests run on the defaults and the environment; the server
		// fails fast, since without the file it would start half configured.
		if !(testing.Testing() && errors.Is(err, fs.ErrNotExist)) {
			panic(err)
		}
	}

	// load environment variables
	v.AutomaticEnv()

	return Config{
		AppName:                        strings.TrimSpace(v.GetString("APP_NAME")),
		HTTPPort:                       strings.TrimSpace(v.GetString("HTTP_PORT")),
		HTTPReadHeaderTimeout:          v.GetDuration("HTTP_READ_HEADER_TIMEOUT"),
		HTTPReadTimeout:                v.GetDuration("HTTP_READ_TIMEOUT"),
		HTTPWriteTimeout:               v.GetDuration("HTTP_WRITE_TIMEOUT"),
		HTTPIdleTimeout:                v.GetDuration("HTTP_IDLE_TIMEOUT"),
		RunMode:                        strings.TrimSpace(v.GetString("RUN_MODE")),
		ContainerRegistryBase:          strings.TrimSpace(v.GetString("CONTAINER_REGISTRY_BASE")),
		ContainerRegistryUsername:      strings.TrimSpace(v.GetString("CONTAINER_REGISTRY_USERNAME")),
		ContainerRegistryPassword:      strings.TrimSpace(v.GetString("CONTAINER_REGISTRY_PASSWORD")),
		ContainerRegistryInsecure:      v.GetBool("CONTAINER_REGISTRY_INSECURE"),
		ContainerRegistryTLSSkipVerify: v.GetBool("CONTAINER_REGISTRY_TLS_SKIP_VERIFY"),
		ContainerRegistryCACert:        strings.TrimSpace(v.GetString("CONTAINER_REGISTRY_CA_CERT")),
		LogsDir:                        strings.TrimSpace(v.GetString("LOGS_DIR")),
		TemporalAddress:                strings.TrimSpace(v.GetString("TEMPORAL_ADDRESS")),
		TemporalNamespace:              strings.TrimSpace(v.GetString("TEMPORAL_NAMESPACE")),
		TemporalEnableTLS:              v.GetBool("TEMPORAL_ENABLE_TLS"),
		TemporalAPIKey:                 strings.TrimSpace(v.GetString("TEMPORAL_API_KEY")),
		TemporalExternal:               v.GetBool("TEMPORAL_EXTERNAL"),
		TemporalTaskQueue:              strings.TrimSpace(v.GetString("TEMPORAL_TASK_QUEUE")),
		MaxMemory:                      v.GetInt64("MAX_MEMORY"),
		MaxUploadSize:                  v.GetInt64("MAX_UPLOAD_SIZE"),
		SessionOn:                      v.GetBool("SESSION_ON"),

		PostgresDSN:           strings.TrimSpace(v.GetString("POSTGRES_DB")),
		EncryptionKey:         strings.TrimSpace(v.GetString("OLAKE_SECRET_KEY")),
		OlakePostgresUser:     strings.TrimSpace(v.GetString("OLAKE_POSTGRES_USER")),
		OlakePostgresPassword: strings.TrimSpace(v.GetString("OLAKE_POSTGRES_PASSWORD")),
		OlakePostgresHost:     strings.TrimSpace(v.GetString("OLAKE_POSTGRES_HOST")),
		OlakePostgresPort:     strings.TrimSpace(v.GetString("OLAKE_POSTGRES_PORT")),
		OlakePostgresDBName:   strings.TrimSpace(v.GetString("OLAKE_POSTGRES_DBNAME")),
		OlakePostgresSSLMode:  strings.TrimSpace(v.GetString("OLAKE_POSTGRES_SSLMODE")),

		MetricsEnabled: v.GetBool("METRICS_ENABLED"),

		EnableIngestion:            moduleEnabled(v, "ENABLE_INGESTION", "ingestion"),
		EnableOptimization:         moduleEnabled(v, "ENABLE_OPTIMIZATION", "optimization"),
		OptimizationGroup:          strings.TrimSpace(v.GetString("OPTIMIZATION_GROUP")),
		OptimizationBaseURL:        strings.TrimSpace(v.GetString("OPTIMIZATION_BASE_URL")),
		OptimizationUsername:       strings.TrimSpace(v.GetString("USERNAME")),
		OptimizationPassword:       strings.TrimSpace(v.GetString("PASSWORD")),
		OptimizationRequestTimeout: v.GetDuration("OPTIMIZATION_REQUEST_TIMEOUT"),

		GitOpsMode:             strings.ToLower(strings.TrimSpace(v.GetString("OLAKE_GITOPS_MODE"))),
		PodNamespace:           strings.TrimSpace(v.GetString("POD_NAMESPACE")),
		GitOpsFileDir:          strings.TrimSpace(v.GetString("OLAKE_GITOPS_FILE_DIR")),
		GitOpsStateFile:        strings.TrimSpace(v.GetString("OLAKE_GITOPS_STATE_FILE")),
		OlakeStorageMode:       strings.TrimSpace(v.GetString("OLAKE_STORAGE_MODE")),
		OlakeS3Bucket:          strings.TrimSpace(v.GetString("OLAKE_S3_BUCKET")),
		OlakeS3Region:          strings.TrimSpace(v.GetString("OLAKE_S3_REGION")),
		OlakeS3Prefix:          strings.TrimSpace(v.GetString("OLAKE_S3_PREFIX")),
		OlakeS3AccessKeyID:     strings.TrimSpace(v.GetString("OLAKE_S3_ACCESS_KEY_ID")),
		OlakeS3SecretAccessKey: strings.TrimSpace(v.GetString("OLAKE_S3_SECRET_ACCESS_KEY")),
		OlakeS3Endpoint:        strings.TrimSpace(v.GetString("OLAKE_S3_ENDPOINT")),

		ReportURL: strings.TrimSpace(v.GetString("OLAKE_REPORT_URL")),

		GitOpsSecretsRefreshInterval:   v.GetDuration("OLAKE_GITOPS_SECRETS_REFRESH_INTERVAL"),
		GitOpsSecretsAWSRegion:         strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AWS_REGION")),
		GitOpsSecretsAWSAccessKeyID:    strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AWS_ACCESS_KEY_ID")),
		GitOpsSecretsAWSSecretKey:      strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AWS_SECRET_ACCESS_KEY")),
		GitOpsSecretsGCPProject:        strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_GCP_PROJECT")),
		GitOpsSecretsAzureTenantID:     strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AZURE_TENANT_ID")),
		GitOpsSecretsAzureClientID:     strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AZURE_CLIENT_ID")),
		GitOpsSecretsAzureClientSecret: strings.TrimSpace(v.GetString("OLAKE_GITOPS_SECRETS_AZURE_CLIENT_SECRET")),
	}
}

// how long the "auto" module check waits for Docker
const moduleLookupTimeout = 10 * time.Second

// moduleEnabled reads a module switch. "auto" turns the module on when a Docker container labelled
// olake.module=<module> exists, running or not: docker compose only creates the services of the
// profiles that run, and after a reboot Docker may start olake-ui before them.
func moduleEnabled(v *viper.Viper, key, module string) bool {
	if !strings.EqualFold(strings.TrimSpace(v.GetString(key)), "auto") {
		return v.GetBool(key)
	}
	cli, err := client.New(client.FromEnv)
	if err != nil {
		return false
	}
	defer cli.Close()
	ctx, cancel := context.WithTimeout(context.Background(), moduleLookupTimeout)
	defer cancel()
	res, err := cli.ContainerList(ctx, client.ContainerListOptions{
		All:     true,
		Limit:   1,
		Filters: make(client.Filters).Add("label", "olake.module="+module),
	})
	return err == nil && len(res.Items) > 0
}
