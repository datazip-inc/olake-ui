import { Tooltip } from "antd"
import { useState } from "react"

import {
	DataTable,
	PageErrorState,
	Tag,
	TruncatedText,
} from "@/common/components"
import type { ColumnDef } from "@/common/components"
import { usePaginatedSearch } from "@/common/hooks"

import {
	FILE_SIZE_LABEL_HINT,
	SORT_ORDER,
	TABLE_DETAILS_PAGE_SIZE,
	TABLE_DETAILS_VIEW,
	TABLE_DETAILS_VIEW_OPTIONS,
} from "../../constants"
import {
	useTableFiles,
	useTableSnapshots,
	useTableStructure,
} from "../../hooks"
import type {
	FileSizeLimits,
	SchemaField,
	SortOrder,
	TableDetailsView,
	TableFile,
	TableProperty,
	TableRef,
	TableSnapshot,
} from "../../types"
import FilterChips from "../FilterChips"
import SortableHeader from "../SortableHeader"

type Props = {
	table: TableRef
}

const MONO_CLASS = "font-mono text-[13px] text-olake-text-secondary"

const SCHEMA_COLUMNS: ColumnDef<SchemaField>[] = [
	{ key: "fieldId", header: "Field ID", width: 16, render: row => row.fieldId },
	{
		key: "name",
		header: "Column",
		render: row => (
			<TruncatedText
				text={row.name}
				className={MONO_CLASS}
			/>
		),
	},
	{
		key: "type",
		header: "Type",
		width: 28,
		// A nested type (struct, map, list) can run to hundreds of characters.
		render: row => <TruncatedText text={row.type} />,
	},
	{
		key: "nullability",
		header: "Nullability",
		width: 16,
		render: row => row.nullability,
	},
]

const PROPERTY_COLUMNS: ColumnDef<TableProperty>[] = [
	{
		key: "key",
		header: "Property",
		render: row => (
			<TruncatedText
				text={row.key}
				className={MONO_CLASS}
			/>
		),
	},
	{
		key: "value",
		header: "Value",
		width: 46,
		render: row => <TruncatedText text={row.value} />,
	},
]

// Size sorts the whole list in Fusion; `order` is undefined until the header is clicked.
const getFileColumns = (
	order: SortOrder | undefined,
	onSortBySize: () => void,
): ColumnDef<TableFile>[] => [
	{
		key: "path",
		header: "Path",
		render: row => (
			<TruncatedText
				text={row.path}
				className={MONO_CLASS}
			/>
		),
	},
	{
		key: "content",
		header: "Content",
		width: 20,
		render: row => (
			<div className="flex items-center gap-2">
				<span>{row.content}</span>
				{row.sizeLabel && (
					<Tooltip title={FILE_SIZE_LABEL_HINT[row.sizeLabel]}>
						<span>
							<Tag
								color="muted"
								className="text-xs"
							>
								{row.sizeLabel}
							</Tag>
						</span>
					</Tooltip>
				)}
			</div>
		),
	},
	{
		key: "size",
		header: (
			<SortableHeader
				label="Size"
				active={order !== undefined}
				order={order ?? SORT_ORDER.DESC}
				onClick={onSortBySize}
			/>
		),
		width: 14,
		render: row => row.size,
	},
	{ key: "records", header: "Records", width: 12, render: row => row.records },
]

const SNAPSHOT_COLUMNS: ColumnDef<TableSnapshot>[] = [
	{
		key: "committedAt",
		header: "Committed",
		width: 14,
		render: row => row.committedAt,
	},
	{
		key: "snapshotId",
		header: "Snapshot ID",
		render: row => (
			<TruncatedText
				text={row.snapshotId}
				className="font-mono text-[13px]"
			/>
		),
	},
	{
		key: "operation",
		header: "Operation",
		width: 13,
		render: row => <span className={MONO_CLASS}>{row.operation}</span>,
	},
	{ key: "by", header: "By", width: 15, render: row => row.committedBy },
	{
		key: "addedFiles",
		header: "Added Files",
		width: 10,
		render: row => row.addedFiles,
	},
	{
		key: "deletedFiles",
		header: "Deleted Files",
		width: 10,
		render: row => row.deletedFiles,
	},
	{ key: "records", header: "Records", width: 10, render: row => row.records },
]

const showAll = () => true

// Rows DataTable holds the height of. A full page only while there are more pages, so the pager
// stays put from one page to the next and a short list is not padded out.
const getReservedPageSize = (totalPages: number): number | undefined =>
	totalPages > 1 ? TABLE_DETAILS_PAGE_SIZE : undefined

// Schema and properties arrive whole with /details, so they are paged in the browser.
function ClientPagedTable<TRow>({
	columns,
	rows,
	rowKey,
	loading,
	emptyTitle,
}: {
	columns: ColumnDef<TRow>[]
	rows: TRow[]
	rowKey: (row: TRow) => string
	loading: boolean
	emptyTitle: string
}) {
	const { paginatedRows, currentPage, setCurrentPage, totalPages } =
		usePaginatedSearch<TRow>({
			rows,
			pageSize: TABLE_DETAILS_PAGE_SIZE,
			searchFn: showAll,
		})

	return (
		<DataTable
			columns={columns}
			rows={paginatedRows}
			rowKey={rowKey}
			loading={loading}
			pageSize={getReservedPageSize(totalPages)}
			emptyStateConfig={{ title: emptyTitle }}
			pagination={
				totalPages > 1
					? { currentPage, totalPages, onPageChange: setCurrentPage }
					: undefined
			}
		/>
	)
}

// sizeLimits come from the tab's own /details; undefined until it has loaded.
const FilesView: React.FC<Props & { sizeLimits?: FileSizeLimits }> = ({
	table,
	sizeLimits,
}) => {
	const [page, setPage] = useState(1)
	const [order, setOrder] = useState<SortOrder>()
	const { data, isPending, isPlaceholderData, isError, refetch } =
		useTableFiles(
			{
				catalog: table.catalog,
				database: table.database,
				tableName: table.name,
				page,
				pageSize: TABLE_DETAILS_PAGE_SIZE,
				order,
			},
			sizeLimits,
		)
	const totalPages = Math.max(
		1,
		Math.ceil((data?.total ?? 0) / TABLE_DETAILS_PAGE_SIZE),
	)

	// The first click shows the largest files; after that each click flips the direction.
	const handleSortBySize = () => {
		setPage(1)
		setOrder(current =>
			current === SORT_ORDER.DESC ? SORT_ORDER.ASC : SORT_ORDER.DESC,
		)
	}

	if (isError) {
		return (
			<PageErrorState
				title="Failed to load files"
				description="Please check your connection and try again."
				onRetry={() => void refetch()}
			/>
		)
	}

	return (
		<DataTable
			columns={getFileColumns(order, handleSortBySize)}
			rows={data?.files ?? []}
			rowKey={row => row.id}
			loading={isPending}
			className={isPlaceholderData ? "opacity-60" : undefined}
			pageSize={getReservedPageSize(totalPages)}
			emptyStateConfig={{ title: "No files", subtitle: "This table is empty." }}
			pagination={{ currentPage: page, totalPages, onPageChange: setPage }}
		/>
	)
}

const SnapshotsView: React.FC<Props> = ({ table }) => {
	const [page, setPage] = useState(1)
	const { data, isPending, isPlaceholderData, isError, refetch } =
		useTableSnapshots({
			catalog: table.catalog,
			database: table.database,
			tableName: table.name,
			page,
			pageSize: TABLE_DETAILS_PAGE_SIZE,
		})
	const totalPages = Math.max(
		1,
		Math.ceil((data?.total ?? 0) / TABLE_DETAILS_PAGE_SIZE),
	)

	if (isError) {
		return (
			<PageErrorState
				title="Failed to load snapshots"
				description="Please check your connection and try again."
				onRetry={() => void refetch()}
			/>
		)
	}

	return (
		<DataTable
			columns={SNAPSHOT_COLUMNS}
			rows={data?.snapshots ?? []}
			rowKey={row => row.id}
			loading={isPending}
			className={isPlaceholderData ? "opacity-60" : undefined}
			minWidth={960}
			pageSize={getReservedPageSize(totalPages)}
			emptyStateConfig={{
				title: "No snapshots",
				subtitle: "Nothing has been committed to this table yet.",
			}}
			pagination={{ currentPage: page, totalPages, onPageChange: setPage }}
		/>
	)
}

// Table details tab: schema, properties, live files and snapshot history.
const TableDetailsTab: React.FC<Props> = ({ table }) => {
	const [view, setView] = useState<TableDetailsView>(TABLE_DETAILS_VIEW.SCHEMA)
	const { data: structure, isPending } = useTableStructure(
		table.catalog,
		table.database,
		table.name,
	)

	return (
		<div className="flex flex-col gap-4">
			<FilterChips
				options={TABLE_DETAILS_VIEW_OPTIONS}
				value={view}
				onChange={setView}
			/>
			{view === TABLE_DETAILS_VIEW.SCHEMA && (
				<ClientPagedTable
					columns={SCHEMA_COLUMNS}
					rows={structure?.schema ?? []}
					rowKey={row => row.id}
					loading={isPending}
					emptyTitle="No columns"
				/>
			)}
			{view === TABLE_DETAILS_VIEW.PROPERTIES && (
				<ClientPagedTable
					columns={PROPERTY_COLUMNS}
					rows={structure?.properties ?? []}
					rowKey={row => row.key}
					loading={isPending}
					emptyTitle="No properties"
				/>
			)}
			{view === TABLE_DETAILS_VIEW.FILES && (
				<FilesView
					table={table}
					sizeLimits={structure?.sizeLimits}
				/>
			)}
			{view === TABLE_DETAILS_VIEW.SNAPSHOTS && <SnapshotsView table={table} />}
		</div>
	)
}

export default TableDetailsTab
