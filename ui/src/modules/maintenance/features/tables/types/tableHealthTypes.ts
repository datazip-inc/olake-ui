import type {
	HealthCheckId,
	HealthCheckStatus,
	HealthStatus,
	ValueOf,
} from "@/modules/maintenance/common/types"

import { HEALTH_METRIC, HISTORY_RANGE_DAYS, SCORE_RULE } from "../constants"
import type { MaintenanceTabKey, RunType, TableConfigField } from "./tableTypes"

// Backend API Types
export interface FusionHealthCheck {
	check: HealthCheckId
	status: HealthCheckStatus
	// How much longer queries take because of this check, as a multiple of a clean table's time.
	// score = 100 ÷ (1 + the sum over all checks).
	addedLatency: number
	// ratio (0–1); a snapshot count for SNAPSHOT_BUILDUP
	value: number
	warningLimit: number | null
	criticalLimit: number | null
	reason: string
}

export interface FusionHealthTableTotals {
	dataSize: number
	dataFiles: number
	smallFiles: number
	equalityDeleteFiles: number
	positionDeleteFiles: number
}

// health section of /details, also returned by a refresh.
export interface FusionTableHealth {
	// null until the table has been checked
	score: number | null
	status: HealthStatus
	// Why the table has its status, in one sentence. Absent on a Fusion that predates it.
	reason?: string | null
	// The run that fixes the check adding the most query time among the checks at Warning or
	// Critical: MINOR, MAJOR or EXPIRY. null when every check is OK or the table is not checked.
	suggestedRun?: RunType | null
	snapshotId: string | null
	checkedAt: number | null
	// always an array: empty until the table has been checked
	checks: FusionHealthCheck[]
	table: FusionHealthTableTotals | null
}

export interface FusionHealthLimits {
	warningLimit: number | null
	criticalLimit: number | null
}

export interface FusionHistoryRunTotals {
	dataFiles: number
	smallFiles: number
	dataSize: number
}

export interface FusionHistoryPoint {
	ts: number
	snapshotId: string
	operation: string
	// Who wrote the snapshot: FUSION, OLAKE_GO or EXTERNAL.
	producer: string
	score: number
	// A ratio (0–1) per check; a snapshot count for SNAPSHOT_BUILDUP. A check can be missing from
	// a point: read one with getPointCheckValue.
	checks: Partial<Record<HealthCheckId, number>>
	// Set when a compaction run committed this snapshot.
	run: {
		processId: string
		type: RunType
		// null when Fusion has no health on record from that side of the run.
		before: FusionHistoryRunTotals | null
		after: FusionHistoryRunTotals | null
	} | null
}

export interface GetHealthHistoryApiResponse {
	result?: {
		// The score's tier limits under SCORE (lower is worse), then each check's limits.
		rules?: Partial<HealthLimits>
		failedRuns?: number
		points?: FusionHistoryPoint[]
	}
}

// Frontend Domain Types
export type HistoryRangeDays = (typeof HISTORY_RANGE_DAYS)[number]

// What the health chart plots.
export type HealthMetric = ValueOf<typeof HEALTH_METRIC>

// One row of the score breakdown: one health check.
export interface HealthCheckRow {
	key: HealthCheckId
	title: string
	status: HealthCheckStatus
	addedLatency: number
	// Fusion's sentence on where the check stands; empty when it sent none.
	reason: string
	// Tooltip of the latency: what it means for a 10-second query.
	latencyHelp: string
}

export interface TableMetricCard {
	key: string
	value: string
	label: string
	note?: string
	// Colours the note by the check's status.
	noteStatus?: HealthCheckStatus
}

export interface TableHealth {
	score: number | null
	status: HealthStatus
	// Fusion's sentence on why the table has its status; null when it sent none.
	reason: string | null
	// The run Fusion suggests for the table's problems; null when it suggests none.
	suggestedRun: RunType | null
	snapshotId: string | null
	checkedAt: number | null
	checks: HealthCheckRow[]
	metrics: TableMetricCard[]
}

// Limits of every check, and of the score itself under SCORE.
export type HealthLimits = Record<
	HealthCheckId | typeof SCORE_RULE,
	FusionHealthLimits
>

export interface HealthHistory {
	points: FusionHistoryPoint[]
	// Indexes of the points a compaction run committed, ascending.
	runIndexes: number[]
	failedRuns: number
	limits: HealthLimits
}

export interface RefreshTableHealthResult {
	// true when Fusion's check outlived its wait: the answer still carries the earlier health,
	// or none yet for a table that was never checked
	stillChecking: boolean
	// Check time of the health the answer carried; null when it carried none.
	checkedAt: number | null
}

// The score card's button for the run Fusion suggests, and the schedule it opens.
export interface SuggestedRunConfig {
	label: string
	section: MaintenanceTabKey
	// The schedule's table property, e.g. minor_cron.
	schedule: TableConfigField
}

// A stretch of the chart's value axis drawn in its tier's colour behind the lines.
export interface ChartBand {
	from: number
	to: number
	tier: Extract<ChangeTone, "healthy" | "warning" | "critical">
}

// Colour of one part of a change note: a tier, a plain change, or nothing to notice.
export type ChangeTone = "healthy" | "warning" | "critical" | "change" | "muted"

export interface ChangeNotePart {
	text: string
	tone: ChangeTone
}

// One card of "What this compaction changed".
export interface HistoryChangeCard {
	label: string
	// Omitted when the value did not change, or reads the same before and after.
	before?: string
	after: string
	// Coloured parts, e.g. "Critical" "→" "Warning", or "Warning · −4.6 pp".
	note: ChangeNotePart[]
}
