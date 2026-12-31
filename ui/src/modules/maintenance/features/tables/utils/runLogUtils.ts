import {
	ALL_SOURCE_KEY,
	DRIVER_SOURCE_KEY,
	TASK_SOURCE_KEY_PREFIX,
} from "../constants"
import type {
	GetProcessLogsApiResponse,
	ProcessLogEntry,
	RunLogEntry,
	RunLogSource,
} from "../types"

export const getTaskSourceKey = (taskId: string): string =>
	`${TASK_SOURCE_KEY_PREFIX}${taskId}`

export const getTaskSourceLabel = (taskId: string): string =>
	`Subtask ${taskId}`

// Converts a single ProcessLogEntry into a RunLogEntry, parsing the ISO timestamp into separate date and time display strings.
const mapProcessEntry = (
	entry: ProcessLogEntry,
	index: number,
	sourceKey: string,
	sourceLabel: string,
): RunLogEntry => {
	const { time: timestamp, level, message, stackTrace } = entry
	let date = ""
	let time = ""

	if (timestamp) {
		const d = new Date(timestamp)
		date = d.toLocaleDateString(undefined, { timeZone: "UTC" })
		time = d.toLocaleTimeString("en-US", {
			timeZone: "UTC",
			hour12: false,
		})
	}

	return {
		id: `${sourceKey}-${index}`,
		date,
		time,
		level: level.toUpperCase() as RunLogEntry["level"],
		message,
		stackTrace,
		timestamp: timestamp ? new Date(timestamp).getTime() || 0 : 0,
		sourceKey,
		sourceLabel,
	}
}

// Transforms the raw process logs API response into three domain objects: driver logs, task log sources for the sidebar, and a keyed map of log entries per source.
export const mapProcessLogsResponse = (response: GetProcessLogsApiResponse) => {
	const driverLog = response.result?.driverLog
	const taskLogs = response.result?.taskLogs ?? []

	const driverLogs: RunLogEntry[] = (driverLog?.content ?? []).map(
		(entry, index) =>
			mapProcessEntry(entry, index, DRIVER_SOURCE_KEY, "Driver"),
	)

	// Each task log maps to a sidebar source entry keyed by task-{taskId}.
	const taskSourcesWithIndex = (taskLogs ?? []).map((task, index) => ({
		index,
		key: getTaskSourceKey(task.taskId),
		label: getTaskSourceLabel(task.taskId),
		hasError: (task.content ?? []).some(entry => entry.level === "ERROR"),
	}))

	// Ensure subtasks with errors appear first; keep API ordering within each group.
	const taskSources: RunLogSource[] = taskSourcesWithIndex
		.sort(
			(a, b) => Number(b.hasError) - Number(a.hasError) || a.index - b.index,
		)
		.map(task => ({
			key: task.key,
			label: task.label,
			hasError: task.hasError,
		}))

	const taskLogsBySource: Record<string, RunLogEntry[]> = Object.fromEntries(
		(taskLogs ?? []).map(task => [
			getTaskSourceKey(task.taskId),
			(task.content ?? []).map((entry, index) =>
				mapProcessEntry(
					entry,
					index,
					getTaskSourceKey(task.taskId),
					getTaskSourceLabel(task.taskId),
				),
			),
		]),
	)

	// All sources in one time-ordered list; the sort is stable, so lines with the same time keep their order.
	const allLogs = [driverLogs, ...Object.values(taskLogsBySource)]
		.flat()
		.sort((a, b) => a.timestamp - b.timestamp)

	const logsBySource: Record<string, RunLogEntry[]> = {
		[ALL_SOURCE_KEY]: allLogs,
		[DRIVER_SOURCE_KEY]: driverLogs,
		...taskLogsBySource,
	}

	const processType = response.result?.processType ?? null

	return { processType, driverLogs, taskSources, logsBySource }
}

// Heading of the primary log: expiry runs are one AMS job, compaction runs have a Spark driver.
export const getPrimaryLogTitle = (isExpiryRun: boolean): string =>
	isExpiryRun ? "Cleanup Logs" : "Driver Logs"

// Maps UI source keys to API `file` segment (`driver` or numeric task id).
export const getProcessLogFileId = (selectedSourceKey: string): string => {
	if (selectedSourceKey === DRIVER_SOURCE_KEY) return DRIVER_SOURCE_KEY
	if (selectedSourceKey.startsWith(TASK_SOURCE_KEY_PREFIX)) {
		return selectedSourceKey.slice(TASK_SOURCE_KEY_PREFIX.length)
	}
	return selectedSourceKey
}
