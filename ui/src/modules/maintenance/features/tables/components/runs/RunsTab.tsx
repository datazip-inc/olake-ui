import { ArrowsClockwiseIcon } from "@phosphor-icons/react"
import { Button } from "antd"
import { isAxiosError } from "axios"
import { useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"

import { DataTable, PageErrorState } from "@/common/components"
import { getRunLogsPath } from "@/modules/maintenance/common/utils"

import RunExpandedRow from "./RunExpandedRow"
import {
	RUN_LOGS_TYPE_QUERY_PARAM,
	RUN_STATUS,
	RUN_STATUS_FILTER_OPTIONS,
	RUN_TYPE_FILTER_OPTIONS,
	RUNS_RANGE_DAYS,
	TABLE_DETAIL_QUERY_PARAM,
} from "../../constants"
import {
	useCancelTableRun,
	usePageClamp,
	useRunHistoryFilters,
	useTableRuns,
} from "../../hooks"
import type { TableRef, TableRun } from "../../types"
import { getReservedPageSize, getRunColumns, getTotalPages } from "../../utils"
import FilterChips from "../FilterChips"

type Props = {
	table: TableRef
}

// Runs tab: compaction and cleanup runs for as long as Fusion keeps them, each expanding to what it did.
const RunsTab: React.FC<Props> = ({ table }) => {
	const navigate = useNavigate()
	const [searchParams] = useSearchParams()
	const [expandedRunId, setExpandedRunId] = useState<string | null>(null)
	const {
		activeFilter,
		activeTypeFilter,
		currentPage,
		setCurrentPage,
		pageSize,
		openedRunId,
		showAllRuns,
		query,
		handleFilterChange,
		handleTypeFilterChange,
	} = useRunHistoryFilters(table)

	const {
		data,
		isPending,
		isFetching,
		isPlaceholderData,
		isError,
		error,
		refetch,
	} = useTableRuns(query)
	const { mutate: cancelRun, cancellingRunId } = useCancelTableRun()

	const runs = data?.runs ?? []
	// Fusion answers 404 for an opened run it no longer keeps; the table says so. Any other
	// failure is a failed request.
	const isRunNotFound =
		!!openedRunId && isAxiosError(error) && error.response?.status === 404
	const total = data?.total ?? 0
	const totalPages = getTotalPages(total, pageSize)

	// The run opened from the chart starts expanded; a new filter or page closes the open row.
	useEffect(() => {
		setExpandedRunId(openedRunId ?? null)
	}, [openedRunId, activeFilter, activeTypeFilter, currentPage])

	// The list shrank (or a URL names a page past the end): go to the last page. An opened run
	// is a list of one and leaves the page for when all runs show again.
	usePageClamp({
		page: currentPage,
		totalPages,
		total,
		setPage: setCurrentPage,
		enabled: !openedRunId && !isPlaceholderData,
	})

	// The run kind rides along so the logs page can tell a cleanup run from a compaction run;
	// the filters, the page and an opened run ride along too so its back link can restore them.
	const handleViewLogs = (run: TableRun) => {
		const params = new URLSearchParams(searchParams)
		params.delete(TABLE_DETAIL_QUERY_PARAM.TAB)
		params.set(RUN_LOGS_TYPE_QUERY_PARAM, run.runType)
		navigate(getRunLogsPath(table, run.runId, params))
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
					columns={getRunColumns({
						onViewLogs: handleViewLogs,
						onCancelRun: run => cancelRun({ ...table, runId: run.runId }),
						cancellingRunId,
					})}
					rows={isError ? [] : runs}
					rowKey={row => row.id}
					loading={isPending}
					className={isFetching && !isPending ? "opacity-60" : undefined}
					minWidth={1040}
					pageSize={getReservedPageSize(totalPages, pageSize)}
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
