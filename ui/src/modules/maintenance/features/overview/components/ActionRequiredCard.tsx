import {
	ArrowDownIcon,
	ArrowRightIcon,
	ListChecksIcon,
} from "@phosphor-icons/react"
import { Button, Spin, Tag as StatusTag } from "antd"

import { Tag, TruncatedText } from "@/common/components"
import {
	HEALTH_PROBLEM_LABEL,
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"
import { formatHealthScore } from "@/modules/maintenance/common/utils"
import { useActionRequiredTables } from "@/modules/maintenance/features/tables/hooks"
import type { Table } from "@/modules/maintenance/features/tables/types"

import { pluralize } from "../utils"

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

const STATUS_TAG_COLOR: Partial<Record<HealthStatus, string>> = {
	[HEALTH_STATUS.CRITICAL]: "error",
	[HEALTH_STATUS.WARNING]: "warning",
}

const ActionRequiredRow: React.FC<{
	table: Table
	onViewTable: (table: Table) => void
}> = ({ table, onViewTable }) => {
	// Fragments and undersized files read as one "Small file" problem.
	const problems = [
		...new Set(table.problems.map(problem => HEALTH_PROBLEM_LABEL[problem])),
	]

	return (
		<div className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.8fr)_auto] items-center gap-6 border-t border-olake-border px-6 py-5">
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
				<StatusTag
					color={STATUS_TAG_COLOR[table.healthStatus]}
					className="m-0 font-medium"
				>
					{HEALTH_STATUS_CONFIG[table.healthStatus].label}
				</StatusTag>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				{problems.map(problem => (
					<StatusTag
						key={problem}
						className="m-0 font-medium"
					>
						{problem}
					</StatusTag>
				))}
			</div>

			<Button
				size="small"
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
							<ArrowDownIcon size={18} />+{remaining.toLocaleString("en-US")}{" "}
							more {remaining === 1 ? "table" : "tables"}
						</button>
					)}
				</>
			)}
		</div>
	)
}

export default ActionRequiredCard
