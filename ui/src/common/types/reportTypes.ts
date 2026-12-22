// The command whose failure a report is about.
export type ReportGroup = "check" | "discover" | "sync"

// Page the failure happened on.
export type ReportUIFlow =
	| "create"
	| "edit"
	| "job_create"
	| "job_edit"
	| "job_history"

// What the page knows about a failed run. The server reads the run's error,
// configs and logs itself, so a report needs only the run and this context.
export interface ReportContext {
	group: ReportGroup
	ui_flow: ReportUIFlow
	// What failed within the group. The page sets it only for a check; the
	// server reads it from the run for discover and sync.
	operation?: "source_check" | "destination_check"
	// For a destination check, the driver whose image ran the test.
	source_type?: string
	source_version?: string
	destination_type?: string
	destination_version?: string
	job_id?: number
	job_name?: string
	max_discover_threads?: number
	target_query_engines?: string[]
}

export interface ReportRequest extends ReportContext {
	// The failed run: a check or discover operation ID, or a sync workflow ID.
	run_id: string
	// What the page showed, used only when the server cannot read the failure.
	error_message?: string
	contact?: string
}

// The answer once a report arrived.
export interface ReportResponse {
	// Names the report for the OLake team.
	report_id: string
}
