import clsx from "clsx"

import { LATEST_RUN_SLOTS, RUN_STATUS } from "../constants"
import type { LatestRun, LatestRunsByKind } from "../types"
import { getRunStatusConfig } from "../utils"

type Props = {
	runs: LatestRunsByKind
	// Opens a run in its table's Runs tab.
	onOpenRun?: (runId: string) => void
	// Cancels a run in flight.
	onCancelRun?: (runId: string) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
}

// When the job last ran; a run in flight has no finish time yet.
const getLatestRunNote = (run: LatestRun): string | undefined => {
	if (!run) return "never run"
	if (run.status === RUN_STATUS.RUNNING) return "running"
	return run.lastRun ? `last run ${run.lastRun}` : undefined
}

const LatestRunsPopoverContent: React.FC<Props> = ({
	runs,
	onOpenRun,
	onCancelRun,
	cancellingRunId,
}) => (
	<div className="w-60">
		{LATEST_RUN_SLOTS.map((slot, idx) => {
			const run = runs[slot.key]
			const cfg = run ? getRunStatusConfig(run.status) : null
			const note = getLatestRunNote(run)
			const canOpen = !!run && !!onOpenRun
			// Fusion cannot cancel a cleanup run.
			const canCancel =
				!!run &&
				slot.key !== "expiry" &&
				run.status === RUN_STATUS.RUNNING &&
				!!onCancelRun

			return (
				<div key={slot.key}>
					{idx > 0 && <div className="border-t border-olake-border" />}
					<div
						className={clsx(
							"flex items-start justify-between px-5 py-4",
							canOpen && "cursor-pointer hover:bg-olake-surface-subtle",
						)}
						title={canOpen ? "Open this run" : undefined}
						onClick={canOpen ? () => onOpenRun(run.runId) : undefined}
					>
						<div className="flex flex-col gap-0.5">
							<p className="text-xs font-medium leading-4 text-olake-text">
								{slot.name}
							</p>
							{note && (
								<p className="text-[10px] leading-normal text-olake-text-tertiary">
									{note}
								</p>
							)}
						</div>
						<div className="flex flex-col items-end gap-0.5">
							{cfg && (
								<div className="flex items-center gap-1">
									<cfg.Icon
										size={12}
										className={clsx(cfg.textClass, cfg.iconClass)}
									/>
									<span
										className={clsx(
											"text-xs font-medium leading-5",
											cfg.textClass,
										)}
									>
										{cfg.label}
									</span>
								</div>
							)}
							{canCancel && (
								<button
									type="button"
									disabled={cancellingRunId === run.runId}
									// Cancelling is not opening: the click stops at the button.
									onClick={event => {
										event.stopPropagation()
										onCancelRun(run.runId)
									}}
									className="text-[10px] leading-normal text-olake-error disabled:opacity-50"
								>
									Cancel run
								</button>
							)}
						</div>
					</div>
				</div>
			)
		})}
	</div>
)

export default LatestRunsPopoverContent
