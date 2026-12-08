import {
	HEALTH_CHECK,
	HEALTH_CHECK_STATUS,
} from "@/modules/maintenance/common/constants"
import type {
	HealthCheckId,
	HealthCheckStatus,
} from "@/modules/maintenance/common/types"

import type {
	CompactionCronKey,
	FileSizeLabel,
	HealthMetric,
	HistoryRangeDays,
	MaintenanceTabKey,
	TableDetailsView,
} from "../types"
import { MAINTENANCE_TAB } from "./modalConstants"
import { RUN_TYPE_LABEL } from "./tableConstants"

// What the health chart can plot.
export const HEALTH_METRIC = {
	SCORE: "score",
	SMALL_FILES: "smallFiles",
	EQUALITY_DELETES: "equalityDeletes",
	POSITION_DELETES: "positionDeletes",
} as const

// Ranges Fusion keeps health history for.
export const HISTORY_RANGE_DAYS = [1, 3, 7] as const

export const DEFAULT_HISTORY_RANGE_DAYS: HistoryRangeDays = 7

export const HISTORY_RANGE_OPTIONS: Array<{
	key: `${HistoryRangeDays}`
	label: string
}> = [
	{ key: "1", label: "1 day" },
	{ key: "3", label: "3 days" },
	{ key: "7", label: "7 days" },
]

// Short names of the checks, as the chart and the metric cards call them.
export const HEALTH_CHECK_LABEL: Record<HealthCheckId, string> = {
	[HEALTH_CHECK.FRAGMENTS]: "Fragment ratio",
	[HEALTH_CHECK.UNDERSIZED_FILES]: "Segment ratio",
	[HEALTH_CHECK.EQUALITY_DELETES]: "Equality deletes",
	[HEALTH_CHECK.POSITION_DELETES]: "Position deletes",
	[HEALTH_CHECK.SNAPSHOT_BUILDUP]: "Snapshot buildup",
}

// Text colour of a check's status: a check row's icon and latency, a metric card's note.
export const CHECK_STATUS_TEXT_CLASS: Record<HealthCheckStatus, string> = {
	[HEALTH_CHECK_STATUS.OK]: "text-olake-success",
	[HEALTH_CHECK_STATUS.WARNING]: "text-olake-warning",
	[HEALTH_CHECK_STATUS.CRITICAL]: "text-olake-error",
}

// Tooltip of the health score, one paragraph per line.
export const HEALTH_SCORE_HELP = [
	"Measures how quickly queries run on this table compared to its ideal state. A score of 100 represents optimal query performance; lower scores indicate slower queries.",
	"How it's worked out: 100 ÷ (1 + the added latency of all checks)",
]

// Rows of the score breakdown, in display order: the checks each row adds up and the half of
// the Configuration tab that fixes it. Fragments and undersized files read as one row.
export const HEALTH_BREAKDOWN_ROWS: Array<{
	key: string
	title: string
	checks: HealthCheckId[]
	configSection: MaintenanceTabKey
}> = [
	{
		key: "smallFiles",
		title: "Small files",
		checks: [HEALTH_CHECK.FRAGMENTS, HEALTH_CHECK.UNDERSIZED_FILES],
		configSection: MAINTENANCE_TAB.OPTIMIZE,
	},
	{
		key: "equalityDeletes",
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.EQUALITY_DELETES],
		checks: [HEALTH_CHECK.EQUALITY_DELETES],
		configSection: MAINTENANCE_TAB.OPTIMIZE,
	},
	{
		key: "positionDeletes",
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.POSITION_DELETES],
		checks: [HEALTH_CHECK.POSITION_DELETES],
		configSection: MAINTENANCE_TAB.OPTIMIZE,
	},
	{
		key: "snapshotBuildup",
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.SNAPSHOT_BUILDUP],
		checks: [HEALTH_CHECK.SNAPSHOT_BUILDUP],
		configSection: MAINTENANCE_TAB.CLEANUP,
	},
]

// Chart views in dropdown order: the checks each one plots and its one-line description.
export const HEALTH_METRIC_CONFIG: Record<
	HealthMetric,
	{ label: string; description: string; checks: HealthCheckId[] }
> = {
	[HEALTH_METRIC.SCORE]: {
		label: "Health score",
		description:
			"Health score at every committed snapshot. Hover any point to inspect it; click to pin it below.",
		checks: [],
	},
	[HEALTH_METRIC.SMALL_FILES]: {
		label: "Small files",
		description:
			"Share of data files under the target size. Lite merges fragments; Medium rewrites segments.",
		checks: [HEALTH_CHECK.FRAGMENTS, HEALTH_CHECK.UNDERSIZED_FILES],
	},
	[HEALTH_METRIC.EQUALITY_DELETES]: {
		label: "Equality deletes",
		description:
			"Share of rows covered by equality deletes. Every query has to match rows against them.",
		checks: [HEALTH_CHECK.EQUALITY_DELETES],
	},
	[HEALTH_METRIC.POSITION_DELETES]: {
		label: "Position deletes",
		description:
			"Share of rows covered by position deletes. Medium and Full runs apply them.",
		checks: [HEALTH_CHECK.POSITION_DELETES],
	},
}

export const HEALTH_METRIC_OPTIONS = Object.entries(HEALTH_METRIC_CONFIG).map(
	([value, config]) => ({ value: value as HealthMetric, label: config.label }),
)

// Schedules listed under "Upcoming runs", in display order.
export const UPCOMING_RUN_SCHEDULES: Array<{
	key: CompactionCronKey
	label: string
}> = [
	{ key: "minorCron", label: RUN_TYPE_LABEL.LITE },
	{ key: "majorCron", label: RUN_TYPE_LABEL.MEDIUM },
	{ key: "fullCron", label: RUN_TYPE_LABEL.FULL },
]

// Who committed a snapshot, by Fusion's producer value.
export const SNAPSHOT_PRODUCER_LABEL: Record<string, string> = {
	INGESTION: "OLake Ingestion",
	OPTIMIZE: "Fusion",
}

// Sub-views of the Table details tab.
export const TABLE_DETAILS_VIEW = {
	SCHEMA: "schema",
	PROPERTIES: "properties",
	FILES: "files",
	SNAPSHOTS: "snapshots",
} as const

export const TABLE_DETAILS_VIEW_OPTIONS: Array<{
	key: TableDetailsView
	label: string
}> = [
	{ key: TABLE_DETAILS_VIEW.SCHEMA, label: "Schema" },
	{ key: TABLE_DETAILS_VIEW.PROPERTIES, label: "Properties" },
	{ key: TABLE_DETAILS_VIEW.FILES, label: "Files" },
	{ key: TABLE_DETAILS_VIEW.SNAPSHOTS, label: "Snapshot History" },
]

// Size band of a data file against the table's optimizing settings.
export const FILE_SIZE_LABEL = {
	TINY: "Tiny",
	SMALL: "Small",
	MEDIUM: "Medium",
	LARGE: "Large",
} as const

export const FILE_SIZE_LABEL_HINT: Record<FileSizeLabel, string> = {
	[FILE_SIZE_LABEL.TINY]: "Fragment: at or under the fragment size",
	[FILE_SIZE_LABEL.SMALL]: "Undersized: can be merged up to the target size",
	[FILE_SIZE_LABEL.MEDIUM]: "At the target size",
	[FILE_SIZE_LABEL.LARGE]: "Over the target size",
}

// Fusion file types of the Files list.
export const FILE_CONTENT_LABEL: Record<string, string> = {
	BASE_FILE: "Data",
	INSERT_FILE: "Data",
	EQ_DELETE_FILE: "Equality delete",
	POS_DELETE_FILE: "Position delete",
}

// Fusion's optimizing defaults, used when a table sets none of its own.
export const DEFAULT_TARGET_SIZE_BYTES = 128 * 1024 * 1024
export const DEFAULT_FRAGMENT_RATIO = 8
export const DEFAULT_MIN_TARGET_SIZE_RATIO = 0.75
export const FRAGMENT_RATIO_PROPERTY_KEY = "self-optimizing.fragment-ratio"
export const MIN_TARGET_SIZE_RATIO_PROPERTY_KEY =
	"self-optimizing.min-target-size-ratio"
