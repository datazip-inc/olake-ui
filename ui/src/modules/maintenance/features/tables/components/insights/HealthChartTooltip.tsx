import type { FusionHistoryPoint, HealthLimits } from "../../types"
import {
	formatUtcWeekdayTime,
	getHistoryPointRows,
	getHistoryPointStatusLabel,
	getHistoryPointTitle,
} from "../../utils"

const TOOLTIP_WIDTH = 272

type Props = {
	point: FusionHistoryPoint
	// The point before it, to say what a compaction changed; undefined for the first point.
	previous?: FusionHistoryPoint
	index: number
	limits: HealthLimits
	isPinned: boolean
	// X of the point's crosshair and the chart's width, in px.
	x: number
	chartWidth: number
}

// What the health chart says about the point under the pointer.
const HealthChartTooltip: React.FC<Props> = ({
	point,
	previous,
	index,
	limits,
	isPinned,
	x,
	chartWidth,
}) => {
	// Flips to the left of the crosshair when it would run off the right edge.
	const left =
		x + 16 + TOOLTIP_WIDTH > chartWidth ? x - 16 - TOOLTIP_WIDTH : x + 16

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
				{isPinned ? "Pinned below" : "Click to pin"}
			</p>
		</div>
	)
}

export default HealthChartTooltip
