package tests

// Helpers for TestIntegration. The stacks it runs against are started by `make test.stack.up`
// on the machine's own Docker; see the integration test targets in the Makefile.

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/apache/spark-connect-go/v35/spark/sql"
	"github.com/jmoiron/sqlx"
	"github.com/stretchr/testify/require"
)

const (
	// Ports the test stacks publish on the Docker host.
	sourceHost = "localhost"
	sourcePort = "5433"
	sparkHost  = "localhost"
	sparkPort  = "15002"

	// Fail the run if the stack would send telemetry. TELEMETRY_DISABLED comes
	// from server/tests/docker-compose.ci.yml, not from this process's env.
	verifyTelemetryOffCmd = `
        for s in olake-ui olake-temporal-worker; do
            [ "$(docker exec $s printenv TELEMETRY_DISABLED)" = "true" ] || { echo "telemetry not disabled in $s"; exit 1; }
        done &&
        curl -sf http://localhost:8000/telemetry-id | grep -q '"user_id":""' || { echo "telemetry-id is not empty"; exit 1; }
    `

	playwrightSpec = "tests/flows/job-end-to-end.spec.ts"

	icebergDB        = "postgres_iceberg_jdbc_job_postgres_public"
	icebergCatalog   = "olake_iceberg"
	currentTestTable = "postgres_test_table_olake"
)

// projectRoot is the repository root; `go test` runs in server/tests.
func projectRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	require.NoError(t, err, "could not determine project root")
	return root
}

// servicesHost is where containers reach the ports the test stacks publish on the Docker host:
// the default bridge's gateway on Linux, host.docker.internal on Docker Desktop. Both the
// Playwright container and the connector containers the worker starts use it.
// TEST_SERVICES_HOST overrides it, for a Docker with a different bridge network.
func servicesHost() string {
	if host := os.Getenv("TEST_SERVICES_HOST"); host != "" {
		return host
	}
	if runtime.GOOS == "darwin" {
		return "host.docker.internal"
	}
	return "172.17.0.1"
}

// playwrightImage is the official Playwright image for the @playwright/test version the UI
// installed. Its browser and system libraries match that version, so the test does not depend
// on which OS the machine runs (Playwright has no build of its browsers for every distro).
func playwrightImage(t *testing.T, uiDir string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(uiDir, "node_modules", "@playwright", "test", "package.json"))
	require.NoError(t, err, "@playwright/test is not installed; run `make test.ui.deps`")
	var pkg struct {
		Version string `json:"version"`
	}
	require.NoError(t, json.Unmarshal(raw, &pkg), "could not read the @playwright/test version")
	return fmt.Sprintf("mcr.microsoft.com/playwright:v%s-noble", pkg.Version)
}

// runPlaywright runs one spec in the Playwright image against the UI at servicesHost:8000.
// It runs as the calling user so the files it writes under ui/ stay theirs.
func runPlaywright(ctx context.Context, t *testing.T, uiDir, spec string) {
	t.Helper()
	host := servicesHost()
	runCommand(ctx, t, uiDir, nil, "docker", "run", "--rm", "--ipc=host",
		"--user", fmt.Sprintf("%d:%d", os.Getuid(), os.Getgid()),
		"-v", uiDir+":/ui", "-w", "/ui",
		"-e", "HOME=/tmp",
		"-e", "PLAYWRIGHT_TEST_BASE_URL=http://"+host+":8000",
		"-e", "TEST_SERVICES_HOST="+host,
		"-e", "DEBUG=pw:api",
		playwrightImage(t, uiDir),
		"./node_modules/.bin/playwright", "test", spec)
}

// runCommand runs a command and streams its output into the `go test -v` output.
func runCommand(ctx context.Context, t *testing.T, dir string, env []string, name string, args ...string) {
	t.Helper()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	require.NoErrorf(t, cmd.Run(), "%s %v failed", name, args)
}

// VerifyIcebergTest checks that the sync wrote the 5 source rows to the Iceberg table.
func VerifyIcebergTest(ctx context.Context, t *testing.T, host, port string) {
	sparkConnectAddress := fmt.Sprintf("sc://%s:%s", host, port)
	spark, err := sql.NewSessionBuilder().Remote(sparkConnectAddress).Build(ctx)
	require.NoError(t, err, "Failed to connect to Spark Connect server")
	defer func() {
		if stopErr := spark.Stop(); stopErr != nil {
			t.Errorf("Failed to stop Spark session: %v", stopErr)
		}
	}()
	countQuery := fmt.Sprintf(
		"SELECT COUNT(DISTINCT _olake_id) as unique_count FROM %s.%s.%s",
		icebergCatalog, icebergDB, currentTestTable,
	)
	t.Logf("Executing query: %s", countQuery)

	countQueryDf, err := spark.Sql(ctx, countQuery)
	require.NoError(t, err, "Failed to execute query on the table")

	rows, err := countQueryDf.Collect(ctx)
	require.NoError(t, err, "Failed to collect data rows from Iceberg")
	require.NotEmpty(t, rows, "No rows returned for _op_type = 'r'")

	// check count and verify
	countValue := rows[0].Value("unique_count").(int64)
	require.Equal(t, int64(5), countValue, "Expected count to be 5")
	t.Logf("✅ Test passed: count value %v matches expected value 5", countValue)
}

func ExecuteQuery(ctx context.Context, t *testing.T, operation, host, port string) {
	t.Helper()
	connStr := fmt.Sprintf("postgres://postgres@%s:%s/postgres?sslmode=disable", host, port)
	db, ok := sqlx.ConnectContext(ctx, "postgres", connStr)
	require.NoError(t, ok, "failed to connect to postgres")
	defer func() {
		require.NoError(t, db.Close(), "failed to close postgres connection")
	}()

	// integration test uses only one stream for testing
	integrationTestTable := currentTestTable
	var query string

	switch operation {
	case "create":
		query = fmt.Sprintf(`
			CREATE TABLE IF NOT EXISTS %s (
				col_bigint BIGINT,
				col_bigserial BIGSERIAL PRIMARY KEY,
				col_bool BOOLEAN,
				col_char CHAR(1),
				col_character CHAR(10),
				col_character_varying VARCHAR(50),
				col_date DATE,
				col_decimal NUMERIC,
				col_double_precision DOUBLE PRECISION,
				col_float4 REAL,
				col_int INT,
				col_int2 SMALLINT,
				col_integer INTEGER,
				col_interval INTERVAL,
				col_json JSON,
				col_jsonb JSONB,
				col_name NAME,
				col_numeric NUMERIC,
				col_real REAL,
				col_text TEXT,
				col_timestamp TIMESTAMP,
				col_timestamptz TIMESTAMPTZ,
				col_uuid UUID,
				col_varbit VARBIT(20),
				col_xml XML,
				CONSTRAINT unique_custom_key UNIQUE (col_bigserial)
			)`, integrationTestTable)

	case "drop":
		query = fmt.Sprintf("DROP TABLE IF EXISTS %s", integrationTestTable)

	case "clean":
		query = fmt.Sprintf("TRUNCATE TABLE %s", integrationTestTable)

	case "add":
		insertTestData(ctx, t, db, integrationTestTable)
		return // Early return since we handle all inserts in the helper function

	case "insert":
		query = fmt.Sprintf(`
			INSERT INTO %s (
				col_bigint, col_bool, col_char, col_character,
				col_character_varying, col_date, col_decimal,
				col_double_precision, col_float4, col_int, col_int2,
				col_integer, col_interval, col_json, col_jsonb,
				col_name, col_numeric, col_real, col_text,
				col_timestamp, col_timestamptz, col_uuid, col_varbit, col_xml
			) VALUES (
				123456789012345, TRUE, 'c', 'char_val',
				'varchar_val', '2023-01-01', 123.45,
				123.456789, 123.45, 123, 123, 12345,
				'1 hour', '{"key": "value"}', '{"key": "value"}',
				'test_name', 123.45, 123.45, 'sample text',
				'2023-01-01 12:00:00', '2023-01-01 12:00:00+00',
				'123e4567-e89b-12d3-a456-426614174000', B'101010',
				'<tag>value</tag>'
			)`, integrationTestTable)

	case "update":
		query = fmt.Sprintf(`
			UPDATE %s SET
				col_bigint = 123456789012340,
				col_bool = FALSE,
				col_char = 'd',
				col_character = 'updated__',
				col_character_varying = 'updated val',
				col_date = '2024-07-01',
				col_decimal = 543.21,
				col_double_precision = 987.654321,
				col_float4 = 543.21,
				col_int = 321,
				col_int2 = 321,
				col_integer = 54321,
				col_interval = '2 hours',
				col_json = '{"new": "json"}',
				col_jsonb = '{"new": "jsonb"}',
				col_name = 'updated_name',
				col_numeric = 321.00,
				col_real = 321.00,
				col_text = 'updated text',
				col_timestamp = '2024-07-01 15:30:00',
				col_timestamptz = '2024-07-01 15:30:00+00',
				col_uuid = '00000000-0000-0000-0000-000000000000',
				col_varbit = B'111000',
				col_xml = '<updated>value</updated>'
			WHERE col_bigserial = 1`, integrationTestTable)

	case "delete":
		query = fmt.Sprintf("DELETE FROM %s WHERE col_bigserial = 1", integrationTestTable)

	default:
		t.Fatalf("Unsupported operation: %s", operation)
	}
	_, err := db.ExecContext(ctx, query)
	require.NoError(t, err, "Failed to execute %s operation", operation)
}

// insertTestData inserts test data into the specified table
func insertTestData(ctx context.Context, t *testing.T, db *sqlx.DB, tableName string) {
	t.Helper()

	for i := 1; i <= 5; i++ {
		query := fmt.Sprintf(`
		INSERT INTO %s (
			col_bigint, col_bigserial, col_bool, col_char, col_character,
			col_character_varying, col_date, col_decimal,
			col_double_precision, col_float4, col_int, col_int2, col_integer,
			col_interval, col_json, col_jsonb, col_name, col_numeric,
			col_real, col_text, col_timestamp, col_timestamptz,
			col_uuid, col_varbit, col_xml
		) VALUES (
			123456789012345, DEFAULT, TRUE, 'c', 'char_val',
			'varchar_val', '2023-01-01', 123.45,
			123.456789, 123.45, 123, 123, 12345, '1 hour', '{"key": "value"}',
			'{"key": "value"}', 'test_name', 123.45, 123.45,
			'sample text', '2023-01-01 12:00:00',
			'2023-01-01 12:00:00+00',
			'123e4567-e89b-12d3-a456-426614174000', B'101010',
			'<tag>value</tag>'
		)`, tableName)

		_, err := db.ExecContext(ctx, query)
		require.NoError(t, err, "Failed to insert test data")
	}
}
