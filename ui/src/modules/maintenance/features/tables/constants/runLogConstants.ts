import { CpuIcon, HardDrivesIcon } from "@phosphor-icons/react"

export const DRIVER_SOURCE_KEY = "driver"
// Filter value that shows driver and subtask logs together, ordered by time.
export const ALL_SOURCE_KEY = "all"
export const ALL_LOGS_LABEL = "All Logs"
// Subtask source keys are this prefix plus the task id, e.g. "task-3".
export const TASK_SOURCE_KEY_PREFIX = "task-"

// Log row grid columns: date, time, [source,] level, message.
export const RUN_LOG_GRID_COLS = {
	withSource: "grid-cols-[87px_92px_112px_79px_minmax(0,1fr)]",
	withoutSource: "grid-cols-[87px_92px_79px_minmax(0,1fr)]",
} as const

// Row styling per log source in the All Logs view, matching the ingestion job logs colors.
export const RUN_LOG_SOURCE_STYLES = {
	driver: {
		Icon: HardDrivesIcon,
		badgeClass: "border-teal-300 bg-teal-50 text-teal-700",
		accentClass: "bg-teal-600",
		rowClass: "bg-teal-50/30",
	},
	subtask: {
		Icon: CpuIcon,
		badgeClass: "border-indigo-300 bg-indigo-50 text-indigo-700",
		accentClass: "bg-indigo-400",
		rowClass: "",
	},
} as const

// Query param the run history page sets on the logs route, carrying the run's RunType.
export const RUN_LOGS_TYPE_QUERY_PARAM = "runType"
