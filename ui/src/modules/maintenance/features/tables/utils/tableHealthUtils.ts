import { toSentenceCase } from "@/common/utils"
import {
	HEALTH_CHECK,
	HEALTH_CHECK_STATUS,
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type {
	HealthCheckId,
	HealthCheckStatus,
	HealthStatus,
} from "@/modules/maintenance/common/types"
import {
	formatBytes,
	formatCount,
	formatRatio,
	getHealthStatusForScore,
} from "@/modules/maintenance/common/utils"

import {
	HEALTH_BREAKDOWN_ROWS,
	HEALTH_CHECK_LABEL,
	RUN_TYPE,
	SNAPSHOT_PRODUCER_LABEL,
} from "../constants"
import type {
	ChangeNotePart,
	ChangeTone,
	FusionHealthCheck,
	FusionHealthLimits,
	FusionHistoryPoint,
	FusionTableHealth,
	GetHealthHistoryApiResponse,
	HealthCheckRow,
	HealthHistory,
	HistoryChangeCard,
	HealthLimits,
	TableDetailsApiResponse,
	TableHealth,
	TableMetricCard,
} from "../types"
import { getRunTypeLabel } from "./tableUtils"

const CHECK_STATUS_RANK: Record<HealthCheckStatus, number> = {
	[HEALTH_CHECK_STATUS.OK]: 0,
	[HEALTH_CHECK_STATUS.WARNING]: 1,
	[HEALTH_CHECK_STATUS.CRITICAL]: 2,
}

// What a check's status is called next to a value ("Healthy", not "OK").
const CHECK_STATUS_LABEL: Record<HealthCheckStatus, string> = {
	[HEALTH_CHECK_STATUS.OK]: "Healthy",
	[HEALTH_CHECK_STATUS.WARNING]: "Warning",
	[HEALTH_CHECK_STATUS.CRITICAL]: "Critical",
}

const NO_LIMITS: FusionHealthLimits = {
	warningLimit: null,
	criticalLimit: null,
}

// Where a ratio stands against its limits; a check without a warning limit goes straight to critical.
const getCheckStatusForValue = (
	value: number,
	{ warningLimit, criticalLimit }: FusionHealthLimits,
): HealthCheckStatus => {
	if (criticalLimit !== null && value >= criticalLimit) {
		return HEALTH_CHECK_STATUS.CRITICAL
	}
	if (warningLimit !== null && value >= warningLimit) {
		return HEALTH_CHECK_STATUS.WARNING
	}
	return HEALTH_CHECK_STATUS.OK
}

// "over warning 20%" / "under critical 50%": the value against the nearest limit it is compared with.
const getLimitNote = (check: FusionHealthCheck): string | undefined => {
	const { value, warningLimit, criticalLimit } = check
	if (criticalLimit !== null && value >= criticalLimit) {
		return `over critical ${formatRatio(criticalLimit)}`
	}
	if (warningLimit !== null) {
		return `${value >= warningLimit ? "over" : "under"} warning ${formatRatio(warningLimit)}`
	}
	if (criticalLimit !== null)
		return `under critical ${formatRatio(criticalLimit)}`
	return undefined
}

// What a row's added latency means for a query that takes 10 seconds on a compacted table.
const getLatencyHelp = (addedLatency: number): string => {
	const longer =
		addedLatency <= 0
			? "no longer"
			: addedLatency < 0.005
				? "less than 1% longer"
				: `approximately ${Math.round(addedLatency * 100)}% longer`
	const seconds = Number((10 * (1 + addedLatency)).toFixed(1))
	return `Queries on this table take ${longer} than they would in their ideal state. For example, a query that should take 10 seconds would take approximately ${seconds} seconds.`
}

const mapChecksToBreakdownRows = (
	checks: FusionHealthCheck[],
): HealthCheckRow[] =>
	HEALTH_BREAKDOWN_ROWS.flatMap(row => {
		const parts = checks.filter(check => row.checks.includes(check.check))
		if (parts.length === 0) return []
		// A merged row adds both checks' latency.
		const addedLatency = parts.reduce(
			(sum, check) => sum + check.addedLatency,
			0,
		)
		return [
			{
				key: row.key,
				title: row.title,
				configSection: row.configSection,
				// A merged row is as bad as its worse check.
				status: parts.reduce<HealthCheckStatus>(
					(worst, check) =>
						CHECK_STATUS_RANK[check.status] > CHECK_STATUS_RANK[worst]
							? check.status
							: worst,
					HEALTH_CHECK_STATUS.OK,
				),
				addedLatency,
				latencyHelp: getLatencyHelp(addedLatency),
				reasons: parts.map(check => check.reason).filter(Boolean),
			},
		]
	})

const mapHealthToMetricCards = (
	health: FusionTableHealth,
): TableMetricCard[] => {
	const totals = health.table
	if (!totals) return []

	const checkById = new Map(health.checks.map(check => [check.check, check]))
	const ratioCard = (id: HealthCheckId): TableMetricCard[] => {
		const check = checkById.get(id)
		if (!check) return []
		return [
			{
				key: id,
				value: formatRatio(check.value),
				label: HEALTH_CHECK_LABEL[id],
				note: getLimitNote(check),
				noteStatus: check.status,
			},
		]
	}
	const deleteFilesCard = (
		id: HealthCheckId,
		files: number,
		label: string,
	): TableMetricCard => {
		const check = checkById.get(id)
		// A delete check can also trip on its file count while the row share is still in range.
		const trippedByFileCount =
			!!check &&
			check.status !== HEALTH_CHECK_STATUS.OK &&
			getCheckStatusForValue(check.value, check) === HEALTH_CHECK_STATUS.OK
		const limitNote = trippedByFileCount
			? `too many delete files (${CHECK_STATUS_LABEL[check.status].toLowerCase()})`
			: check && getLimitNote(check)
		return {
			key: id,
			value: formatCount(files),
			label,
			note: check
				? [`${formatRatio(check.value)} of rows`, limitNote]
						.filter(Boolean)
						.join(" · ")
				: undefined,
			noteStatus: check?.status,
		}
	}

	return [
		{
			key: "tableSize",
			value: formatBytes(totals.dataSize),
			label: "Table size",
		},
		{
			key: "fileCount",
			value: formatCount(totals.dataFiles),
			label: "Total file count",
			note: `${formatCount(totals.smallFiles)} small files`,
		},
		...ratioCard(HEALTH_CHECK.FRAGMENTS),
		...ratioCard(HEALTH_CHECK.UNDERSIZED_FILES),
		deleteFilesCard(
			HEALTH_CHECK.EQUALITY_DELETES,
			totals.equalityDeleteFiles,
			"Equality delete files",
		),
		deleteFilesCard(
			HEALTH_CHECK.POSITION_DELETES,
			totals.positionDeleteFiles,
			"Position delete files",
		),
	]
}

// Health section of /details as the Insights tab draws it. A table without one reads as not checked yet.
export const mapTableDetailsResponseToTableHealth = (
	data: TableDetailsApiResponse,
): TableHealth => {
	const health = data.result?.health
	if (!health) {
		return {
			score: null,
			status: HEALTH_STATUS.NOT_DETERMINED,
			snapshotId: null,
			checkedAt: null,
			checks: [],
			metrics: [],
		}
	}
	return {
		score: health.score,
		status: health.status,
		snapshotId: health.snapshotId,
		checkedAt: health.checkedAt,
		checks: mapChecksToBreakdownRows(health.checks ?? []),
		metrics: mapHealthToMetricCards(health),
	}
}

export const mapGetHealthHistoryResponseToHealthHistory = (
	response: GetHealthHistoryApiResponse,
): HealthHistory => {
	const points = response.result?.points ?? []
	const rules = response.result?.rules ?? {}
	const limits = Object.fromEntries(
		Object.values(HEALTH_CHECK).map(check => [
			check,
			rules[check] ?? NO_LIMITS,
		]),
	) as HealthLimits

	return {
		points,
		runIndexes: points.flatMap((point, index) => (point.run ? [index] : [])),
		failedRuns: response.result?.failedRuns ?? 0,
		limits,
	}
}

// Who committed a snapshot: OLake's ingestion, or Fusion with the run that did it.
export const getCommittedByLabel = (
	producer: string,
	runType?: keyof typeof RUN_TYPE,
): string => {
	const label = SNAPSHOT_PRODUCER_LABEL[producer] ?? toSentenceCase(producer)
	return runType ? `${label} ${getRunTypeLabel(runType)}` : label
}

// Heading of a pinned point: the compaction that committed it, or the kind of commit.
export const getHistoryPointTitle = (point: FusionHistoryPoint): string =>
	point.run
		? `${getRunTypeLabel(point.run.type)} compaction`
		: `${toSentenceCase(point.operation)} commit`

// Tier of a history point: the one Fusion sends with it. Fusion also makes a delete check
// Critical on its delete-file count, which a point does not carry, so only Fusion knows the tier.
// The rest is the fallback for a Fusion that does not send it: the score's tier, except that a
// check ratio over its critical limit holds a score of 80+ at Warning. It misses the file counts.
const getHistoryPointStatus = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): HealthStatus => {
	if (point.status) return point.status
	const status = getHealthStatusForScore(point.score)
	if (status !== HEALTH_STATUS.HEALTHY) return status
	const hasCriticalCheck = Object.entries(point.checks).some(
		([check, value]) =>
			check in limits &&
			getCheckStatusForValue(value, limits[check as HealthCheckId]) ===
				HEALTH_CHECK_STATUS.CRITICAL,
	)
	return hasCriticalCheck ? HEALTH_STATUS.WARNING : status
}

// Tier name of a history point, e.g. "Warning".
export const getHistoryPointStatusLabel = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): string => HEALTH_STATUS_CONFIG[getHistoryPointStatus(point, limits)].label

const CHECK_STATUS_TONE: Record<HealthCheckStatus, ChangeTone> = {
	[HEALTH_CHECK_STATUS.OK]: "healthy",
	[HEALTH_CHECK_STATUS.WARNING]: "warning",
	[HEALTH_CHECK_STATUS.CRITICAL]: "critical",
}

const HEALTH_STATUS_TONE: Partial<Record<HealthStatus, ChangeTone>> = {
	[HEALTH_STATUS.HEALTHY]: "healthy",
	[HEALTH_STATUS.WARNING]: "warning",
	[HEALTH_STATUS.CRITICAL]: "critical",
}

interface TierState {
	label: string
	tone: ChangeTone
}

// "Critical → Warning", each tier in its colour, or "Warning · −4.6 pp" in the tier's colour.
const buildTierNote = (
	before: TierState,
	after: TierState,
	change: string,
): ChangeNotePart[] =>
	before.label === after.label
		? [{ text: `${after.label} · ${change}`, tone: after.tone }]
		: [
				{ text: before.label, tone: before.tone },
				{ text: " → ", tone: "muted" },
				{ text: after.label, tone: after.tone },
			]

const checkTier = (value: number, limits: FusionHealthLimits): TierState => {
	const status = getCheckStatusForValue(value, limits)
	return { label: CHECK_STATUS_LABEL[status], tone: CHECK_STATUS_TONE[status] }
}

const pointTier = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): TierState => {
	const status = getHistoryPointStatus(point, limits)
	return {
		label: HEALTH_STATUS_CONFIG[status].label,
		tone: HEALTH_STATUS_TONE[status] ?? "muted",
	}
}

// Signed difference in percentage points: "−4.6 pp".
const formatPointsDelta = (before: number, after: number): string => {
	const delta = (after - before) * 100
	const abs = Math.abs(delta)
	// The decimals follow the rounded value, so 9.96 reads "10 pp", not "10.0 pp".
	return `${delta < 0 ? "−" : "+"}${abs.toFixed(Number(abs.toFixed(1)) < 10 ? 1 : 0)} pp`
}

// A plain change in blue ("−90", "−1.2 GB"), or a grey "No change".
const buildDeltaNote = (
	before: number,
	after: number,
	format: (value: number) => string,
): ChangeNotePart[] => {
	const delta = after - before
	return delta === 0
		? [{ text: "No change", tone: "muted" }]
		: [
				{
					text: `${delta < 0 ? "−" : "+"}${format(Math.abs(delta))}`,
					tone: "change",
				},
			]
}

const buildRatioChangeCard = (
	label: string,
	before: number,
	after: number,
	limits: FusionHealthLimits,
): HistoryChangeCard => {
	const beforeText = formatRatio(before)
	const afterText = formatRatio(after)
	const beforeTier = checkTier(before, limits)
	const afterTier = checkTier(after, limits)
	// A move too small to show in one decimal is not worth an arrow.
	const unchanged =
		beforeText === afterText || Math.abs(after - before) * 100 < 0.05
	return {
		label,
		before:
			unchanged && beforeTier.label === afterTier.label
				? undefined
				: beforeText,
		after: afterText,
		note: buildTierNote(
			beforeTier,
			afterTier,
			unchanged ? "no change" : formatPointsDelta(before, after),
		),
	}
}

const buildCountChangeCard = (
	label: string,
	before: number,
	after: number,
	format: (value: number) => string,
): HistoryChangeCard => ({
	label,
	before: before === after ? undefined : format(before),
	after: format(after),
	note: buildDeltaNote(before, after, format),
})

// What a snapshot changed: the point before it against the point itself. Health and the check
// ratios come from the two points; the file totals only exist for a compaction (its run).
export const buildHistoryChangeCards = (
	before: FusionHistoryPoint,
	after: FusionHistoryPoint,
	limits: HealthLimits,
): HistoryChangeCard[] => {
	const scoreDelta = after.score - before.score
	const cards: HistoryChangeCard[] = [
		{
			label: "Health score",
			before: scoreDelta === 0 ? undefined : String(before.score),
			after: String(after.score),
			note: buildTierNote(
				pointTier(before, limits),
				pointTier(after, limits),
				scoreDelta === 0
					? "no change"
					: `${scoreDelta > 0 ? "+" : "−"}${Math.abs(scoreDelta)}`,
			),
		},
		buildRatioChangeCard(
			HEALTH_CHECK_LABEL[HEALTH_CHECK.FRAGMENTS],
			before.checks.FRAGMENTS,
			after.checks.FRAGMENTS,
			limits.FRAGMENTS,
		),
		buildRatioChangeCard(
			HEALTH_CHECK_LABEL[HEALTH_CHECK.UNDERSIZED_FILES],
			before.checks.UNDERSIZED_FILES,
			after.checks.UNDERSIZED_FILES,
			limits.UNDERSIZED_FILES,
		),
		buildRatioChangeCard(
			"Equality deletes (rows)",
			before.checks.EQUALITY_DELETES,
			after.checks.EQUALITY_DELETES,
			limits.EQUALITY_DELETES,
		),
		buildRatioChangeCard(
			"Position deletes (rows)",
			before.checks.POSITION_DELETES,
			after.checks.POSITION_DELETES,
			limits.POSITION_DELETES,
		),
	]
	const run = after.run
	if (!run) return cards

	return [
		...cards,
		buildCountChangeCard(
			"Data files",
			run.before.dataFiles,
			run.after.dataFiles,
			formatCount,
		),
		buildCountChangeCard(
			"Small files",
			run.before.smallFiles,
			run.after.smallFiles,
			formatCount,
		),
		buildCountChangeCard(
			"Table size",
			run.before.dataSize,
			run.after.dataSize,
			formatBytes,
		),
	]
}

// Tooltip rows of one history point, in the order the chart lists them.
export const getHistoryPointRows = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): Array<{ label: string; value: string }> => [
	{ label: "Health score", value: String(point.score) },
	{ label: "State", value: getHistoryPointStatusLabel(point, limits) },
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.FRAGMENTS],
		value: formatRatio(point.checks.FRAGMENTS),
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.UNDERSIZED_FILES],
		value: formatRatio(point.checks.UNDERSIZED_FILES),
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.EQUALITY_DELETES],
		value: `${formatRatio(point.checks.EQUALITY_DELETES)} of rows`,
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.POSITION_DELETES],
		value: `${formatRatio(point.checks.POSITION_DELETES)} of rows`,
	},
	{ label: "Operation", value: point.operation },
	{
		label: "Committed by",
		value: getCommittedByLabel(point.producer, point.run?.type),
	},
]
