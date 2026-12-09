import { ArrowsClockwiseIcon } from "@phosphor-icons/react"
import { Button, Tooltip } from "antd"
import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"

import { DataTable, PageErrorState } from "@/common/components"
import { ErrorLogsModal } from "@/common/components/modals"
import { pluralize } from "@/modules/maintenance/common/utils"
import {
	useCatalogs,
	useCatalogsDatabases,
} from "@/modules/maintenance/features/catalogs/hooks"

import {
	CatalogNotAvailableModal,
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

	// Bulk configure is a mode: checkboxes appear, and a selection can span pages and catalogs.
	const [bulkSelecting, setBulkSelecting] = useState(false)
	const [selectedTables, setSelectedTables] = useState<Table[]>([])
	const [bulkModalOpen, setBulkModalOpen] = useState(false)

	const filters = useTableListFilters()
	const {
		data: catalogs = [],
		isPending: isCatalogsPending,
		isFetching: isCatalogsFetching,
		isError: isCatalogsError,
		refetch: refetchCatalogs,
	} = useCatalogs()
	// The database filter offers the chosen catalogs' databases, or every catalog's when none is
	// chosen. Only known catalogs are asked, so an unknown ?catalog= raises no request error.
	// It is one request per catalog, so nothing is asked until the dropdown is first opened.
	const [databasesOpened, setDatabasesOpened] = useState(false)
	const catalogNames = catalogs.map(catalog => catalog.name)
	const databaseFilter = useCatalogsDatabases(
		filters.catalogs.length > 0
			? filters.catalogs.filter(name => catalogNames.includes(name))
			: catalogNames,
		databasesOpened,
	)
	// A ?catalog= naming no known catalog (an old link, a deleted catalog). Checked only on a
	// settled list, so a catalog created a moment ago is not reported while the list refetches.
	const unknownCatalogs = isCatalogsFetching
		? []
		: filters.catalogs.filter(
				name => !catalogs.some(catalog => catalog.name === name),
			)
	const {
		data,
		isPending: isTablesPending,
		isPlaceholderData,
		isFetching: isTablesFetching,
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
	const total = data?.total ?? 0
	const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

	const columns = getTableColumns({
		sort: filters.sort,
		order: filters.order,
		onSort: filters.toggleSort,
		isTogglePendingFor: maintenance.isPendingFor,
		isTogglePending: maintenance.isPending,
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
		bulkSelecting,
	})

	// The list shrank (or an old URL names a page past the end): go to the last page.
	const { page, setPage } = filters
	useEffect(() => {
		if (!isPlaceholderData && total > 0 && page > totalPages) {
			setPage(totalPages)
		}
	}, [isPlaceholderData, total, page, totalPages, setPage])

	// A refetch of the same page that came back with fewer tables unselects the rows it listed
	// before and no longer does (deleted, or no longer matching). Rows that only moved to another
	// page keep their place in the selection, as do rows picked on other pages or under other
	// filters.
	const queryKey = JSON.stringify(filters.query)
	const lastPageRef = useRef<{
		queryKey: string
		ids: Set<string>
		total: number
	} | null>(null)
	useEffect(() => {
		if (!data || isPlaceholderData) return
		const ids = new Set(data.tables.map(table => table.id))
		const last = lastPageRef.current
		lastPageRef.current = { queryKey, ids, total: data.total }
		if (last?.queryKey !== queryKey || data.total >= last.total) return
		setSelectedTables(previous => {
			const kept = previous.filter(
				table => !last.ids.has(table.id) || ids.has(table.id),
			)
			return kept.length === previous.length ? previous : kept
		})
	}, [data, isPlaceholderData, queryKey])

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
					{/* On a narrow window the buttons move to a row of their own, under the filters. */}
					<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
						<TableListFilterBar
							search={filters.searchInput}
							onSearchChange={filters.setSearchInput}
							catalogOptions={catalogNames}
							isCatalogsPending={isCatalogsPending}
							catalogs={filters.catalogs}
							onCatalogsChange={filters.setCatalogs}
							databaseOptions={databaseFilter.databases}
							isDatabasesLoading={databaseFilter.isLoading}
							databases={filters.databases}
							onDatabasesChange={filters.setDatabases}
							onDatabasesOpen={() => setDatabasesOpened(true)}
							statuses={filters.statuses}
							onStatusesChange={filters.setStatuses}
							optimization={filters.optimization}
							onOptimizationChange={filters.setOptimization}
							source={filters.source}
							onSourceChange={filters.setSource}
						/>
						<div className="ml-auto flex shrink-0 items-center gap-2">
							{/* The list does not refetch by itself: this brings running chips and scores up to date. */}
							<Button
								icon={<ArrowsClockwiseIcon size={16} />}
								loading={isTablesFetching}
								onClick={() => void refetchTables()}
							>
								Refresh Tables
							</Button>
							{bulkSelecting ? (
								<>
									<Button onClick={exitBulkSelection}>Cancel</Button>
									<Tooltip
										title={
											selectedTables.length < MIN_BULK_TABLES
												? `Select ${MIN_BULK_TABLES} or more tables`
												: undefined
										}
									>
										<Button
											type="primary"
											disabled={selectedTables.length < MIN_BULK_TABLES}
											onClick={() => setBulkModalOpen(true)}
										>
											Configure {pluralize(selectedTables.length, "Table")}
										</Button>
									</Tooltip>
								</>
							) : (
								<Button
									type="primary"
									onClick={() => setBulkSelecting(true)}
								>
									Bulk Configure
								</Button>
							)}
						</div>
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
							// A row opens its table, except while rows are being picked for a bulk configure.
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
								...(filters.hasFilters
									? {
											title: "No Tables Found.",
											subtitle: "Try a different search or filter.",
										}
									: {
											title: "No Tables",
											subtitle: "There are no tables in your catalogs yet.",
										}),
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
				// Cancel and Esc only close the modal: the selection stays, so tables can still be
				// added. A save that went through ends the bulk configure.
				onClose={() => setBulkModalOpen(false)}
				onSaved={exitBulkSelection}
				tables={selectedTables}
				onRemoveTable={(table: TableRef) =>
					setSelectedTables(previous =>
						previous.filter(selected => selected.id !== getTableId(table)),
					)
				}
			/>

			{/* Closing drops the unknown names from the filter; known ones stay. */}
			<CatalogNotAvailableModal
				open={unknownCatalogs.length > 0}
				onClose={() => filters.removeCatalogs(unknownCatalogs)}
				catalogName={unknownCatalogs.join(", ")}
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
