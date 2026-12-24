import { ArrowRightIcon } from "@phosphor-icons/react"
import clsx from "clsx"

import {
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"
import { pluralize } from "@/modules/maintenance/common/utils"

import type { OverviewSummary } from "../types"

type Props = {
	summary: OverviewSummary
	onSelectStatus: (status: HealthStatus) => void
}

// Tiers left to right, worst first. A tier with tables in it is tinted and coloured: the count in
// the tier's colour, the label in its darker text shade.
const TIERS: Array<{
	status: HealthStatus
	count: (summary: OverviewSummary) => number
	activeTileClass: string
	activeLabelClass: string
}> = [
	{
		status: HEALTH_STATUS.CRITICAL,
		count: summary => summary.critical,
		activeTileClass: "bg-olake-error-bg/50",
		activeLabelClass: "text-olake-error-text",
	},
	{
		status: HEALTH_STATUS.WARNING,
		count: summary => summary.warning,
		activeTileClass: "bg-olake-warning/[0.07]",
		activeLabelClass: "text-olake-warning-text",
	},
	{
		status: HEALTH_STATUS.HEALTHY,
		count: summary => summary.healthy,
		activeTileClass: "bg-olake-success-bg/50",
		activeLabelClass: "text-olake-success-text",
	},
]

// Tables per health tier: one tile per tier that opens the filtered table list.
const TableHealthCard: React.FC<Props> = ({ summary, onSelectStatus }) => (
	<div className="flex min-h-[260px] flex-col overflow-hidden rounded-[14px] border border-olake-border bg-white">
		<div className="flex flex-col gap-1 px-6 pb-4 pt-6">
			<span className="text-base font-medium leading-5 text-olake-text">
				Table Health
			</span>
			<span className="text-sm leading-[18px] text-olake-text-tertiary">
				{pluralize(summary.tableCount, "table")}
				{summary.compactionOff > 0 &&
					`, including ${summary.compactionOff.toLocaleString("en-US")} with compaction off`}
				{summary.notChecked > 0 &&
					` · ${summary.notChecked.toLocaleString("en-US")} not checked yet`}
			</span>
		</div>

		<div className="grid flex-1 grid-cols-3 divide-x divide-olake-border border-t border-olake-border">
			{TIERS.map(tier => {
				const count = tier.count(summary)
				const config = HEALTH_STATUS_CONFIG[tier.status]
				const active = count > 0
				return (
					<button
						key={tier.status}
						type="button"
						onClick={() => onSelectStatus(tier.status)}
						aria-label={pluralize(count, `${config.label} table`)}
						className={clsx(
							"group flex flex-col justify-between px-6 pb-5 pt-6 text-left transition-colors hover:bg-olake-surface-subtle",
							active && tier.activeTileClass,
						)}
					>
						<span
							className={clsx(
								"text-[32px] font-medium leading-10",
								active ? config.textClass : "text-olake-text",
							)}
						>
							{count.toLocaleString("en-US")}
						</span>
						<span className="flex w-full items-center justify-between">
							<span className="flex items-center gap-1">
								{active && (
									<span
										className={clsx("size-2.5 rounded-full", config.dotClass)}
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

export default TableHealthCard
