import { Button, Tooltip } from "antd"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router"

import { DataTable, PageErrorState } from "@/common/components"
import { ErrorLogsModal } from "@/common/components/modals"
import { useCatalogs } from "@/modules/maintenance/features/catalogs/hooks"

import {
	ConfigureOptimizationModalBulk,
	TableEmptyState,
	TableListFilterBar,
} from "../components"
import {
	MIN_BULK_TABLES,
	PAGE_SIZE,
	TABLE_DETAIL_QUERY_PARAM,
	TABLE_DETAIL_TAB,
} from "../constants"
import {
	useCancelTableRun,
	useMaintenanceToggle,
	useTableList,
	useTableListFilters,
} from "../hooks"
import type { Table, TableRef } from "../types"
import { getTableColumns, getTableDetailPath, getTableId } from "../utils"

const EMPTY_TABLES: Table[] = []

const Tables: React.FC = () => {
	const navigate = useNavigate()

	// Bulk edit is a mode: checkboxes appear, and a selection can span pages and catalogs.
	const [bulkSelecting, setBulkSelecting] = useState(false)
	const [selectedTables, setSelectedTables] = useState<Table[]>([])
	const [bulkModalOpen, setBulkModalOpen] = useState(false)

	const filters = useTableListFilters()
	const {
		data: catalogs = [],
		isPending: isCatalogsPending,
		isError: isCatalogsError,
		refetch: refetchCatalogs,
	} = useCatalogs()
	const {
		data,
		isPending: isTablesPending,
		isPlaceholderData,
		isError: isTablesError,
		refetch: refetchTables,
	} = useTableList(filters.query)
	const maintenance = useMaintenanceToggle()
	const {
		mutate: cancelRun,
		isPending: isCancelPending,
		variables: cancelVariables,
	} = useCancelTableRun()
	const cancellingRunId = isCancelPending ? cancelVariables?.runId : undefined

	const tables = data?.tables ?? EMPTY_TABLES
	const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE))

	const columns = getTableColumns({
		sort: filters.sort,
		order: filters.order,
		onSort: filters.toggleSort,
		isTogglePendingFor: maintenance.isPendingFor,
		onToggleStatus: ({ catalog, database, name }, enabled) =>
			maintenance.toggle({ catalog, database, name, enabled }),
		onConfigure: table =>
			navigate(
				getTableDetailPath(table, {
					[TABLE_DETAIL_QUERY_PARAM.TAB]: TABLE_DETAIL_TAB.CONFIGURATION,
				}),
			),
		onOpenRun: (table, runId) =>
			navigate(
				getTableDetailPath(table, {
					[TABLE_DETAIL_QUERY_PARAM.TAB]: TABLE_DETAIL_TAB.RUNS,
					[TABLE_DETAIL_QUERY_PARAM.RUN]: runId,
				}),
			),
		onCancelRun: ({ catalog, database, name }, runId) =>
			cancelRun({ catalog, database, name, runId }),
		cancellingRunId,
	})

	// The list shrank (or an old URL names a page past the end): go to the last page.
	const { page, setPage } = filters
	const total = data?.total ?? 0
	useEffect(() => {
		if (!isPlaceholderData && total > 0 && page > totalPages) {
			setPage(totalPages)
		}
	}, [isPlaceholderData, total, page, totalPages, setPage])

	// Keeps rows picked on other pages: only the current page's rows are added or dropped.
	const handleSelectionChange = (keys: string[]) => {
		const picked = new Set(keys)
		setSelectedTables(previous => [
			...previous.filter(table => picked.has(table.id)),
			...tables.filter(
				table =>
					picked.has(table.id) &&
					!previous.some(selected => selected.id === table.id),
			),
		])
	}

	const exitBulkSelection = () => {
		setBulkSelecting(false)
		setBulkModalOpen(false)
		setSelectedTables([])
	}

	if (isCatalogsError) {
		return (
			<div className="min-h-full bg-white px-6 pt-6">
				<PageErrorState
					title="Failed to load catalogs"
					description="Please check your connection and try again."
					onRetry={() => void refetchCatalogs()}
				/>
			</div>
		)
	}

	if (!isCatalogsPending && catalogs.length === 0) {
		return <TableEmptyState />
	}

	return (
		<>
			<div className="min-h-full bg-white">
				<div className="border-b border-olake-border px-6 pb-6 pt-6">
					<h1 className="text-xl font-medium leading-7 text-olake-heading-strong">
						All Tables
					</h1>
					<p className="mt-1 text-sm leading-[22px] text-olake-heading-strong">
						Health and maintenance of every Iceberg table across your catalogs
					</p>
				</div>

				<div className="flex flex-col gap-6 px-6 pt-8">
					<div className="flex items-center justify-between gap-4">
						<TableListFilterBar
							search={filters.searchInput}
							onSearchChange={filters.setSearchInput}
							catalogOptions={catalogs.map(catalog => catalog.name)}
							isCatalogsPending={isCatalogsPending}
							catalogs={filters.catalogs}
							onCatalogsChange={filters.setCatalogs}
							statuses={filters.statuses}
							onStatusesChange={filters.setStatuses}
							optimization={filters.optimization}
							onOptimizationChange={filters.setOptimization}
							source={filters.source}
							onSourceChange={filters.setSource}
						/>
						{bulkSelecting ? (
							<div className="flex shrink-0 items-center gap-2">
								<Button onClick={exitBulkSelection}>Cancel</Button>
								<Tooltip
									title={
										selectedTables.length < MIN_BULK_TABLES
											? "Select 2 or more tables"
											: undefined
									}
								>
									<Button
										type="primary"
										disabled={selectedTables.length < MIN_BULK_TABLES}
										onClick={() => setBulkModalOpen(true)}
									>
										Configure {selectedTables.length} Tables
									</Button>
								</Tooltip>
							</div>
						) : (
							<Button
								type="primary"
								className="shrink-0"
								onClick={() => setBulkSelecting(true)}
							>
								Bulk Edit
							</Button>
						)}
					</div>

					{isTablesError ? (
						<PageErrorState
							title="Failed to load tables"
							description="Please check your connection and try again."
							onRetry={() => void refetchTables()}
						/>
					) : (
						<DataTable
							columns={columns}
							rows={tables}
							rowKey={row => row.id}
							// A row opens its table, except while rows are being picked for a bulk edit.
							onRowClick={
								bulkSelecting
									? undefined
									: row => navigate(getTableDetailPath(row))
							}
							checkboxSelection={bulkSelecting}
							selectedRowKeys={selectedTables.map(table => table.id)}
							onSelectionChange={handleSelectionChange}
							loading={isTablesPending}
							className={isPlaceholderData ? "opacity-60" : undefined}
							minWidth={960}
							emptyStateConfig={{
								title: "No Tables Found.",
								subtitle: "Try a different search or filter.",
								onRefetch: () => void refetchTables(),
							}}
							pagination={{
								currentPage: Math.min(filters.page, totalPages),
								totalPages,
								onPageChange: filters.setPage,
							}}
						/>
					)}
				</div>
			</div>

			<ConfigureOptimizationModalBulk
				open={bulkModalOpen}
				onClose={exitBulkSelection}
				tables={selectedTables}
				onRemoveTable={(table: TableRef) =>
					setSelectedTables(previous =>
						previous.filter(selected => selected.id !== getTableId(table)),
					)
				}
			/>

			<ErrorLogsModal
				open={maintenance.errorLogs !== null}
				onClose={maintenance.clearError}
				title="Failed to update maintenance configuration"
				error={(maintenance.errorLogs ?? []).join("\n")}
				onAction={maintenance.retry}
				actionButtonText="Retry"
			/>
		</>
	)
}

export default Tables
