package temporal

import (
	"context"
	"crypto/tls"
	"fmt"
	"time"

	"github.com/datazip-inc/olake-ui/server/internal/appconfig"
	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/models"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
	enumspb "go.temporal.io/api/enums/v1"
	workflowservice "go.temporal.io/api/workflowservice/v1"
	"go.temporal.io/sdk/client"
)

type Temporal struct {
	Client    client.Client
	taskQueue string
}

// NewClient creates a new Temporal client
func NewClient() (*Temporal, error) {
	cfg := appconfig.Load()

	if cfg.TemporalAddress == "" {
		return nil, fmt.Errorf("failed to get temporal address")
	}

	taskQueue := constants.TemporalTaskQueue
	if cfg.TemporalExternal && cfg.TemporalTaskQueue != "" {
		taskQueue = cfg.TemporalTaskQueue
	}

	var temporalClient *Temporal
	err := utils.RetryWithBackoff(func() error {
		clientOptions := client.Options{
			HostPort:  cfg.TemporalAddress,
			Namespace: cfg.TemporalNamespace,
		}

		if cfg.TemporalEnableTLS {
			clientOptions.ConnectionOptions = client.ConnectionOptions{
				TLS: &tls.Config{
					MinVersion: tls.VersionTLS12,
				},
			}
		}

		if cfg.TemporalAPIKey != "" {
			clientOptions.Credentials = client.NewAPIKeyStaticCredentials(cfg.TemporalAPIKey)
		}

		c, dialErr := client.Dial(clientOptions)
		if dialErr != nil {
			return fmt.Errorf("failed to create temporal client: %s", dialErr)
		}

		temporalClient = &Temporal{
			Client:    c,
			taskQueue: taskQueue,
		}
		return nil
	}, 3, time.Second)
	if err != nil {
		return nil, err
	}

	return temporalClient, nil
}

// Close closes the Temporal client
func (t *Temporal) Close() {
	if t.Client != nil {
		t.Client.Close()
	}
}

func (t *Temporal) WorkflowAndScheduleID(projectID string, jobID int) (string, string) {
	workflowID := fmt.Sprintf("sync-%s-%d", projectID, jobID)
	return workflowID, fmt.Sprintf("schedule-%s", workflowID)
}

// createSchedule creates a new schedule
func (t *Temporal) CreateSchedule(ctx context.Context, job *models.Job) error {
	workflowID, scheduleID := t.WorkflowAndScheduleID(job.ProjectID, job.ID)
	cronExpression := utils.ToCron(job.Frequency)

	req := buildExecutionReqForSync(job, workflowID)

	_, err := t.Client.ScheduleClient().Create(ctx, client.ScheduleOptions{
		ID: scheduleID,
		Spec: client.ScheduleSpec{
			CronExpressions: []string{cronExpression},
		},
		Action: &client.ScheduleWorkflowAction{
			ID:        workflowID,
			Workflow:  RunSyncWorkflow,
			Args:      []any{*req},
			TaskQueue: t.taskQueue,
		},
		Overlap: enumspb.SCHEDULE_OVERLAP_POLICY_SKIP,
		Paused:  !job.Active,
	})

	return err
}

// UpdateScheduleSpec updates an existing schedule's spec
func (t *Temporal) UpdateSchedule(ctx context.Context, frequency, projectID string, jobID int, args *ExecutionRequest) error {
	_, scheduleID := t.WorkflowAndScheduleID(projectID, jobID)

	handle := t.Client.ScheduleClient().GetHandle(ctx, scheduleID)
	return handle.Update(ctx, client.ScheduleUpdateOptions{
		DoUpdate: func(input client.ScheduleUpdateInput) (*client.ScheduleUpdate, error) {
			if frequency != "" {
				cronExpression := utils.ToCron(frequency)
				input.Description.Schedule.Spec = &client.ScheduleSpec{
					CronExpressions: []string{cronExpression},
				}
			}

			// update schedule action
			if args != nil {
				input.Description.Schedule.Action = &client.ScheduleWorkflowAction{
					ID:        args.WorkflowID,
					Workflow:  RunSyncWorkflow,
					Args:      []any{*args},
					TaskQueue: t.taskQueue,
				}
			}

			return &client.ScheduleUpdate{
				Schedule: &input.Description.Schedule,
			}, nil
		},
	})
}

func (t *Temporal) PauseSchedule(ctx context.Context, projectID string, jobID int) error {
	_, scheduleID := t.WorkflowAndScheduleID(projectID, jobID)
	return t.Client.ScheduleClient().GetHandle(ctx, scheduleID).Pause(ctx, client.SchedulePauseOptions{
		Note: "user paused the schedule",
	})
}

func (t *Temporal) ResumeSchedule(ctx context.Context, projectID string, jobID int) error {
	_, scheduleID := t.WorkflowAndScheduleID(projectID, jobID)
	return t.Client.ScheduleClient().GetHandle(ctx, scheduleID).Unpause(ctx, client.ScheduleUnpauseOptions{
		Note: "user resumed the schedule",
	})
}

func (t *Temporal) DeleteSchedule(ctx context.Context, projectID string, jobID int) error {
	_, scheduleID := t.WorkflowAndScheduleID(projectID, jobID)
	return t.Client.ScheduleClient().GetHandle(ctx, scheduleID).Delete(ctx)
}

func (t *Temporal) TriggerSchedule(ctx context.Context, projectID string, jobID int) error {
	_, scheduleID := t.WorkflowAndScheduleID(projectID, jobID)
	return t.Client.ScheduleClient().GetHandle(ctx, scheduleID).Trigger(ctx, client.ScheduleTriggerOptions{
		Overlap: enumspb.SCHEDULE_OVERLAP_POLICY_SKIP,
	})
}

// RunSyncAsAIAgent starts one sync of the job marked as agent-driven, leaving its schedule as it is.
func (t *Temporal) RunSyncAsAIAgent(ctx context.Context, job *models.Job) error {
	workflowID, _ := t.WorkflowAndScheduleID(job.ProjectID, job.ID)
	req := buildExecutionReqForSync(job, workflowID)
	req.IsAIAgent = true
	req.AIAgentName = telemetry.AIAgentName(ctx)
	_, err := t.Client.ExecuteWorkflow(ctx, client.StartWorkflowOptions{
		ID:        fmt.Sprintf("%s-%s", workflowID, time.Now().UTC().Format(time.RFC3339)),
		TaskQueue: t.taskQueue,
	}, RunSyncWorkflow, *req)
	return err
}

// cancelWorkflow cancels a workflow execution
func (t *Temporal) CancelWorkflow(ctx context.Context, workflowID, runID string) error {
	return t.Client.CancelWorkflow(ctx, workflowID, runID)
}

// ListWorkflow lists workflow executions based on the provided query
func (t *Temporal) ListWorkflow(ctx context.Context, request *workflowservice.ListWorkflowExecutionsRequest) (*workflowservice.ListWorkflowExecutionsResponse, error) {
	// Query workflows using the SDK's ListWorkflow method
	resp, err := t.Client.ListWorkflow(ctx, request)
	if err != nil {
		return nil, fmt.Errorf("error listing workflow executions: %s", err)
	}

	return resp, nil
}

// RestoreSyncSchedule restores schedule back to sync workflow from clear-destination
func (t *Temporal) RestoreSyncSchedule(ctx context.Context, job *models.Job) error {
	workflowID, _ := t.WorkflowAndScheduleID(job.ProjectID, job.ID)
	syncReq := buildExecutionReqForSync(job, workflowID)
	if err := t.UpdateSchedule(ctx, job.Frequency, job.ProjectID, job.ID, syncReq); err != nil {
		return fmt.Errorf("failed to update schedule: %s", err)
	}
	return nil
}
