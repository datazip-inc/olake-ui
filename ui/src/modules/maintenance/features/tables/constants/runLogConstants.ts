import { CpuIcon, HardDrivesIcon } from "@phosphor-icons/react"

export const DRIVER_SOURCE_KEY = "driver"
// Filter value that shows driver and subtask logs together, ordered by time.
export const ALL_SOURCE_KEY = "all"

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
