import { Tooltip } from "antd"
import { Link } from "react-router"

import { Tag, TruncatedText, type ColumnDef } from "@/common/components"
import {
	formatBytes,
	formatHealthScore,
} from "@/modules/maintenance/common/utils"

import {
	HealthStatusTag,
	MaintenanceStatusLabel,
	RunStatusCell,
	SortableHeader,
} from "../components"
import { TABLE_SORT_KEY } from "../constants"
import type { SortOrder, Table, TableSortKey } from "../types"
import { getTableDetailPath } from "./tableUtils"

export interface TableColumnOptions {
	sort: TableSortKey
	order: SortOrder
	onSort: (key: TableSortKey) => void
	onOpenRun: (table: Table, runId: string) => void
	onCancelRun: (table: Table, runId: string) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
	// Rows are being picked for a bulk configure. The selection is page state, so nothing in a
	// row may leave the page: no table link, no opening a run.
	bulkSelecting: boolean
}

export function getTableColumns(opts: TableColumnOptions): ColumnDef<Table>[] {
	const {
		sort,
		order,
		onSort,
		onOpenRun,
		onCancelRun,
		cancellingRunId,
		bulkSelecting,
	} = opts

	return [
		{
			key: "name",
			header: "Table",
			render: row => (
				<div className="flex min-w-0 items-center gap-2">
					{bulkSelecting ? (
						<TruncatedText
							text={row.name}
							className="text-sm leading-6 text-olake-text"
						/>
					) : (
						// A real link: keyboard, Cmd/middle-click and copy-link work; the row's own click is skipped.
						<Link
							to={getTableDetailPath(row)}
							onClick={event => event.stopPropagation()}
							className="min-w-0 text-olake-text hover:text-olake-primary"
						>
							<TruncatedText
								text={row.name}
								className="text-sm leading-6"
							/>
						</Link>
					)}
					{row.olakeCreated && (
						<span className="shrink-0">
							<Tag>OLake</Tag>
						</span>
					)}
				</div>
			),
		},
		{
			key: "health",
			header: "Health",
			width: 11,
			render: row => <HealthStatusTag status={row.healthStatus} />,
		},
		{
			key: "healthScore",
			header: (
				<SortableHeader
					label="Health Score"
					active={sort === TABLE_SORT_KEY.HEALTH_SCORE}
					order={order}
					onClick={() => onSort(TABLE_SORT_KEY.HEALTH_SCORE)}
				/>
			),
			width: 11,
			align: "center",
			render: row =>
				row.healthScore === null ? (
					<span className="text-olake-text-tertiary">
						{formatHealthScore(null)}
					</span>
				) : (
					formatHealthScore(row.healthScore)
				),
		},
		{
			key: "namespace",
			header: "Namespace",
			width: 14,
			align: "center",
			render: row => (
				<Tooltip title={`${row.catalog} · ${row.database}`}>
					<span className="block min-w-0 truncate">{row.database}</span>
				</Tooltip>
			),
		},
		{
			key: "size",
			header: (
				<SortableHeader
					label="Size"
					active={sort === TABLE_SORT_KEY.DATA_SIZE}
					order={order}
					onClick={() => onSort(TABLE_SORT_KEY.DATA_SIZE)}
				/>
			),
			width: 9,
			render: row => formatBytes(row.dataSize),
		},
		{
			key: "lastRunStatus",
			header: "Last Run Status",
			width: 16,
			align: "center",
			render: row => (
				<RunStatusCell
					runs={row.lastRuns}
					onOpenRun={bulkSelecting ? undefined : runId => onOpenRun(row, runId)}
					onCancelRun={runId => onCancelRun(row, runId)}
					cancellingRunId={cancellingRunId}
				/>
			),
		},
		{
			key: "status",
			header: "Status",
			width: 9,
			align: "center",
			render: row => (
				<MaintenanceStatusLabel
					active={row.maintenanceActive}
					className="h-6 gap-1.5 rounded-full px-2 text-xs leading-5"
				/>
			),
		},
	]
}
