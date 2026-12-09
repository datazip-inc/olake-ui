import { useEffect, useId, useMemo, useRef, useState } from "react"

import { pluralize } from "@/modules/maintenance/common/utils"

import type {
	FusionHistoryPoint,
	HealthLimits,
	HealthMetric,
	HistoryRangeDays,
} from "../../types"
import {
	buildStepPath,
	findNearestPointIndex,
	formatUtcWeekdayTime,
	getChartBands,
	getChartScale,
	getChartSeries,
	getChartThresholds,
	getChartTimeDomain,
	getChartTimeTicks,
	getHistoryPointRows,
	getHistoryPointStatusLabel,
	getHistoryPointTitle,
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
const TOOLTIP_WIDTH = 272

// Width of the chart's container, tracked so the SVG can be drawn at its real size.
const useElementWidth = (ref: React.RefObject<HTMLDivElement | null>) => {
	const [width, setWidth] = useState(0)
	useEffect(() => {
		const element = ref.current
		if (!element) return
		const observer = new ResizeObserver(([entry]) =>
			setWidth(Math.floor(entry.contentRect.width)),
		)
		observer.observe(element)
		return () => observer.disconnect()
	}, [ref])
	return width
}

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

	const renderMarker = (
		point: FusionHistoryPoint,
		variant: "hover" | "pinned",
	) => (
		<g
			pointerEvents="none"
			clipPath={`url(#${clipId})`}
		>
			<line
				x1={toX(point.ts)}
				x2={toX(point.ts)}
				y1={MARGIN.top}
				y2={MARGIN.top + innerHeight}
				className={
					variant === "pinned"
						? "stroke-olake-primary"
						: "stroke-olake-text-tertiary"
				}
				strokeWidth={1}
				strokeDasharray="3 3"
			/>
			{series.map(line => (
				<g key={line.key}>
					<circle
						cx={toX(point.ts)}
						cy={toY(line.getValue(point))}
						r={variant === "pinned" ? 6.5 : 4.5}
						className="fill-white stroke-olake-primary"
						strokeWidth={2}
					/>
					{variant === "pinned" && (
						<circle
							cx={toX(point.ts)}
							cy={toY(line.getValue(point))}
							r={2.5}
							className="fill-olake-primary"
						/>
					)}
				</g>
			))}
		</g>
	)

	const renderTooltip = (point: FusionHistoryPoint, index: number) => {
		const x = toX(point.ts)
		// Flips to the left of the crosshair when it would run off the right edge.
		const left =
			x + 16 + TOOLTIP_WIDTH > width ? x - 16 - TOOLTIP_WIDTH : x + 16
		const previous = points[index - 1]

		return (
			<div
				className="pointer-events-none absolute top-2 z-10 flex flex-col gap-1.5 rounded-lg border border-olake-border bg-white p-3 shadow-[0_6px_16px_rgba(0,0,0,0.08)]"
				style={{ left: Math.max(left, 0), width: TOOLTIP_WIDTH }}
			>
				<p className="text-[13px] leading-5 text-olake-text">
					{formatUtcWeekdayTime(point.ts)}
					<span className="text-olake-text-tertiary">
						{" "}
						· Point {(index + 1).toLocaleString("en-US")}
					</span>
				</p>
				{point.run && previous && (
					<p className="text-xs leading-[18px] text-olake-primary">
						{getHistoryPointTitle(point)} · {previous.score} → {point.score} ·{" "}
						{getHistoryPointStatusLabel(previous, limits)} →{" "}
						{getHistoryPointStatusLabel(point, limits)}
					</p>
				)}
				{getHistoryPointRows(point, limits).map(row => (
					<div
						key={row.label}
						className="flex items-center justify-between gap-4 text-xs leading-[18px]"
					>
						<span className="text-olake-text-tertiary">{row.label}</span>
						<span className="text-olake-text">{row.value}</span>
					</div>
				))}
				<p className="text-xs leading-[18px] text-olake-text-tertiary">
					{index === pinnedIndex ? "Pinned below" : "Click to pin"}
				</p>
			</div>
		)
	}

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

					{pinnedPoint && renderMarker(pinnedPoint, "pinned")}
					{hoverPoint &&
						hoverIndex !== pinnedIndex &&
						renderMarker(hoverPoint, "hover")}
				</svg>
			)}

			{points.length === 0 && (
				<div className="absolute inset-0 flex items-center justify-center text-sm leading-[22px] text-olake-text-tertiary">
					No health checks in this range yet
				</div>
			)}

			{hoverPoint &&
				hoverIndex !== null &&
				renderTooltip(hoverPoint, hoverIndex)}
		</div>
	)
}

export default HealthHistoryChart
