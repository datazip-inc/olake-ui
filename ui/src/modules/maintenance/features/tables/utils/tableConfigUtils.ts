import { MIN_SNAPSHOTS_TO_KEEP_LOWEST, OPTIMIZE_SCHEDULES } from "../constants"
import type {
	TableConfigFormModel,
	UpdateTableConfigApiRequest,
} from "../types"
import { mapCleanupConfigToApiRequest } from "./cleanupUtils"
import { getCronConfigError } from "./cronUtils"
import { mapOptimizeConfigToApiRequest } from "./optimizeUtils"

// One request for both halves of the form: every property goes out in a single ALTER TABLE batch.
// Cleanup is left out when the caller must not overwrite it (an untouched bulk edit).
export const mapTableConfigFormToApiRequest = (
	{ optimize, cleanup }: TableConfigFormModel,
	includeCleanup: boolean,
): UpdateTableConfigApiRequest => ({
	...mapOptimizeConfigToApiRequest(optimize),
	...(includeCleanup ? mapCleanupConfigToApiRequest(cleanup) : {}),
})

// Every field in the payload is validated whichever way its switch points: the save
// writes all of them, and Fusion rejects a bad cron or a min-count under its floor.
export const isTableConfigFormValid = (
	{ optimize, cleanup }: TableConfigFormModel,
	includeCleanup: boolean,
): boolean => {
	const crons = [
		...OPTIMIZE_SCHEDULES.map(schedule => optimize[schedule.key]),
		...(includeCleanup ? [cleanup.cron] : []),
	]
	const isCleanupValid =
		!includeCleanup ||
		(cleanup.keepDuration.value > 0 &&
			cleanup.minSnapshotsToKeep >= MIN_SNAPSHOTS_TO_KEEP_LOWEST)

	return (
		optimize.targetFileSize > 0 &&
		isCleanupValid &&
		crons.every(cron => getCronConfigError(cron) === null)
	)
}
