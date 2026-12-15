import {
	HEALTH_CHECK,
	HEALTH_STATUS,
} from "@/modules/maintenance/common/constants"
import type {
	HealthCheckId,
	HealthStatus,
} from "@/modules/maintenance/common/types"
import { pluralize } from "@/modules/maintenance/common/utils"

import type {
	CompactionCronKey,
	HealthCheckStatus,
	HealthMetric,
	HistoryRangeDays,
	RunType,
	SuggestedRunConfig,
} from "../types"
import { CLEANUP_SCHEDULE, MAINTENANCE_TAB } from "./modalConstants"
import { RUN_TYPE, RUN_TYPE_LABEL } from "./tableConstants"

// What the health chart can plot.
export const HEALTH_METRIC = {
	SCORE: "score",
	SMALL_FILES: "smallFiles",
	MEDIUM_FILES: "mediumFiles",
	EQUALITY_DELETES: "equalityDeletes",
	POSITION_DELETES: "positionDeletes",
} as const

// Key of the score's own tier limits among the health history's rules, next to the check ids.
export const SCORE_RULE = "SCORE"

// Ranges Fusion keeps health history for.
export const HISTORY_RANGE_DAYS = [1, 3, 7] as const

export const DEFAULT_HISTORY_RANGE_DAYS: HistoryRangeDays = 7

// The range buttons: "1 day", "3 days", "7 days".
export const HISTORY_RANGE_OPTIONS: Array<{
	key: `${HistoryRangeDays}`
	label: string
}> = HISTORY_RANGE_DAYS.map(days => ({
	key: `${days}`,
	label: pluralize(days, "day"),
}))

// Short names of the checks, as the chart and the metric cards call them.
export const HEALTH_CHECK_LABEL: Record<HealthCheckId, string> = {
	[HEALTH_CHECK.SMALL_FILES]: "Small file ratio",
	[HEALTH_CHECK.MEDIUM_FILES]: "Medium file ratio",
	[HEALTH_CHECK.EQUALITY_DELETES]: "Equality deletes",
	[HEALTH_CHECK.POSITION_DELETES]: "Position deletes",
	[HEALTH_CHECK.SNAPSHOT_BUILDUP]: "Snapshot buildup",
}

// Status of one health check against its limits.
export const HEALTH_CHECK_STATUS = {
	OK: "OK",
	WARNING: "WARNING",
	CRITICAL: "CRITICAL",
} as const

// The table tier each check status reads as, so a check takes its name and colours from
// HEALTH_STATUS_CONFIG ("Healthy", not "OK").
export const CHECK_STATUS_HEALTH: Record<HealthCheckStatus, HealthStatus> = {
	[HEALTH_CHECK_STATUS.OK]: HEALTH_STATUS.HEALTHY,
	[HEALTH_CHECK_STATUS.WARNING]: HEALTH_STATUS.WARNING,
	[HEALTH_CHECK_STATUS.CRITICAL]: HEALTH_STATUS.CRITICAL,
}

// Tooltip of the health score, one paragraph per line.
export const HEALTH_SCORE_HELP = [
	"Measures how quickly queries run on this table compared to its ideal state. A score of 100 represents optimal query performance; lower scores indicate slower queries.",
	"How it's worked out: 100 ÷ (1 + the added latency of all checks)",
]

// How often /details is read again while Fusion is still checking a large table, and how long
// such a check is waited on before the hint is dropped.
export const STILL_CHECKING_REFETCH_MS = 15_000
export const STILL_CHECKING_MAX_MS = 5 * 60 * 1000

// The two file-size checks by name, as a row of the score breakdown and as a chart view. Their
// values go by HEALTH_CHECK_LABEL ("Small file ratio").
const SMALL_FILES_TITLE = "Small files"
const MEDIUM_FILES_TITLE = "Medium files"

// Rows of the score breakdown, in display order: one per check.
export const HEALTH_BREAKDOWN_ROWS: Array<{
	check: HealthCheckId
	title: string
}> = [
	{
		check: HEALTH_CHECK.SMALL_FILES,
		title: SMALL_FILES_TITLE,
	},
	{
		check: HEALTH_CHECK.MEDIUM_FILES,
		title: MEDIUM_FILES_TITLE,
	},
	{
		check: HEALTH_CHECK.EQUALITY_DELETES,
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.EQUALITY_DELETES],
	},
	{
		check: HEALTH_CHECK.POSITION_DELETES,
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.POSITION_DELETES],
	},
	{
		check: HEALTH_CHECK.SNAPSHOT_BUILDUP,
		title: HEALTH_CHECK_LABEL[HEALTH_CHECK.SNAPSHOT_BUILDUP],
	},
]

// Chart views in dropdown order, each with its one-line description: the score, or one check.
export const HEALTH_METRIC_CONFIG: Record<
	HealthMetric,
	{ label: string; description: string; check?: HealthCheckId }
> = {
	[HEALTH_METRIC.SCORE]: {
		label: "Health score",
		description:
			"Health score at every committed snapshot. Hover any point to inspect it; click to pin it below.",
	},
	[HEALTH_METRIC.SMALL_FILES]: {
		label: SMALL_FILES_TITLE,
		description:
			"Share of very small data files (16 MB or less by default). Lite runs merge them.",
		check: HEALTH_CHECK.SMALL_FILES,
	},
	[HEALTH_METRIC.MEDIUM_FILES]: {
		label: MEDIUM_FILES_TITLE,
		description:
			"Share of medium data files that can be merged up to the target size. Medium runs merge them.",
		check: HEALTH_CHECK.MEDIUM_FILES,
	},
	[HEALTH_METRIC.EQUALITY_DELETES]: {
		label: "Equality deletes",
		description:
			"Share of rows covered by equality deletes. Every query has to match rows against them.",
		check: HEALTH_CHECK.EQUALITY_DELETES,
	},
	[HEALTH_METRIC.POSITION_DELETES]: {
		label: "Position deletes",
		description:
			"Share of rows covered by position deletes. Medium and Full runs apply them.",
		check: HEALTH_CHECK.POSITION_DELETES,
	},
}

export const HEALTH_METRIC_OPTIONS = Object.entries(HEALTH_METRIC_CONFIG).map(
	([value, config]) => ({ value: value as HealthMetric, label: config.label }),
)

// Score card button per run Fusion can suggest. A run missing here shows no button.
export const SUGGESTED_RUN_CONFIG: Partial<
	Record<RunType, SuggestedRunConfig>
> = {
	[RUN_TYPE.MINOR]: {
		label: `Configure ${RUN_TYPE_LABEL.LITE}`,
		section: MAINTENANCE_TAB.OPTIMIZE,
		schedule: "minor_cron",
	},
	[RUN_TYPE.MAJOR]: {
		label: `Configure ${RUN_TYPE_LABEL.MEDIUM}`,
		section: MAINTENANCE_TAB.OPTIMIZE,
		schedule: "major_cron",
	},
	[RUN_TYPE.EXPIRY]: {
		label: `Configure ${RUN_TYPE_LABEL.EXPIRY}`,
		section: MAINTENANCE_TAB.CLEANUP,
		schedule: CLEANUP_SCHEDULE.field,
	},
}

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
