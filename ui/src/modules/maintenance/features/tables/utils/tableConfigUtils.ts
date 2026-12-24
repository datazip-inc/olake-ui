import { bytesToMb } from "@/common/utils"

import {
	CLEANUP_SCHEDULE,
	DEFAULT_TARGET_FILE_SIZE,
	FULL_CRON_PROPERTY_KEY,
	FULL_DEFAULT_TRIGGER_INTERVAL,
	LITE_DEFAULT_TRIGGER_INTERVAL,
	MAINTENANCE_TAB,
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
	MaintenanceTabKey,
	TableConfigApiModel,
	TableConfigField,
	TableConfigFormModel,
	TableConfigNextRuns,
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
	getCronFromConfig,
	getNextRunsAcross,
	mapTriggerIntervalToCronConfigOption,
} from "./cronUtils"
import { mapOptimizeConfigToApiRequest } from "./optimizeUtils"

// Expands a TableConfigApiModel into the configure modal's form, one branch per tab.
const mapTableConfigApiModelToFormModel = (
	config: TableConfigApiModel,
): TableConfigFormModel => {
	// A compaction cron the table has no property for: the default while the table has no cron
	// at all (a save then writes it), and "never" once it has one, since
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
	const enabledForOptimization =
		properties[OPTIMIZATION_ENABLED_PROPERTY_KEY] === "true"
	const snapshotExpiryEnabled = isSnapshotExpiryEnabled(properties)

	return {
		enabledForOptimization,
		minorTriggerInterval: properties[MINOR_CRON_PROPERTY_KEY],
		majorTriggerInterval: properties[MAJOR_CRON_PROPERTY_KEY],
		fullTriggerInterval: properties[FULL_CRON_PROPERTY_KEY],
		targetFileSize:
			targetFileSizeBytes === undefined
				? undefined
				: bytesToMb(targetFileSizeBytes),
		// An empty cron is Never: it counts as unset.
		optimizationConfigured: [
			MINOR_CRON_PROPERTY_KEY,
			MAJOR_CRON_PROPERTY_KEY,
			FULL_CRON_PROPERTY_KEY,
		].some(key => !!properties[key]?.trim()),
		snapshotExpiryEnabled,
		snapshotExpiryCron: properties[SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY],
		snapshotKeepDuration: properties[SNAPSHOT_KEEP_DURATION_PROPERTY_KEY],
		snapshotKeepMinCount: parseOptionalInt(
			properties[SNAPSHOT_KEEP_MIN_COUNT_PROPERTY_KEY],
		),
		olakeCreated: OLAKE_CREATED_PROPERTY_KEY in properties,
		maintenanceActive: enabledForOptimization || snapshotExpiryEnabled,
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
// A property the table has is not rewritten unless the user changed it, except the cleanup
// switch: Fusion turns cleanup on for a table with a cron and no switch, so the switch goes out
// whenever the cron does.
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
	const isWritten = (field: TableConfigField) =>
		changed.includes(field) ||
		(unset.includes(field) && writtenHalves.some(half => half.includes(field)))
	return ALL_TABLE_CONFIG_FIELDS.filter(
		field =>
			isWritten(field) ||
			(field === "snapshot_expiry_enabled" &&
				isWritten(CLEANUP_SCHEDULE.field)),
	)
}

// The fields a bulk edit writes. Its form starts from defaults, so only two kinds go out: a
// field the user touched, and every field of a half the user switched on with its switch and
// left on. Its shown values then apply as a whole, so tables that never had schedules get them.
// A switch that a picked schedule turned on writes only the touched fields, so changing one
// schedule never rewrites the others. Every other field keeps each table's own value.
export const getBulkConfigFields = (
	{ optimize, cleanup }: TableConfigFormModel,
	touched: TableConfigField[],
	switchedOn: MaintenanceTabKey[],
): TableConfigField[] => {
	const isOn: Record<MaintenanceTabKey, boolean> = {
		[MAINTENANCE_TAB.OPTIMIZE]: optimize.optimizationEnabled,
		[MAINTENANCE_TAB.CLEANUP]: cleanup.expireSnapshots,
	}
	const wholeHalves = switchedOn
		.filter(half => isOn[half])
		.flatMap(half => TABLE_CONFIG_FIELDS[half])
	return ALL_TABLE_CONFIG_FIELDS.filter(
		field => touched.includes(field) || wholeHalves.includes(field),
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

// The form after a refetch brought a new saved config (a save elsewhere, such as a bulk
// configure). Field by field: one that still holds the last loaded value takes the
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

// Upcoming runs of one half for the fields a save wrote: none when its switch was written as
// off, undefined when none of its schedules was written.
const getWrittenRuns = (
	switchedOff: boolean,
	crons: string[],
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
			schedule =>
				getCronFromConfig(optimize[schedule.key], schedule.customDefault),
		),
	),
	cleanupRuns: getWrittenRuns(
		fields.includes("snapshot_expiry_enabled") && !cleanup.expireSnapshots,
		fields.includes(CLEANUP_SCHEDULE.field)
			? [getCronFromConfig(cleanup.cron, CLEANUP_SCHEDULE.customDefault)]
			: [],
	),
})

// A schedule's cron error with the schedule's name in front, or null when it can be saved.
const getScheduleError = (
	{ title, customDefault }: { title: string; customDefault: string },
	cron: CronConfigOption,
): string | null => {
	const error = getCronConfigError(cron, customDefault)
	return error ? `${title}: ${error}` : null
}

// What stops one request field of the form from being saved, in plain words, or null.
const getConfigFieldError = (
	{ optimize, cleanup }: TableConfigFormModel,
	field: TableConfigField,
): string | null => {
	const schedule = OPTIMIZE_SCHEDULES.find(({ field: own }) => own === field)
	if (schedule) return getScheduleError(schedule, optimize[schedule.key])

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
			return getScheduleError(CLEANUP_SCHEDULE, cleanup.cron)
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
