import {
	CLEANUP_CUSTOM_DEFAULT_CRON,
	CLEANUP_DEFAULT_TRIGGER_INTERVAL,
	DEFAULT_CLEANUP_CONFIG,
	DEFAULT_MIN_SNAPSHOTS_TO_KEEP,
} from "../constants"
import type {
	CleanupConfigFormModel,
	CronConfigOption,
	KeepDuration,
	KeepDurationUnit,
	TableConfigApiModel,
	UpdateTableConfigApiRequest,
} from "../types"
import {
	getCronFromConfig,
	mapTriggerIntervalToCronConfigOption,
} from "./cronUtils"

// Fusion duration ("7d", "36h", "90min", "30s"; a bare number is days) as value + unit.
// Seconds are the one unit the picker does not offer, so they are rounded up to minutes.
// Unparsable input falls back to the default.
export const parseKeepDuration = (raw?: string): KeepDuration => {
	const match = (raw ?? "").trim().match(/^(\d+)\s*(d|h|min|s)?$/)
	if (!match) return DEFAULT_CLEANUP_CONFIG.keepDuration
	const value = Number(match[1])
	const unit = match[2] ?? "d"
	if (unit === "s")
		return { value: Math.max(1, Math.ceil(value / 60)), unit: "min" }
	return { value, unit: unit as KeepDurationUnit }
}

// Fusion duration string for the form value, e.g. "36h".
export const formatKeepDuration = ({ value, unit }: KeepDuration) =>
	`${value}${unit}`

// Cleanup form from the table's properties; the switch mirrors Fusion's effective flag.
export const mapTableConfigApiModelToCleanupConfig = (
	config: TableConfigApiModel,
): CleanupConfigFormModel => ({
	expireSnapshots: config.snapshotExpiryEnabled,
	keepDuration: parseKeepDuration(config.snapshotKeepDuration),
	// Only an absent property gets the default; a stored bad value stays visible, and is left as
	// it is until the field is edited: then Save blocks it.
	minSnapshotsToKeep:
		config.snapshotKeepMinCount ?? DEFAULT_MIN_SNAPSHOTS_TO_KEEP,
	cron: mapTriggerIntervalToCronConfigOption(
		config.snapshotExpiryCron?.trim() ?? CLEANUP_DEFAULT_TRIGGER_INTERVAL,
	),
})

// Never switches snapshot expiry off; a real frequency (a preset or Custom) switches it on, also
// after it was switched off by hand.
export const updateCleanupSchedule = (
	config: CleanupConfigFormModel,
	cron: CronConfigOption,
): CleanupConfigFormModel => ({
	...config,
	cron,
	expireSnapshots: cron.frequency !== "never",
})

// Switching on while the schedule is Never brings back the default schedule. Only the schedule
// changes: the keep duration and the minimum snapshot count stay.
export const toggleSnapshotExpiry = (
	config: CleanupConfigFormModel,
	expireSnapshots: boolean,
): CleanupConfigFormModel => ({
	...config,
	expireSnapshots,
	...(expireSnapshots && config.cron.frequency === "never"
		? { cron: DEFAULT_CLEANUP_CONFIG.cron }
		: {}),
})

// Request fields that write the cleanup form to the table properties.
export const mapCleanupConfigToApiRequest = (
	config: CleanupConfigFormModel,
): Required<
	Pick<
		UpdateTableConfigApiRequest,
		| "snapshot_expiry_enabled"
		| "snapshot_expiry_cron"
		| "snapshot_keep_duration"
		| "snapshot_keep_min_count"
	>
> => ({
	snapshot_expiry_enabled: String(config.expireSnapshots),
	snapshot_expiry_cron: getCronFromConfig(
		config.cron,
		CLEANUP_CUSTOM_DEFAULT_CRON,
	),
	snapshot_keep_duration: formatKeepDuration(config.keepDuration),
	snapshot_keep_min_count: config.minSnapshotsToKeep,
})
