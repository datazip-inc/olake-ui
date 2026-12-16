package etl

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
	"github.com/datazip-inc/olake-ui/server/internal/services/temporal"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	commonpb "go.temporal.io/api/common/v1"
	enumspb "go.temporal.io/api/enums/v1"
	workflowpb "go.temporal.io/api/workflow/v1"
	workflowservice "go.temporal.io/api/workflowservice/v1"
	"go.temporal.io/sdk/converter"
)

// JobLastRunInfo holds the latest run of a job exactly as Temporal reports it.
// Values stay in their source form; the API layer formats them into DTO strings.
type JobLastRunInfo struct {
	WorkflowID    string
	StartTime     time.Time
	CloseTime     *time.Time // nil while the run is still open
	Status        enumspb.WorkflowExecutionStatus
	OperationType temporal.Command
}

// fetchLatestJobRunsByJobIDs batches workflow queries for multiple jobs into a single/few temporal API calls.
// opTypes is an optional operation-type filter (e.g. temporal.Sync); it is variadic only so existing callers
// stay unchanged — only the first value is used, omitted means the latest run regardless of operation.
func fetchLatestJobRunsByJobIDs(ctx context.Context, tempClient *temporal.Temporal, projectID string, jobs []*models.Job, opTypes ...temporal.Command) (map[int]JobLastRunInfo, error) {
	if len(jobs) == 0 {
		return map[int]JobLastRunInfo{}, nil
	}

	jobIDSet := make(map[int]struct{}, len(jobs))
	for _, job := range jobs {
		jobIDSet[job.ID] = struct{}{}
	}

	// Query latest workflow execution per job ID for this project.
	// Using BETWEEN with 'z' suffix.
	// 'z' sorts after all digits/hyphens in standard collation, ensuring we capture the full range.
	query := fmt.Sprintf("WorkflowId BETWEEN 'sync-%s-' AND 'sync-%s-z'", projectID, projectID)
	opFilter := ""
	if len(opTypes) > 0 && opTypes[0] != "" {
		// Runs predating the OperationType search attribute are missed by this
		// filter — same limitation syncWorkflowOperationType handles.
		opFilter = fmt.Sprintf(" AND OperationType = '%s'", opTypes[0])
	}

	result := make(map[int]JobLastRunInfo, len(jobs))

	// The first round reads the project's latest runs. Later rounds ask only for the jobs still
	// missing, by schedule ID, so a job with no run in retention cannot force a full history scan.
	for round := 0; ; round++ {
		before := len(result)
		resp, err := tempClient.ListWorkflow(ctx, &workflowservice.ListWorkflowExecutionsRequest{
			Query:    query + opFilter,
			PageSize: int32(constants.DefaultListWorkflowPageSize),
		})
		if err != nil {
			return nil, fmt.Errorf("failed to list workflows: %s", err)
		}

		// Walk each execution returned in this page.
		for _, execution := range resp.Executions {
			jobID, ok := utils.ExtractJobIDFromWorkflowID(execution.Execution.WorkflowId, projectID)
			if !ok {
				continue
			}
			// skip if id not found in jobIDSet
			if _, inSet := jobIDSet[jobID]; !inSet {
				continue
			}
			// skip if already exists
			if _, exists := result[jobID]; exists {
				continue
			}

			// add the latest run for this job
			var closeTime *time.Time
			if execution.CloseTime != nil {
				t := execution.CloseTime.AsTime()
				closeTime = &t
			}
			result[jobID] = JobLastRunInfo{
				WorkflowID:    execution.Execution.WorkflowId,
				StartTime:     execution.StartTime.AsTime(),
				CloseTime:     closeTime,
				Status:        execution.Status,
				OperationType: syncWorkflowOperationType(execution),
			}

			// break if all jobs are populated.
			if len(result) == len(jobIDSet) {
				return result, nil
			}
		}

		// break if no more executions are available, or a round for the missing jobs found none of them.
		if len(resp.NextPageToken) == 0 || (round > 0 && len(result) == before) {
			break
		}

		// next round: only the jobs that still have no run.
		missing := make([]string, 0, len(jobIDSet)-len(result))
		for _, job := range jobs {
			if _, exists := result[job.ID]; !exists {
				_, scheduleID := tempClient.WorkflowAndScheduleID(projectID, job.ID)
				missing = append(missing, fmt.Sprintf("'%s'", scheduleID))
			}
		}
		query = fmt.Sprintf("TemporalScheduledById IN (%s)", strings.Join(missing, ", "))
	}

	return result, nil
}

// jobWorkflowFilter matches the runs of one job. Under some DB collations it also lets in
// look-alike job IDs (2 and 20), so callers pass the result through onlyJobRuns.
func jobWorkflowFilter(projectID string, jobID int) string {
	prefix := fmt.Sprintf("sync-%s-%d-", projectID, jobID)
	return fmt.Sprintf("WorkflowId BETWEEN '%s' AND '%sz'", prefix, prefix)
}

// onlyJobRuns keeps the runs of the given jobs and drops look-alike job IDs. Done here and not
// in the query, because STARTS_WITH needs Temporal 1.23+.
func onlyJobRuns(executions []*workflowpb.WorkflowExecutionInfo, projectID string, jobIDs ...int) []*workflowpb.WorkflowExecutionInfo {
	return slices.DeleteFunc(executions, func(execution *workflowpb.WorkflowExecutionInfo) bool {
		jobID, ok := utils.ExtractJobIDFromWorkflowID(execution.Execution.WorkflowId, projectID)
		return !ok || !slices.Contains(jobIDs, jobID)
	})
}

func cancelAllJobWorkflows(ctx context.Context, tempClient *temporal.Temporal, jobs []*models.Job, projectID string) error {
	if len(jobs) == 0 {
		return nil
	}

	// Build combined query
	var conditions []string
	jobIDs := make([]int, 0, len(jobs))
	for _, job := range jobs {
		conditions = append(conditions, fmt.Sprintf(
			"(%s AND OperationType != '%s')",
			jobWorkflowFilter(projectID, job.ID), temporal.ClearDestination,
		))
		jobIDs = append(jobIDs, job.ID)
	}

	query := fmt.Sprintf("(%s) AND ExecutionStatus = 'Running'", strings.Join(conditions, " OR "))

	// List all running workflows at once
	resp, err := tempClient.ListWorkflow(ctx, &workflowservice.ListWorkflowExecutionsRequest{
		Query: query,
	})
	if err != nil {
		return fmt.Errorf("list workflows failed: %s", err)
	}
	resp.Executions = onlyJobRuns(resp.Executions, projectID, jobIDs...)
	if len(resp.Executions) == 0 {
		return nil // no running workflows
	}

	// Cancel each found workflow (still a loop, but only one list RPC)
	for _, wfExec := range resp.Executions {
		if err := tempClient.CancelWorkflow(ctx,
			wfExec.Execution.WorkflowId, wfExec.Execution.RunId); err != nil {
			return fmt.Errorf("failed to cancel workflow[%s]: %s", wfExec.Execution.WorkflowId, err)
		}
	}
	return nil
}

func buildJobDataItems(jobs []*models.Job, lastRunByJobID map[int]JobLastRunInfo, contextType string) ([]dto.JobDataItem, error) {
	jobItems := make([]dto.JobDataItem, 0)
	for _, job := range jobs {
		jobInfo := dto.JobDataItem{
			Name:     job.Name,
			ID:       job.ID,
			Activate: job.Active,
		}

		// Set source/destination info based on context
		if contextType == "source" && job.Destination != nil {
			jobInfo.DestinationName = job.Destination.Name
			jobInfo.DestinationType = job.Destination.DestType
		} else if contextType == "destination" && job.Source != nil {
			jobInfo.SourceName = job.Source.Name
			jobInfo.SourceType = job.Source.Type
		}

		// Set workflow info from pre-fetched map
		if lastRun, ok := lastRunByJobID[job.ID]; ok {
			jobInfo.LastRunTime = lastRun.StartTime.Format(time.RFC3339)
			jobInfo.LastRunState = lastRun.Status.String()
		}

		jobItems = append(jobItems, jobInfo)
	}

	return jobItems, nil
}

func setUsernames(createdBy, updatedBy *string, createdByUser, updatedByUser *models.User) {
	if createdByUser != nil {
		*createdBy = createdByUser.Username
	}
	if updatedByUser != nil {
		*updatedBy = updatedByUser.Username
	}
}

// Checks if the sync worklfow run is "sync" or "clear-destination"
func syncWorkflowOperationType(execution *workflowpb.WorkflowExecutionInfo) temporal.Command {
	if execution.SearchAttributes == nil {
		return temporal.Sync
	}

	opTypePayload, ok := execution.SearchAttributes.IndexedFields["OperationType"]
	if !ok || opTypePayload == nil {
		return temporal.Sync
	}

	var opType string
	if err := converter.GetDefaultDataConverter().FromPayload(opTypePayload, &opType); err == nil {
		return temporal.Command(opType)
	}

	return temporal.Sync
}

// isWorkflowRunning checks if workflows of a specific type are running
func isWorkflowRunning(ctx context.Context, tempClient *temporal.Temporal, projectID string, jobID int, opType temporal.Command) (bool, []*workflowpb.WorkflowExecutionInfo, error) {
	query := fmt.Sprintf(
		"%s AND OperationType = '%s' AND ExecutionStatus = 'Running'",
		jobWorkflowFilter(projectID, jobID), opType,
	)

	resp, err := tempClient.ListWorkflow(ctx, &workflowservice.ListWorkflowExecutionsRequest{
		Query: query,
	})
	if err != nil {
		return false, nil, err
	}
	executions := onlyJobRuns(resp.Executions, projectID, jobID)
	return len(executions) > 0, executions, nil
}

// waitForSyncToStop checks if a sync workflow is running and optionally waits for it to stop.
// - If sync is not running: returns nil immediately
// - If sync is running and maxWaitTime <= 0: returns error immediately (no wait)
// - If sync is running and maxWaitTime > 0: waits up to maxWaitTime for sync to complete
func waitForSyncToStop(ctx context.Context, tempClient *temporal.Temporal, projectID string, jobID int, maxWaitTime time.Duration) error {
	isSyncRunning, executions, err := isWorkflowRunning(ctx, tempClient, projectID, jobID, temporal.Sync)
	if err != nil {
		return fmt.Errorf("failed to check sync status: %s", err)
	}
	if !isSyncRunning {
		return nil
	}

	if maxWaitTime <= 0 {
		return fmt.Errorf("sync is in progress, please wait or cancel the sync")
	}

	timedCtx, cancel := context.WithTimeout(ctx, maxWaitTime)
	defer cancel()

	workflowID := executions[0].Execution.WorkflowId
	runID := executions[0].Execution.RunId

	_, err = tempClient.Client.WorkflowService().GetWorkflowExecutionHistory(
		timedCtx,
		&workflowservice.GetWorkflowExecutionHistoryRequest{
			Namespace: "default",
			Execution: &commonpb.WorkflowExecution{
				WorkflowId: workflowID,
				RunId:      runID,
			},
			WaitNewEvent:           true,
			HistoryEventFilterType: enumspb.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT,
		},
	)
	if err != nil || timedCtx.Err() != nil {
		return fmt.Errorf("timeout waiting for sync to stop after %v", maxWaitTime)
	}

	return nil
}
