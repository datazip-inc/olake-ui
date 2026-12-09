import {
	HEALTH_CHECK,
	HEALTH_STATUS,
} from "@/modules/maintenance/common/constants"
import type { HealthCheckId } from "@/modules/maintenance/common/types"
import { formatBytes } from "@/modules/maintenance/common/utils"

import {
	HEALTH_BREAKDOWN_ROWS,
	HEALTH_CHECK_LABEL,
	HEALTH_CHECK_STATUS,
} from "../constants"
import type {
	FusionHealthCheck,
	FusionTableHealth,
	HealthCheckRow,
	HealthCheckStatus,
	TableDetailsApiResponse,
	TableHealth,
	TableMetricCard,
} from "../types"
import { formatCount, formatRatio } from "./formatUtils"

const CHECK_STATUS_RANK: Record<HealthCheckStatus, number> = {
	[HEALTH_CHECK_STATUS.OK]: 0,
	[HEALTH_CHECK_STATUS.WARNING]: 1,
	[HEALTH_CHECK_STATUS.CRITICAL]: 2,
}

// "over warning 20%" / "under critical 50%": the limit Fusion's status puts the value over, or
// the first limit above an OK value. The words follow the status, as the note's colour does,
// so the two cannot disagree. No note when the check has no such limit.
const getLimitNote = (check: FusionHealthCheck): string | undefined => {
	const { status, warningLimit, criticalLimit } = check
	const note = (side: string, tier: string, limit: number | null) =>
		limit === null ? undefined : `${side} ${tier} ${formatRatio(limit)}`
	if (status === HEALTH_CHECK_STATUS.CRITICAL) {
		return note("over", "critical", criticalLimit)
	}
	if (status === HEALTH_CHECK_STATUS.WARNING) {
		return note("over", "warning", warningLimit)
	}
	return warningLimit !== null
		? note("under", "warning", warningLimit)
		: note("under", "critical", criticalLimit)
}

// What a row's added latency means for a query that takes 10 seconds on a compacted table.
const getLatencyHelp = (addedLatency: number): string => {
	// A latency that is not a number, or is below zero, reads as none.
	const added = Number.isFinite(addedLatency) ? Math.max(addedLatency, 0) : 0
	const longer =
		added === 0
			? "no longer"
			: added < 0.005
				? "less than 1% longer"
				: `approximately ${Math.round(added * 100)}% longer`
	const seconds = Number((10 * (1 + added)).toFixed(1))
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
		return {
			key: id,
			value: formatCount(files),
			label,
			note: check
				? [`${formatRatio(check.value)} of rows`, getLimitNote(check)]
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
			note: `${formatCount(totals.smallFiles)} small ${totals.smallFiles === 1 ? "file" : "files"}`,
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
		checks: mapChecksToBreakdownRows(health.checks),
		metrics: mapHealthToMetricCards(health),
	}
}

// Whether Fusion is still checking a table after it answered a refresh. A check that outlives
// Fusion's wait leaves the stored health in the answer: its earlier check time, or none at all
// for a table that was never checked. Such a table is being checked only when it has a snapshot
// to check; one without any commit never gets a health.
export const isHealthCheckPending = (
	response: TableDetailsApiResponse,
	checkedBefore: number | null | undefined,
): boolean => {
	const health = response.result?.health
	if (!health) return false
	if (health.checkedAt !== null) return health.checkedAt === checkedBefore
	return !!response.result.baseMetrics?.lastCommitTime
}
