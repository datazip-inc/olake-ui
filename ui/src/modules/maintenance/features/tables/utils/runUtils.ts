import {
	CheckCircleIcon,
	SpinnerIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react"

import { formatDuration, toSentenceCase } from "@/common/utils"
import { formatBytes } from "@/modules/maintenance/common/utils"

import { RUN_STATUS, RUN_TYPE, RUN_TYPE_LABEL } from "../constants"
import type {
	FusionRun,
	FusionRunTotals,
	GetTableRunsApiResponse,
	RunImpactItem,
	RunType,
	TableRun,
} from "../types"
import { formatCount } from "./formatUtils"
import { shortenSnapshotId } from "./tableUtils"

const DEFAULT_RUN_STATUS_CONFIG = {
	Icon: WarningCircleIcon,
	bgClass: "bg-olake-surface-muted",
	textClass: "text-olake-text-tertiary",
	label: "Unknown",
}

// A run that has started and not ended: queued, being planned, or running its tasks.
export const isRunInFlight = (status?: string): boolean =>
	status === RUN_STATUS.PENDING ||
	status === RUN_STATUS.PLANNING ||
	status === RUN_STATUS.RUNNING

// Only a RUNNING run can be cancelled, and Fusion cannot cancel a cleanup run.
export const canCancelRun = (
	status: string | undefined,
	isCleanup: boolean,
): boolean => status === RUN_STATUS.RUNNING && !isCleanup

export const getRunStatusConfig = (status?: string) => {
	switch (status) {
		case RUN_STATUS.SUCCESS:
			return {
				Icon: CheckCircleIcon,
				bgClass: "bg-olake-success-bg",
				textClass: "text-olake-success",
				label: "Success",
			}
		case RUN_STATUS.SKIPPED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-surface-muted",
				textClass: "text-olake-text-tertiary",
				label: "Skipped",
			}
		case RUN_STATUS.CLOSED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-surface-muted",
				textClass: "text-olake-text-tertiary",
				label: "Closed",
			}
		// A queued or planning run looks like a running one, under its own name.
		case RUN_STATUS.PENDING:
		case RUN_STATUS.PLANNING:
		case RUN_STATUS.RUNNING:
			return {
				Icon: SpinnerIcon,
				bgClass: "bg-olake-warning-bg",
				textClass: "text-olake-warning",
				label: toSentenceCase(status),
			}
		case RUN_STATUS.FAILED:
			return {
				Icon: WarningCircleIcon,
				bgClass: "bg-olake-error-bg",
				textClass: "text-olake-error",
				label: "Failed",
			}
		default:
			return {
				...DEFAULT_RUN_STATUS_CONFIG,
				label: toSentenceCase(status || "Unknown"),
			}
	}
}

const runTypeToLabel: Record<RunType, TableRun["type"]> = {
	[RUN_TYPE.MINOR]: RUN_TYPE_LABEL.LITE,
	[RUN_TYPE.MAJOR]: RUN_TYPE_LABEL.MEDIUM,
	[RUN_TYPE.FULL]: RUN_TYPE_LABEL.FULL,
	[RUN_TYPE.EXPIRY]: RUN_TYPE_LABEL.EXPIRY,
}

export const getRunTypeLabel = (runType: RunType): TableRun["type"] =>
	runTypeToLabel[runType]

// Table totals before and after a run, in the order the expanded row lists them.
const mapRunTotalsToImpact = (
	before: FusionRunTotals,
	after: FusionRunTotals,
): RunImpactItem[] => [
	{
		label: "Data files",
		before: formatCount(before.dataFiles),
		after: formatCount(after.dataFiles),
	},
	{
		label: "Small files",
		before: formatCount(before.smallFiles),
		after: formatCount(after.smallFiles),
	},
	{
		label: "Size",
		before: formatBytes(before.dataSize),
		after: formatBytes(after.dataSize),
	},
	{
		label: "Equality delete files",
		before: formatCount(before.equalityDeleteFiles),
		after: formatCount(after.equalityDeleteFiles),
	},
	{
		label: "Position delete files",
		before: formatCount(before.positionDeleteFiles),
		after: formatCount(after.positionDeleteFiles),
	},
	{
		label: "Records",
		before: formatCount(before.records),
		after: formatCount(after.records),
	},
	{
		label: "Snapshot",
		before: shortenSnapshotId(before.snapshotId),
		after: shortenSnapshotId(after.snapshotId),
	},
]

// Count from a run summary, where every value is a number string; undefined when it is absent.
const formatRunSummaryCount = (
	value: string | number | null | undefined,
): string | undefined => {
	const count = Number(value ?? Number.NaN)
	return Number.isFinite(count) ? count.toLocaleString("en-US") : undefined
}

// A cleanup run rewrites no file: what it did is the snapshots it expired and kept.
const mapExpirySummaryToImpact = (
	summary: FusionRun["summary"],
): RunImpactItem[] => {
	const before = formatRunSummaryCount(summary?.snapshotsBefore)
	const retained = formatRunSummaryCount(summary?.snapshotsRetained)
	const expired = formatRunSummaryCount(summary?.snapshotsExpired)
	return [
		...(retained === undefined
			? []
			: [{ label: "Snapshots", before, after: retained }]),
		...(expired === undefined
			? []
			: [{ label: "Snapshots expired", after: expired }]),
	]
}

// What a run changed: a cleanup run the snapshot counts it recorded, a compaction run the table
// totals around its commit. The Runs tab shows it for a successful run only.
const mapRunToImpact = (run: FusionRun): RunImpactItem[] => {
	if (run.optimizingType === RUN_TYPE.EXPIRY) {
		return mapExpirySummaryToImpact(run.summary)
	}
	return run.before && run.after
		? mapRunTotalsToImpact(run.before, run.after)
		: []
}

// Summary keys the details leave out: the type is the Run column, the skip reason and the
// snapshot counts have their own place, and record counts were never shown.
const HIDDEN_RUN_SUMMARY_KEYS = new Set([
	"optimizingType",
	"skipReason",
	"snapshotsBefore",
	"snapshotsRetained",
	"snapshotsExpired",
	"input-data-records(rewrite)",
	"input-equality-delete-records",
	"input-position-delete-records",
	"output-data-records",
	"output-delete-records",
])

// "input-data-size(rewrite)" -> "Input data size (rewrite)"
const toRunSummaryLabel = (key: string): string =>
	toSentenceCase(
		key
			.replace(/([a-z])([A-Z])/g, "$1 $2")
			.replace(/\(/g, " (")
			.split(/[-_\s]+/)
			.filter(Boolean)
			.join(" "),
	)

// Sizes in bytes, other numbers as counts, text as Fusion sent it; undefined when empty.
const formatRunSummaryValue = (
	key: string,
	value: string | number | null | undefined,
): string | undefined => {
	if (value === null || value === undefined || value === "") return undefined
	const number = Number(value)
	if (!Number.isFinite(number)) return replaceDisplayTypes(String(value))
	return key.includes("size") ? formatBytes(number) : formatCount(number)
}

// What the run read, wrote and reported: input → output files, tasks, then the summary counts
// Fusion recorded that the rows before them do not already show.
const mapRunToDetails = (run: FusionRun): RunImpactItem[] => {
	const input = run.inputFiles
	const output = run.outputFiles
	// A run that rewrote nothing (skipped, cleanup) reports zeros for both.
	const hasFiles = !!(input?.fileCnt || output?.fileCnt)
	const files: RunImpactItem[] = hasFiles
		? [
				{
					label: "Input → output files",
					before: formatCount(input?.fileCnt ?? 0),
					after: formatCount(output?.fileCnt ?? 0),
				},
				{
					label: "Input → output size",
					before: formatBytes(input?.totalSize ?? 0),
					after: formatBytes(output?.totalSize ?? 0),
				},
				{
					label: "Average file size",
					before: formatBytes(input?.averageSize ?? 0),
					after: formatBytes(output?.averageSize ?? 0),
				},
			]
		: []
	const tasks: RunImpactItem[] = run.totalTasks
		? [
				{
					label: "Tasks succeeded",
					after: `${run.successTasks ?? 0}/${run.totalTasks}`,
				},
			]
		: []
	// Data-file counts of the summary that the input → output rows already show. A run that also
	// read or wrote delete files counts them in inputFiles and outputFiles, so its data-file
	// counts differ from those rows and stay.
	const shownInFiles: Record<string, number> = hasFiles
		? {
				"input-data-files(rewrite)": input?.fileCnt ?? 0,
				"input-data-size(rewrite)": input?.totalSize ?? 0,
				"output-data-files": output?.fileCnt ?? 0,
				"output-data-size": output?.totalSize ?? 0,
			}
		: {}
	const summary = Object.entries(run.summary ?? {}).flatMap(([key, value]) => {
		const formatted =
			HIDDEN_RUN_SUMMARY_KEYS.has(key) || Number(value) === shownInFiles[key]
				? undefined
				: formatRunSummaryValue(key, value)
		return formatted === undefined
			? []
			: [{ label: toRunSummaryLabel(key), after: formatted }]
	})
	return [...files, ...tasks, ...summary]
}

export const mapGetTableRunsResponseToTableRuns = (
	response: GetTableRunsApiResponse,
): { runs: TableRun[]; total: number } => {
	const runs: FusionRun[] = response.result?.list ?? []
	return {
		runs: runs.map(run => {
			// Cleanup commits nothing: it has no health change and no snapshot of its own.
			const isCompaction = run.optimizingType !== RUN_TYPE.EXPIRY
			return {
				id: run.processId,
				runId: run.processId,
				status: run.status,
				runType: run.optimizingType,
				type: runTypeToLabel[run.optimizingType],
				startTime: run.startTime,
				duration: formatDuration(run.duration),
				// Fusion sends a whole stack trace; its first line says what failed.
				failReason:
					run.status === RUN_STATUS.FAILED
						? run.failReason?.split("\n")[0].trim() || undefined
						: undefined,
				skipReason: getRunSkipReason(run),
				scoreBefore: isCompaction ? (run.before?.score ?? null) : null,
				scoreAfter: isCompaction ? (run.after?.score ?? null) : null,
				snapshotId: isCompaction ? run.after?.snapshotId : undefined,
				impact: mapRunToImpact(run),
				details: mapRunToDetails(run),
			}
		}),
		total: response.result?.total ?? 0,
	}
}

const TYPE_DISPLAY_REGEX = new RegExp(
	`\\b(${Object.keys(runTypeToLabel).join("|")})\\b`,
	"g",
)

// Fusion's reasons name its own process types; show the labels the UI uses instead.
const replaceDisplayTypes = (text: string): string =>
	text.replace(
		TYPE_DISPLAY_REGEX,
		match => runTypeToLabel[match as RunType] ?? match,
	)

const getRunSkipReason = (run: FusionRun): string | undefined => {
	const skipReason = run.summary?.skipReason
	if (typeof skipReason !== "string" || !skipReason.trim()) return undefined
	return replaceDisplayTypes(skipReason.trim())
}
