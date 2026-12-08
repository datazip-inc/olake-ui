package optimization

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
)

// refreshes sent to Fusion at once after a config change: each one also runs a health check, so a
// large bulk edit is spread out
const tableRefreshWorkers = 4

func convertConfigToMap(config *dto.OptimizationTableConfig) map[string]string {
	properties := make(map[string]string)
	if config.SQLInput.MinorCron != nil {
		properties[constants.OptMinorCron] = *config.SQLInput.MinorCron
	}
	if config.SQLInput.MajorCron != nil {
		properties[constants.OptMajorCron] = *config.SQLInput.MajorCron
	}
	if config.SQLInput.FullCron != nil {
		properties[constants.OptFullCron] = *config.SQLInput.FullCron
	}
	if config.SQLInput.EnabledForOptimization != nil {
		properties[constants.OptEnableOptimization] = *config.SQLInput.EnabledForOptimization
	}
	if config.SQLInput.TargetFileSize != nil {
		properties[constants.OptTargetFileSize] = utils.ConvertMBToBytes(*config.SQLInput.TargetFileSize)
	}
	if config.SQLInput.SnapshotExpiryEnabled != nil {
		properties[constants.OptSnapshotExpireEnabled] = *config.SQLInput.SnapshotExpiryEnabled
	}
	if config.SQLInput.SnapshotExpiryCron != nil {
		properties[constants.OptSnapshotExpireCron] = *config.SQLInput.SnapshotExpiryCron
	}
	if config.SQLInput.SnapshotKeepDuration != nil {
		properties[constants.OptSnapshotKeepDuration] = *config.SQLInput.SnapshotKeepDuration
	}
	if config.SQLInput.SnapshotKeepMinCount != nil {
		properties[constants.OptSnapshotKeepMinCount] = strconv.FormatInt(*config.SQLInput.SnapshotKeepMinCount, 10)
	}
	return properties
}

func createAlterQuery(database, table string, properties map[string]string) string {
	props := make([]string, 0, len(properties))
	for k, value := range properties {
		props = append(props, fmt.Sprintf("'%s'='%s'", k, value))
	}
	propsJoined := strings.Join(props, ", ")

	return fmt.Sprintf(constants.OptSQLCommand, database, table, propsJoined) + ";"
}

// set properties for multiple tables using sql query
func (s *Service) SetProperties(ctx context.Context, catalog, database string, config *dto.OptimizationTableConfig) (*dto.TableProperties, error) {
	tables := config.Tables
	properties := convertConfigToMap(config)

	alterTableQuery := make([]string, 0, len(tables))
	for _, tableName := range tables {
		alterTableQuery = append(alterTableQuery, createAlterQuery(database, tableName, properties))
	}

	var sessionResult dto.TerminalSessionResponse
	requestBody := dto.TerminalExecuteRequest{
		SQL: strings.Join(alterTableQuery, "\n"),
	}

	if err := s.DoInto(ctx, http.MethodPost, fmt.Sprintf(constants.OptPathTerminalExecute, catalog), url.Values{}, requestBody, &sessionResult); err != nil {
		return nil, fmt.Errorf("failed to execute bulk ALTER TABLE for catalog %s, database %s: %w", catalog, database, err)
	}

	logInfo, err := s.pollForCompletion(ctx, sessionResult.SessionID)

	if err != nil {
		return nil, fmt.Errorf("failed to poll for completion: %w", err)
	}

	// TODO: Fusion may return "Finished" even if the query fails, but query logs will contain error message
	success := logInfo.LogStatus == "Finished"
	if success {
		s.refreshTables(ctx, catalog, database, tables)
	}

	return &dto.TableProperties{
		SessionID: sessionResult.SessionID,
		Success:   success,
		Logs:      logInfo.Logs,
	}, nil
}

// refreshTables asks Fusion to reload each table's settings now. Fusion's tables list and its
// scheduler read the settings from table runtimes it otherwise refreshes about once a minute, so
// without this a saved change shows late. The properties are already saved at this point, so a
// failed refresh is only logged: Fusion's periodic refresh still catches up.
func (s *Service) refreshTables(ctx context.Context, catalog, database string, tables []string) {
	var g errgroup.Group
	g.SetLimit(tableRefreshWorkers)
	for _, table := range tables {
		g.Go(func() error {
			path := fmt.Sprintf(constants.OptPathTableRefresh, url.PathEscape(catalog), url.PathEscape(database), url.PathEscape(table))
			if err := s.DoExec(ctx, http.MethodPost, path, url.Values{}, nil); err != nil {
				logger.Warnf("failed to refresh table %s.%s.%s after a config change: %s", catalog, database, table, err)
			}
			return nil
		})
	}
	_ = g.Wait()
}

// pollForCompletion polls the terminal API for SQL execution completion
func (s *Service) pollForCompletion(ctx context.Context, sessionID string) (*dto.LogInfo, error) {
	path := fmt.Sprintf(constants.OptPathTerminalLogs, sessionID)
	timeoutCtx, cancel := context.WithTimeout(ctx, constants.OptSessionTimeout)
	defer cancel()

	for {
		select {
		case <-timeoutCtx.Done():
			return nil, fmt.Errorf("timeout waiting for SQL execution to complete")
		case <-time.After(1 * time.Second):
			var logInfo dto.LogInfo
			if err := s.DoInto(ctx, http.MethodGet, path, url.Values{}, nil, &logInfo); err != nil {
				return nil, fmt.Errorf("failed to get logs for session %s: %w", sessionID, err)
			}

			if logInfo.LogStatus == "Running" {
				continue
			}

			return &logInfo, nil
		}
	}
}
