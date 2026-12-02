package tests

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	_ "github.com/lib/pq"
)

// TestIntegration runs the UI end to end: Playwright creates a postgres source, an Iceberg
// destination and a job, syncs it, and the test then checks the rows in Iceberg through Spark.
//
// It does not start anything. Run it with `make test.integration`, which first builds the UI
// image and starts the source, destination and OLake stacks on the machine's own Docker.
func TestIntegration(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	root := projectRoot(t)

	t.Log("Verifying telemetry is disabled...")
	runCommand(ctx, t, root, nil, "sh", "-c", verifyTelemetryOffCmd)

	t.Log("Seeding the source postgres...")
	ExecuteQuery(ctx, t, "create", sourceHost, sourcePort)
	ExecuteQuery(ctx, t, "clean", sourceHost, sourcePort)
	ExecuteQuery(ctx, t, "add", sourceHost, sourcePort)

	t.Log("Executing Playwright tests...")
	runPlaywright(ctx, t, filepath.Join(root, "ui"), playwrightSpec)
	t.Log("Playwright tests passed successfully.")

	// wait before verifying iceberg data
	t.Log("Waiting for 60 seconds before verifying iceberg data...")
	time.Sleep(60 * time.Second)

	t.Log("Starting Iceberg data verification...")
	VerifyIcebergTest(ctx, t, sparkHost, sparkPort)
}
