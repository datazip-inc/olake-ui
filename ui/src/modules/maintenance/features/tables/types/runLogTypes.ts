export type RunLogLevel =
	| "DEBUG"
	| "INFO"
	| "WARNING"
	| "WARN"
	| "ERROR"
	| "FATAL"

export interface RunLogEntry {
	id: string
	date: string
	time: string
	level: RunLogLevel
	message: string
	stackTrace?: string
	// Epoch ms of the log line, used to merge all sources in time order.
	timestamp: number
	// Log source the line came from: "driver" or "task-{taskId}".
	sourceKey: string
	// Tag shown on the row when all sources are listed together, e.g. "Driver" or "Subtask 3".
	sourceLabel: string
}

export interface RunLogSource {
	key: string
	label: string
	hasError: boolean
}

// API Response Types
export interface ProcessLogEntry {
	level: RunLogLevel
	time: string
	processId: string
	taskId: string
	logger: string
	message: string
	stackTrace?: string
}

export interface ProcessDriverLog {
	exists: boolean
	content: ProcessLogEntry[]
}

export interface ProcessTaskLog {
	taskId: string
	exists: boolean
	content: ProcessLogEntry[]
}

export interface GetProcessLogsApiResponse {
	result?: {
		processId: string
		// MINOR, MAJOR or FULL for a compaction run, EXPIRY for a cleanup run; null if unknown.
		processType: string | null
		exists: boolean
		driverLog: ProcessDriverLog
		taskLogs: ProcessTaskLog[]
	}
}
