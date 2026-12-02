// @title Olake UI API
// @description Olake is fastest open-source tool for replicating Databases to Apache Iceberg or Data Lakehouse.
// @contact.name OLake
// @contact.email hello@olake.io
// @contact.url https://olake.io/contact/
// @license.name Apache 2.0
// @license.url http://www.apache.org/licenses/LICENSE-2.0.html

// @tag.name Authentication
// @tag.description Authentication endpoints
// @tag.name Jobs
// @tag.description Job management and execution endpoints
// @tag.name Sources
// @tag.description Source configuration endpoints
// @tag.name Destinations
// @tag.description Destination configuration endpoints
// @tag.name Project Settings
// @tag.description Project configuration endpoints
// @tag.name Platform
// @tag.description Platform-level operations
// @tag.name Users
// @tag.description User management endpoints
// @tag.name Internal
// @tag.description Internal worker callbacks (not for external use)

package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/database"
	"github.com/datazip-inc/olake-ui/server/internal/gitops"
	"github.com/datazip-inc/olake-ui/server/internal/handlers"
	"github.com/datazip-inc/olake-ui/server/internal/httpserver"
	"github.com/datazip-inc/olake-ui/server/internal/services"
	"github.com/datazip-inc/olake-ui/server/internal/storage"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"

	"github.com/datazip-inc/olake-ui/server/docs"
)

func main() {
	constants.Init()
	logger.Init()

	db, err := database.Init()
	if err != nil {
		logger.Fatalf("Failed to initialize database: %s", err)
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Storage comes first: InitAppService resolves the telemetry install id, which reads S3 in S3 mode.
	if err := storage.InitStorage(ctx); err != nil {
		logger.Fatalf("Failed to initialize storage: %s", err)
		return
	}

	// Initialize unified AppService
	appSvc, err := services.InitAppService(ctx, db)
	if err != nil {
		logger.Fatalf("Failed to initialize services: %s", err)
		return
	}
	logger.Info("Application services initialized successfully")

	telemetry.InitTelemetry(ctx, db)

	// Set Swagger Info version to match the application's runtime version.
	if constants.AppVersion != "" {
		docs.SwaggerInfo.Version = constants.AppVersion
	}

	cfg := appconfig.Load()
	if cfg.EncryptionKey == "" {
		logger.Warn("Encryption key is not set. This is not recommended for production environments.")
	}

	// TODO: make the startup migration synchronous in a later version.
	// The migration needs Temporal, so it waits until ingestion is enabled again.
	if appSvc.IngestionEnabled() {
		go func() {
			if err := appSvc.ETL().ConvertLegacyJobs(ctx); err != nil {
				logger.Errorf("failed to migrate legacy jobs to streams v2: %s", err)
			}
		}()
	}

	// GitOps manages sources, destinations and jobs, which do not exist without ingestion.
	if cfg.GitOpsMode != "" && !appSvc.IngestionEnabled() {
		logger.Fatalf("OLAKE_GITOPS_MODE=%s needs ENABLE_INGESTION=true", cfg.GitOpsMode)
	}

	gitopsCfg := gitops.Config{Mode: cfg.GitOpsMode, Namespace: cfg.PodNamespace, FileDir: cfg.GitOpsFileDir, StateFile: cfg.GitOpsStateFile}
	if err := gitops.InitGitOps(ctx, gitopsCfg, appSvc); err != nil {
		logger.Fatalf("gitops initialization failed: %s", err)
	}

	api := handlers.NewHandler(appSvc, &cfg, db)
	server := httpserver.New(&cfg, api)

	logger.Infof("Starting HTTP server on port %s", cfg.HTTPPort)
	if err := server.Run(ctx); err != nil {
		logger.Fatalf("HTTP server exited with error: %s", err)
	}
}
