import { MIN_SNAPSHOTS_TO_KEEP_LOWEST, OPTIMIZE_SCHEDULES } from "../constants"
import type {
	TableConfigFormModel,
	UpdateTableConfigApiRequest,
	UpdateTableConfigApiResponse,
} from "../types"
import { mapCleanupConfigToApiRequest } from "./cleanupUtils"
import { getCronConfigError, getNextRunsAcross } from "./cronUtils"
import { mapOptimizeConfigToApiRequest } from "./optimizeUtils"

// Which halves of the form a save writes.
export type TableConfigHalves = Record<keyof TableConfigFormModel, boolean>

// One request for the chosen halves of the form: every property goes out in a single ALTER TABLE batch.
// A half is left out when the caller must not overwrite it (unchanged on the table page, untouched in
// a bulk edit), so a lossy round-trip of a value nobody edited never reaches the table.
export const mapTableConfigFormToApiRequest = (
	{ optimize, cleanup }: TableConfigFormModel,
	include: TableConfigHalves,
): UpdateTableConfigApiRequest => ({
	...(include.optimize ? mapOptimizeConfigToApiRequest(optimize) : {}),
	...(include.cleanup ? mapCleanupConfigToApiRequest(cleanup) : {}),
})

// The halves a bulk edit writes: each one the user touched or that is switched on, so an
// enabled section's shown values apply unchanged. An untouched, switched-off half is left out
// and each table keeps its own.
export const getBulkConfigHalves = (
	{ optimize, cleanup }: TableConfigFormModel,
	touched: TableConfigHalves,
): TableConfigHalves => ({
	optimize: touched.optimize || optimize.optimizationEnabled,
	cleanup: touched.cleanup || cleanup.expireSnapshots,
})

// Upcoming runs of each half, earliest first, for the message after a save.
// What to show when a config write reports failure: Fusion's SQL logs, or its message.
export const getConfigResultLogs = (
	result: UpdateTableConfigApiResponse,
): string[] => result.logs ?? (result.message ? [result.message] : [])

export type TableConfigNextRuns = {
	optimizeRuns?: string[]
	cleanupRuns?: string[]
}

// The next runs of the schedules a save wrote: none for a half that is switched off, and
// undefined for a half the save left out. Both halves count when `include` is not given.
export const getNextRunsAfterSave = (
	{ optimize, cleanup }: TableConfigFormModel,
	include: TableConfigHalves = { optimize: true, cleanup: true },
): TableConfigNextRuns => ({
	optimizeRuns: include.optimize
		? optimize.optimizationEnabled
			? getNextRunsAcross(
					OPTIMIZE_SCHEDULES.map(schedule => optimize[schedule.key]),
				)
			: []
		: undefined,
	cleanupRuns: include.cleanup
		? cleanup.expireSnapshots
			? getNextRunsAcross([cleanup.cron])
			: []
		: undefined,
})

// Every field of an included half is validated whichever way its switch points: the save
// writes all of them, and Fusion rejects a bad cron or a min-count under its floor.
// A half that is left out is not checked, so its errors never block saving the other.
export const isTableConfigFormValid = (
	{ optimize, cleanup }: TableConfigFormModel,
	include: TableConfigHalves,
): boolean => {
	const crons = [
		...(include.optimize
			? OPTIMIZE_SCHEDULES.map(schedule => optimize[schedule.key])
			: []),
		...(include.cleanup ? [cleanup.cron] : []),
	]
	const isOptimizeValid = !include.optimize || optimize.targetFileSize > 0
	const isCleanupValid =
		!include.cleanup ||
		(cleanup.keepDuration.value > 0 &&
			cleanup.minSnapshotsToKeep >= MIN_SNAPSHOTS_TO_KEEP_LOWEST)

	return (
		isOptimizeValid &&
		isCleanupValid &&
		crons.every(cron => getCronConfigError(cron) === null)
	)
}
