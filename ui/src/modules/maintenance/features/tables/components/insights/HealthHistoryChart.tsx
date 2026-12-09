import { useId, useMemo, useRef, useState } from "react"

import { useElementWidth } from "@/common/hooks"
import { pluralize } from "@/modules/maintenance/common/utils"

import HealthChartMarker from "./HealthChartMarker"
import HealthChartTooltip from "./HealthChartTooltip"
import type {
	FusionHistoryPoint,
	HealthLimits,
	HealthMetric,
	HistoryRangeDays,
} from "../../types"
import {
	buildStepPath,
	findNearestPointIndex,
	getChartBands,
	getChartScale,
	getChartSeries,
	getChartThresholds,
	getChartTimeDomain,
	getChartTimeTicks,
	type ChartBand,
} from "../../utils"

const BAND_FILL_CLASS: Record<ChartBand["tier"], string> = {
	healthy: "fill-olake-healthy-band",
	warning: "fill-olake-warning-band",
	critical: "fill-olake-critical-band",
}

type Props = {
	points: FusionHistoryPoint[]
	// Indexes of the points committed by a compaction run.
	runIndexes: number[]
	metric: HealthMetric
	limits: HealthLimits
	days: HistoryRangeDays
	// When the points were fetched: the "now" the time axis ends at.
	fetchedAt: number
	showRuns: boolean
	pinnedIndex: number | null
	onPin: (index: number) => void
}

const CHART_HEIGHT = 420
const MARGIN = { top: 16, right: 20, bottom: 32, left: 48 }

// Step-line chart of the health score, or of one check, at every checked snapshot.
const HealthHistoryChart: React.FC<Props> = ({
	points,
	runIndexes,
	metric,
	limits,
	days,
	fetchedAt,
	showRuns,
	pinnedIndex,
	onPin,
}) => {
	const containerRef = useRef<HTMLDivElement>(null)
	// The SVG is drawn at the container's real size.
	const width = useElementWidth(containerRef)
	// Clip of the lines and markers. While the range changes, the previous range's points are
	// still drawn and fall left of the plot, over the value labels. Only the plot's left edge
	// cuts: a marker on the top, bottom or newest value stays whole.
	const clipId = useId()
	const [hoverIndex, setHoverIndex] = useState<number | null>(null)
	// Hovering a different range or view must not leave an index from the old one behind. Reset
	// while rendering, not in an effect, so the stale hover is never painted.
	const [hoverPoints, setHoverPoints] = useState(points)
	if (hoverPoints !== points) {
		setHoverPoints(points)
		setHoverIndex(null)
	}

	const innerWidth = Math.max(width - MARGIN.left - MARGIN.right, 0)
	const innerHeight = CHART_HEIGHT - MARGIN.top - MARGIN.bottom

	const geometry = useMemo(() => {
		const series = getChartSeries(metric)
		const thresholds = getChartThresholds(metric, limits)
		const scale = getChartScale(metric, points, series, thresholds)
		const bands = getChartBands(metric, limits, scale)
		const domain = getChartTimeDomain(points, days, fetchedAt)
		const [start, end] = domain
		const toX = (ts: number) =>
			MARGIN.left + ((ts - start) / (end - start)) * innerWidth
		const toY = (value: number) =>
			MARGIN.top +
			(1 - (value - scale.min) / (scale.max - scale.min)) * innerHeight

		return {
			series,
			thresholds,
			bands,
			scale,
			start,
			end,
			toX,
			toY,
			timeTicks: getChartTimeTicks(domain, days),
			paths: series.map(line =>
				buildStepPath(points, line.getValue, toX, toY, end),
			),
		}
	}, [metric, limits, points, days, fetchedAt, innerWidth, innerHeight])

	const {
		series,
		thresholds,
		bands,
		scale,
		start,
		end,
		toX,
		toY,
		timeTicks,
		paths,
	} = geometry

	// Index of the drawn point nearest to the pointer; null when the plot shows none.
	const getPointIndexAt = (
		event: React.MouseEvent<SVGSVGElement>,
	): number | null => {
		if (innerWidth === 0) return null
		const bounds = event.currentTarget.getBoundingClientRect()
		const ratio = (event.clientX - bounds.left - MARGIN.left) / innerWidth
		const index = findNearestPointIndex(points, start + ratio * (end - start), [
			start,
			end,
		])
		return index < 0 ? null : index
	}

	// A click pins what is under the pointer, not the last hover: a tap never hovers first.
	const handleClick = (event: React.MouseEvent<SVGSVGElement>) => {
		const index = getPointIndexAt(event)
		if (index !== null) onPin(index)
	}

	const hoverPoint = hoverIndex === null ? undefined : points[hoverIndex]
	const pinnedPoint = pinnedIndex === null ? undefined : points[pinnedIndex]

	// Y of each series' value at a point, for the point's marker.
	const getMarkerDots = (point: FusionHistoryPoint) =>
		series.map(line => ({ key: line.key, y: toY(line.getValue(point)) }))

	return (
		<div
			ref={containerRef}
			className="relative w-full"
			style={{ height: CHART_HEIGHT }}
		>
			{width > 0 && (
				<svg
					width={width}
					height={CHART_HEIGHT}
					role="img"
					aria-label={`${series.map(line => line.label).join(" and ")} over the last ${pluralize(days, "day")}`}
					className={points.length > 0 ? "cursor-crosshair" : undefined}
					onMouseMove={event => setHoverIndex(getPointIndexAt(event))}
					onMouseLeave={() => setHoverIndex(null)}
					onClick={handleClick}
				>
					<defs>
						<clipPath id={clipId}>
							<rect
								x={MARGIN.left}
								y={0}
								width={innerWidth + MARGIN.right}
								height={CHART_HEIGHT}
							/>
						</clipPath>
					</defs>

					{/* Tier bands behind everything else */}
					{bands.map(band => (
						<rect
							key={band.tier}
							x={MARGIN.left}
							width={innerWidth}
							y={toY(band.to)}
							height={toY(band.from) - toY(band.to)}
							className={BAND_FILL_CLASS[band.tier]}
						/>
					))}

					{/* Horizontal grid and value labels */}
					{scale.ticks.map(tick => (
						<g key={tick.value}>
							<line
								x1={MARGIN.left}
								x2={MARGIN.left + innerWidth}
								y1={toY(tick.value)}
								y2={toY(tick.value)}
								className="stroke-olake-border-secondary"
							/>
							<text
								x={MARGIN.left - 12}
								y={toY(tick.value)}
								dy="0.35em"
								textAnchor="end"
								className="fill-olake-text-tertiary text-xs"
							>
								{tick.label}
							</text>
						</g>
					))}

					{/* Day or hour labels */}
					{timeTicks.map(tick => (
						<text
							key={tick.value}
							x={toX(tick.value)}
							y={CHART_HEIGHT - 8}
							textAnchor="middle"
							className="fill-olake-text-tertiary text-xs"
						>
							{tick.label}
						</text>
					))}

					{/* Limit lines */}
					{thresholds.map(threshold => (
						<line
							key={threshold.label}
							x1={MARGIN.left}
							x2={MARGIN.left + innerWidth}
							y1={toY(threshold.value)}
							y2={toY(threshold.value)}
							className="stroke-olake-border"
						/>
					))}

					<g clipPath={`url(#${clipId})`}>
						{/* One step line per series; the second one is lighter and dashed */}
						{series.map((line, index) => (
							<path
								key={line.key}
								d={paths[index]}
								fill="none"
								strokeWidth={1.5}
								strokeLinejoin="round"
								strokeDasharray={line.secondary ? "5 3" : undefined}
								className={
									line.secondary
										? "stroke-olake-icon-muted"
										: "stroke-olake-body"
								}
							/>
						))}

						{/* Snapshots committed by a compaction run */}
						{showRuns &&
							runIndexes.map(index => (
								<circle
									key={points[index].snapshotId}
									cx={toX(points[index].ts)}
									cy={toY(series[0].getValue(points[index]))}
									r={4}
									className="fill-olake-primary stroke-white"
									strokeWidth={1.5}
								/>
							))}
					</g>

					{/* Limit names, drawn over the lines they would otherwise sit behind */}
					{thresholds.map(threshold => (
						<text
							key={threshold.label}
							x={MARGIN.left + 6}
							y={toY(threshold.value) - 6}
							// A surface-coloured outline keeps the label readable where a line crosses it.
							stroke="white"
							strokeWidth={4}
							paintOrder="stroke"
							className="fill-olake-text-secondary text-[11px]"
						>
							{threshold.label}
						</text>
					))}

					{pinnedPoint && (
						<HealthChartMarker
							x={toX(pinnedPoint.ts)}
							dots={getMarkerDots(pinnedPoint)}
							top={MARGIN.top}
							height={innerHeight}
							clipId={clipId}
							variant="pinned"
						/>
					)}
					{hoverPoint && hoverIndex !== pinnedIndex && (
						<HealthChartMarker
							x={toX(hoverPoint.ts)}
							dots={getMarkerDots(hoverPoint)}
							top={MARGIN.top}
							height={innerHeight}
							clipId={clipId}
							variant="hover"
						/>
					)}
				</svg>
			)}

			{points.length === 0 && (
				<div className="absolute inset-0 flex items-center justify-center text-sm leading-[22px] text-olake-text-tertiary">
					No health checks in this range yet
				</div>
			)}

			{hoverPoint && hoverIndex !== null && (
				<HealthChartTooltip
					point={hoverPoint}
					previous={points[hoverIndex - 1]}
					index={hoverIndex}
					limits={limits}
					isPinned={hoverIndex === pinnedIndex}
					x={toX(hoverPoint.ts)}
					chartWidth={width}
				/>
			)}
		</div>
	)
}

export default HealthHistoryChart
