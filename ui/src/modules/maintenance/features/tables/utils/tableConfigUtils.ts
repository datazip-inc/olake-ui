import { bytesToMb } from "@/common/utils"

import {
	CLEANUP_SCHEDULE,
	DEFAULT_CLEANUP_CONFIG,
	DEFAULT_OPTIMIZE_CONFIG,
	DEFAULT_TARGET_FILE_SIZE,
	FULL_CRON_PROPERTY_KEY,
	FULL_DEFAULT_TRIGGER_INTERVAL,
	LITE_DEFAULT_TRIGGER_INTERVAL,
	MAJOR_CRON_PROPERTY_KEY,
	MEDIUM_DEFAULT_TRIGGER_INTERVAL,
	MINOR_CRON_PROPERTY_KEY,
	MIN_SNAPSHOTS_TO_KEEP_LOWEST,
	OLAKE_CREATED_PROPERTY_KEY,
	OPTIMIZATION_ENABLED_PROPERTY_KEY,
	OPTIMIZE_SCHEDULES,
	SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY,
	SNAPSHOT_EXPIRE_ENABLED_PROPERTY_KEY,
	SNAPSHOT_KEEP_DURATION_PROPERTY_KEY,
	SNAPSHOT_KEEP_MIN_COUNT_PROPERTY_KEY,
	TABLE_CONFIG_FIELDS,
	TARGET_FILE_SIZE_PROPERTY_KEY,
} from "../constants"
import type {
	CronConfigOption,
	TableConfigApiModel,
	TableConfigField,
	TableConfigFormModel,
	TableDetailsApiModel,
	TableDetailsApiResponse,
	TableDetailsViewModel,
	TableRef,
	UpdateTableConfigApiRequest,
	UpdateTableConfigApiResponse,
} from "../types"
import {
	mapCleanupConfigToApiRequest,
	mapTableConfigApiModelToCleanupConfig,
} from "./cleanupUtils"
import {
	getCronConfigError,
	getNextRunsAcross,
	mapTriggerIntervalToCronConfigOption,
} from "./cronUtils"
import { mapOptimizeConfigToApiRequest } from "./optimizeUtils"

// Expands a TableConfigApiModel into the configure modal's form, one branch per tab.
const mapTableConfigApiModelToFormModel = (
	config: TableConfigApiModel,
): TableConfigFormModel => {
	// A compaction cron the table has no property for: the default while the table has no cron
	// at all (a save or the Maintenance switch then writes it), and "never" once it has one, since
	// Fusion runs only the crons that are set.
	const getCron = (interval: string | undefined, fallback: string) =>
		mapTriggerIntervalToCronConfigOption(
			interval?.trim() ?? (config.optimizationConfigured ? "" : fallback),
		)
	return {
		optimize: {
			// The switch mirrors the stored flag; Fusion's default (unset) is off.
			optimizationEnabled: config.enabledForOptimization,
			minorCron: getCron(
				config.minorTriggerInterval,
				LITE_DEFAULT_TRIGGER_INTERVAL,
			),
			majorCron: getCron(
				config.majorTriggerInterval,
				MEDIUM_DEFAULT_TRIGGER_INTERVAL,
			),
			fullCron: getCron(
				config.fullTriggerInterval,
				FULL_DEFAULT_TRIGGER_INTERVAL,
			),
			targetFileSize: config.targetFileSize ?? DEFAULT_TARGET_FILE_SIZE,
		},
		cleanup: mapTableConfigApiModelToCleanupConfig(config),
	}
}

// Integer property value, or undefined when the property is absent or not a number.
const parseOptionalInt = (raw?: string): number | undefined => {
	const parsed = Number.parseInt(raw ?? "", 10)
	return Number.isNaN(parsed) ? undefined : parsed
}

// Mirrors Fusion's rule: snapshot-expire.enabled decides when set,
// otherwise expiry is on exactly when a trigger cron is set.
const isSnapshotExpiryEnabled = (
	properties: Record<string, string>,
): boolean => {
	const enabled = properties[SNAPSHOT_EXPIRE_ENABLED_PROPERTY_KEY]
	if (enabled) return enabled === "true"
	return !!properties[SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY]
}

// Extracts config fields from the /details payload into TableConfigApiModel.
export const mapTableDetailsResponseToTableDetailsApiModel = (
	data: TableDetailsApiResponse,
): TableDetailsApiModel => {
	const baseMetrics = data.result?.baseMetrics ?? {}
	const properties = data.result?.properties ?? {}
	// Absent property -> undefined (form falls back to the default); a stored value stays
	// visible even when it rounds to 0 MB, and is left as it is until the field is edited: then
	// Save blocks it.
	const targetFileSizeBytes = parseOptionalInt(
		properties[TARGET_FILE_SIZE_PROPERTY_KEY],
	)

	return {
		enabledForOptimization:
			properties[OPTIMIZATION_ENABLED_PROPERTY_KEY] === "true",
		minorTriggerInterval: properties[MINOR_CRON_PROPERTY_KEY],
		majorTriggerInterval: properties[MAJOR_CRON_PROPERTY_KEY],
		fullTriggerInterval: properties[FULL_CRON_PROPERTY_KEY],
		targetFileSize:
			targetFileSizeBytes === undefined
				? undefined
				: bytesToMb(targetFileSizeBytes),
		optimizationConfigured: [
			MINOR_CRON_PROPERTY_KEY,
			MAJOR_CRON_PROPERTY_KEY,
			FULL_CRON_PROPERTY_KEY,
		].some(key => key in properties),
		snapshotExpiryEnabled: isSnapshotExpiryEnabled(properties),
		snapshotExpiryCron: properties[SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY],
		snapshotKeepDuration: properties[SNAPSHOT_KEEP_DURATION_PROPERTY_KEY],
		snapshotKeepMinCount: parseOptionalInt(
			properties[SNAPSHOT_KEEP_MIN_COUNT_PROPERTY_KEY],
		),
		olakeCreated: OLAKE_CREATED_PROPERTY_KEY in properties,
		lastCommitTime: baseMetrics.lastCommitTime ?? 0,
	}
}

export const mapTableDetailsResponseToTableDetailsViewModel = (
	data: TableDetailsApiResponse,
): TableDetailsViewModel => {
	const tableDetails = mapTableDetailsResponseToTableDetailsApiModel(data)
	return {
		...tableDetails,
		...mapTableConfigApiModelToFormModel(tableDetails),
	}
}

// Every request field of the form, optimize first, in the order the form shows them.
const ALL_TABLE_CONFIG_FIELDS: TableConfigField[] = [
	...TABLE_CONFIG_FIELDS.optimize,
	...TABLE_CONFIG_FIELDS.cleanup,
]

// The whole form as request fields: one table property each.
const mapTableConfigFormToApiFields = ({
	optimize,
	cleanup,
}: TableConfigFormModel): Required<UpdateTableConfigApiRequest> => ({
	...mapOptimizeConfigToApiRequest(optimize),
	...mapCleanupConfigToApiRequest(cleanup),
})

// The request fields whose value differs between two forms. Values are compared as they are
// sent, so picking "Custom" and typing a preset's cron is no change.
export const getChangedConfigFields = (
	from: TableConfigFormModel,
	to: TableConfigFormModel,
): TableConfigField[] => {
	const before = mapTableConfigFormToApiFields(from)
	const after = mapTableConfigFormToApiFields(to)
	return ALL_TABLE_CONFIG_FIELDS.filter(field => before[field] !== after[field])
}

// One request with only the given fields of the form: they go out in a single ALTER TABLE
// batch, and the server leaves every other property as the table has it. So a value nobody
// edited is never rewritten, which matters for one the form cannot show exactly (a keep
// duration of "720m" is shown as the default, a target size in bytes is rounded to MB).
export const mapTableConfigFormToApiRequest = (
	form: TableConfigFormModel,
	fields: TableConfigField[],
): UpdateTableConfigApiRequest => {
	const all = mapTableConfigFormToApiFields(form)
	return Object.fromEntries(
		fields.map(field => [field, all[field]]),
	) as UpdateTableConfigApiRequest
}

// The table property behind each request field the form shows a default for when the table
// has none.
const DEFAULTED_CONFIG_FIELDS: Array<
	[TableConfigField, keyof TableConfigApiModel]
> = [
	["minor_cron", "minorTriggerInterval"],
	["major_cron", "majorTriggerInterval"],
	["full_cron", "fullTriggerInterval"],
	["target_file_size", "targetFileSize"],
	["snapshot_expiry_cron", "snapshotExpiryCron"],
	["snapshot_keep_duration", "snapshotKeepDuration"],
	["snapshot_keep_min_count", "snapshotKeepMinCount"],
]

// The fields a save of one table's own form writes: those the user changed and, in a half that
// gets written, those the table has no property for. The form shows a default in their place,
// so the save makes what it shows the table's own: a table switched on here gets its schedules.
// A property the table has is never rewritten unless the user changed it.
export const getTableConfigFieldsToSave = (
	changed: TableConfigField[],
	config: TableConfigApiModel,
): TableConfigField[] => {
	const writtenHalves = Object.values(TABLE_CONFIG_FIELDS).filter(half =>
		half.some(field => changed.includes(field)),
	)
	const unset = DEFAULTED_CONFIG_FIELDS.filter(
		([, property]) => config[property] === undefined,
	).map(([field]) => field)
	return ALL_TABLE_CONFIG_FIELDS.filter(
		field =>
			changed.includes(field) ||
			(unset.includes(field) &&
				writtenHalves.some(half => half.includes(field))),
	)
}

// The fields a bulk edit writes. Its form starts from defaults, so only two kinds go out:
// a field the user touched, and every field of a half that is switched on in the form. The
// user switched that feature on, so its shown values apply as a whole and tables that never
// had schedules get them. Every other field keeps each table's own value.
export const getBulkConfigFields = (
	{ optimize, cleanup }: TableConfigFormModel,
	touched: TableConfigField[],
): TableConfigField[] => {
	const switchedOn = [
		...(optimize.optimizationEnabled ? TABLE_CONFIG_FIELDS.optimize : []),
		...(cleanup.expireSnapshots ? TABLE_CONFIG_FIELDS.cleanup : []),
	]
	return ALL_TABLE_CONFIG_FIELDS.filter(
		field => touched.includes(field) || switchedOn.includes(field),
	)
}

// One half of the form after the saved config changed under it.
const mergeSavedHalfIntoForm = <T extends object>(
	form: T,
	loaded: T,
	saved: T,
): T => {
	const merged = { ...saved }
	for (const key of Object.keys(saved) as Array<keyof T>) {
		if (JSON.stringify(form[key]) !== JSON.stringify(loaded[key])) {
			merged[key] = form[key]
		}
	}
	return merged
}

// The form after a refetch brought a new saved config (the page header's Maintenance switch,
// a save elsewhere). Field by field: one that still holds the last loaded value takes the
// newly saved one, an edited one keeps its edit. Values are compared as the form holds them,
// so a half-typed custom cron counts as an edit.
export const mergeSavedConfigIntoForm = (
	form: TableConfigFormModel,
	loaded: TableConfigFormModel,
	saved: TableConfigFormModel,
): TableConfigFormModel => ({
	optimize: mergeSavedHalfIntoForm(
		form.optimize,
		loaded.optimize,
		saved.optimize,
	),
	cleanup: mergeSavedHalfIntoForm(form.cleanup, loaded.cleanup, saved.cleanup),
})

// What to show when a config write reports failure: Fusion's SQL logs, or its message.
export const getConfigResultLogs = (
	result: UpdateTableConfigApiResponse,
): string[] => result.logs ?? (result.message ? [result.message] : [])

// Upcoming runs of each half, earliest first, for the message after a save.
export type TableConfigNextRuns = {
	optimizeRuns?: string[]
	cleanupRuns?: string[]
}

// Upcoming runs of one half for the fields a save wrote: none when its switch was written as
// off, undefined when none of its schedules was written.
const getWrittenRuns = (
	switchedOff: boolean,
	crons: CronConfigOption[],
): string[] | undefined => {
	if (switchedOff) return []
	return crons.length > 0 ? getNextRunsAcross(crons) : undefined
}

// The next runs of the schedules a save wrote, per half: none when the half's switch was
// written as off, and undefined when the save wrote none of its schedules (a bulk edit that
// only changed the target size, or left the half alone). Every field counts when `fields` is
// not given: the form is then the table's whole config.
export const getNextRunsAfterSave = (
	{ optimize, cleanup }: TableConfigFormModel,
	fields: TableConfigField[] = ALL_TABLE_CONFIG_FIELDS,
): TableConfigNextRuns => ({
	optimizeRuns: getWrittenRuns(
		fields.includes("enabled_for_optimization") &&
			!optimize.optimizationEnabled,
		OPTIMIZE_SCHEDULES.filter(schedule => fields.includes(schedule.field)).map(
			schedule => optimize[schedule.key],
		),
	),
	cleanupRuns: getWrittenRuns(
		fields.includes("snapshot_expiry_enabled") && !cleanup.expireSnapshots,
		fields.includes(CLEANUP_SCHEDULE.field) ? [cleanup.cron] : [],
	),
})

// A schedule's cron error with the schedule's name in front, or null when it can be saved.
const getScheduleError = (
	title: string,
	cron: CronConfigOption,
): string | null => {
	const error = getCronConfigError(cron)
	return error ? `${title}: ${error}` : null
}

// What stops one request field of the form from being saved, in plain words, or null.
const getConfigFieldError = (
	{ optimize, cleanup }: TableConfigFormModel,
	field: TableConfigField,
): string | null => {
	const schedule = OPTIMIZE_SCHEDULES.find(({ field: own }) => own === field)
	if (schedule) return getScheduleError(schedule.title, optimize[schedule.key])

	switch (field) {
		case "target_file_size":
			return optimize.targetFileSize > 0 ? null : "Enter a target file size"
		case "snapshot_keep_duration":
			return cleanup.keepDuration.value > 0
				? null
				: "Enter how long snapshots are kept"
		case "snapshot_keep_min_count":
			return cleanup.minSnapshotsToKeep >= MIN_SNAPSHOTS_TO_KEEP_LOWEST
				? null
				: `Minimum snapshots to keep must be at least ${MIN_SNAPSHOTS_TO_KEEP_LOWEST}`
		case CLEANUP_SCHEDULE.field:
			return getScheduleError(CLEANUP_SCHEDULE.title, cleanup.cron)
		default:
			return null
	}
}

// A problem that blocks a save: the field it sits in and what is wrong, in plain words.
type TableConfigError = {
	field: TableConfigField
	message: string
}

// The first problem among the fields a save writes, or null when the save can go out. A written
// field is checked whichever way its half's switch points: Fusion rejects a bad cron or a
// min-count under its floor either way. A field that is left out is not checked, so a stored
// value nobody edited never blocks saving the others.
export const getTableConfigError = (
	form: TableConfigFormModel,
	fields: TableConfigField[],
): TableConfigError | null => {
	for (const field of fields) {
		const message = getConfigFieldError(form, field)
		if (message) return { field, message }
	}
	return null
}

// The request of the Maintenance switch, which covers both features: on enables optimization and
// snapshot expiry, off disables both. On the way up a never-configured table gets the
// defaults; `details` is the table's current config, needed only then.
export const getMaintenanceToggleRequest = (
	enabled: boolean,
	details?: TableConfigApiModel,
): UpdateTableConfigApiRequest => {
	const switches: UpdateTableConfigApiRequest = {
		enabled_for_optimization: String(enabled),
		snapshot_expiry_enabled: String(enabled),
	}
	if (!enabled || !details) return switches

	const optimizeDefaults = mapOptimizeConfigToApiRequest(
		DEFAULT_OPTIMIZE_CONFIG,
	)
	const cleanupDefaults = mapCleanupConfigToApiRequest(DEFAULT_CLEANUP_CONFIG)
	return {
		// Optimize defaults are seeded per property too, so a target file size the table
		// already has is not overwritten when only the crons are missing.
		...(details.optimizationConfigured
			? {}
			: {
					minor_cron: optimizeDefaults.minor_cron,
					major_cron: optimizeDefaults.major_cron,
					full_cron: optimizeDefaults.full_cron,
				}),
		...(details.targetFileSize === undefined
			? { target_file_size: optimizeDefaults.target_file_size }
			: {}),
		// Cleanup defaults are seeded per property, only where the table has none, so every
		// saved value survives the toggle, including a cron of "" (the user picked "Never").
		...(details.snapshotExpiryCron === undefined
			? { snapshot_expiry_cron: cleanupDefaults.snapshot_expiry_cron }
			: {}),
		...(details.snapshotKeepDuration === undefined
			? { snapshot_keep_duration: cleanupDefaults.snapshot_keep_duration }
			: {}),
		...(details.snapshotKeepMinCount === undefined
			? { snapshot_keep_min_count: cleanupDefaults.snapshot_keep_min_count }
			: {}),
		...switches,
	}
}

// Tables of one catalog and database, the unit Fusion's config endpoint works on.
export const groupTablesByDatabase = (tables: TableRef[]): TableRef[][] => {
	const groups = new Map<string, TableRef[]>()
	for (const table of tables) {
		const key = `${table.catalog}/${table.database}`
		groups.set(key, [...(groups.get(key) ?? []), table])
	}
	return [...groups.values()]
}

// One answer for a bulk write that took one call per catalog and database: it succeeded when
// every call did, and each failed group's logs are prefixed with where they came from.
export const mergeConfigResults = (
	results: Array<{
		catalog: string
		database: string
		result: UpdateTableConfigApiResponse
	}>,
): UpdateTableConfigApiResponse => {
	const failed = results.filter(({ result }) => !result.success)
	return {
		success: failed.length === 0,
		logs: failed.flatMap(({ catalog, database, result }) => [
			`${catalog}.${database}:`,
			...getConfigResultLogs(result),
		]),
	}
}
