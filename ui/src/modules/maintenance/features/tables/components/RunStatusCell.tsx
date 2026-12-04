import { CircleDashedIcon } from "@phosphor-icons/react"
import { Popover } from "antd"
import clsx from "clsx"

import { Tag } from "@/common/components"

import { LATEST_RUN_SLOTS } from "../constants"
import type { LatestRunsByKind } from "../types"
import { getRunStatusConfig } from "../utils"
import LatestRunsPopoverContent from "./LatestRunsPopoverContent"

type Props = {
	runs: LatestRunsByKind
	onOpenRun?: (runId: string) => void
	onCancelRun?: (runId: string) => void
	cancellingRunId?: string
}

// One chip per job, coloured by how its latest run ended; hovering lists the four runs.
const RunStatusCell: React.FC<Props> = ({
	runs,
	onOpenRun,
	onCancelRun,
	cancellingRunId,
}) => {
	const hasAnyRun = LATEST_RUN_SLOTS.some(slot => runs[slot.key])

	if (!hasAnyRun) {
		return (
			<Tag
				color="muted"
				className="text-xs"
			>
				Not Optimized
			</Tag>
		)
	}

	const tags = (
		<div className="flex items-center justify-center gap-1">
			{LATEST_RUN_SLOTS.map(slot => {
				const run = runs[slot.key]
				if (!run) {
					return (
						<div
							key={slot.key}
							className="inline-flex items-center gap-1 rounded-[20px] bg-olake-surface-muted px-2 py-px"
							aria-label={`${slot.name} — no run`}
						>
							<CircleDashedIcon
								size={16}
								weight="regular"
								className="text-olake-text-disabled"
							/>
							<span className="text-xs font-medium leading-5 text-olake-text-tertiary">
								{slot.tag}
							</span>
						</div>
					)
				}

				const cfg = getRunStatusConfig(run.status)

				return (
					<div
						key={slot.key}
						className={clsx(
							"inline-flex items-center gap-1 rounded-[20px] px-2 py-px",
							cfg.bgClass,
						)}
						aria-label={`${slot.name} — ${cfg.label}`}
					>
						<cfg.Icon
							size={16}
							className={clsx(cfg.textClass, cfg.iconClass)}
						/>
						<span
							className={clsx("text-xs font-medium leading-5", cfg.textClass)}
						>
							{slot.tag}
						</span>
					</div>
				)
			})}
		</div>
	)

	return (
		<Popover
			content={
				// The popover is a React child of the row: its clicks must not open the table.
				<div onClick={event => event.stopPropagation()}>
					<LatestRunsPopoverContent
						runs={runs}
						onOpenRun={onOpenRun}
						onCancelRun={onCancelRun}
						cancellingRunId={cancellingRunId}
					/>
				</div>
			}
			trigger="hover"
			placement="bottomLeft"
			arrow={false}
			styles={{
				body: {
					padding: 0,
					borderRadius: 8,
					boxShadow:
						"0px 6px 16px 0px rgba(0,0,0,0.08), 0px 3px 6px -4px rgba(0,0,0,0.12), 0px 9px 28px 8px rgba(0,0,0,0.05)",
				},
			}}
		>
			{tags}
		</Popover>
	)
}

export default RunStatusCell
