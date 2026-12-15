import clsx from "clsx"

import { RelativeTime } from "@/common/components"

import { LATEST_RUN_SLOTS } from "../constants"
import type { LatestRun, LatestRunsByKind } from "../types"
import { canCancelRun, getRunStatusConfig, isRunInFlight } from "../utils"

type Props = {
	runs: LatestRunsByKind
	// Opens a run in its table's Runs tab.
	onOpenRun?: (runId: string) => void
	// Cancels a run in flight.
	onCancelRun?: (runId: string) => void
	// Run whose cancel is on its way to Fusion.
	cancellingRunId?: string
}

// When the job last ran; a run in flight has no finish time yet. The relative time is drawn
// here, not in the list's mapper, so it counts up while the page stays open.
const getLatestRunNote = (run: LatestRun): React.ReactNode => {
	if (!run) return "never run"
	if (isRunInFlight(run.status)) return run.status.toLowerCase()
	return run.finishTime ? (
		<>
			last run <RelativeTime timestamp={run.finishTime} />
		</>
	) : undefined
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
			const canCancel =
				!!run &&
				!!onCancelRun &&
				canCancelRun(run.status, slot.key === "expiry")

			return (
				<div key={slot.key}>
					{idx > 0 && <div className="border-t border-olake-border" />}
					<div
						className={clsx(
							"relative flex items-start justify-between px-5 py-4",
							canOpen && "hover:bg-olake-surface-subtle",
						)}
					>
						{/* Covers the whole row; a button cannot hold the Cancel button, so that one sits above it. */}
						{canOpen && (
							<button
								type="button"
								title="Open this run"
								aria-label={`Open the latest ${slot.name} run`}
								onClick={() => onOpenRun(run.runId)}
								className="absolute inset-0 cursor-pointer"
							/>
						)}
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
										className={cfg.textClass}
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
									onClick={() => onCancelRun(run.runId)}
									className="relative text-[10px] leading-normal text-olake-error disabled:opacity-50"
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
