package optimization

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
)

// refreshes sent to Fusion at once after a config change: each one also runs a health check, so a
// large bulk edit is spread out
const tableRefreshWorkers = 4

// limit of one refresh call: Fusion itself waits at most 10 s for the health check, so a call
// that takes longer is stuck and must not hold the save's answer
const tableRefreshTimeout = 15 * time.Second

// limit of all the refresh calls of one save together: the browser stops waiting for the save's
// answer after 6 minutes and the SQL poll before the refresh can take 5 of them
// (constants.OptSessionTimeout), so a large bulk save on a slow Fusion must stop here and answer
const tableRefreshPhaseTimeout = 30 * time.Second

// escapes backslash and single quote for a Spark SQL string literal
var sqlStringEscaper = strings.NewReplacer(`\`, `\\`, `'`, `\'`)

// quoteIdentifier quotes a Spark SQL identifier with backticks, so a name with '-' or a reserved
// word is valid; a backtick inside the name is doubled
func quoteIdentifier(name string) string {
	return "`" + strings.ReplaceAll(name, "`", "``") + "`"
}

// quoteNamespace quotes each level of a database on its own: a nested namespace is written with
// dots ("a.b")
func quoteNamespace(database string) string {
	levels := strings.Split(database, ".")
	for i, level := range levels {
		levels[i] = quoteIdentifier(level)
	}
	return strings.Join(levels, ".")
}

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
	// sorted, so the same input always gives the same SQL
	keys := make([]string, 0, len(properties))
	for k := range properties {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	props := make([]string, 0, len(keys))
	for _, k := range keys {
		props = append(props, fmt.Sprintf("'%s'='%s'", sqlStringEscaper.Replace(k), sqlStringEscaper.Replace(properties[k])))
	}
	propsJoined := strings.Join(props, ", ")

	return fmt.Sprintf(constants.OptSQLCommand, quoteNamespace(database), quoteIdentifier(table), propsJoined) + ";"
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

	if err := s.DoInto(ctx, http.MethodPost, fmt.Sprintf(constants.OptPathTerminalExecute, url.PathEscape(catalog)), url.Values{}, requestBody, &sessionResult); err != nil {
		return nil, fmt.Errorf("failed to execute bulk ALTER TABLE for catalog %s, database %s: %w", catalog, database, err)
	}

	logInfo, err := s.pollForCompletion(ctx, sessionResult.SessionID)

	if err != nil {
		return nil, fmt.Errorf("failed to poll for completion: %w", err)
	}

	// TODO: Fusion may return "Finished" even if the query fails, but query logs will contain error message
	success := logInfo.LogStatus == "Finished"

	// The batch is one ALTER per table: when a later one fails, the tables before it are already
	// changed, so the tables are refreshed whatever the status.
	s.refreshTables(ctx, tableRefreshPhaseTimeout, catalog, database, tables)

	return &dto.TableProperties{
		SessionID: sessionResult.SessionID,
		Success:   success,
		Logs:      logInfo.Logs,
	}, nil
}

// refreshTables asks Fusion to reload each table's settings now. Fusion's tables list and its
// scheduler read the settings from table runtimes it otherwise refreshes about once a minute, so
// without this a saved change shows late. The properties are already saved at this point, so a
// failed refresh is only logged, and the tables not refreshed within limit (all calls together) are
// skipped: Fusion's periodic refresh still catches up.
func (s *Service) refreshTables(ctx context.Context, limit time.Duration, catalog, database string, tables []string) {
	phaseCtx, cancelPhase := context.WithTimeout(ctx, limit)
	defer cancelPhase()

	// tables whose refresh call ended, failed or not; the rest were cut off by the phase limit
	var finished atomic.Int64
	err := utils.ForEachConcurrently(phaseCtx, tables, tableRefreshWorkers, func(ctx context.Context, _ int, table string) error {
		refreshCtx, cancel := context.WithTimeout(ctx, tableRefreshTimeout)
		defer cancel()

		path := fmt.Sprintf(constants.OptPathTableRefresh, url.PathEscape(catalog), url.PathEscape(database), url.PathEscape(table))
		if err := s.DoExec(refreshCtx, http.MethodPost, path, url.Values{}, nil); err != nil {
			if ctx.Err() != nil {
				return nil // the phase ended during the call: counted with the skipped tables
			}
			logger.Warnf("failed to refresh table %s.%s.%s after a config change: %s", catalog, database, table, err)
		}
		finished.Add(1)
		return nil
	})

	// one warning for all the skipped tables, not one each
	if skipped := len(tables) - int(finished.Load()); err != nil && skipped > 0 {
		logger.Warnf("stopped the refresh of tables in %s.%s after a config change (%s): %d of %d tables not refreshed, Fusion's periodic refresh picks them up",
			catalog, database, context.Cause(phaseCtx), skipped, len(tables))
	}
}

// pollForCompletion polls the terminal API for SQL execution completion
func (s *Service) pollForCompletion(ctx context.Context, sessionID string) (*dto.LogInfo, error) {
	path := fmt.Sprintf(constants.OptPathTerminalLogs, sessionID)
	timeoutCtx, cancel := context.WithTimeout(ctx, constants.OptSessionTimeout)
	defer cancel()

	for {
		select {
		case <-timeoutCtx.Done():
			if err := ctx.Err(); err != nil {
				return nil, fmt.Errorf("stopped waiting for SQL execution to complete: %w", err)
			}
			return nil, fmt.Errorf("timeout waiting for SQL execution to complete")
		case <-time.After(1 * time.Second):
			var logInfo dto.LogInfo
			if err := s.DoInto(timeoutCtx, http.MethodGet, path, url.Values{}, nil, &logInfo); err != nil {
				// the wait ended during this request: the Done case above gives the reason
				if timeoutCtx.Err() != nil {
					continue
				}
				return nil, fmt.Errorf("failed to get logs for session %s: %w", sessionID, err)
			}

			if logInfo.LogStatus == "Running" {
				continue
			}

			return &logInfo, nil
		}
	}
}
