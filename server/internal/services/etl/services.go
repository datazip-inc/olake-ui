package etl

import (
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/database"
	"github.com/datazip-inc/olake-ui/server/internal/services/temporal"
)

// AppService is a unified service exposing all domain operations backed by shared deps.
type Service struct {
	// single ORM facade using one Ormer
	db       *database.Database
	temporal *temporal.Temporal
	metrics  *metricsCollector
	reports  *reporter
}

// InitService constructs the ETL service. With ingestion disabled (Fusion-only installs) it does not
// connect to Temporal: only the user and auth operations are usable, and the ingestion routes that
// need Temporal are not registered.
func InitService(db *database.Database, enableIngestion bool) (*Service, error) {
	if !enableIngestion {
		return &Service{db: db}, nil
	}

	client, err := temporal.NewClient()
	if err != nil {
		return nil, err
	}

	return &Service{
		db:       db,
		temporal: client,
		metrics:  newMetricsCollector(db, client, constants.DefaultConfigDir),
		reports:  newReporter(db, client),
	}, nil
}

// Temporal returns the shared Temporal client for GitOps indicator dispatch.
func (s *Service) Temporal() *temporal.Temporal {
	return s.temporal
}
