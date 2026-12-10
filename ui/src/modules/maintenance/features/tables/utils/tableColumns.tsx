import { QuestionIcon } from "@phosphor-icons/react"
import { Button, Spin, Tooltip } from "antd"
import { Link } from "react-router"

import { Tag, TruncatedText, type ColumnDef } from "@/common/components"
import {
	formatBytes,
	formatHealthScore,
} from "@/modules/maintenance/common/utils"

import {
	HealthStatusTag,
	RunStatusCell,
	SortableHeader,
	StatusSwitch,
} from "../components"
import { TABLE_SORT_KEY } from "../constants"
import type { SortOrder, Table, TableSortKey } from "../types"
import { getTableDetailPath } from "./tableUtils"

export interface TableColumnOptions {
	sort: TableSortKey
	order: SortOrder
	onSort: (key: TableSortKey) => void
	isTogglePendingFor: (table: Table) => boolean
	// Some row's toggle is saving: the other rows' switches wait for it.
	isTogglePending: boolean
	onToggleStatus: (table: Table, enabled: boolean) => void
	onConfigure: (table: Table) => void
	onOpenRun: (table: Table, runId: string) => void
	onCancelRun: (table: Table, runId: string) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
	// Rows are being picked for a bulk configure. The selection is page state, so nothing in a
	// row may leave the page: no table link, no Configure, no opening a run.
	bulkSelecting: boolean
}

export function getTableColumns(opts: TableColumnOptions): ColumnDef<Table>[] {
	const {
		sort,
		order,
		onSort,
		isTogglePendingFor,
		isTogglePending,
		onToggleStatus,
		onConfigure,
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
			key: "maintenance",
			header: "Maintenance",
			width: 10,
			align: "center",
			render: row => (
				<Button
					size="small"
					disabled={bulkSelecting}
					aria-label={`Configure ${row.name}`}
					// The row itself opens the table; this button opens its Configuration tab.
					onClick={event => {
						event.stopPropagation()
						onConfigure(row)
					}}
				>
					Configure
				</Button>
			),
		},
		{
			key: "status",
			header: (
				<div className="flex items-center justify-center gap-1">
					<span>Status</span>
					<Tooltip title="On when optimization or cleanup is enabled. Turning it off disables both.">
						<QuestionIcon
							size={14}
							className="cursor-help text-olake-text-secondary"
						/>
					</Tooltip>
				</div>
			),
			width: 8,
			align: "center",
			render: row => (
				// A switch never opens the table: its click stops at the cell.
				<div
					className="flex h-6 items-center justify-center"
					onClick={event => event.stopPropagation()}
				>
					{isTogglePendingFor(row) ? (
						<Spin size="small" />
					) : (
						<StatusSwitch
							size="small"
							checked={row.maintenanceEnabled}
							disabled={isTogglePending}
							onChange={enabled => onToggleStatus(row, enabled)}
							aria-label={`Maintenance for ${row.name}`}
						/>
					)}
				</div>
			),
		},
	]
}
