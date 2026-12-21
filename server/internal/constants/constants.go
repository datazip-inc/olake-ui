package constants

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/spf13/viper"
)

var (
	defaultPort                  = 8000
	version                      = "Not Set"
	commitsha                    = "Not Set"
	releasechannel               = "Not Set"
	defaultBaseHost              = "localhost"
	DefaultTimeZone              = "Asia/Kolkata"
	DefaultUsername              = "olake"
	DefaultPassword              = "password"
	EncryptionKey                = "OLAKE_SECRET_KEY"
	TableNameMap                 = map[TableType]string{}
	DefaultConfigDir             = "/tmp/olake-config"
	DefaultFileMode  os.FileMode = 0o644
	DefaultDirMode   os.FileMode = 0o755

	DefaultLogRetentionPeriod = 30
	DefaultCancelSyncWaitTime = 30 * time.Second
	// ReportSendTimeout bounds sending an issue report, which reads the run's logs and sends at most
	// 30 MB of them.
	ReportSendTimeout           = 3 * time.Minute
	DefaultListWorkflowPageSize = 500

	// AgentSyncPauseNote is the pause note on a job's schedule while an agent sync starts. For that
	// moment the schedule's sync input carries the agent flag, and a run started from it copies the
	// flag. The worker checks for the same note before it lifts the pause.
	AgentSyncPauseNote = "agent sync starting"
	// AgentSyncStartedNote replaces AgentSyncPauseNote when the pause is lifted.
	AgentSyncStartedNote  = "agent sync started"
	AgentSyncPollInterval = 250 * time.Millisecond
	// AgentSyncStartTimeout bounds the wait for the schedule to start or skip the agent's run.
	AgentSyncStartTimeout = 5 * time.Second

	// versions
	DefaultSpecVersion               = "v0.2.0"
	DefaultClearDestinationVersion   = "v0.3.0"
	DefaultMaxDiscoverThreadsVersion = "v0.3.18"
	MinStreamsV2Version              = "v1.0.0"
	// StreamsMigrationConcurrency bounds the conversion workflows a streams migration runs at once
	StreamsMigrationConcurrency = 8

	StreamsFile          = "streams.json"
	AvailableStreamsFile = "available_streams.json"
	SelectedStreamsFile  = "selected_streams.json"
	// LegacyJobMarkerFile marks a discover operation started for a legacy job, so its result keeps
	// streams_config even when the driver also writes the split files
	LegacyJobMarkerFile = "legacy_job.txt"

	// DefaultQueryEnginesVersion is the first release with the query engine flags; older images reject them.
	DefaultQueryEnginesVersion = "v0.11.0"

	// logging
	EnvLogLevel          = "LOG_LEVEL"
	EnvLogFormat         = "LOG_FORMAT"
	OrderByUpdatedAtDesc = "-updated_at"
	// Frontend index path key
	FrontendIndexPath = "FRONTEND_INDEX_PATH"
	TemporalTaskQueue = "OLAKE_DOCKER_TASK_QUEUE"

	// command flags
	MaxDiscoverThreadsFlag    = "--max-discover-threads"
	AvailableQueryEnginesFlag = "--available-query-engines"
	TargetQueryEnginesFlag    = "--target-query-engines"
	DefaultMaxDiscoverThreads = 50

	// conf keys
	ConfEncryptionKey         = "encryptionkey"
	ConfTemporalAddress       = "TEMPORAL_ADDRESS"
	ConfDeploymentMode        = "DEPLOYMENT_MODE"
	ConfRunMode               = "runmode"
	ConfContainerRegistryBase = "CONTAINER_REGISTRY_BASE"

	// Optional credentials/TLS for generic (Docker Registry v2) container registries
	// such as Harbor, Nexus, Quay, GitLab, or a plain registry:2. These are ignored
	// for ECR/GCR (which authenticate via cloud IAM) and for Docker Hub.
	EnvRegistryUsername      = "CONTAINER_REGISTRY_USERNAME"
	EnvRegistryPassword      = "CONTAINER_REGISTRY_PASSWORD"
	EnvRegistryInsecure      = "CONTAINER_REGISTRY_INSECURE"        // allow plain-HTTP registries (e.g. host:5000)
	EnvRegistryTLSSkipVerify = "CONTAINER_REGISTRY_TLS_SKIP_VERIFY" // skip TLS verification for self-signed HTTPS
	EnvRegistryCACert        = "CONTAINER_REGISTRY_CA_CERT"         // PEM CA bundle contents for a private CA

	// database keys
	ConfPostgresDB            = "postgresdb"
	ConfOLakePostgresUser     = "OLAKE_POSTGRES_USER"
	ConfOLakePostgresPassword = "OLAKE_POSTGRES_PASSWORD"
	ConfOLakePostgresHost     = "OLAKE_POSTGRES_HOST"
	ConfOLakePostgresPort     = "OLAKE_POSTGRES_PORT"
	ConfOLakePostgresDBname   = "OLAKE_POSTGRES_DBNAME"
	ConfOLakePostgresSslmode  = "OLAKE_POSTGRES_SSLMODE"

	// app env
	EnvAppEnvironment    = "APP_ENV"
	EnvCustomDriverImage = "CUSTOM_DRIVER_VERSION"

	// job config storage
	StorageModeS3  = "s3"
	StorageModeNFS = "nfs"

	// App environment supported values: production/development
	AppEnvProduction  = "production"
	AppEnvDevelopment = "development"

	// logs config
	// LogReadChunkSize is the number of bytes read per chunk when scanning log files.
	LogReadChunkSize = 64 * 1024 // 64KB

	// DefaultLogsLimit is the number of log entries returned if no limit is provided.
	DefaultLogsLimit = 1000

	// MaxLogsLimit caps the log entries one request may ask for, so a large
	// limit cannot make the server hold huge pages in memory.
	MaxLogsLimit = 5000

	// SyncLogFileName is the connector's log inside a run's logs/sync_* folder.
	SyncLogFileName = "olake.log"

	// WorkerLogFileName is written by the olake worker in a run's logs folder.
	WorkerLogFileName = "worker.log"

	// DefaultLogsDirection is the fallback pagination direction ("older" or "newer").
	DefaultLogsDirection = "older"

	ConnectorLogPrefix = "connector"
	WorkerLogPrefix    = "worker"

	// WorkerLogRelDir is where the worker writes its log chunks in S3 mode,
	// relative to a run's folder (the worker's constants.WorkerLogRelDir).
	WorkerLogRelDir = "logs/worker"

	// ExecutorEnvironment indicates the runtime environment. Defaults to "docker"
	// and is updated to "kubernetes" at startup if KUBERNETES_SERVICE_HOST is set.
	ExecutorEnvironment = "docker"

	// Optimization Constants

	// conf keys
	ConfEnableOptimization   = "ENABLE_OPTIMIZATION"
	ConfOptimizationBaseURL  = "OPTIMIZATION_BASE_URL"
	ConfOptimizationUsername = "USERNAME"
	ConfOptimizationPassword = "PASSWORD"
	ConfOptimizationGroup    = "OPTIMIZATION_GROUP"

	// api paths
	OptPathCatalogs                 = "/api/ams/v1/catalogs"
	OptPathCatalogDetail            = "/api/ams/v1/catalogs/%s"
	OptPathCatalogTables            = "/api/ams/v1/catalogs/%s/databases/%s/tables"
	OptPathTableDetails             = "/api/ams/v1/tables/catalogs/%s/dbs/%s/tables/%s/details"
	OptPathTableOptimizingProcesses = "/api/ams/v1/tables/catalogs/%s/dbs/%s/tables/%s/optimizing-processes"
	OptPathTerminalExecute          = "/api/ams/v1/terminal/catalogs/%s/execute"
	OptPathTerminalLogs             = "/api/ams/v1/terminal/%s/logs"
	OptPathTelemetryInstallID       = "/api/ams/v1/telemetry/install-id"

	// others
	OptMaxTimeout         = 10 * time.Minute
	OptSessionTimeout     = 5 * time.Minute // used for fusion poll (terminal query execution)
	OptMinorCron          = "self-optimizing.minor.trigger.cron"
	OptMajorCron          = "self-optimizing.major.trigger.cron"
	OptFullCron           = "self-optimizing.full.trigger.cron"
	OptTargetFileSize     = "self-optimizing.target-size"
	OptEnableOptimization = "self-optimizing.enabled"
	// snapshot expiry (cleanup) table properties; Fusion reads the cron as a 5-field unix cron,
	// the keep duration as a number with d/h/min/s (bare number = days).
	OptSnapshotExpireEnabled = "snapshot-expire.enabled"
	OptSnapshotExpireCron    = "snapshot-expire.trigger.cron"
	OptSnapshotKeepDuration  = "snapshot.keep.duration"
	OptSnapshotKeepMinCount  = "snapshot.keep.min-count"
	OptSQLCommand            = "ALTER TABLE %s.%s SET TBLPROPERTIES (%s)"
	// Fusion optimizing process types: the three compaction levels and snapshot expiry.
	OptProcessTypeMinor  = "MINOR"
	OptProcessTypeMajor  = "MAJOR"
	OptProcessTypeFull   = "FULL"
	OptProcessTypeExpiry = "EXPIRY"
	// properties
	OptCreatedAt        = "created-at"
	OptCacheEnabled     = "cache-enabled"
	OptOLakeCreated     = "olake_created"
	OptOLakeCatalogType = "olake-catalog-type"
	// to store user selected value: "Token" instead of our converted "oauth2"
	OptOLakeAuthType = "olake-rest-auth-type"
	// OptimizeTableFormatList defines supported table formats for catalogs
	OptimizeTableFormatList = []string{"ICEBERG"}
	// hard-coding to S3 now, as the other options are "hadoop" & "OSS" for optimization
	// GCS & ADLS are supported, given the catalog manages the sdk (eg, Lakekeeper with GCS flavour)
	DefaultOptimizationStorageType = "S3"
	CatalogSpecVersion             = "v0.9.1"
	CatalogSpecType                = "iceberg"
	IcebergCatalogSpecFile         = "server/internal/services/optimization/resources/spec.json"

	RESTCatalogs = []string{
		"rest",
		"lakekeeper",
		"nessie",
		"s3tables",
		"unity",
		"polaris",
		"biglake",
	}

	ContextUserIDKey = "user_id"
	ProjectIDParam   = "projectid"
)

const SourceTypePostgres = "postgres"

// Supported database/source types
var SupportedSourceTypes = []string{
	"mysql",
	"postgres",
	"oracle",
	"mongodb",
	"kafka",
	"s3",
	"db2",
	"mssql",
}

// Supported database/source types
var SupportedDestinationTypes = []string{
	"parquet",
	"iceberg",
}

var AppVersion string

func Init() {
	viper.AutomaticEnv()
	viper.SetDefault(EnvLogFormat, "console")
	viper.SetDefault(EnvLogLevel, "info")
	viper.SetDefault(EnvAppEnvironment, AppEnvProduction)
	viper.SetDefault("PORT", defaultPort)
	viper.SetDefault("BUILD", version)
	viper.SetDefault("COMMITSHA", commitsha)
	viper.SetDefault("RELEASE_CHANNEL", releasechannel)
	viper.SetDefault("BASE_HOST", defaultBaseHost)
	viper.SetDefault("BASE_URL", fmt.Sprintf("%s:%v", viper.GetString("BASE_HOST"), viper.GetString("PORT")))
	viper.SetDefault(FrontendIndexPath, "/opt/frontend/dist/index.html")
	viper.SetDefault(ConfEnableOptimization, false)

	checkForRequiredVariables()

	AppVersion = viper.GetString("APP_VERSION")

	if viper.GetString("KUBERNETES_SERVICE_HOST") != "" {
		ExecutorEnvironment = "kubernetes"
	}

	// init table names
	TableNameMap = map[TableType]string{
		UserTable:            "olake-$$-user",
		SourceTable:          "olake-$$-source",
		DestinationTable:     "olake-$$-destination",
		JobTable:             "olake-$$-job",
		CatalogTable:         "olake-$$-catalog",
		SessionTable:         "session",
		ProjectSettingsTable: "olake-$$-project-settings",
	}

	// replace $$ with the environment
	for k, v := range TableNameMap {
		TableNameMap[k] = strings.ReplaceAll(v, "$$", appconfig.Load().RunMode)
	}
}

func checkForRequiredVariables() {
	cfg := appconfig.Load()

	databaseEnvs := map[string]string{
		"OLAKE_POSTGRES_USER":     cfg.OlakePostgresUser,
		"OLAKE_POSTGRES_PASSWORD": cfg.OlakePostgresPassword,
		"OLAKE_POSTGRES_HOST":     cfg.OlakePostgresHost,
		"OLAKE_POSTGRES_PORT":     cfg.OlakePostgresPort,
		"OLAKE_POSTGRES_DBNAME":   cfg.OlakePostgresDBName,
		"OLAKE_POSTGRES_SSLMODE":  cfg.OlakePostgresSSLMode,
	}

	// required env values for database: if a full DSN is provided, we don't require individual DB parts.
	if strings.TrimSpace(cfg.PostgresDSN) != "" {
		return
	}
	for name, value := range databaseEnvs {
		if strings.TrimSpace(value) == "" {
			panic("Required config variable not found: " + name)
		}
	}
}
