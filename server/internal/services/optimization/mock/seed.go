package mock

import (
	"strconv"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
)

const (
	mb = 1 << 20
	gb = 1 << 30

	// the catalog OLake ingestion writes to; its tables carry the olake_2pc property
	olakeCatalog = "olake_iceberg"

	optimizerGroup = "spark-container"

	// crons are 5-field unix crons, as Fusion reads them
	cronHourly   = "0 * * * *"
	cronEvery6h  = "0 */6 * * *"
	cronEvery8h  = "0 */8 * * *"
	cronEvery12h = "0 */12 * * *"
	cronDaily1am = "0 1 * * *"
	cronDaily2am = "0 2 * * *"
	cronSunday3  = "0 3 * * 0"
)

// profile describes one seeded table: where it starts 7 days ago, what ingestion writes per commit
// and which jobs are scheduled. Scores are never set here; they come out of the simulation.
type profile struct {
	catalog, db, table string
	columns            string // "name:type" list, ! marks a required column
	partitionBy        string // column the table is partitioned on, by day

	sizeGB      float64
	rowBytes    int64 // average compressed bytes per row
	commitEvery time.Duration
	files       float64 // data files one commit writes
	fileMB      float64 // their average size
	// share of the rows deleted per day, written as equality or as position deletes
	eqPerDay, posPerDay float64

	// state at the start of the window
	fragmentShare, undersizedShare float64 // share of the data bytes in each size band
	fragmentMB                     float64
	eqStart, posStart              float64 // share of the rows
	expirableStart                 int64   // snapshots already past the keep time

	optimizing, cleanup        bool   // self-optimizing.enabled, snapshot-expire.enabled
	minor, major, full, expiry string // crons, "" when not scheduled
	// share of the fragments and equality deletes one lite run gets to; 0 means nearly all
	minorShare float64

	failLastHours  int  // compaction runs fail during the last N hours
	failFull       bool // full runs always fail
	quietLastHours int  // ingestion stopped N hours ago
	running        bool // a lite run is still in flight at server start
	slow           bool // health refresh does not finish within its 10 s
	unchecked      bool // the health job has not looked at this table yet
}

// about 2.4 TB over 3 catalogs. Profiles are tuned so the computed tiers come out near
// 3 critical, 4 warning, 8 healthy and 1 not determined, with 5 tables that have optimizing off.
var profiles = []profile{
	// commits every minute and its runs have been failing for 2 days: the score sinks into Warning
	{
		catalog: olakeCatalog, db: "shop", table: "orders", partitionBy: "created_at",
		columns: "order_id:long!, customer_id:long!, status:string!, amount:decimal(12,2), currency:string, created_at:timestamptz!, updated_at:timestamptz",
		sizeGB:  20, rowBytes: 96, commitEvery: time.Minute, files: 1, fileMB: 0.25, eqPerDay: 0.0018,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
		failLastHours: 48,
	},
	// only lite runs are scheduled and they do not keep up: small and medium files pile up.
	// One of them is still running, so cancelling a run can be tried
	{
		catalog: olakeCatalog, db: "shop", table: "customers", partitionBy: "created_at",
		columns: "customer_id:long!, email:string!, full_name:string, country:string, lifetime_value:decimal(12,2), created_at:timestamptz!",
		sizeGB:  3, rowBytes: 140, commitEvery: 10 * time.Minute, files: 3, fileMB: 0.4,
		fragmentShare: 0.03, fragmentMB: 0.4, undersizedShare: 0.45,
		optimizing: true, cleanup: true, minor: cronEvery6h, expiry: cronEvery12h, minorShare: 0.4,
		running: true,
	},
	{
		catalog: olakeCatalog, db: "shop", table: "order_items", partitionBy: "created_at",
		columns: "order_item_id:long!, order_id:long!, product_id:long!, quantity:int!, unit_price:decimal(10,2), created_at:timestamptz!",
		sizeGB:  42, rowBytes: 64, commitEvery: 5 * time.Minute, files: 2, fileMB: 4, eqPerDay: 0.05,
		optimizing: true, cleanup: true, minor: cronHourly, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
	},
	{
		catalog: olakeCatalog, db: "crm", table: "accounts", partitionBy: "created_at",
		columns: "account_id:long!, name:string!, industry:string, owner_id:long, annual_revenue:double, created_at:timestamptz!",
		sizeGB:  6, rowBytes: 180, commitEvery: 20 * time.Minute, files: 1, fileMB: 2.5, eqPerDay: 0.03,
		optimizing: true, cleanup: true, minor: cronHourly, major: cronEvery8h, full: cronSunday3, expiry: cronEvery12h,
	},
	// the source has been paused for 30 hours, so crons fire with nothing new to process
	{
		catalog: olakeCatalog, db: "crm", table: "contacts", partitionBy: "created_at",
		columns: "contact_id:long!, account_id:long!, email:string, phone:string, title:string, created_at:timestamptz!",
		sizeGB:  12, rowBytes: 150, commitEvery: 10 * time.Minute, files: 1, fileMB: 1, eqPerDay: 0.012,
		optimizing: true, cleanup: true, minor: cronHourly, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
		quietLastHours: 30,
	},
	{
		catalog: olakeCatalog, db: "events", table: "clickstream", partitionBy: "event_time",
		columns: "event_id:string!, session_id:string!, user_id:long, event_type:string!, url:string, properties:string, event_time:timestamptz!",
		sizeGB:  180, rowBytes: 110, commitEvery: 2 * time.Minute, files: 1, fileMB: 3,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
	},

	// a streaming job has written tiny files for months and nothing ever merged them
	{
		catalog: "analytics_prod", db: "finance", table: "sales", partitionBy: "sold_at",
		columns: "sale_id:long!, store_id:int!, product_id:long!, quantity:int!, net_amount:decimal(14,2)!, tax_amount:decimal(14,2), sold_at:timestamptz!",
		sizeGB:  412, rowBytes: 72, commitEvery: 5 * time.Minute, files: 4, fileMB: 3,
		fragmentShare: 0.93, fragmentMB: 3.5, expirableStart: 1200,
	},
	// heavy merge-on-read updates: lite runs reach a fifth of the deletes and the full run keeps failing
	{
		catalog: "analytics_prod", db: "finance", table: "ledger", partitionBy: "posted_at",
		columns: "entry_id:long!, account_code:string!, debit:decimal(16,2), credit:decimal(16,2), reference:string, posted_at:timestamptz!",
		sizeGB:  86, rowBytes: 88, commitEvery: 5 * time.Minute, files: 4, fileMB: 8, eqPerDay: 0.08, posPerDay: 0.03,
		fragmentShare: 0.012, fragmentMB: 8, eqStart: 0.07, posStart: 0.04,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am, minorShare: 0.2,
		failFull: true,
	},
	{
		catalog: "analytics_prod", db: "finance", table: "invoices", partitionBy: "issued_at",
		columns: "invoice_id:long!, customer_id:long!, status:string!, total:decimal(14,2)!, due_date:date, issued_at:timestamptz!",
		sizeGB:  28, rowBytes: 120, commitEvery: 10 * time.Minute, files: 1, fileMB: 8, eqPerDay: 0.04,
		optimizing: true, cleanup: true, minor: cronHourly, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
	},
	{
		catalog: "analytics_prod", db: "marketing", table: "campaign_events", partitionBy: "event_time",
		columns: "event_id:string!, campaign_id:long!, channel:string!, user_id:long, cost_micros:long, event_time:timestamptz!",
		sizeGB:  240, rowBytes: 90, commitEvery: 5 * time.Minute, files: 2, fileMB: 5, eqPerDay: 0.012,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
	},
	// batch loads that already write well-sized files: healthy without compaction
	{
		catalog: "analytics_prod", db: "marketing", table: "ad_spend", partitionBy: "spend_date",
		columns: "ad_id:long!, campaign_id:long!, platform:string!, impressions:long, clicks:long, spend:decimal(12,2), spend_date:date!",
		sizeGB:  96, rowBytes: 60, commitEvery: 30 * time.Minute, files: 1, fileMB: 70,
		cleanup: true, minor: cronHourly, major: cronEvery8h, expiry: cronEvery12h,
	},
	// the largest table of the lake: a health refresh does not finish within its 10 s
	{
		catalog: "analytics_prod", db: "product", table: "page_views", partitionBy: "viewed_at",
		columns: "view_id:string!, user_id:long, page:string!, referrer:string, device:string, country:string, duration_ms:int, viewed_at:timestamptz!",
		sizeGB:  1200, rowBytes: 100, commitEvery: 5 * time.Minute, files: 3, fileMB: 8,
		fragmentShare: 0.4, fragmentMB: 4,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, full: cronSunday3, expiry: cronDaily1am,
		slow: true,
	},

	// a tenth of the rows change every day and lite runs only reach a fifth of the deletes
	{
		catalog: "customer_dev", db: "sales", table: "payments", partitionBy: "paid_at",
		columns: "payment_id:long!, order_id:long!, method:string!, status:string!, amount:decimal(12,2)!, paid_at:timestamptz!",
		sizeGB:  150, rowBytes: 80, commitEvery: 5 * time.Minute, files: 2, fileMB: 21, eqPerDay: 0.08,
		eqStart: 0.07, posStart: 0.03,
		optimizing: true, cleanup: true, minor: cronEvery6h, major: cronDaily2am, expiry: cronDaily1am, minorShare: 0.2,
	},
	{
		catalog: "customer_dev", db: "sales", table: "refunds", partitionBy: "refunded_at",
		columns: "refund_id:long!, payment_id:long!, reason:string, amount:decimal(12,2)!, refunded_at:timestamptz!",
		sizeGB:  8, rowBytes: 84, commitEvery: 30 * time.Minute, files: 1, fileMB: 6,
		fragmentShare: 0.2, fragmentMB: 2, undersizedShare: 0.4, expirableStart: 600,
	},
	{
		catalog: "customer_dev", db: "support", table: "tickets", partitionBy: "opened_at",
		columns: "ticket_id:long!, customer_id:long!, priority:string!, status:string!, subject:string, assignee:string, opened_at:timestamptz!",
		sizeGB:  18, rowBytes: 210, commitEvery: 15 * time.Minute, files: 1, fileMB: 2, eqPerDay: 0.001,
		fragmentShare: 0.01, fragmentMB: 2, eqStart: 0.012,
		cleanup: true, expiry: cronEvery12h,
	},
	// registered a moment ago: the health job has not scored it yet
	{
		catalog: "customer_dev", db: "support", table: "chat_transcripts", partitionBy: "started_at",
		columns: "chat_id:string!, ticket_id:long, agent_id:long, transcript:string, sentiment:double, started_at:timestamptz!",
		sizeGB:  55, rowBytes: 900, commitEvery: 30 * time.Minute, files: 1, fileMB: 30,
		undersizedShare: 0.3, expirableStart: 400,
		unchecked: true,
	},
}

// properties are the table properties /details returns: the Fusion keys the UI reads and writes
// plus a few ordinary Iceberg ones.
func (p *profile) properties(seed uint64) map[string]string {
	props := map[string]string{
		"format-version":                             "2",
		"write.format.default":                       "parquet",
		"write.parquet.compression-codec":            "zstd",
		"write.delete.mode":                          "merge-on-read",
		"write.update.mode":                          "merge-on-read",
		"write.merge.mode":                           "merge-on-read",
		"write.metadata.delete-after-commit.enabled": "true",
		"write.metadata.previous-versions-max":       "100",
		"self-optimizing.group":                      optimizerGroup,
		constants.OptEnableOptimization:              strconv.FormatBool(p.optimizing),
		constants.OptTargetFileSize:                  strconv.Itoa(defaultTargetSize),
		constants.OptSnapshotExpireEnabled:           strconv.FormatBool(p.cleanup),
		constants.OptSnapshotKeepDuration:            "7d",
		constants.OptSnapshotKeepMinCount:            "30",
	}
	for key, cron := range map[string]string{
		constants.OptMinorCron:          p.minor,
		constants.OptMajorCron:          p.major,
		constants.OptFullCron:           p.full,
		constants.OptSnapshotExpireCron: p.expiry,
	} {
		if cron != "" {
			props[key] = cron
		}
	}
	if p.catalog == olakeCatalog {
		// OLake's two-phase-commit marker; the BFF and Fusion only look at its presence
		props["olake_2pc"] = strconv.FormatUint(seed, 16)
	}
	return props
}

// catalog is Fusion's catalog registration, in the shape GET /catalogs/{catalog} returns.
type catalog struct {
	Name            string            `json:"name"`
	Type            string            `json:"type"`
	OptimizerGroup  string            `json:"optimizerGroup"`
	TableFormatList []string          `json:"tableFormatList"`
	StorageConfig   map[string]string `json:"storageConfig"`
	AuthConfig      map[string]string `json:"authConfig"`
	Properties      map[string]string `json:"properties"`
	TableProperties map[string]string `json:"tableProperties"`
}

func seedCatalogs(start time.Time) []*catalog {
	createdAt := func(daysAgo int) string {
		return start.AddDate(0, 0, -daysAgo).UTC().Format("02 Jan 2006")
	}
	s3 := func(region string) map[string]string {
		return map[string]string{"storage.type": constants.DefaultOptimizationStorageType, "storage.s3.region": region}
	}

	return []*catalog{
		{
			Name: olakeCatalog, Type: "custom", OptimizerGroup: optimizerGroup, TableFormatList: constants.OptimizeTableFormatList,
			StorageConfig: map[string]string{
				"storage.type": constants.DefaultOptimizationStorageType, "storage.s3.region": "us-east-1", "storage.s3.endpoint": "http://minio:9000",
			},
			AuthConfig: map[string]string{"auth.type": "AK/SK", "auth.ak_sk.access_key": "mock-access-key", "auth.ak_sk.secret_key": "mock-secret-key"},
			Properties: map[string]string{
				constants.OptCreatedAt: createdAt(96), constants.OptOLakeCreated: "true", constants.OptOLakeCatalogType: "jdbc", constants.OptCacheEnabled: "false",
				"warehouse": "s3://warehouse/olake_iceberg", "catalog-impl": "org.apache.iceberg.jdbc.JdbcCatalog",
				"uri": "jdbc:postgresql://postgres:5432/iceberg", "jdbc.user": "iceberg", "jdbc.password": "mock-password",
				"io-impl": "org.apache.iceberg.aws.s3.S3FileIO", "s3.path-style-access": "true",
				"table.self-optimizing.enabled": "false", "table.self-optimizing.quota": "0.1",
			},
			TableProperties: map[string]string{},
		},
		{
			Name: "analytics_prod", Type: "glue", OptimizerGroup: optimizerGroup, TableFormatList: constants.OptimizeTableFormatList,
			StorageConfig: s3("us-east-1"),
			AuthConfig:    map[string]string{"auth.type": "CUSTOM"},
			Properties: map[string]string{
				constants.OptCreatedAt: createdAt(212), constants.OptOLakeCatalogType: "glue", constants.OptCacheEnabled: "false",
				"warehouse": "s3://analytics-prod-lake/warehouse", "client.region": "us-east-1",
				"table.self-optimizing.enabled": "false", "table.self-optimizing.quota": "0.1",
			},
			TableProperties: map[string]string{},
		},
		{
			Name: "customer_dev", Type: "rest", OptimizerGroup: optimizerGroup, TableFormatList: constants.OptimizeTableFormatList,
			StorageConfig: s3("eu-west-1"),
			AuthConfig:    map[string]string{"auth.type": "CUSTOM"},
			Properties: map[string]string{
				constants.OptCreatedAt: createdAt(41), constants.OptOLakeCatalogType: "rest", constants.OptCacheEnabled: "false",
				"uri": "http://lakekeeper.dev.internal:8181/catalog", "warehouse": "customer_dev",
				"rest.auth.type": "none", "rest.sigv4-enabled": "false",
				"table.self-optimizing.enabled": "false", "table.self-optimizing.quota": "0.1",
			},
			TableProperties: map[string]string{},
		},
	}
}

// warehouse is where a catalog keeps its tables; catalogs created through the API fall back to a
// bucket named after them.
func (c *catalog) warehouse() string {
	if location := c.Properties["warehouse"]; len(location) > 5 && location[:5] == "s3://" {
		return location
	}
	return "s3://warehouse/" + c.Name
}
