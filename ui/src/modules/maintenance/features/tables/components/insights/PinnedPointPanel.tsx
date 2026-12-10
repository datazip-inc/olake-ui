import { Button, Space } from "antd"
import clsx from "clsx"

import { Tag } from "@/common/components"

import type { ChangeTone, FusionHistoryPoint, HealthLimits } from "../../types"
import {
	buildHistoryChangeCards,
	formatCount,
	formatUtcWeekdayTime,
	getCommittedByLabel,
	getHistoryPointTitle,
} from "../../utils"

type Props = {
	point: FusionHistoryPoint
	// The point before this one; what a compaction is compared against.
	previousPoint?: FusionHistoryPoint
	index: number
	total: number
	limits: HealthLimits
	canJumpToPreviousRun: boolean
	canJumpToNextRun: boolean
	onStep: (direction: 1 | -1) => void
	onJumpRun: (direction: 1 | -1) => void
	onOpenRun: (processId: string) => void
}

// Tiers in their colour, a plain change in blue, nothing to notice in grey.
const CHANGE_TONE_CLASS: Record<ChangeTone, string> = {
	healthy: "text-olake-success-text",
	warning: "text-olake-warning-text",
	critical: "text-olake-error-text",
	change: "text-olake-primary",
	muted: "text-olake-text-tertiary",
}

const Fact: React.FC<{ label: string; value: string; mono?: boolean }> = ({
	label,
	value,
	mono,
}) => (
	<div className="flex min-w-0 flex-col gap-1">
		<span className="text-xs leading-[18px] text-olake-text-tertiary">
			{label}
		</span>
		<span
			className={clsx(
				"truncate text-sm leading-[22px] text-olake-text",
				mono && "font-mono text-[13px]",
			)}
		>
			{value}
		</span>
	</div>
)

// Details of the snapshot pinned on the health chart, and what it changed against the one before.
const PinnedPointPanel: React.FC<Props> = ({
	point,
	previousPoint,
	index,
	total,
	limits,
	canJumpToPreviousRun,
	canJumpToNextRun,
	onStep,
	onJumpRun,
	onOpenRun,
}) => {
	const run = point.run
	// Every snapshot is compared with the one before it; a compaction adds its file totals.
	const changeCards = previousPoint
		? buildHistoryChangeCards(previousPoint, point, limits)
		: []

	return (
		// Live, so a screen reader hears the newly pinned snapshot when the pin moves.
		<div
			aria-live="polite"
			className="flex flex-col gap-4 rounded-b-lg border-t border-olake-border-secondary bg-olake-surface-subtle p-5"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
					<span className="text-sm leading-[22px] text-olake-text">
						{getHistoryPointTitle(point)}
					</span>
					<span className="text-sm leading-[22px] text-olake-text-tertiary">
						{formatUtcWeekdayTime(point.ts)} · Point{" "}
						{(index + 1).toLocaleString("en-US")} of{" "}
						{total.toLocaleString("en-US")}
					</span>
					{/* Fusion starts runs only from their crons. */}
					{run && <Tag color="muted">Scheduled</Tag>}
				</div>
				<div className="flex items-center gap-2">
					<Space.Compact size="small">
						<Button
							aria-label="Previous compaction run"
							disabled={!canJumpToPreviousRun}
							onClick={() => onJumpRun(-1)}
						>
							‹‹
						</Button>
						<Button
							disabled={index === 0}
							onClick={() => onStep(-1)}
						>
							‹ Previous
						</Button>
						<Button
							disabled={index === total - 1}
							onClick={() => onStep(1)}
						>
							Next ›
						</Button>
						<Button
							aria-label="Next compaction run"
							disabled={!canJumpToNextRun}
							onClick={() => onJumpRun(1)}
						>
							››
						</Button>
					</Space.Compact>
					{run && (
						<Button
							size="small"
							onClick={() => onOpenRun(run.processId)}
						>
							Open run
						</Button>
					)}
				</div>
			</div>

			<div className="grid grid-cols-2 gap-4 rounded-lg border border-olake-border bg-white px-4 py-3 md:grid-cols-3 xl:grid-cols-[2fr_repeat(5,1fr)]">
				<Fact
					label="Snapshot ID"
					value={point.snapshotId}
					mono
				/>
				<Fact
					label="Operation"
					value={point.operation}
				/>
				<Fact
					label="Committed by"
					value={getCommittedByLabel(point.producer, run?.type)}
				/>
				<Fact
					label="Added files"
					value={formatCount(point.addedFiles)}
				/>
				<Fact
					label="Deleted files"
					value={formatCount(point.deletedFiles)}
				/>
				<Fact
					label="Records"
					value={formatCount(point.records)}
				/>
			</div>

			<div className="flex flex-col gap-2">
				<span className="text-xs leading-[18px] text-olake-text-tertiary">
					{run ? "What this compaction changed" : "What this commit changed"}
					{previousPoint
						? ` · compared with the snapshot before it (point ${index.toLocaleString("en-US")})`
						: " · first snapshot in this range, nothing earlier to compare with"}
				</span>
				{changeCards.length > 0 && (
					// Six cards for a commit, nine for a compaction: three columns fill every row.
					<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
						{changeCards.map(card => (
							<div
								key={card.label}
								className="flex flex-col gap-0.5 rounded-lg border border-olake-border bg-white px-3 py-2.5"
							>
								<span className="text-xs leading-[18px] text-olake-text-tertiary">
									{card.label}
								</span>
								<span className="text-sm leading-[22px] text-olake-text">
									{card.before !== undefined && (
										<span className="text-olake-text-tertiary">
											{card.before} →{" "}
										</span>
									)}
									{card.after}
								</span>
								<span className="text-xs leading-[18px]">
									{card.note.map((part, index) => (
										<span
											key={index}
											className={CHANGE_TONE_CLASS[part.tone]}
										>
											{part.text}
										</span>
									))}
								</span>
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	)
}

export default PinnedPointPanel
