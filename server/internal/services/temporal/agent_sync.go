package temporal

import (
	"context"
	"fmt"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
	commonpb "go.temporal.io/api/common/v1"
	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/converter"
	sdktemporal "go.temporal.io/sdk/temporal"
)

// RunSyncAsAIAgent starts one sync of the job through its schedule, with the run marked as started
// by the AI agent. Going through the schedule keeps its overlap rule and its search attributes, so
// the run never overlaps another run of the job, and it shows in the job's history.
//
// A run copies the schedule's sync input when it starts, so the input carries the agent flag only
// while the agent's run starts. Nothing holds other runs back meanwhile: a cron run or a "Sync now"
// that starts in that moment is counted as the agent's.
func (t *Temporal) RunSyncAsAIAgent(ctx context.Context, job *models.Job) error {
	// a caller that goes away mid-way must not leave the flag on the schedule
	ctx = context.WithoutCancel(ctx)
	workflowID, scheduleID := t.WorkflowAndScheduleID(job.ProjectID, job.ID)
	handle := t.Client.ScheduleClient().GetHandle(ctx, scheduleID)

	req := buildExecutionReqForSync(job, workflowID)
	req.IsAIAgent = true
	req.AIAgentName = telemetry.AIAgentName(ctx)
	flagged := &client.ScheduleWorkflowAction{
		ID:        workflowID,
		Workflow:  RunSyncWorkflow,
		Args:      []any{*req},
		TaskQueue: t.taskQueue,
	}
	err := handle.Update(ctx, client.ScheduleUpdateOptions{
		DoUpdate: func(input client.ScheduleUpdateInput) (*client.ScheduleUpdate, error) {
			if err := startAgentSync(&input.Description, flagged); err != nil {
				return nil, err
			}
			return &client.ScheduleUpdate{Schedule: &input.Description.Schedule}, nil
		},
	})
	if err != nil {
		return err
	}
	defer finishAgentSync(ctx, handle, job.ID)

	// read the counters once the flag is on, so a run counted after this one carries it
	desc, err := t.DescribeSchedule(ctx, job.ProjectID, job.ID)
	if err != nil {
		return fmt.Errorf("failed to read schedule: %s", err)
	}
	if len(desc.Info.RunningWorkflows) > 0 {
		// a run started just before the flag went on: it has no flag, and a trigger would be skipped
		return constants.ErrSyncRunning
	}

	if err := t.TriggerSchedule(ctx, job.ProjectID, job.ID); err != nil {
		return fmt.Errorf("failed to trigger schedule: %s", err)
	}
	return waitForAgentRun(ctx, handle, job.ID, &desc.Info)
}

// startAgentSync sets flagged, the job's sync input with the agent flag, as the schedule's action.
// A running sync or a paused schedule refuses it: the trigger would be skipped, or would run while
// a clear destination waits for the job's runs to stop.
func startAgentSync(desc *client.ScheduleDescription, flagged *client.ScheduleWorkflowAction) error {
	switch {
	case len(desc.Info.RunningWorkflows) > 0:
		return constants.ErrSyncRunning
	case desc.Schedule.State.Paused:
		return constants.ErrSchedulePaused
	}
	desc.Schedule.Action = flagged
	return nil
}

// finishAgentSync clears the agent flag from the schedule, so later runs are not counted as the
// agent's. A failure is only logged: the job still syncs, and its next agent sync clears the flag.
func finishAgentSync(ctx context.Context, handle client.ScheduleHandle, jobID int) {
	err := utils.RetryWithBackoff(func() error {
		err := handle.Update(ctx, client.ScheduleUpdateOptions{
			DoUpdate: func(input client.ScheduleUpdateInput) (*client.ScheduleUpdate, error) {
				if !clearAgentFlag(input.Description.Schedule.Action) {
					return nil, sdktemporal.ErrSkipScheduleUpdate
				}
				return &client.ScheduleUpdate{Schedule: &input.Description.Schedule}, nil
			},
		})
		if IsOperationNotFound(err) {
			return nil // the job was deleted, and its schedule with it
		}
		return err
	}, 3, time.Second)
	if err != nil {
		logger.Errorf("failed to clear the agent flag from the schedule of job_id[%d]: %s", jobID, err)
	}
}

// waitForAgentRun polls the schedule until its counters, compared with before, show that the
// agent's trigger started a run, or was skipped because another run was going. It gives up after
// constants.AgentSyncStartTimeout without an error: the trigger was accepted, so the run may still
// start, but it is no longer counted as the agent's.
func waitForAgentRun(ctx context.Context, handle client.ScheduleHandle, jobID int, before *client.ScheduleInfo) error {
	ctx, cancel := context.WithTimeout(ctx, constants.AgentSyncStartTimeout)
	defer cancel()
	ticker := time.NewTicker(constants.AgentSyncPollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			logger.Warnf("agent sync of job_id[%d] not seen starting within %s", jobID, constants.AgentSyncStartTimeout)
			return nil
		case <-ticker.C:
		}
		desc, err := handle.Describe(ctx)
		if IsOperationNotFound(err) {
			return constants.ErrJobNotFound // the job was deleted, and its schedule with it
		}
		if err != nil {
			continue // read again until the timeout
		}
		switch {
		case desc.Info.NumActions > before.NumActions:
			return nil
		case desc.Info.NumActionsSkippedOverlap > before.NumActionsSkippedOverlap:
			return constants.ErrSyncRunning
		}
	}
}

// clearAgentFlag clears the agent flag from the schedule's sync input; the rest of the input stays.
// A clear destination's input keeps its own flag. It reports whether the input changed.
func clearAgentFlag(action client.ScheduleAction) bool {
	workflowAction, ok := action.(*client.ScheduleWorkflowAction)
	if !ok || len(workflowAction.Args) != 1 {
		return false
	}
	payload, ok := workflowAction.Args[0].(*commonpb.Payload)
	if !ok {
		return false
	}
	var req ExecutionRequest
	if err := converter.GetDefaultDataConverter().FromPayload(payload, &req); err != nil {
		return false // an old schedule's input is only the job ID, with no flag
	}
	if !req.IsAIAgent || req.Command == ClearDestination {
		return false
	}
	req.IsAIAgent = false
	req.AIAgentName = ""
	workflowAction.Args = []any{req}
	return true
}
