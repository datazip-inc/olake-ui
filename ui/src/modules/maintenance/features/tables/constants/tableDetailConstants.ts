import type { FileSizeLabel, TableDetailsView } from "../types"

// Ids (run, snapshot) and column names read as code.
export const MONO_CLASS = "font-mono text-[13px] text-olake-text-secondary"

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
	// Configuration tab: the schedule to bring into view, by its table property (minor_cron).
	SCHEDULE: "schedule",
} as const

// Rows per page of the Runs tab and of the Table details lists.
export const RUNS_PAGE_SIZE = 20
export const TABLE_DETAILS_PAGE_SIZE = 20

// How far back the Runs tab asks Fusion for runs: as long as Fusion keeps them.
export const RUNS_RANGE_DAYS = 7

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

// Size band of a data file against the table's optimizing settings, named as the health checks
// name them.
export const FILE_SIZE_LABEL = {
	SMALL: "Small",
	MEDIUM: "Medium",
	TARGET: "Target",
	LARGE: "Large",
} as const

export const FILE_SIZE_LABEL_HINT: Record<FileSizeLabel, string> = {
	[FILE_SIZE_LABEL.SMALL]:
		"Small file: at or under the small file size (the target size ÷ 8 by default)",
	[FILE_SIZE_LABEL.MEDIUM]: "Medium file: can be merged up to the target size",
	[FILE_SIZE_LABEL.TARGET]: "At the target size",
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
// The target size is the one Fusion itself falls back to, in bytes, so it is what the Files tab
// labels files against for a table without a target size. It is not DEFAULT_TARGET_FILE_SIZE
// (cronConstants, 512, in MB): that is the value the configuration form shows for such a table,
// and writes when its compaction settings are saved or its maintenance is switched on. Once
// written the table has its own target size and this default no longer applies.
export const FUSION_DEFAULT_TARGET_SIZE_BYTES = 128 * 1024 * 1024
// Target size ÷ this ratio is the small file size. Named after Fusion's table property.
export const DEFAULT_FRAGMENT_RATIO = 8
export const DEFAULT_MIN_TARGET_SIZE_RATIO = 0.75
export const FRAGMENT_RATIO_PROPERTY_KEY = "self-optimizing.fragment-ratio"
export const MIN_TARGET_SIZE_RATIO_PROPERTY_KEY =
	"self-optimizing.min-target-size-ratio"
