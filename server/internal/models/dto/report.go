package dto

// Report groups: the command whose failure a report is about.
const (
	ReportGroupCheck    = "check"
	ReportGroupDiscover = "discover"
	ReportGroupSync     = "sync"
)

// Report operations: what failed within a group. Each name is unique across groups, so an
// operation reads on its own.
const (
	ReportOperationSourceCheck      = "source_check"
	ReportOperationDestinationCheck = "destination_check"
	ReportOperationDiscover         = "discover"
	ReportOperationStreamDifference = "stream_difference"
	ReportOperationSync             = "sync"
	ReportOperationClearDestination = "clear_destination"
)

// ReportRequest is an issue report the user chose to send from a failed command in the UI. It
// names the failed run; the server reads the run's error, configs and logs itself, masks
// credentials and adds install details before anything leaves the OLake server.
type ReportRequest struct {
	Group string `json:"group" binding:"required,oneof=check discover sync" example:"check"`
	// RunID is the operation ID of a check or discover, or the workflow ID of a sync run.
	RunID string `json:"run_id" binding:"required,max=256" example:"test-connection-123-0f1e2d3c4b5a69788796a5b4c3d2e1f0"`
	// Flow is the page the failure happened on.
	Flow string `json:"flow" binding:"required,oneof=create edit job_create job_edit job_history" example:"create"`
	// Operation is source_check or destination_check for a check. Discover and sync reports read
	// it from the run.
	Operation string `json:"operation,omitempty" binding:"omitempty,oneof=source_check destination_check" example:"destination_check"`

	// Connector details the page knows, for check and discover. A sync report reads them from
	// the job. For a destination check, SourceType is the driver whose image ran the test.
	SourceType         string `json:"source_type,omitempty" binding:"max=100" example:"postgres"`
	SourceVersion      string `json:"source_version,omitempty" binding:"max=100" example:"v0.2.7"`
	DestinationType    string `json:"destination_type,omitempty" binding:"max=100" example:"iceberg"`
	DestinationVersion string `json:"destination_version,omitempty" binding:"max=100" example:"v0.2.7"`

	// JobID is required for a sync report, and set for a discover on an existing job.
	JobID   int    `json:"job_id,omitempty" binding:"min=0" example:"42"`
	JobName string `json:"job_name,omitempty" binding:"max=200" example:"orders_to_lake"`

	// Discover settings the page used.
	MaxDiscoverThreads int      `json:"max_discover_threads,omitempty" binding:"min=0" example:"50"`
	TargetQueryEngines []string `json:"target_query_engines,omitempty" binding:"max=20,dive,max=50" example:"trino"`

	// ErrorMessage is what the page showed. It is used only when the server cannot read the
	// failure from the run, for example after Temporal dropped the run's history.
	ErrorMessage string `json:"error_message,omitempty" binding:"max=20000" example:"failed to load catalog: AccessDenied"`

	// Contact is the email the user gives for a follow-up.
	Contact string `json:"contact,omitempty" binding:"omitempty,email,max=200" example:"jane@example.com"`
}

// Report is the report.json sent to OLake. A field that does not apply to the report is left out.
// The run's configs and logs follow separately, as a gzipped tar in the report's Slack thread.
type Report struct {
	ID        string `json:"id" example:"rpt_76cb9aeb02f8"`
	CreatedAt string `json:"created_at" example:"2026-11-27T10:00:00Z"`
	Group     string `json:"group" example:"check"`
	Operation string `json:"operation" example:"destination_check"`
	RunID     string `json:"run_id" example:"test-connection-123-0f1e2d3c4b5a69788796a5b4c3d2e1f0"`
	// Status is connection_failed when a check ran and the connection failed, workflow_failed when
	// a check or discover workflow failed, and the Temporal status of a sync run.
	Status       string `json:"status" example:"connection_failed"`
	ErrorMessage string `json:"error_message,omitempty" example:"failed to load catalog: AccessDenied"`

	// Install details. TelemetryUserID is the install's telemetry distinct_id, which links the
	// report to that install's telemetry events. It is left out when telemetry is disabled.
	TelemetryUserID string `json:"telemetry_user_id,omitempty" example:"3f2a9c0d4b1e5f6a7b8c9d0e1f2a3b4c"`
	OLakeUIVersion  string `json:"olake_ui_version" example:"v0.3.0"`
	Deployment      string `json:"deployment" example:"docker"`
	StorageMode     string `json:"storage_mode" example:"nfs"`
	GitOpsMode      string `json:"gitops_mode,omitempty" example:"file"`
	OS              string `json:"os" example:"linux"`
	Arch            string `json:"arch" example:"amd64"`

	// Connectors.
	SourceType         string `json:"source_type,omitempty" example:"postgres"`
	SourceVersion      string `json:"source_version,omitempty" example:"v0.2.7"`
	DestinationType    string `json:"destination_type,omitempty" example:"iceberg"`
	DestinationVersion string `json:"destination_version,omitempty" example:"v0.2.7"`
	CatalogType        string `json:"catalog_type,omitempty" example:"glue"`
	// ConnectorImage is the image the worker ran, without a private registry prefix, which only
	// the worker knows.
	ConnectorImage string `json:"connector_image,omitempty" example:"olakego/source-postgres:v0.2.7"`

	// Where it happened.
	Flow    string `json:"flow" example:"create"`
	JobID   int    `json:"job_id,omitempty" example:"42"`
	JobName string `json:"job_name,omitempty" example:"orders_to_lake"`

	Discover *ReportDiscover `json:"discover,omitempty"`
	Sync     *ReportSync     `json:"sync,omitempty"`

	// Written by the user.
	Contact string `json:"contact,omitempty"`
}

type ReportDiscover struct {
	MaxDiscoverThreads int      `json:"max_discover_threads,omitempty" example:"50"`
	TargetQueryEngines []string `json:"target_query_engines,omitempty" example:"trino"`
	// StreamCount is the number of streams discovered, when the run wrote its catalog.
	StreamCount *int `json:"stream_count,omitempty" example:"12"`
}

type ReportSync struct {
	Frequency        string      `json:"frequency,omitempty" example:"0 * * * *"`
	AdvancedSettings any         `json:"advanced_settings,omitempty" swaggertype:"object"`
	StartTime        string      `json:"start_time,omitempty" example:"2026-11-27T10:00:00Z"`
	CloseTime        string      `json:"close_time,omitempty" example:"2026-11-27T10:05:00Z"`
	Runtime          string      `json:"runtime,omitempty" example:"5m0s"`
	RecentRuns       []ReportRun `json:"recent_runs,omitempty"`
}

// ReportRun is one of the job's latest runs, newest first.
type ReportRun struct {
	Operation string `json:"operation" example:"sync"`
	Status    string `json:"status" example:"failed"`
	StartTime string `json:"start_time" example:"2026-11-27T09:00:00Z"`
}

type ReportSentResponse struct {
	ID string `json:"id" example:"rpt_76cb9aeb02f8"`
}
