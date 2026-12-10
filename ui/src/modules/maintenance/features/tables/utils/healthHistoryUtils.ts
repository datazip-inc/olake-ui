import { toSentenceCase } from "@/common/utils"
import {
	HEALTH_CHECK,
	HEALTH_SCORE_CRITICAL_BELOW,
	HEALTH_SCORE_WARNING_BELOW,
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type {
	HealthCheckId,
	HealthStatus,
} from "@/modules/maintenance/common/types"
import { formatBytes } from "@/modules/maintenance/common/utils"

import {
	CHECK_STATUS_HEALTH,
	HEALTH_CHECK_LABEL,
	HEALTH_CHECK_STATUS,
	RUN_TYPE,
	SCORE_RULE,
	SNAPSHOT_PRODUCER_LABEL,
} from "../constants"
import type {
	ChangeNotePart,
	ChangeTone,
	FusionHealthLimits,
	FusionHistoryPoint,
	GetHealthHistoryApiResponse,
	HealthCheckStatus,
	HealthHistory,
	HealthLimits,
	HistoryChangeCard,
} from "../types"
import { formatCount, formatRatio } from "./formatUtils"
import { getRunTypeLabel } from "./runUtils"

const NO_LIMITS: FusionHealthLimits = {
	warningLimit: null,
	criticalLimit: null,
}

// A point's value for one check. A check missing from the point reads 0, so one absent value
// never turns the chart's scale or a card into NaN.
export const getPointCheckValue = (
	point: FusionHistoryPoint,
	check: HealthCheckId,
): number => point.checks[check] ?? 0

// Where a check's value stands against its limits; a check without a warning limit goes straight to critical.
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

export const mapGetHealthHistoryResponseToHealthHistory = (
	response: GetHealthHistoryApiResponse,
): HealthHistory => {
	const points = response.result?.points ?? []
	const rules = response.result?.rules ?? {}
	const limits = {
		...Object.fromEntries(
			Object.values(HEALTH_CHECK).map(check => [
				check,
				rules[check] ?? NO_LIMITS,
			]),
		),
		// A Fusion that does not send the score's limits yet gets the tiers the UI knows.
		[SCORE_RULE]: rules[SCORE_RULE] ?? {
			warningLimit: HEALTH_SCORE_WARNING_BELOW,
			criticalLimit: HEALTH_SCORE_CRITICAL_BELOW,
		},
	} as HealthLimits

	return {
		points,
		runIndexes: points.flatMap((point, index) => (point.run ? [index] : [])),
		failedRuns: response.result?.failedRuns ?? 0,
		limits,
	}
}

// Index of the pinned snapshot; without one in these points, the latest compaction, or the
// latest snapshot. null while there are no points.
export const getPinnedPointIndex = (
	history: HealthHistory | undefined,
	pinnedSnapshotId: string | null,
): number | null => {
	if (!history || history.points.length === 0) return null
	const { points, runIndexes } = history
	const found =
		pinnedSnapshotId === null
			? -1
			: points.findIndex(point => point.snapshotId === pinnedSnapshotId)
	if (found >= 0) return found
	return runIndexes.length > 0
		? runIndexes[runIndexes.length - 1]
		: points.length - 1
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

// Tier of a score against the score's limits: lower is worse.
const getHealthStatusForScore = (
	score: number,
	{ warningLimit, criticalLimit }: FusionHealthLimits,
): HealthStatus => {
	if (criticalLimit !== null && score < criticalLimit) {
		return HEALTH_STATUS.CRITICAL
	}
	if (warningLimit !== null && score < warningLimit) {
		return HEALTH_STATUS.WARNING
	}
	return HEALTH_STATUS.HEALTHY
}

// Tier of a history point: its score's tier, except that a Critical check holds a Healthy score
// at Warning. Fusion sets every check's status from its value and limits alone, and a point
// carries those values, so this gives the tier Fusion gave the snapshot.
const getHistoryPointStatus = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): HealthStatus => {
	const status = getHealthStatusForScore(point.score, limits[SCORE_RULE])
	if (status !== HEALTH_STATUS.HEALTHY) return status
	const hasCriticalCheck = Object.values(HEALTH_CHECK).some(
		check =>
			getCheckStatusForValue(
				getPointCheckValue(point, check),
				limits[check],
			) === HEALTH_CHECK_STATUS.CRITICAL,
	)
	return hasCriticalCheck ? HEALTH_STATUS.WARNING : status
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

const tierState = (status: HealthStatus): TierState => ({
	label: HEALTH_STATUS_CONFIG[status].label,
	tone: HEALTH_STATUS_TONE[status] ?? "muted",
})

// A check's tier reads as the table tier of its status ("Healthy", not "OK").
const checkTier = (value: number, limits: FusionHealthLimits): TierState =>
	tierState(CHECK_STATUS_HEALTH[getCheckStatusForValue(value, limits)])

const pointTier = (
	point: FusionHistoryPoint,
	limits: HealthLimits,
): TierState => tierState(getHistoryPointStatus(point, limits))

// Signed difference in a value's own format: "−90", "+1.2 GB".
const formatSignedDelta = (
	delta: number,
	format: (value: number) => string,
): string => `${delta < 0 ? "−" : "+"}${format(Math.abs(delta))}`

// Signed difference in percentage points: "−4.6 pp". The decimals follow the rounded value, so
// 9.96 reads "10 pp", not "10.0 pp".
const formatPointsDelta = (before: number, after: number): string =>
	formatSignedDelta(
		(after - before) * 100,
		points => `${points.toFixed(Number(points.toFixed(1)) < 10 ? 1 : 0)} pp`,
	)

// A plain change in blue ("−90", "−1.2 GB"), or a grey "No change".
const buildDeltaNote = (
	before: number,
	after: number,
	format: (value: number) => string,
): ChangeNotePart[] => {
	const delta = after - before
	return delta === 0
		? [{ text: "No change", tone: "muted" }]
		: [{ text: formatSignedDelta(delta, format), tone: "change" }]
}

// One check's card: its value before and after, and its tier against the limits with the
// signed change. `change` is null when the value did not move enough to show.
const buildCheckChangeCard = (
	label: string,
	before: number,
	after: number,
	limits: FusionHealthLimits,
	format: (value: number) => string,
	change: string | null,
): HistoryChangeCard => {
	const beforeText = format(before)
	const afterText = format(after)
	const beforeTier = checkTier(before, limits)
	const afterTier = checkTier(after, limits)
	return {
		label,
		// Two equal texts with an arrow say nothing; the note still carries a real move
		// ("46%" with "Warning · +0.9 pp"). A tier change always shows the value it came from.
		before:
			(change === null || beforeText === afterText) &&
			beforeTier.label === afterTier.label
				? undefined
				: beforeText,
		after: afterText,
		note: buildTierNote(beforeTier, afterTier, change ?? "no change"),
	}
}

const buildRatioChangeCard = (
	check: HealthCheckId,
	label: string,
	before: FusionHistoryPoint,
	after: FusionHistoryPoint,
	limits: HealthLimits,
): HistoryChangeCard => {
	const beforeValue = getPointCheckValue(before, check)
	const afterValue = getPointCheckValue(after, check)
	return buildCheckChangeCard(
		label,
		beforeValue,
		afterValue,
		limits[check],
		formatRatio,
		// Unchanged is a test of the numbers, not of the texts: from 10% up a ratio prints no
		// decimals, so 45.5% and 46.4% both read "46%". A move under 0.05 points shows in no decimal.
		Math.abs(afterValue - beforeValue) * 100 < 0.05
			? null
			: formatPointsDelta(beforeValue, afterValue),
	)
}

// Snapshot buildup is a count of old snapshots, not a ratio, so its change is a signed count.
const buildSnapshotBuildupChangeCard = (
	before: FusionHistoryPoint,
	after: FusionHistoryPoint,
	limits: HealthLimits,
): HistoryChangeCard => {
	const check = HEALTH_CHECK.SNAPSHOT_BUILDUP
	const beforeValue = getPointCheckValue(before, check)
	const afterValue = getPointCheckValue(after, check)
	return buildCheckChangeCard(
		HEALTH_CHECK_LABEL[check],
		beforeValue,
		afterValue,
		limits[check],
		formatCount,
		afterValue === beforeValue
			? null
			: formatSignedDelta(afterValue - beforeValue, formatCount),
	)
}

const buildCountChangeCard = (
	label: string,
	before: number,
	after: number,
	format: (value: number) => string,
): HistoryChangeCard => {
	const beforeText = format(before)
	const afterText = format(after)
	return {
		label,
		// Two equal texts with an arrow say nothing; the note still carries the change.
		before: beforeText === afterText ? undefined : beforeText,
		after: afterText,
		note: buildDeltaNote(before, after, format),
	}
}

// What a snapshot changed: the point before it against the point itself. Health and the check
// values come from the two points; the file totals only exist for a compaction (its run).
export const buildHistoryChangeCards = (
	before: FusionHistoryPoint,
	after: FusionHistoryPoint,
	limits: HealthLimits,
): HistoryChangeCard[] => {
	const scoreDelta = after.score - before.score
	const ratioCard = (check: HealthCheckId, label = HEALTH_CHECK_LABEL[check]) =>
		buildRatioChangeCard(check, label, before, after, limits)
	const cards: HistoryChangeCard[] = [
		{
			label: "Health score",
			before: scoreDelta === 0 ? undefined : String(before.score),
			after: String(after.score),
			note: buildTierNote(
				pointTier(before, limits),
				pointTier(after, limits),
				scoreDelta === 0 ? "no change" : formatSignedDelta(scoreDelta, String),
			),
		},
		ratioCard(HEALTH_CHECK.FRAGMENTS),
		ratioCard(HEALTH_CHECK.UNDERSIZED_FILES),
		ratioCard(
			HEALTH_CHECK.EQUALITY_DELETES,
			`${HEALTH_CHECK_LABEL[HEALTH_CHECK.EQUALITY_DELETES]} (rows)`,
		),
		ratioCard(
			HEALTH_CHECK.POSITION_DELETES,
			`${HEALTH_CHECK_LABEL[HEALTH_CHECK.POSITION_DELETES]} (rows)`,
		),
		// Counted in the State, so shown with the checks that explain it.
		buildSnapshotBuildupChangeCard(before, after, limits),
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
): Array<{ label: string; value: string }> => [
	{ label: "Health score", value: String(point.score) },
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.FRAGMENTS],
		value: formatRatio(getPointCheckValue(point, HEALTH_CHECK.FRAGMENTS)),
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.UNDERSIZED_FILES],
		value: formatRatio(
			getPointCheckValue(point, HEALTH_CHECK.UNDERSIZED_FILES),
		),
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.EQUALITY_DELETES],
		value: `${formatRatio(getPointCheckValue(point, HEALTH_CHECK.EQUALITY_DELETES))} of rows`,
	},
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.POSITION_DELETES],
		value: `${formatRatio(getPointCheckValue(point, HEALTH_CHECK.POSITION_DELETES))} of rows`,
	},
	// A count of old snapshots, not a ratio.
	{
		label: HEALTH_CHECK_LABEL[HEALTH_CHECK.SNAPSHOT_BUILDUP],
		value: formatCount(
			getPointCheckValue(point, HEALTH_CHECK.SNAPSHOT_BUILDUP),
		),
	},
	{ label: "Operation", value: point.operation },
	{
		label: "Committed by",
		value: getCommittedByLabel(point.producer, point.run?.type),
	},
]
