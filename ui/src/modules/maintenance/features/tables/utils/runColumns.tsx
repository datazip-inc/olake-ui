import { ArrowRightIcon, InfoIcon } from "@phosphor-icons/react"
import { Button, Tooltip } from "antd"
import clsx from "clsx"

import { TruncatedText, type ColumnDef } from "@/common/components"
import { NO_VALUE } from "@/modules/maintenance/common/constants"

import { MONO_CLASS, RUN_STATUS, RUN_TYPE, RUN_TYPE_TAG } from "../constants"
import type { TableRun } from "../types"
import { formatUtcDayTime } from "./formatUtils"
import { canCancelRun, getRunStatusConfig } from "./runUtils"

interface RunColumnOptions {
	onViewLogs: (run: TableRun) => void
	onCancelRun: (run: TableRun) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
}

// What a cell shows when it has no value.
const DASH = <span className="text-olake-text-tertiary">{NO_VALUE}</span>

// Columns of the Runs tab.
export function getRunColumns({
	onViewLogs,
	onCancelRun,
	cancellingRunId,
}: RunColumnOptions): ColumnDef<TableRun>[] {
	return [
		{
			key: "started",
			header: "Started",
			width: 11,
			render: row => (
				<div className="flex flex-col">
					<span className="text-sm leading-5 text-olake-text">
						{formatUtcDayTime(row.startTime)}
					</span>
					{/* Fusion starts runs only from their crons. */}
					<span className="text-xs leading-[18px] text-olake-text-tertiary">
						Scheduled
					</span>
				</div>
			),
		},
		{
			key: "runId",
			header: "Run ID",
			width: 12,
			render: row => (
				<TruncatedText
					text={row.runId}
					className={MONO_CLASS}
				/>
			),
		},
		{
			key: "run",
			header: "Run",
			width: 9,
			render: row => {
				const failed = row.status === RUN_STATUS.FAILED
				return (
					<div className="flex items-center gap-2">
						<span
							className={clsx(
								"flex size-[18px] shrink-0 items-center justify-center rounded-full border text-[10px] font-medium leading-none",
								failed
									? "border-olake-error bg-olake-error-bg text-olake-error"
									: "border-olake-body bg-white text-olake-text",
							)}
						>
							{RUN_TYPE_TAG[row.runType]}
						</span>
						<span>{row.type}</span>
					</div>
				)
			},
		},
		{
			key: "status",
			header: "Status",
			width: 11,
			render: row => {
				const cfg = getRunStatusConfig(row.status)
				const reason = row.failReason ?? row.skipReason
				return (
					// Cancel run sits beside the pill, and under it where the column is too narrow.
					<div className="flex flex-wrap items-center gap-x-1.5">
						<span
							className={clsx(
								"inline-flex h-[22px] items-center gap-1 rounded-full px-2",
								cfg.bgClass,
							)}
						>
							<cfg.Icon
								size={12}
								className={cfg.textClass}
							/>
							<span className={clsx("text-xs leading-5", cfg.textClass)}>
								{cfg.label}
							</span>
						</span>
						{reason && (
							<Tooltip
								trigger={["hover", "focus"]}
								title={
									<div className="max-h-48 overflow-y-auto break-words">
										{reason}
									</div>
								}
							>
								{/* A button, so the keyboard can reach the reason too. */}
								<button
									type="button"
									aria-label="Show reason"
									onClick={event => event.stopPropagation()}
									className="flex shrink-0 cursor-help rounded-full text-olake-text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-olake-primary/30"
								>
									<InfoIcon size={14} />
								</button>
							</Tooltip>
						)}
						{canCancelRun(row.status, row.runType === RUN_TYPE.EXPIRY) && (
							<button
								type="button"
								disabled={cancellingRunId === row.runId}
								onClick={event => {
									event.stopPropagation()
									onCancelRun(row)
								}}
								className="whitespace-nowrap text-xs leading-5 text-olake-error disabled:opacity-50"
							>
								Cancel run
							</button>
						)}
					</div>
				)
			},
		},
		// The columns below hold a value or a dash; centring both keeps the dashes in line.
		{
			key: "duration",
			header: "Duration",
			width: 8,
			align: "center",
			render: row =>
				row.status === RUN_STATUS.SKIPPED || !row.duration
					? DASH
					: row.duration,
		},
		{
			key: "health",
			header: "Health",
			width: 9,
			align: "center",
			render: row =>
				row.scoreBefore === null || row.scoreAfter === null ? (
					DASH
				) : (
					<span>
						{row.scoreBefore} →{" "}
						<span
							className={
								row.scoreAfter >= row.scoreBefore
									? "text-olake-success"
									: "text-olake-error"
							}
						>
							{row.scoreAfter}
						</span>
					</span>
				),
		},
		{
			key: "snapshotId",
			header: "Snapshot ID",
			align: "center",
			render: row =>
				row.snapshotId ? (
					<TruncatedText
						text={row.snapshotId}
						className={MONO_CLASS}
					/>
				) : (
					DASH
				),
		},
		{
			key: "logs",
			header: "Run Logs",
			width: 11,
			align: "center",
			render: row =>
				// A skipped run never started, so it has nothing to show.
				row.status === RUN_STATUS.SKIPPED ? (
					DASH
				) : (
					<Button
						size="small"
						onClick={event => {
							event.stopPropagation()
							onViewLogs(row)
						}}
					>
						View Logs
						<ArrowRightIcon size={14} />
					</Button>
				),
		},
	]
}
