import type { CompactionCronKey, MaintenanceTabKey } from "../types"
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

// Single edits one table's saved config; bulk writes the same form to many tables.
export const CONFIGURE_MODE = {
	SINGLE: "single",
	BULK: "bulk",
} as const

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

// The three compaction schedules of the Optimize tab, in display order.
export const OPTIMIZE_SCHEDULES: Array<{
	key: CompactionCronKey
	title: string
	tooltip: string
}> = [
	{
		key: "minorCron",
		title: RUN_TYPE_LABEL.LITE,
		tooltip:
			"Converts equality deletes to position deletes and merge small files",
	},
	{
		key: "majorCron",
		title: RUN_TYPE_LABEL.MEDIUM,
		tooltip: "Applies deletes and merges data files",
	},
	{
		key: "fullCron",
		title: RUN_TYPE_LABEL.FULL,
		tooltip:
			"Rewrites all data and applies deletes, creating files of the target size.",
	},
]
