import type {
	HealthCheckId,
	HealthCheckStatus,
	HealthStatus,
	ValueOf,
} from "@/modules/maintenance/common/types"

import {
	MAINTENANCE_TAB,
	RUN_STATUS,
	RUN_TYPE,
	RUN_TYPE_FILTER,
	RUN_TYPE_LABEL,
	SORT_ORDER,
	TABLE_DETAIL_TAB,
	TABLE_SORT_KEY,
	TABLE_SOURCE,
} from "../constants"
import type { FusionSchemaField } from "./tableDetailTypes"
import type { FusionTableHealth } from "./tableHealthTypes"

// Backend API Types
export type RunStatus = ValueOf<typeof RUN_STATUS>

export type RunType = ValueOf<typeof RUN_TYPE>

export interface RunMetrics {
	[key: string]: string | number | null | undefined
}

// Latest run of one job, whatever its status.
export interface FusionLastRun {
	status: RunStatus
	// null while the run is in flight
	finishTime: number | null
	processId: string
}

// Latest run per job; null when that job never ran.
export interface FusionLastRuns {
	minor: FusionLastRun | null
	major: FusionLastRun | null
	full: FusionLastRun | null
	expiry: FusionLastRun | null
}

// A check at Warning or Critical, for the Overview's problem tags and their colour.
export interface TableProblem {
	check: HealthCheckId
	status: HealthCheckStatus
}

// One row of Fusion's table list (GET /tables), across every catalog.
export interface FusionTableListItem {
	catalog: string
	db: string
	table: string
	// null until the table's health has been checked
	healthScore: number | null
	healthStatus: HealthStatus
	dataSize: number
	olakeCreated: boolean
	optimizingEnabled: boolean
	// Snapshot expiry on: snapshot-expire.enabled, or a cleanup cron when that is not set.
	cleanupEnabled: boolean
	lastRuns: FusionLastRuns
	// Only present when the list is requested with include=problems; worst first.
	problems?: TableProblem[]
}

export interface GetTableListApiResponse {
	result?: {
		list?: FusionTableListItem[]
		total?: number
	}
}

export interface TableDetailsApiResponse {
	result: {
		baseMetrics?: {
			averageFileSize?: string
			fileCount?: number
			lastCommitTime?: number
			totalSize?: string
		}
		properties?: Record<string, string>
		schema?: FusionSchemaField[]
		// Absent on a Fusion that predates the health contract.
		health?: FusionTableHealth
	}
}

export interface FusionRun {
	processId: string
	status: RunStatus
	optimizingType: RunType
	startTime: number
	duration: number
	failReason?: string | null
	summary?: RunMetrics | null
	// Health and table totals around the run; null for runs that committed nothing.
	before?: FusionRunTotals | null
	after?: FusionRunTotals | null
	// Snapshot the run committed; null for runs that committed nothing (cleanup, cancelled).
	committedSnapshotId?: string | null
	// Files the run read and wrote; all zero for runs that rewrote nothing.
	inputFiles?: FusionRunFiles | null
	outputFiles?: FusionRunFiles | null
	successTasks?: number
	totalTasks?: number
}

export interface FusionRunFiles {
	fileCnt: number
	// Bytes
	totalSize: number
	averageSize: number
}

export interface FusionRunTotals {
	score: number | null
	snapshotId: string
	dataFiles: number
	smallFiles: number
	dataSize: number
	equalityDeleteFiles: number
	positionDeleteFiles: number
	records: number
}

// Page of Fusion optimizing processes (compaction and snapshot expiry together).
export interface GetTableRunsApiResponse {
	result?: {
		list?: FusionRun[]
		total?: number
	}
}

// Table properties written by the configuration forms; omitted fields are left untouched.
export interface UpdateTableConfigApiRequest {
	minor_cron?: string
	major_cron?: string
	full_cron?: string
	enabled_for_optimization?: string
	target_file_size?: number
	snapshot_expiry_enabled?: string
	snapshot_expiry_cron?: string
	// Fusion duration, e.g. "7d"
	snapshot_keep_duration?: string
	snapshot_keep_min_count?: number
}

// One field of a config write: one table property.
export type TableConfigField = keyof UpdateTableConfigApiRequest

export interface UpdateTablesConfigApiRequest {
	tables: string[]
	sql_input: UpdateTableConfigApiRequest
}

// Frontend Domain Types
export type RunHistoryFilter = "all" | "failed"

export type RunTypeFilter = ValueOf<typeof RUN_TYPE_FILTER>

export type RunTypeLabel = ValueOf<typeof RUN_TYPE_LABEL>

export type TableSource = ValueOf<typeof TABLE_SOURCE>

export type TableSortKey = ValueOf<typeof TABLE_SORT_KEY>

export type SortOrder = ValueOf<typeof SORT_ORDER>

export type TableDetailTabKey = ValueOf<typeof TABLE_DETAIL_TAB>

// Identifies one table across catalogs.
export interface TableRef {
	catalog: string
	database: string
	name: string
}

// Latest run of one job; null when it never ran.
export type LatestRun = {
	status: RunStatus
	runId: string
	// When the run ended, epoch milliseconds; absent while the run is in flight.
	finishTime?: number
} | null

export type LatestRunSlotKey = keyof FusionLastRuns

export type LatestRunsByKind = Record<LatestRunSlotKey, LatestRun>

export interface Table extends TableRef {
	// catalog/database/name, unique across the lake
	id: string
	healthScore: number | null
	healthStatus: HealthStatus
	dataSize: number
	olakeCreated: boolean
	// Status column: compaction or cleanup is on.
	maintenanceActive: boolean
	lastRuns: LatestRunsByKind
	problems: TableProblem[]
}

// Filters, sort and page of the table list; every part is applied by Fusion.
export interface TableListQuery {
	search?: string
	catalogs?: string[]
	// Exact database (namespace) names; they apply across the chosen catalogs.
	databases?: string[]
	statuses?: HealthStatus[]
	// Compaction on or off; undefined means both.
	optimizing?: boolean
	source?: TableSource
	sort: TableSortKey
	order: SortOrder
	page: number
	pageSize: number
	// Adds each row's problem tags (Overview only).
	includeProblems?: boolean
}

// One figure of a run: a value before and after it (a table total, or input → output),
// or a single value.
export interface RunImpactItem {
	label: string
	before?: string
	after: string
}

export interface TableRun {
	id: string
	runId: string
	status: RunStatus
	runType: RunType
	type: RunTypeLabel
	startTime: number
	// Empty when Fusion reports none.
	duration: string
	// First line of a failed run's reason, for the status tooltip.
	failReason?: string
	skipReason?: string
	scoreBefore: number | null
	scoreAfter: number | null
	// Snapshot the run committed; undefined when it committed nothing.
	snapshotId?: string
	impact: RunImpactItem[]
	// What the run itself read, wrote and reported: files, tasks and Fusion's summary.
	details: RunImpactItem[]
}

export interface TableConfigApiModel {
	minorTriggerInterval?: string
	majorTriggerInterval?: string
	fullTriggerInterval?: string
	enabledForOptimization: boolean
	// False when the table has no compaction cron set at all.
	optimizationConfigured: boolean
	targetFileSize?: number
	// Fusion's rule: snapshot-expire.enabled when set, else whether a cron is set.
	snapshotExpiryEnabled: boolean
	snapshotExpiryCron?: string
	// Raw Fusion duration string, e.g. "7d"
	snapshotKeepDuration?: string
	snapshotKeepMinCount?: number
}

export interface TableDetailsApiModel extends TableConfigApiModel {
	// Table written by OLake ingestion.
	olakeCreated: boolean
	// Compaction or cleanup is on: the page's Active / Disabled label.
	maintenanceActive: boolean
	lastCommitTime: number
}

export type TableDetailsViewModel = TableDetailsApiModel & TableConfigFormModel

export interface CronConfigOption {
	frequency: string
	customCron: string
}

export interface OptimizeConfigFormModel {
	optimizationEnabled: boolean
	minorCron: CronConfigOption
	majorCron: CronConfigOption
	fullCron: CronConfigOption
	targetFileSize: number
}

export type CompactionCronKey = keyof Pick<
	OptimizeConfigFormModel,
	"minorCron" | "majorCron" | "fullCron"
>

// Units Fusion accepts for snapshot.keep.duration (seconds are folded into minutes).
export type KeepDurationUnit = "d" | "h" | "min"

export interface KeepDuration {
	value: number
	unit: KeepDurationUnit
}

// Cleanup tab of the configure modal: snapshot-expiry settings stored as table properties in Fusion.
export interface CleanupConfigFormModel {
	expireSnapshots: boolean
	// Snapshots older than this are removed.
	keepDuration: KeepDuration
	// Lower bound on snapshots kept regardless of age.
	minSnapshotsToKeep: number
	cron: CronConfigOption
}

export interface TableConfigFormModel {
	optimize: OptimizeConfigFormModel
	cleanup: CleanupConfigFormModel
}

export interface TableRunsQuery {
	catalog: string
	database: string
	tableName: string
	page: number
	pageSize: number
	status?: string
	// Fusion `type` filter: one process type or a comma-separated list; undefined means every run.
	runType?: string
	// Only runs started in the last N days.
	days?: number
	// Only this run (opened from the health chart or the table list).
	processId?: string
}

export interface CancelRunRequest extends TableRef {
	runId: string
}

// One PUT per catalog and database when a bulk edit spans several.
export interface BulkUpdateTablesConfigRequest {
	tables: TableRef[]
	config: UpdateTableConfigApiRequest
}

// Upcoming runs of each half, earliest first, for the message after a save.
export interface TableConfigNextRuns {
	optimizeRuns?: string[]
	cleanupRuns?: string[]
}

export interface UpdateTableConfigApiResponse {
	sessionId?: string
	success: boolean
	message?: string
	logs?: string[]
}

export type MaintenanceTabKey = ValueOf<typeof MAINTENANCE_TAB>
