package services

import (
	"context"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/database"
	"github.com/datazip-inc/olake-ui/server/internal/services/etl"
	"github.com/datazip-inc/olake-ui/server/internal/services/optimization"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
)

// how long the install id push to Fusion may take before it is given up on
const installIDPushTimeout = 30 * time.Second

type AppService struct {
	db        *database.Database
	etl       *etl.Service
	opt       *optimization.Service
	ingestion bool
}

func InitAppService(ctx context.Context, db *database.Database) (*AppService, error) {
	cfg := appconfig.Load()

	// Initialize ETL service. Users and auth live here, so it exists even without ingestion.
	etlSvc, err := etl.InitService(db, cfg.EnableIngestion)
	if err != nil {
		return nil, err
	}
	if !cfg.EnableIngestion {
		logger.Info("ingestion is disabled (ENABLE_INGESTION=false): Temporal is not used and ingestion APIs are off")
	}

	appSvc := &AppService{
		db:        db,
		etl:       etlSvc,
		opt:       nil,
		ingestion: cfg.EnableIngestion,
	}

	if cfg.EnableOptimization {
		optSvc, err := optimization.InitService()
		if err != nil {
			return nil, err
		}

		appSvc.opt = optSvc
		pushInstallIDToOptimization(ctx, optSvc)
	}

	return appSvc, nil
}

// pushInstallIDToOptimization tells Fusion which install id to report telemetry under. It runs in
// the background and its failures are only logged: telemetry must never delay or break startup,
// and the next UI start pushes the same id again.
func pushInstallIDToOptimization(ctx context.Context, opt *optimization.Service) {
	installID := telemetry.EnsureUserID(ctx)
	if installID == "" {
		return
	}

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), installIDPushTimeout)
		defer cancel()

		if err := opt.SetInstallID(ctx, installID); err != nil {
			logger.Warnf("failed to push telemetry install id to optimization: %s", err)
			return
		}
		logger.Info("telemetry install id shared with optimization")
	}()
}

func (s *AppService) ETL() *etl.Service {
	return s.etl
}

func (s *AppService) Optimization() *optimization.Service {
	return s.opt
}

// IngestionEnabled reports whether the ingestion module (sources, destinations, jobs) is on.
func (s *AppService) IngestionEnabled() bool {
	return s.ingestion
}
