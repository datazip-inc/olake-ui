import { Checkbox, Select, Spin } from "antd"
import { useState } from "react"

import HealthHistoryChart from "./HealthHistoryChart"
import PinnedPointPanel from "./PinnedPointPanel"
import {
	DEFAULT_HISTORY_RANGE_DAYS,
	HEALTH_METRIC,
	HEALTH_METRIC_CONFIG,
	HEALTH_METRIC_OPTIONS,
	HISTORY_RANGE_OPTIONS,
} from "../../constants"
import { useTableHealthHistory } from "../../hooks"
import type { HealthMetric, HistoryRangeDays } from "../../types"
import {
	findAdjacentRunIndex,
	getChartSeries,
	getPinnedPointIndex,
} from "../../utils"
import FilterChips from "../FilterChips"

type Props = {
	catalog: string
	database: string
	tableName: string
	onOpenRun: (processId: string) => void
	onViewRuns: () => void
}

const LegendLine: React.FC<{ label: string; dashed: boolean }> = ({
	label,
	dashed,
}) => (
	<span className="inline-flex items-center gap-2">
		<svg
			width={18}
			height={2}
			aria-hidden
		>
			<line
				x1={0}
				x2={18}
				y1={1}
				y2={1}
				strokeWidth={2}
				strokeDasharray={dashed ? "5 3" : undefined}
				className={dashed ? "stroke-olake-icon-muted" : "stroke-olake-body"}
			/>
		</svg>
		{label}
	</span>
)

// "Health over time": the score or one check at every checked snapshot, with the pinned snapshot's details.
const HealthHistoryCard: React.FC<Props> = ({
	catalog,
	database,
	tableName,
	onOpenRun,
	onViewRuns,
}) => {
	const [metric, setMetric] = useState<HealthMetric>(HEALTH_METRIC.SCORE)
	const [days, setDays] = useState<HistoryRangeDays>(DEFAULT_HISTORY_RANGE_DAYS)
	const [showRuns, setShowRuns] = useState(true)
	// Pinned by snapshot, not index, so new points (a range change or a refresh) never pin
	// whatever snapshot now sits at the old index.
	const [pinnedSnapshotId, setPinnedSnapshotId] = useState<string | null>(null)

	const {
		data: history,
		isPending,
		isFetching,
		isError,
		dataUpdatedAt,
	} = useTableHealthHistory(catalog, database, tableName, days)

	// When the points on screen were fetched: the "now" of the chart's time axis, so the axis
	// moves only when the data does. The previous range's points, kept on screen while a new
	// range loads, carry no fetch time (0), so the last real one stays.
	const [fetchedAt, setFetchedAt] = useState(0)
	if (dataUpdatedAt > 0 && dataUpdatedAt !== fetchedAt) {
		setFetchedAt(dataUpdatedAt)
	}

	const points = history?.points
	const runIndexes = history?.runIndexes

	const pinnedIndex = getPinnedPointIndex(history, pinnedSnapshotId)

	const pinnedPoint =
		points && pinnedIndex !== null ? points[pinnedIndex] : undefined

	const pin = (index: number) => {
		if (points?.[index]) setPinnedSnapshotId(points[index].snapshotId)
	}

	const step = (direction: 1 | -1) => {
		if (!points || pinnedIndex === null) return
		const next = pinnedIndex + direction
		if (next >= 0 && next < points.length) pin(next)
	}

	const jumpRun = (direction: 1 | -1) => {
		if (!runIndexes || pinnedIndex === null) return
		const next = findAdjacentRunIndex(runIndexes, pinnedIndex, direction)
		if (next >= 0) pin(next)
	}

	const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
		// Cmd, Ctrl and Alt with an arrow belong to the browser (Back, Forward). Shift is ours.
		if (event.metaKey || event.ctrlKey || event.altKey) return
		event.preventDefault()
		// A key pressed on a button of the pinned panel moves the focus to the region first: the
		// step can disable or remove that button, which would drop the focus to the page.
		if (event.target !== event.currentTarget) {
			event.currentTarget.focus({ preventScroll: true })
		}
		const direction = event.key === "ArrowRight" ? 1 : -1
		if (event.shiftKey) jumpRun(direction)
		else step(direction)
	}

	// A button that its own click disables (Previous at the first point, Next at the last, no
	// further run) drops the focus to the page, out of the arrow keys' reach. Once the click has
	// been drawn, the key region takes the focus instead.
	const handleRegionClick = (event: React.MouseEvent<HTMLDivElement>) => {
		const region = event.currentTarget
		const button = (event.target as Element).closest("button")
		if (!button) return
		requestAnimationFrame(() => {
			// The region is taller than the window: taking the focus must not scroll the page.
			if (button.disabled) region.focus({ preventScroll: true })
		})
	}

	return (
		<div className="flex flex-col rounded-lg border border-olake-border bg-white">
			<div className="flex flex-wrap items-center justify-between gap-4 border-b border-olake-border-secondary px-5 py-4">
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="text-[15px] font-medium leading-[22px] text-olake-text">
						Health over time
					</span>
					<span className="text-[13px] leading-5 text-olake-text-tertiary">
						{HEALTH_METRIC_CONFIG[metric].description}
					</span>
				</div>
				<div className="flex items-center gap-2">
					<Select
						value={metric}
						onChange={setMetric}
						options={HEALTH_METRIC_OPTIONS}
						aria-label="Chart metric"
						className="w-[210px]"
					/>
					<FilterChips
						options={HISTORY_RANGE_OPTIONS}
						value={`${days}`}
						onChange={key => setDays(Number(key) as HistoryRangeDays)}
					/>
				</div>
			</div>

			{/* A failed background refetch keeps the chart already on screen. */}
			{isError && !history ? (
				<div className="flex h-56 items-center justify-center text-sm leading-[22px] text-olake-text-tertiary">
					Failed to load the health history. Try again in a moment.
				</div>
			) : isPending || !history ? (
				<div className="flex h-56 items-center justify-center">
					<Spin />
				</div>
			) : (
				// Focusable so the arrow keys can walk the snapshots. It holds the pinned panel too:
				// a key pressed on one of its buttons bubbles up to here.
				<div
					tabIndex={0}
					onKeyDown={handleKeyDown}
					onClick={handleRegionClick}
					className="rounded-b-lg outline-none focus-visible:ring-2 focus-visible:ring-olake-primary/30"
				>
					<div className="flex flex-col gap-3 px-5 py-4">
						<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-xs leading-5 text-olake-text-tertiary">
							<div className="flex items-center gap-2">
								<span>
									<span className="text-olake-text">
										{history.points.length.toLocaleString("en-US")}
									</span>{" "}
									committed snapshots ·
								</span>
								<Checkbox
									checked={showRuns}
									onChange={event => setShowRuns(event.target.checked)}
								>
									<span className="inline-flex items-center gap-1.5 text-xs leading-5 text-olake-text-secondary">
										<span className="size-2 rounded-full bg-olake-primary" />
										{history.runIndexes.length.toLocaleString("en-US")} by
										compaction runs
									</span>
								</Checkbox>
							</div>
							{history.failedRuns > 0 && (
								<span>
									{history.failedRuns.toLocaleString("en-US")} failed{" "}
									{history.failedRuns === 1 ? "run" : "runs"} didn’t commit, so
									they’re not on the graph ·{" "}
									<button
										type="button"
										onClick={onViewRuns}
										className="text-olake-primary"
									>
										View in Runs
									</button>
								</span>
							)}
						</div>

						<div className={isFetching ? "opacity-60" : undefined}>
							<HealthHistoryChart
								points={history.points}
								runIndexes={history.runIndexes}
								metric={metric}
								limits={history.limits}
								days={days}
								fetchedAt={fetchedAt}
								showRuns={showRuns}
								pinnedIndex={pinnedIndex}
								onPin={pin}
							/>
						</div>

						<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-olake-border-secondary pt-3 text-xs leading-5 text-olake-text-secondary">
							<div className="flex flex-wrap items-center gap-x-5 gap-y-1">
								{getChartSeries(metric).map(line => (
									<LegendLine
										key={line.key}
										label={line.label}
										dashed={line.secondary}
									/>
								))}
								<span className="inline-flex items-center gap-2">
									<span className="size-2 rounded-full bg-olake-primary" />
									Compaction run
								</span>
								<span className="inline-flex items-center gap-2">
									<span className="flex size-3 items-center justify-center rounded-full border-2 border-olake-primary">
										<span className="size-1 rounded-full bg-olake-primary" />
									</span>
									Pinned snapshot
								</span>
							</div>
							<span className="text-olake-text-tertiary">
								← → step through snapshots · Shift + ← → jump between compaction
								runs
							</span>
						</div>
					</div>

					{pinnedPoint && pinnedIndex !== null && (
						<PinnedPointPanel
							point={pinnedPoint}
							previousPoint={history.points[pinnedIndex - 1]}
							index={pinnedIndex}
							total={history.points.length}
							limits={history.limits}
							canJumpToPreviousRun={
								findAdjacentRunIndex(history.runIndexes, pinnedIndex, -1) >= 0
							}
							canJumpToNextRun={
								findAdjacentRunIndex(history.runIndexes, pinnedIndex, 1) >= 0
							}
							onStep={step}
							onJumpRun={jumpRun}
							onOpenRun={onOpenRun}
						/>
					)}
				</div>
			)}
		</div>
	)
}

export default HealthHistoryCard
