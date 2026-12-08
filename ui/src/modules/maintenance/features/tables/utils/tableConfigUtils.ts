import { MIN_SNAPSHOTS_TO_KEEP_LOWEST, OPTIMIZE_SCHEDULES } from "../constants"
import type {
	TableConfigFormModel,
	UpdateTableConfigApiRequest,
} from "../types"
import { mapCleanupConfigToApiRequest } from "./cleanupUtils"
import { getCronConfigError } from "./cronUtils"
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
