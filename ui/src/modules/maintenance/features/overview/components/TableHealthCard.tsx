import { ArrowRightIcon } from "@phosphor-icons/react"
import clsx from "clsx"

import {
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"

import type { OverviewSummary } from "../types"
import { pluralize } from "../utils"

type Props = {
	summary: OverviewSummary
	onSelectStatus: (status: HealthStatus) => void
}

// Tiers left to right, worst first. A tier with tables in it is tinted and coloured.
const TIERS: Array<{
	status: HealthStatus
	count: (summary: OverviewSummary) => number
	barClass: string
	activeTileClass: string
	activeCountClass: string
	activeLabelClass: string
}> = [
	{
		status: HEALTH_STATUS.CRITICAL,
		count: summary => summary.critical,
		barClass: "bg-olake-error",
		activeTileClass: "bg-olake-error-bg/50",
		activeCountClass: "text-olake-error",
		activeLabelClass: "text-danger-dark",
	},
	{
		status: HEALTH_STATUS.WARNING,
		count: summary => summary.warning,
		barClass: "bg-olake-warning",
		activeTileClass: "bg-olake-warning/[0.07]",
		activeCountClass: "text-olake-warning",
		activeLabelClass: "text-olake-warning",
	},
	{
		status: HEALTH_STATUS.HEALTHY,
		count: summary => summary.healthy,
		barClass: "bg-olake-success",
		activeTileClass: "",
		activeCountClass: "text-olake-text",
		activeLabelClass: "text-olake-text",
	},
]

// Tables per health tier: a proportional bar and one tile per tier that opens the filtered table list.
const TableHealthCard: React.FC<Props> = ({ summary, onSelectStatus }) => {
	const scored = summary.critical + summary.warning + summary.healthy

	return (
		<div className="flex min-h-[260px] flex-col overflow-hidden rounded-[14px] border border-olake-border bg-white">
			<div className="flex flex-col gap-1 px-6 pb-4 pt-6">
				<span className="text-base font-medium leading-5 text-olake-text">
					Table Health
				</span>
				<span className="text-sm leading-[18px] text-olake-text-tertiary">
					{pluralize(summary.tableCount, "table")}
					{summary.compactionOff > 0 &&
						`, including ${summary.compactionOff.toLocaleString("en-US")} with compaction off`}
				</span>
			</div>

			{/* 2px of surface between segments keeps neighbouring tiers apart */}
			<div className="flex h-2 gap-0.5 bg-gray-50">
				{TIERS.map(tier => {
					const count = tier.count(summary)
					return count > 0 ? (
						<div
							key={tier.status}
							className={tier.barClass}
							style={{ width: `${(count / scored) * 100}%` }}
						/>
					) : null
				})}
			</div>

			<div className="grid flex-1 grid-cols-3 divide-x divide-olake-border">
				{TIERS.map(tier => {
					const count = tier.count(summary)
					const config = HEALTH_STATUS_CONFIG[tier.status]
					const active = count > 0
					return (
						<button
							key={tier.status}
							type="button"
							onClick={() => onSelectStatus(tier.status)}
							aria-label={`${count} ${config.label} tables`}
							className={clsx(
								"group flex flex-col justify-between px-6 pb-5 pt-6 text-left transition-colors hover:bg-olake-surface-subtle",
								active && tier.activeTileClass,
							)}
						>
							<span
								className={clsx(
									"text-[32px] font-medium leading-10",
									active ? tier.activeCountClass : "text-olake-text",
								)}
							>
								{count.toLocaleString("en-US")}
							</span>
							<span className="flex w-full items-end justify-between">
								<span className="flex flex-col gap-[3px]">
									<span className="flex items-center gap-1">
										{active && (
											<span
												className={clsx(
													"size-2.5 rounded-full",
													config.dotClass,
												)}
											/>
										)}
										<span
											className={clsx(
												"text-base leading-[22px]",
												active ? tier.activeLabelClass : "text-olake-text",
											)}
										>
											{config.label}
										</span>
									</span>
									<span className="text-xs leading-[15px] text-olake-text-tertiary">
										{config.scoreRange}
									</span>
								</span>
								<ArrowRightIcon
									size={16}
									className="text-olake-text-tertiary transition-transform group-hover:translate-x-0.5"
								/>
							</span>
						</button>
					)
				})}
			</div>
		</div>
	)
}

export default TableHealthCard
