import {
	CheckCircleIcon,
	SpinnerIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react"

import {
	bytesToMb,
	formatDuration,
	getRelativeTimeString,
	toSentenceCase,
} from "@/common/utils"
import { formatBytes, formatCount } from "@/modules/maintenance/common/utils"

import { mapTableConfigApiModelToCleanupConfig } from "./cleanupUtils"
import { mapTriggerIntervalToCronConfigOption } from "./cronUtils"
import {
	DEFAULT_TARGET_FILE_SIZE,
	FULL_CRON_PROPERTY_KEY,
	FULL_DEFAULT_TRIGGER_INTERVAL,
	LATEST_RUN_SLOTS,
	LITE_DEFAULT_TRIGGER_INTERVAL,
	MAJOR_CRON_PROPERTY_KEY,
	MEDIUM_DEFAULT_TRIGGER_INTERVAL,
	MINOR_CRON_PROPERTY_KEY,
	OLAKE_CREATED_PROPERTY_KEY,
	OPTIMIZATION_ENABLED_PROPERTY_KEY,
	RUN_STATUS,
	RUN_TYPE,
	RUN_TYPE_LABEL,
	SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY,
	SNAPSHOT_EXPIRE_ENABLED_PROPERTY_KEY,
	SNAPSHOT_KEEP_DURATION_PROPERTY_KEY,
	SNAPSHOT_KEEP_MIN_COUNT_PROPERTY_KEY,
	TARGET_FILE_SIZE_PROPERTY_KEY,
} from "../constants"
import type {
	FusionLastRuns,
	FusionRun,
	FusionRunTotals,
	FusionTableListItem,
	GetTableListApiResponse,
	GetTableRunsApiResponse,
	LatestRun,
	LatestRunsByKind,
	RunImpactItem,
	RunType,
	Table,
	TableConfigApiModel,
	TableConfigFormModel,
	TableDetailsApiModel,
	TableDetailsApiResponse,
	TableDetailsViewModel,
	TableRef,
	TableRun,
} from "../types"

const DEFAULT_RUN_STATUS_CONFIG = {
	Icon: WarningCircleIcon,
	bgClass: "bg-olake-surface-muted",
	textClass: "text-olake-text-tertiary",
	label: "Unknown",
	iconClass: undefined,
}

// A run that has started and not ended: queued, being planned, or running its tasks.
export const isRunInFlight = (status?: string): boolean =>
	status === RUN_STATUS.PENDING ||
	status === RUN_STATUS.PLANNING ||
	status === RUN_STATUS.RUNNING

export const getRunStatusConfig = (status?: string) => {
	switch (status) {
		case RUN_STATUS.SUCCESS:
			return {
				Icon: CheckCircleIcon,
				bgClass: "bg-olake-success-bg",
				textClass: "text-olake-success",
				label: "Success",
				iconClass: undefined,
			}
		case RUN_STATUS.SKIPPED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-surface-muted",
				textClass: "text-olake-text-tertiary",
				label: "Skipped",
				iconClass: undefined,
			}
		case RUN_STATUS.CLOSED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-surface-muted",
				textClass: "text-olake-text-tertiary",
				label: "Closed",
				iconClass: undefined,
			}
		// A queued or planning run looks like a running one, under its own name.
		case RUN_STATUS.PENDING:
		case RUN_STATUS.PLANNING:
		case RUN_STATUS.RUNNING:
			return {
				Icon: SpinnerIcon,
				bgClass: "bg-olake-warning-bg",
				textClass: "text-olake-warning",
				label: toSentenceCase(status),
				iconClass: undefined,
			}
		case RUN_STATUS.FAILED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-error-bg",
				textClass: "text-olake-error",
				label: "Failed",
				iconClass: undefined,
			}
		default:
			return {
				...DEFAULT_RUN_STATUS_CONFIG,
				label: toSentenceCase(status || "Unknown"),
			}
	}
}

// Stable id of a table across catalogs, also its row key.
export const getTableId = ({ catalog, database, name }: TableRef): string =>
	`${catalog}/${database}/${name}`

// Path of a table's detail page, optionally on a given tab with extra query params.
export const getTableDetailPath = (
	{ catalog, database, name }: TableRef,
	params?: Record<string, string>,
): string => {
	const path = `/maintenance/tables/${encodeURIComponent(catalog)}/${encodeURIComponent(database)}/${encodeURIComponent(name)}`
	const search = new URLSearchParams(params).toString()
	return search ? `${path}?${search}` : path
}

// Latest run per job as the Last Run Status cell shows it.
const mapLatestRuns = (lastRuns: FusionLastRuns): LatestRunsByKind =>
	Object.fromEntries(
		LATEST_RUN_SLOTS.map(({ key }) => {
			const last = lastRuns[key]
			const run: LatestRun = last && {
				status: last.status,
				runId: last.processId,
				lastRun: last.finishTime
					? getRelativeTimeString(last.finishTime)
					: undefined,
			}
			return [key, run]
		}),
	) as LatestRunsByKind

const mapFusionTableListItemToTable = (item: FusionTableListItem): Table => {
	const ref: TableRef = {
		catalog: item.catalog,
		database: item.db,
		name: item.table,
	}
	return {
		...ref,
		id: getTableId(ref),
		healthScore: item.healthScore,
		healthStatus: item.healthStatus,
		dataSize: item.dataSize,
		olakeCreated: item.olakeCreated,
		// The Status toggle covers both features; off switches both off.
		maintenanceEnabled: item.optimizingEnabled || item.cleanupEnabled,
		lastRuns: mapLatestRuns(item.lastRuns),
		problems: item.problems ?? [],
	}
}

// One page of Fusion's table list as rows, with the total across all pages.
export const mapGetTableListResponseToTables = (
	response: GetTableListApiResponse,
): { tables: Table[]; total: number } => ({
	tables: (response.result?.list ?? []).map(mapFusionTableListItemToTable),
	total: response.result?.total ?? 0,
})

const runTypeToLabel: Record<RunType, TableRun["type"]> = {
	[RUN_TYPE.MINOR]: RUN_TYPE_LABEL.LITE,
	[RUN_TYPE.MAJOR]: RUN_TYPE_LABEL.MEDIUM,
	[RUN_TYPE.FULL]: RUN_TYPE_LABEL.FULL,
	[RUN_TYPE.EXPIRY]: RUN_TYPE_LABEL.EXPIRY,
}

export const getRunTypeLabel = (runType: RunType): TableRun["type"] =>
	runTypeToLabel[runType]

// Snapshot ids are 19 digits; the first eight identify one well enough in a card.
export const shortenSnapshotId = (snapshotId: string): string =>
	snapshotId.length > 8 ? `${snapshotId.slice(0, 8)}…` : snapshotId

// Table totals before and after a run, in the order the expanded row lists them.
const mapRunTotalsToImpact = (
	before: FusionRunTotals,
	after: FusionRunTotals,
): RunImpactItem[] => [
	{
		label: "Data files",
		before: formatCount(before.dataFiles),
		after: formatCount(after.dataFiles),
	},
	{
		label: "Small files",
		before: formatCount(before.smallFiles),
		after: formatCount(after.smallFiles),
	},
	{
		label: "Size",
		before: formatBytes(before.dataSize),
		after: formatBytes(after.dataSize),
	},
	{
		label: "Equality delete files",
		before: formatCount(before.equalityDeleteFiles),
		after: formatCount(after.equalityDeleteFiles),
	},
	{
		label: "Position delete files",
		before: formatCount(before.positionDeleteFiles),
		after: formatCount(after.positionDeleteFiles),
	},
	{
		label: "Records",
		before: formatCount(before.records),
		after: formatCount(after.records),
	},
	{
		label: "Snapshot",
		before: shortenSnapshotId(before.snapshotId),
		after: shortenSnapshotId(after.snapshotId),
	},
]

// Count from a run summary, where every value is a number string; undefined when it is absent.
const formatSummaryCount = (
	value: string | number | null | undefined,
): string | undefined => {
	const count = Number(value ?? Number.NaN)
	return Number.isFinite(count) ? count.toLocaleString("en-US") : undefined
}

// A cleanup run rewrites no file: what it did is the snapshots it expired and kept.
const mapExpirySummaryToImpact = (
	summary: FusionRun["summary"],
): RunImpactItem[] => {
	const before = formatSummaryCount(summary?.snapshotsBefore)
	const retained = formatSummaryCount(summary?.snapshotsRetained)
	const expired = formatSummaryCount(summary?.snapshotsExpired)
	return [
		...(retained === undefined
			? []
			: [{ label: "Snapshots", before, after: retained }]),
		...(expired === undefined
			? []
			: [{ label: "Snapshots expired", after: expired }]),
	]
}

// A cleanup run shows whatever snapshot counts it recorded; a compaction run only a commit's totals.
const mapRunToImpact = (run: FusionRun): RunImpactItem[] => {
	if (run.optimizingType === RUN_TYPE.EXPIRY) {
		return mapExpirySummaryToImpact(run.summary)
	}
	if (run.status !== RUN_STATUS.SUCCESS) return []
	return run.before && run.after
		? mapRunTotalsToImpact(run.before, run.after)
		: []
}

// Summary keys the details leave out: the type is the Run column, the skip reason and the
// snapshot counts have their own place, and record counts were never shown.
const HIDDEN_RUN_SUMMARY_KEYS = new Set([
	"optimizingType",
	"skipReason",
	"snapshotsBefore",
	"snapshotsRetained",
	"snapshotsExpired",
	"input-data-records(rewrite)",
	"input-equality-delete-records",
	"input-position-delete-records",
	"output-data-records",
	"output-delete-records",
])

// "input-data-size(rewrite)" -> "Input data size (rewrite)"
const toRunSummaryLabel = (key: string): string =>
	toSentenceCase(
		key
			.replace(/([a-z])([A-Z])/g, "$1 $2")
			.replace(/\(/g, " (")
			.split(/[-_\s]+/)
			.filter(Boolean)
			.join(" "),
	)

// Sizes in bytes, other numbers as counts, text as Fusion sent it; undefined when empty.
const formatRunSummaryValue = (
	key: string,
	value: string | number | null | undefined,
): string | undefined => {
	if (value === null || value === undefined || value === "") return undefined
	const number = Number(value)
	if (!Number.isFinite(number)) return replaceDisplayTypes(String(value))
	return key.includes("size") ? formatBytes(number) : formatCount(number)
}

// What the run read, wrote and reported, whatever its status: input → output files, tasks,
// then every summary count Fusion recorded.
const mapRunToDetails = (run: FusionRun): RunImpactItem[] => {
	const input = run.inputFiles
	const output = run.outputFiles
	// A run that rewrote nothing (skipped, cleanup) reports zeros for both.
	const files: RunImpactItem[] =
		input?.fileCnt || output?.fileCnt
			? [
					{
						label: "Input → output files",
						before: formatCount(input?.fileCnt ?? 0),
						after: formatCount(output?.fileCnt ?? 0),
					},
					{
						label: "Input → output size",
						before: formatBytes(input?.totalSize ?? 0),
						after: formatBytes(output?.totalSize ?? 0),
					},
					{
						label: "Average file size",
						before: formatBytes(input?.averageSize ?? 0),
						after: formatBytes(output?.averageSize ?? 0),
					},
				]
			: []
	const tasks: RunImpactItem[] = run.totalTasks
		? [
				{
					label: "Tasks succeeded",
					after: `${run.successTasks ?? 0}/${run.totalTasks}`,
				},
			]
		: []
	const summary = Object.entries(run.summary ?? {}).flatMap(([key, value]) => {
		const formatted = HIDDEN_RUN_SUMMARY_KEYS.has(key)
			? undefined
			: formatRunSummaryValue(key, value)
		return formatted === undefined
			? []
			: [{ label: toRunSummaryLabel(key), after: formatted }]
	})
	return [...files, ...tasks, ...summary]
}

export const mapGetTableRunsResponseToTableRuns = (
	response: GetTableRunsApiResponse,
): { runs: TableRun[]; total: number } => {
	const runs: FusionRun[] = response.result?.list ?? []
	return {
		runs: runs.map(run => {
			// Cleanup commits nothing: it has no health change and no snapshot of its own.
			const isCompaction = run.optimizingType !== RUN_TYPE.EXPIRY
			return {
				id: run.processId,
				runId: run.processId,
				status: run.status,
				runType: run.optimizingType,
				type: runTypeToLabel[run.optimizingType],
				startTime: run.startTime,
				duration: formatDuration(run.duration) || "-",
				// Fusion sends a whole stack trace; its first line says what failed.
				failReason:
					run.status === RUN_STATUS.FAILED
						? run.failReason?.split("\n")[0].trim() || undefined
						: undefined,
				skipReason: getRunSkipReason(run),
				scoreBefore: isCompaction ? (run.before?.score ?? null) : null,
				scoreAfter: isCompaction ? (run.after?.score ?? null) : null,
				snapshotId: isCompaction ? run.after?.snapshotId : undefined,
				impact: mapRunToImpact(run),
				details: mapRunToDetails(run),
			}
		}),
		total: response.result?.total ?? 0,
	}
}

const TYPE_DISPLAY_REGEX = new RegExp(
	`\\b(${Object.keys(runTypeToLabel).join("|")})\\b`,
	"g",
)

// Fusion's reasons name its own process types; show the labels the UI uses instead.
const replaceDisplayTypes = (text: string): string =>
	text.replace(
		TYPE_DISPLAY_REGEX,
		match => runTypeToLabel[match as RunType] ?? match,
	)

const getRunSkipReason = (run: FusionRun): string | undefined => {
	const skipReason = run.summary?.skipReason
	if (typeof skipReason !== "string" || !skipReason.trim()) return undefined
	return replaceDisplayTypes(skipReason.trim())
}

// Expands a TableConfigApiModel into the configure modal's form, one branch per tab.
export const mapTableConfigApiModelToFormModel = (
	config: TableConfigApiModel,
): TableConfigFormModel => ({
	optimize: {
		// The switch mirrors the stored flag; Fusion's default (unset) is off.
		optimizationEnabled: config.enabledForOptimization,
		minorCron: mapTriggerIntervalToCronConfigOption(
			config.minorTriggerInterval?.trim() ?? LITE_DEFAULT_TRIGGER_INTERVAL,
		),
		majorCron: mapTriggerIntervalToCronConfigOption(
			config.majorTriggerInterval?.trim() ?? MEDIUM_DEFAULT_TRIGGER_INTERVAL,
		),
		fullCron: mapTriggerIntervalToCronConfigOption(
			config.fullTriggerInterval?.trim() ?? FULL_DEFAULT_TRIGGER_INTERVAL,
		),
		targetFileSize: config.targetFileSize ?? DEFAULT_TARGET_FILE_SIZE,
	},
	cleanup: mapTableConfigApiModelToCleanupConfig(config),
})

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
	// visible even when it rounds to 0 MB, so Save blocks it instead of silently rewriting it.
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
