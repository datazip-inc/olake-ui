import type {
	CompactionCronKey,
	MaintenanceTabKey,
	TableConfigField,
} from "../types"
import {
	CLEANUP_CUSTOM_DEFAULT_CRON,
	FULL_CUSTOM_DEFAULT_CRON,
	LITE_CUSTOM_DEFAULT_CRON,
	MEDIUM_CUSTOM_DEFAULT_CRON,
} from "./cronConstants"
import { RUN_TYPE_LABEL } from "./tableConstants"

export const DEFAULT_TABLE_MODAL_STYLES = {
	content: {
		padding: 0,
		overflow: "hidden",
		borderRadius: 20,
	},
	body: {
		padding: 0,
	},
} as const

// Bulk configure needs at least this many tables; one table is edited from its own page.
export const MIN_BULK_TABLES = 2

export const MAINTENANCE_TAB = {
	OPTIMIZE: "optimize",
	CLEANUP: "cleanup",
} as const

export const MAINTENANCE_TAB_ITEMS: Array<{
	key: MaintenanceTabKey
	label: string
}> = [
	{ key: MAINTENANCE_TAB.OPTIMIZE, label: "Optimize" },
	{ key: MAINTENANCE_TAB.CLEANUP, label: "Cleanup" },
]

// What each maintenance feature does, shown as a banner above its settings.
export const MAINTENANCE_TAB_DESCRIPTION: Record<MaintenanceTabKey, string> = {
	[MAINTENANCE_TAB.OPTIMIZE]:
		"Merges small files and applies deletes so queries read fewer, larger files. Lite, Medium and Full each run on their own schedule.",
	[MAINTENANCE_TAB.CLEANUP]:
		"Removes old snapshots from table history. Data files are not deleted in this version.",
}

// Width the settings rows keep on a wide page; the same as the configure modal's body.
export const CONFIG_FORM_WIDTH_CLASS = "max-w-[632px]"

// The three compaction schedules of the Optimize tab, in display order. `field` is the request
// field that carries the schedule.
export const OPTIMIZE_SCHEDULES: Array<{
	key: CompactionCronKey
	field: TableConfigField
	title: string
	tooltip: string
	// Custom box placeholder, saved when the box is left empty.
	customDefault: string
}> = [
	{
		key: "minorCron",
		field: "minor_cron",
		title: RUN_TYPE_LABEL.LITE,
		tooltip:
			"Converts equality deletes to position deletes and merge small files",
		customDefault: LITE_CUSTOM_DEFAULT_CRON,
	},
	{
		key: "majorCron",
		field: "major_cron",
		title: RUN_TYPE_LABEL.MEDIUM,
		tooltip: "Applies deletes and merges data files",
		customDefault: MEDIUM_CUSTOM_DEFAULT_CRON,
	},
	{
		key: "fullCron",
		field: "full_cron",
		title: RUN_TYPE_LABEL.FULL,
		tooltip:
			"Rewrites all data and applies deletes, creating files of the target size.",
		customDefault: FULL_CUSTOM_DEFAULT_CRON,
	},
]

// The one schedule of the Cleanup tab.
export const CLEANUP_SCHEDULE: {
	field: TableConfigField
	title: string
	subtitle: string
	tooltip: string
	customDefault: string
} = {
	field: "snapshot_expiry_cron",
	title: "Cleanup Cron",
	subtitle: "(only expire snapshots)",
	tooltip: "How often expired snapshots are removed.",
	customDefault: CLEANUP_CUSTOM_DEFAULT_CRON,
}
