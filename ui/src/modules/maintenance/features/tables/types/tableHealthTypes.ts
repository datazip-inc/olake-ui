import type {
	HealthCheckId,
	HealthStatus,
} from "@/modules/maintenance/common/types"

import {
	HEALTH_CHECK_STATUS,
	HEALTH_METRIC,
	HISTORY_RANGE_DAYS,
} from "../constants"
import type { MaintenanceTabKey, RunType } from "./tableTypes"

type ValueOf<T> = T[keyof T]

export type HealthCheckStatus = ValueOf<typeof HEALTH_CHECK_STATUS>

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
	producer: string
	score: number
	// A ratio (0–1) per check; a snapshot count for SNAPSHOT_BUILDUP. A check can be missing from
	// a point: read one with getPointCheckValue.
	checks: Partial<Record<HealthCheckId, number>>
	addedFiles: number
	deletedFiles: number
	records: number
	// Set when a compaction run committed this snapshot.
	run: {
		processId: string
		type: RunType
		before: FusionHistoryRunTotals
		after: FusionHistoryRunTotals
	} | null
}

export interface GetHealthHistoryApiResponse {
	result?: {
		rules?: Partial<Record<HealthCheckId, FusionHealthLimits>>
		failedRuns?: number
		points?: FusionHistoryPoint[]
	}
}

// Frontend Domain Types
export type HistoryRangeDays = (typeof HISTORY_RANGE_DAYS)[number]

// What the health chart plots.
export type HealthMetric = ValueOf<typeof HEALTH_METRIC>

// One row of the score breakdown. "Small files" merges the fragment and undersized checks.
export interface HealthCheckRow {
	key: string
	title: string
	// Half of the Configuration tab that fixes this row.
	configSection: MaintenanceTabKey
	status: HealthCheckStatus
	addedLatency: number
	reasons: string[]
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
	snapshotId: string | null
	checkedAt: number | null
	checks: HealthCheckRow[]
	metrics: TableMetricCard[]
}

export type HealthLimits = Record<HealthCheckId, FusionHealthLimits>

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
