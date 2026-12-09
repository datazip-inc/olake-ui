import {
	ArrowRightIcon,
	ArrowsClockwiseIcon,
	InfoIcon,
} from "@phosphor-icons/react"
import { Button, Tooltip } from "antd"
import { isAxiosError } from "axios"
import clsx from "clsx"
import { useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"

import { DataTable, PageErrorState, TruncatedText } from "@/common/components"
import type { ColumnDef } from "@/common/components"

import RunExpandedRow from "./RunExpandedRow"
import {
	RUN_LOGS_TYPE_QUERY_PARAM,
	RUN_STATUS,
	RUN_STATUS_FILTER_OPTIONS,
	RUN_TYPE,
	RUN_TYPE_FILTER_OPTIONS,
	RUN_TYPE_TAG,
	RUNS_RANGE_DAYS,
	TABLE_DETAIL_QUERY_PARAM,
} from "../../constants"
import {
	useCancelTableRun,
	useRunHistoryFilters,
	useTableRuns,
} from "../../hooks"
import type { TableRef, TableRun } from "../../types"
import {
	canCancelRun,
	formatUtcDayTime,
	getRunStatusConfig,
	getTableDetailPath,
} from "../../utils"
import FilterChips from "../FilterChips"

type Props = {
	table: TableRef
}

type ColumnOptions = {
	onViewLogs: (run: TableRun) => void
	onCancelRun: (run: TableRun) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
}

const MONO_CLASS = "font-mono text-[13px] text-olake-text-secondary"

const Dash = () => <span className="text-olake-text-tertiary">—</span>

const getColumns = ({
	onViewLogs,
	onCancelRun,
	cancellingRunId,
}: ColumnOptions): ColumnDef<TableRun>[] => [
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
			row.status === RUN_STATUS.SKIPPED || !row.duration ? (
				<Dash />
			) : (
				row.duration
			),
	},
	{
		key: "health",
		header: "Health",
		width: 9,
		align: "center",
		render: row =>
			row.scoreBefore === null || row.scoreAfter === null ? (
				<Dash />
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
				<Dash />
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
				<Dash />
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

// Runs tab: compaction and cleanup runs for as long as Fusion keeps them, each expanding to what it did.
const RunsTab: React.FC<Props> = ({ table }) => {
	const navigate = useNavigate()
	const [searchParams, setSearchParams] = useSearchParams()
	const [expandedRunId, setExpandedRunId] = useState<string | null>(null)
	const {
		activeFilter,
		activeTypeFilter,
		currentPage,
		setCurrentPage,
		pageSize,
		status,
		runType,
		handleFilterChange,
		handleTypeFilterChange,
	} = useRunHistoryFilters()

	// One run opened from the health chart or the table list; the list shows only it until cleared.
	const openedRunId =
		searchParams.get(TABLE_DETAIL_QUERY_PARAM.RUN) ?? undefined

	const {
		data,
		isPending,
		isFetching,
		isPlaceholderData,
		isError,
		error,
		refetch,
	} = useTableRuns({
		catalog: table.catalog,
		database: table.database,
		tableName: table.name,
		page: openedRunId ? 1 : currentPage,
		pageSize,
		status: openedRunId ? undefined : status,
		runType: openedRunId ? undefined : runType,
		days: RUNS_RANGE_DAYS,
		processId: openedRunId,
	})
	const {
		mutate: cancelRun,
		isPending: isCancelPending,
		variables: cancelVariables,
	} = useCancelTableRun()
	const cancellingRunId = isCancelPending ? cancelVariables?.runId : undefined

	const runs = data?.runs ?? []
	// Fusion answers 404 for an opened run it no longer keeps; the table says so. Any other
	// failure is a failed request.
	const isRunNotFound =
		!!openedRunId && isAxiosError(error) && error.response?.status === 404
	const total = data?.total ?? 0
	const totalPages = Math.max(1, Math.ceil(total / pageSize))

	// The run opened from the chart starts expanded; a new filter or page closes the open row.
	useEffect(() => {
		setExpandedRunId(openedRunId ?? null)
	}, [openedRunId, activeFilter, activeTypeFilter, currentPage])

	// The list shrank (or a URL names a page past the end): go to the last page. An opened run
	// is a list of one and leaves the page for when all runs show again.
	useEffect(() => {
		if (
			!openedRunId &&
			!isPlaceholderData &&
			total > 0 &&
			currentPage > totalPages
		) {
			setCurrentPage(totalPages)
		}
	}, [
		openedRunId,
		isPlaceholderData,
		total,
		currentPage,
		totalPages,
		setCurrentPage,
	])

	const showAllRuns = () =>
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				next.delete(TABLE_DETAIL_QUERY_PARAM.RUN)
				return next
			},
			{ replace: true },
		)

	// The run kind rides along so the logs page can tell a cleanup run from a compaction run;
	// the filters, the page and an opened run ride along too so its back link can restore them.
	const handleViewLogs = (run: TableRun) => {
		const params = new URLSearchParams(searchParams)
		params.delete(TABLE_DETAIL_QUERY_PARAM.TAB)
		params.set(RUN_LOGS_TYPE_QUERY_PARAM, run.runType)
		navigate(
			`${getTableDetailPath(table)}/runs/${encodeURIComponent(run.runId)}/logs?${params.toString()}`,
		)
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				{openedRunId ? (
					<div className="flex items-center gap-3 text-sm leading-[22px] text-olake-text-secondary">
						<span>Showing run {openedRunId}</span>
						<Button
							size="small"
							onClick={showAllRuns}
						>
							Show all runs
						</Button>
					</div>
				) : (
					<div className="flex items-center gap-4">
						<Button
							aria-label="Refresh runs"
							icon={<ArrowsClockwiseIcon size={14} />}
							loading={isFetching}
							onClick={() => void refetch()}
						/>
						<FilterChips
							options={RUN_STATUS_FILTER_OPTIONS}
							value={activeFilter}
							onChange={handleFilterChange}
						/>
						{/* Run type: compaction (Lite/Medium/Full) vs cleanup */}
						<div className="border-l border-olake-border pl-4">
							<FilterChips
								options={RUN_TYPE_FILTER_OPTIONS}
								value={activeTypeFilter}
								onChange={handleTypeFilterChange}
							/>
						</div>
					</div>
				)}
				<span className="text-xs leading-5 text-olake-text-tertiary">
					Last {RUNS_RANGE_DAYS} days · click a run for its details
				</span>
			</div>

			{isError && !isRunNotFound ? (
				<PageErrorState
					title="Failed to load runs"
					description="Please check your connection and try again."
					onRetry={() => void refetch()}
				/>
			) : (
				<DataTable
					columns={getColumns({
						onViewLogs: handleViewLogs,
						onCancelRun: run => cancelRun({ ...table, runId: run.runId }),
						cancellingRunId,
					})}
					rows={isError ? [] : runs}
					rowKey={row => row.id}
					loading={isPending}
					className={isFetching && !isPending ? "opacity-60" : undefined}
					minWidth={1040}
					// The height of a full page is held only while there are more pages, so the pager
					// stays put from one page to the next and a short list is not padded out.
					pageSize={totalPages > 1 ? pageSize : undefined}
					// Only a successful run expands: it is the one with an impact and run details.
					isRowClickable={row => row.status === RUN_STATUS.SUCCESS}
					onRowClick={row =>
						setExpandedRunId(current => (current === row.id ? null : row.id))
					}
					expandedRowKey={
						runs.find(
							run =>
								run.id === expandedRunId && run.status === RUN_STATUS.SUCCESS,
						)?.id ?? null
					}
					renderExpandedRow={row => <RunExpandedRow run={row} />}
					expandRowLabel={row => `Details of run ${row.runId}`}
					pagination={
						openedRunId
							? undefined
							: {
									currentPage: Math.min(currentPage, totalPages),
									totalPages,
									onPageChange: setCurrentPage,
								}
					}
					emptyStateConfig={
						openedRunId
							? {
									title: "Run not found",
									subtitle:
										"This run is older than Fusion keeps runs for, or it does not exist.",
								}
							: {
									title: "No runs found",
									subtitle:
										"No runs are available for the selected filter. Try switching filters or refresh.",
									onRefetch: () => void refetch(),
									refetchLabel: "Refresh",
								}
					}
				/>
			)}
		</div>
	)
}

export default RunsTab
