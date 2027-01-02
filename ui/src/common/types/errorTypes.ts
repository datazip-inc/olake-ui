import { ReactNode } from "react"

export interface Props {
	children: ReactNode
	fallback?: ReactNode
}

export interface State {
	hasError: boolean
	error: Error | null
}

export interface TestConnectionError {
	message: string
	logs: LogEntry[]
	// The failed check's operation ID, which names the run in a report. Absent
	// when the check never started.
	operation_id?: string
}

export interface LogEntry {
	level: string
	time: string
	message: string
}
