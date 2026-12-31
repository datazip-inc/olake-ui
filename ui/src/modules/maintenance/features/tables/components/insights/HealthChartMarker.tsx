type Props = {
	// X of the point's crosshair, and y of its value.
	x: number
	y: number
	// Top and height of the plot area, which the crosshair spans.
	top: number
	height: number
	// Clip path of the plot: a point outside it is not drawn.
	clipId: string
	variant: "hover" | "pinned"
}

// Crosshair and value dot of the hovered or the pinned point of the health chart.
const HealthChartMarker: React.FC<Props> = ({
	x,
	y,
	top,
	height,
	clipId,
	variant,
}) => (
	<g
		pointerEvents="none"
		clipPath={`url(#${clipId})`}
	>
		<line
			x1={x}
			x2={x}
			y1={top}
			y2={top + height}
			className={
				variant === "pinned"
					? "stroke-olake-primary"
					: "stroke-olake-text-tertiary"
			}
			strokeWidth={1}
			strokeDasharray="3 3"
		/>
		<circle
			cx={x}
			cy={y}
			r={variant === "pinned" ? 6.5 : 4.5}
			className="fill-white stroke-olake-primary"
			strokeWidth={2}
		/>
		{variant === "pinned" && (
			<circle
				cx={x}
				cy={y}
				r={2.5}
				className="fill-olake-primary"
			/>
		)}
	</g>
)

export default HealthChartMarker
