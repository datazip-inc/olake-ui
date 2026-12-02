import { LogEntry } from "./errorTypes"

export type ReportKind = "destination_test_connection"

// Page the failure happened on.
export type ReportFlow = "create" | "edit" | "job_create"

// What the page knows about a failure. The failure modal adds the error, the
// logs and what the user writes, then sends it as a ReportRequest.
export interface ReportContext {
	kind: ReportKind
	connector_type: string
	connector_version: string
	config: string
	flow: ReportFlow
	// The job's source during job creation; the destination test runs in its
	// driver image.
	source_type?: string
	// Failed test connections on this page, including this one.
	attempt: number
}

export interface ReportRequest extends ReportContext {
	error_message: string
	logs: LogEntry[]
	note?: string
	contact?: string
}

// The report as the server sends it to OLake, with credentials masked.
export interface Report {
	id?: string
	created_at?: string
	kind: ReportKind
	install_id?: string
	olake_ui_version: string
	deployment: string
	storage_mode: string
	os: string
	arch: string
	connector_type: string
	connector_version: string
	catalog_type?: string
	flow: ReportFlow
	// Source driver whose image ran the test.
	test_driver?: string
	attempt: number
	error_message: string
	logs: LogEntry[]
	config: unknown
	note?: string
	contact?: string
}

export interface ReportSentResponse {
	id: string
}
