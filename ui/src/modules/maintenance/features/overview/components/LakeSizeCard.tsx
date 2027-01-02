import clsx from "clsx"

import { pluralize, splitBytes } from "@/modules/maintenance/common/utils"
import { useCleanupOnlyCount } from "@/modules/maintenance/features/tables/hooks"

import type { OverviewSummary } from "../types"

type Props = {
	summary: OverviewSummary
	// Catalogs the page is narrowed to; empty means every catalog.
	catalogs: string[]
}

// Total data size of the lake, with the catalogs and tables it spans.
const LakeSizeCard: React.FC<Props> = ({ summary, catalogs }) => {
	const { value, unit } = splitBytes(summary.totalSize)
	const { data: cleanupOnly } = useCleanupOnlyCount(
		catalogs,
		summary.compactionOff,
	)
	// Compaction or cleanup on, the same rule as the Tables list's "Active".
	const maintenanceOn =
		summary.tableCount - summary.compactionOff + (cleanupOnly ?? 0)

	return (
		<div className="flex min-h-[260px] flex-col overflow-hidden rounded-[14px] border border-olake-border bg-white">
			<div className="flex flex-col gap-1 border-b border-olake-border px-6 pb-4 pt-6">
				<span className="text-base font-medium leading-5 text-olake-text">
					Lake Size
				</span>
				<span className="text-sm leading-[18px] text-olake-text-tertiary">
					{catalogs.length > 0
						? "Across the selected catalogs"
						: "Across all connected catalogs"}
				</span>
			</div>
			<div className="flex flex-1 flex-col justify-between px-6 pb-6 pt-7">
				<p className="flex items-baseline gap-[11px] text-[40px] leading-[48px] text-olake-text">
					<span className="font-medium">{value}</span>
					<span className="font-light">{unit}</span>
				</p>
				<div className="flex flex-col gap-3">
					<p className="flex items-center gap-2 text-sm leading-[18px] text-olake-text-tertiary">
						<span>{pluralize(summary.catalogCount, "Catalog")}</span>
						<span className="size-1 rounded-full bg-olake-text-disabled" />
						<span>{pluralize(summary.tableCount, "Table")}</span>
					</p>
					{/* Hidden, with its space kept, until the count is known. */}
					<p
						className={clsx(
							"flex items-center gap-[7px] text-sm leading-[18px] text-olake-success-text",
							cleanupOnly === undefined && "invisible",
						)}
					>
						<span className="size-2.5 rounded-full bg-olake-success ring-2 ring-olake-success/20" />
						{pluralize(maintenanceOn, "table")} with maintenance on
					</p>
				</div>
			</div>
		</div>
	)
}

export default LakeSizeCard
