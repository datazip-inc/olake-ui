package temporal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/utils/logger"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
	commonpb "go.temporal.io/api/common/v1"
	enumspb "go.temporal.io/api/enums/v1"
	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/converter"
	sdktemporal "go.temporal.io/sdk/temporal"
)

// AgentSyncPauseNote is the pause note on a job's schedule while an agent sync starts. For that
// moment the schedule's sync input carries the agent flag, and a run started from it copies the
// flag. The worker checks for the same note before it lifts the pause.
const AgentSyncPauseNote = "agent sync starting"

const (
	// agentSyncStartedNote replaces AgentSyncPauseNote when the pause is lifted.
	agentSyncStartedNote  = "agent sync started"
	agentSyncPollInterval = 250 * time.Millisecond
	// agentSyncStartTimeout bounds the wait for the schedule to start or skip the agent's run.
	agentSyncStartTimeout = 5 * time.Second
)

var (
	// ErrSyncStarting refuses a sync while an agent sync holds the job's schedule.
	ErrSyncStarting   = errors.New("a sync is starting, try again")
	errSyncRunning    = errors.New("a sync is already running")
	errSchedulePaused = errors.New("the job's schedule is paused, try again later")
)

type agentRunOutcome int

const (
	agentRunUnknown agentRunOutcome = iota
	agentRunStarted
	agentRunSkipped
)

// AgentSyncStarting reports whether an agent sync holds the schedule: paused with
// AgentSyncPauseNote, while its sync input carries the agent flag.
func AgentSyncStarting(desc *client.ScheduleDescription) bool {
	return desc.Schedule.State.Paused && desc.Schedule.State.Note == AgentSyncPauseNote
}

// RunSyncAsAIAgent starts one sync of the job through its schedule, with the run marked as started
// by the AI agent. Going through the schedule keeps its overlap rule and its search attributes, so
// the run never overlaps another run of the job, and it shows in the job's history.
//
// A run copies the schedule's sync input when it starts, so the input carries the agent flag only
// while the agent's run starts:
//  1. One update sets the flag and pauses the schedule with AgentSyncPauseNote: cron starts
//     nothing, and SyncJob refuses "Sync now".
//  2. A trigger, which runs even while the schedule is paused, starts the run with the flag.
//  3. Once the schedule shows the run started or skipped, one update clears the flag and lifts
//     the pause.
//
// If neither shows within agentSyncStartTimeout, the flag and the pause stay: the run may still
// start, and it must find the flag. The worker clears both when it picks the run up.
func (t *Temporal) RunSyncAsAIAgent(ctx context.Context, job *models.Job) error {
	// a caller that goes away mid-way must not leave the schedule flagged and paused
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

	// read the counters once the flag is on, so a run counted after this one carries it
	desc, err := handle.Describe(ctx)
	if err != nil {
		return finishAgentSync(ctx, handle, job.ID, fmt.Errorf("failed to read schedule: %s", err))
	}
	if len(desc.Info.RunningWorkflows) > 0 {
		// a run started just before the flag went on: it has no flag, and a trigger would be skipped
		return finishAgentSync(ctx, handle, job.ID, errSyncRunning)
	}

	if err := handle.Trigger(ctx, client.ScheduleTriggerOptions{Overlap: enumspb.SCHEDULE_OVERLAP_POLICY_SKIP}); err != nil {
		return finishAgentSync(ctx, handle, job.ID, fmt.Errorf("failed to trigger schedule: %s", err))
	}

	switch waitForAgentRun(ctx, handle, &desc.Info, agentSyncPollInterval, agentSyncStartTimeout) {
	case agentRunStarted:
		return finishAgentSync(ctx, handle, job.ID, nil)
	case agentRunSkipped:
		return finishAgentSync(ctx, handle, job.ID, errSyncRunning)
	default:
		logger.Warnf("agent sync of job_id[%d] not seen starting within %s; the worker clears the agent flag when it picks the run up", job.ID, agentSyncStartTimeout)
		return nil
	}
}

// startAgentSync sets flagged, the job's sync input with the agent flag, as the schedule's action
// and pauses the schedule with AgentSyncPauseNote. A running sync or any pause refuses it: a pause
// with another note is the user's or a clear destination's, and lifting it later would undo theirs.
func startAgentSync(desc *client.ScheduleDescription, flagged *client.ScheduleWorkflowAction) error {
	switch {
	case len(desc.Info.RunningWorkflows) > 0:
		return errSyncRunning
	case AgentSyncStarting(desc):
		return ErrSyncStarting
	case desc.Schedule.State.Paused:
		return errSchedulePaused
	}
	desc.Schedule.Action = flagged
	desc.Schedule.State.Paused = true
	desc.Schedule.State.Note = AgentSyncPauseNote
	return nil
}

// endAgentSync clears the agent flag from the schedule's sync input and lifts the agent sync's
// pause. A pause with another note stays. It reports whether the schedule changed.
func endAgentSync(schedule *client.Schedule) bool {
	changed := clearAgentFlag(schedule.Action)
	if schedule.State.Paused && schedule.State.Note == AgentSyncPauseNote {
		schedule.State.Paused = false
		schedule.State.Note = agentSyncStartedNote
		changed = true
	}
	return changed
}

// finishAgentSync clears the agent flag and lifts the agent sync's pause in one update, then
// returns result. If the update fails after the run started, the worker clears them instead.
func finishAgentSync(ctx context.Context, handle client.ScheduleHandle, jobID int, result error) error {
	err := handle.Update(ctx, client.ScheduleUpdateOptions{
		DoUpdate: func(input client.ScheduleUpdateInput) (*client.ScheduleUpdate, error) {
			if !endAgentSync(&input.Description.Schedule) {
				return nil, sdktemporal.ErrSkipScheduleUpdate
			}
			return &client.ScheduleUpdate{Schedule: &input.Description.Schedule}, nil
		},
	})
	if err != nil {
		logger.Errorf("failed to clear the agent flag from the schedule of job_id[%d]: %s", jobID, err)
		if result != nil {
			return fmt.Errorf("%s, and failed to restore the schedule: %s", result, err)
		}
	}
	return result
}

// waitForAgentRun polls the schedule until its counters, compared with before, show that the
// agent's trigger started a run or was skipped, or until timeout passes.
func waitForAgentRun(ctx context.Context, handle client.ScheduleHandle, before *client.ScheduleInfo, interval, timeout time.Duration) agentRunOutcome {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return agentRunUnknown
		case <-ticker.C:
		}
		desc, err := handle.Describe(ctx)
		if err != nil {
			continue // read again until the timeout
		}
		switch {
		case desc.Info.NumActions > before.NumActions:
			return agentRunStarted
		case desc.Info.NumActionsSkippedOverlap > before.NumActionsSkippedOverlap:
			return agentRunSkipped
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
