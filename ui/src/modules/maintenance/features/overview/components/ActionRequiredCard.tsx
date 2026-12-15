import {
	ArrowDownIcon,
	ArrowRightIcon,
	ListChecksIcon,
} from "@phosphor-icons/react"
import { Button, Spin, Tag as StatusTag } from "antd"
import clsx from "clsx"

import { Tag, TruncatedText } from "@/common/components"
import { HEALTH_STATUS_CONFIG } from "@/modules/maintenance/common/constants"
import {
	formatHealthScore,
	pluralize,
} from "@/modules/maintenance/common/utils"
import { CHECK_STATUS_HEALTH } from "@/modules/maintenance/features/tables/constants"
import { useActionRequiredTables } from "@/modules/maintenance/features/tables/hooks"
import type {
	HealthCheckStatus,
	Table,
} from "@/modules/maintenance/features/tables/types"

import { HEALTH_PROBLEM_LABEL } from "../constants"

type Props = {
	catalogs: string[]
	// Critical tables, for the badge next to the title.
	criticalCount: number
	// False when no table is Critical or Warning: the list is then not fetched at all.
	hasProblems: boolean
	// True only when there are tables and every one of them is healthy.
	allHealthy: boolean
	onViewAll: () => void
	onViewTable: (table: Table) => void
}

// Columns of the list, shared by its header and its rows. They are separate grids, so the
// actions column has a fixed width rather than its content's.
const ROW_GRID_CLASS =
	"grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.8fr)_112px] items-center gap-6 px-6"

const ActionRequiredRow: React.FC<{
	table: Table
	onViewTable: (table: Table) => void
}> = ({ table, onViewTable }) => {
	// Small and medium files read as one "Small file" tag. Fusion lists problems worst first, so
	// the first problem of a tag carries its worse status.
	const problems = new Map<string, HealthCheckStatus>()
	for (const problem of table.problems) {
		const label = HEALTH_PROBLEM_LABEL[problem.check]
		if (!problems.has(label)) problems.set(label, problem.status)
	}
	const status = HEALTH_STATUS_CONFIG[table.healthStatus]

	return (
		<div className={clsx(ROW_GRID_CLASS, "border-t border-olake-border py-5")}>
			<div className="flex min-w-0 flex-col gap-1.5">
				<div className="flex min-w-0 items-center gap-2">
					<TruncatedText
						text={table.name}
						className="text-base leading-6 text-olake-text"
					/>
					{table.olakeCreated && (
						<span className="shrink-0">
							<Tag>OLake</Tag>
						</span>
					)}
				</div>
				<div className="flex min-w-0 items-center gap-2 text-xs leading-[15px] text-olake-text-tertiary">
					<span className="truncate">{table.catalog}</span>
					<span className="size-1 shrink-0 rounded-full bg-olake-text-disabled" />
					<span className="truncate">{table.database}</span>
				</div>
			</div>

			<div className="flex items-center gap-3">
				<span className="text-base leading-6 text-olake-text">
					{formatHealthScore(table.healthScore)}
				</span>
				{/* Only Critical and Warning tables are listed: their tag colours are antd presets too. */}
				<StatusTag
					color={status.tagColor}
					className="m-0 font-medium"
				>
					{status.label}
				</StatusTag>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				{[...problems].map(([label, problemStatus]) => (
					<StatusTag
						key={label}
						color={
							HEALTH_STATUS_CONFIG[CHECK_STATUS_HEALTH[problemStatus]].tagColor
						}
						className="m-0 font-medium"
					>
						{label}
					</StatusTag>
				))}
			</div>

			<Button
				size="small"
				className="justify-self-center"
				onClick={() => onViewTable(table)}
			>
				View Table
				<ArrowRightIcon size={14} />
			</Button>
		</div>
	)
}

// Critical and Warning tables, worst first, five at a time.
const ActionRequiredCard: React.FC<Props> = ({
	catalogs,
	criticalCount,
	hasProblems,
	allHealthy,
	onViewAll,
	onViewTable,
}) => {
	const {
		data,
		isPending,
		isError,
		refetch,
		isFetchingNextPage,
		hasNextPage,
		fetchNextPage,
	} = useActionRequiredTables(catalogs, hasProblems)

	const tables = data?.tables ?? []
	const remaining = (data?.total ?? 0) - tables.length

	return (
		<div className="flex flex-col overflow-hidden rounded-[14px] border border-olake-border bg-white">
			<div className="flex items-center justify-between gap-4 px-6 pb-4 pt-6">
				<div className="flex min-w-0 flex-col gap-1">
					<div className="flex items-center gap-2">
						<span className="text-base font-medium leading-5 text-olake-text">
							Action Required
						</span>
						{criticalCount > 0 && (
							<StatusTag
								color="error"
								className="m-0 font-medium"
							>
								{pluralize(criticalCount, "Table")} Critical
							</StatusTag>
						)}
					</div>
					<span className="text-sm leading-[18px] text-olake-text-tertiary">
						Worst first, with the problems compaction can fix
					</span>
				</div>
				{hasProblems && (
					<Button onClick={onViewAll}>
						View all
						<ArrowRightIcon size={16} />
					</Button>
				)}
			</div>

			{!hasProblems ? (
				<div className="flex min-h-[268px] flex-col items-center justify-center gap-1 border-t border-olake-border px-6 py-10 text-center">
					<span className="mb-2 flex size-9 items-center justify-center rounded-lg bg-olake-success-bg">
						<ListChecksIcon
							size={20}
							className="text-olake-success"
						/>
					</span>
					<span className="text-base font-medium leading-6 text-olake-text">
						{allHealthy ? "All Tables are healthy" : "No tables need action"}
					</span>
					<span className="text-sm leading-[22px] text-olake-text-tertiary">
						{allHealthy
							? "You have no tables where any actions are required"
							: "No table is Critical or Warning right now"}
					</span>
				</div>
			) : isError && !data ? (
				<div className="flex min-h-[268px] flex-col items-center justify-center gap-1 border-t border-olake-border px-6 py-10 text-center">
					<span className="text-base font-medium leading-6 text-olake-text">
						Failed to load tables
					</span>
					<span className="text-sm leading-[22px] text-olake-text-tertiary">
						Please check your connection and try again.
					</span>
					<Button
						type="primary"
						className="mt-3"
						onClick={() => void refetch()}
					>
						Retry
					</Button>
				</div>
			) : isPending ? (
				<div className="flex min-h-[268px] items-center justify-center border-t border-olake-border">
					<Spin />
				</div>
			) : (
				<>
					<div
						className={clsx(
							ROW_GRID_CLASS,
							"h-12 border-t border-olake-border bg-olake-surface-subtle text-xs font-medium leading-5 text-olake-text-secondary",
						)}
					>
						<span>Table Name</span>
						<span>Health Score</span>
						<span>Tags</span>
						<span className="text-center">Actions</span>
					</div>
					{tables.map(table => (
						<ActionRequiredRow
							key={table.id}
							table={table}
							onViewTable={onViewTable}
						/>
					))}
					{hasNextPage && remaining > 0 && (
						<button
							type="button"
							disabled={isFetchingNextPage}
							onClick={() => void fetchNextPage()}
							className="flex items-center gap-4 border-t border-olake-border px-6 py-5 text-base leading-6 text-olake-primary disabled:opacity-60"
						>
							<ArrowDownIcon size={18} />+{pluralize(remaining, "more table")}
						</button>
					)}
				</>
			)}
		</div>
	)
}

export default ActionRequiredCard
