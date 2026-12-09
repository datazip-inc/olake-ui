import { HEALTH_STATUS } from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"

import type {
	LatestRunSlotKey,
	RunHistoryFilter,
	RunTypeFilter,
	SortOrder,
	TableSortKey,
	TableSource,
} from "../types"

export const PAGE_SIZE = 6

// Rows per page of the Runs tab and of the Files and Snapshot History lists.
export const RUNS_PAGE_SIZE = 20
export const TABLE_DETAILS_PAGE_SIZE = 20

// How far back the Runs tab asks Fusion for runs: as long as Fusion keeps them.
export const RUNS_RANGE_DAYS = 7

export const RUN_STATUS = {
	SUCCESS: "SUCCESS",
	// A run Fusion has queued (PENDING) or is planning (PLANNING), before its tasks start.
	PENDING: "PENDING",
	PLANNING: "PLANNING",
	RUNNING: "RUNNING",
	FAILED: "FAILED",
	SKIPPED: "SKIPPED",
	CLOSED: "CLOSED",
} as const

export const RUN_TYPE = {
	MINOR: "MINOR",
	MAJOR: "MAJOR",
	FULL: "FULL",
	EXPIRY: "EXPIRY",
} as const

export const RUN_TYPE_LABEL = {
	LITE: "Lite",
	MEDIUM: "Medium",
	FULL: "Full",
	EXPIRY: "Cleanup",
} as const

// Runs tab type filter, also the `type` query param of the table detail URL.
export const RUN_TYPE_FILTER = {
	ALL: "all",
	COMPACTION: "compaction",
	LITE: "lite",
	MEDIUM: "medium",
	FULL: "full",
	CLEANUP: "cleanup",
} as const

// Fusion process types each filter selects: its `type` param takes one type or a
// comma-separated list, and leaving it out returns every run.
export const RUN_TYPE_FILTER_PROCESS_TYPES: Record<
	RunTypeFilter,
	string | undefined
> = {
	[RUN_TYPE_FILTER.ALL]: undefined,
	[RUN_TYPE_FILTER.COMPACTION]: [
		RUN_TYPE.MINOR,
		RUN_TYPE.MAJOR,
		RUN_TYPE.FULL,
	].join(","),
	[RUN_TYPE_FILTER.LITE]: RUN_TYPE.MINOR,
	[RUN_TYPE_FILTER.MEDIUM]: RUN_TYPE.MAJOR,
	[RUN_TYPE_FILTER.FULL]: RUN_TYPE.FULL,
	[RUN_TYPE_FILTER.CLEANUP]: RUN_TYPE.EXPIRY,
}

export const RUN_TYPE_FILTER_OPTIONS: Array<{
	key: RunTypeFilter
	label: string
}> = [
	{ key: RUN_TYPE_FILTER.ALL, label: "All Types" },
	{ key: RUN_TYPE_FILTER.COMPACTION, label: "Compaction" },
	{ key: RUN_TYPE_FILTER.LITE, label: RUN_TYPE_LABEL.LITE },
	{ key: RUN_TYPE_FILTER.MEDIUM, label: RUN_TYPE_LABEL.MEDIUM },
	{ key: RUN_TYPE_FILTER.FULL, label: RUN_TYPE_LABEL.FULL },
	{ key: RUN_TYPE_FILTER.CLEANUP, label: RUN_TYPE_LABEL.EXPIRY },
]

export const RUN_STATUS_FILTER_OPTIONS: Array<{
	key: RunHistoryFilter
	label: string
}> = [
	{ key: "all", label: "All Runs" },
	{ key: "failed", label: "Failed Runs" },
]

// Fusion process status each status filter selects; undefined means no filter.
export const RUN_STATUS_FILTER_STATUSES: Record<
	RunHistoryFilter,
	string | undefined
> = {
	all: undefined,
	failed: RUN_STATUS.FAILED,
}

// Query params the Runs tab keeps in the URL so filters survive a reload.
export const RUN_HISTORY_QUERY_PARAM = {
	STATUS: "status",
	TYPE: "type",
} as const

export const TABLE_SOURCE = {
	OLAKE: "olake",
	EXTERNAL: "external",
} as const

export const TABLE_SORT_KEY = {
	HEALTH_SCORE: "healthScore",
	DATA_SIZE: "dataSize",
} as const

export const SORT_ORDER = {
	ASC: "asc",
	DESC: "desc",
} as const

// Worst tables first, as Fusion's own default.
export const DEFAULT_TABLE_SORT: { sort: TableSortKey; order: SortOrder } = {
	sort: TABLE_SORT_KEY.HEALTH_SCORE,
	order: SORT_ORDER.ASC,
}

// Query params the Tables page keeps in the URL, so the Overview can link to a
// filtered list and filters survive a reload.
export const TABLE_LIST_QUERY_PARAM = {
	SEARCH: "search",
	CATALOG: "catalog",
	DATABASE: "database",
	STATUS: "status",
	OPTIMIZATION: "optimization",
	SOURCE: "source",
	SORT: "sort",
	ORDER: "order",
	PAGE: "page",
} as const

// The Tables list's last query string, so a table page's Back link returns to that view.
export const TABLE_LIST_SEARCH_SESSION_KEY = "maintenance_tables_list_search"

// Tiers the Status dropdown offers; a table not checked yet has no tier to filter by.
export const TABLE_STATUS_FILTER_OPTIONS: Array<{
	value: HealthStatus
	label: string
}> = [
	{ value: HEALTH_STATUS.CRITICAL, label: "Critical" },
	{ value: HEALTH_STATUS.WARNING, label: "Warning" },
	{ value: HEALTH_STATUS.HEALTHY, label: "Healthy" },
]

export const TABLE_OPTIMIZATION_FILTER_OPTIONS: Array<{
	value: boolean
	label: string
}> = [
	{ value: true, label: "On" },
	{ value: false, label: "Off" },
]

export const TABLE_SOURCE_FILTER_OPTIONS: Array<{
	value: TableSource
	label: string
}> = [
	{ value: TABLE_SOURCE.OLAKE, label: "OLake Ingested" },
	{ value: TABLE_SOURCE.EXTERNAL, label: "Imported Tables" },
]

// Tabs of the table detail page, also its `tab` query param.
export const TABLE_DETAIL_TAB = {
	INSIGHTS: "insights",
	CONFIGURATION: "configuration",
	RUNS: "runs",
	DETAILS: "details",
} as const

export const TABLE_DETAIL_TAB_ITEMS = [
	{ key: TABLE_DETAIL_TAB.INSIGHTS, label: "Insights" },
	{ key: TABLE_DETAIL_TAB.CONFIGURATION, label: "Configuration" },
	{ key: TABLE_DETAIL_TAB.RUNS, label: "Runs" },
	{ key: TABLE_DETAIL_TAB.DETAILS, label: "Table details" },
]

export const TABLE_DETAIL_QUERY_PARAM = {
	TAB: "tab",
	// Runs tab: one run opened from the health chart or the table list.
	RUN: "run",
	// Configuration tab: the half to open on (compaction or cleanup).
	SECTION: "section",
} as const

// Fusion table properties behind the configure modal and the Status toggle.
export const MINOR_CRON_PROPERTY_KEY = "self-optimizing.minor.trigger.cron"
export const MAJOR_CRON_PROPERTY_KEY = "self-optimizing.major.trigger.cron"
export const FULL_CRON_PROPERTY_KEY = "self-optimizing.full.trigger.cron"
export const TARGET_FILE_SIZE_PROPERTY_KEY = "self-optimizing.target-size"
export const OPTIMIZATION_ENABLED_PROPERTY_KEY = "self-optimizing.enabled"
export const SNAPSHOT_EXPIRE_ENABLED_PROPERTY_KEY = "snapshot-expire.enabled"
export const SNAPSHOT_EXPIRE_CRON_PROPERTY_KEY = "snapshot-expire.trigger.cron"
export const SNAPSHOT_KEEP_DURATION_PROPERTY_KEY = "snapshot.keep.duration"
export const SNAPSHOT_KEEP_MIN_COUNT_PROPERTY_KEY = "snapshot.keep.min-count"
// Marker OLake ingestion leaves on the tables it writes.
export const OLAKE_CREATED_PROPERTY_KEY = "olake_2pc"

// Last Run Status slots: the three compaction levels plus cleanup (snapshot expiry).
export const LATEST_RUN_SLOTS: Array<{
	key: LatestRunSlotKey
	tag: "L" | "M" | "F" | "C"
	name: string
}> = [
	{ key: "minor", tag: "L", name: RUN_TYPE_LABEL.LITE },
	{ key: "major", tag: "M", name: RUN_TYPE_LABEL.MEDIUM },
	{ key: "full", tag: "F", name: RUN_TYPE_LABEL.FULL },
	{ key: "expiry", tag: "C", name: RUN_TYPE_LABEL.EXPIRY },
]

// Letter shown in a run's badge.
export const RUN_TYPE_TAG: Record<keyof typeof RUN_TYPE, string> = {
	MINOR: "L",
	MAJOR: "M",
	FULL: "F",
	EXPIRY: "C",
}
