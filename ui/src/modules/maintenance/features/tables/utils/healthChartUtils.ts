import { HEALTH_METRIC_CONFIG, SCORE_RULE } from "../constants"
import type {
	FusionHistoryPoint,
	HealthLimits,
	HealthMetric,
	HistoryRangeDays,
} from "../types"
import { formatRatio } from "./formatUtils"
import { getPointCheckValue } from "./healthHistoryUtils"

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

interface ChartSeries {
	label: string
	getValue: (point: FusionHistoryPoint) => number
}

interface ChartThreshold {
	value: number
	label: string
}

// A stretch of the value axis drawn in its tier's colour behind the lines.
export interface ChartBand {
	from: number
	to: number
	tier: "healthy" | "warning" | "critical"
}

interface ChartAxisTick {
	value: number
	label: string
}

interface ChartScale {
	min: number
	max: number
	ticks: ChartAxisTick[]
}

// The line a chart view draws: the score, or the view's check.
export const getChartSeries = (metric: HealthMetric): ChartSeries => {
	const { label, check } = HEALTH_METRIC_CONFIG[metric]
	return {
		label,
		getValue: point => (check ? getPointCheckValue(point, check) : point.score),
	}
}

// Limit lines of a view, from the limits Fusion sends: the score's tiers, or the limits of the
// view's check. A check reaches a tier at its limit, not only past it, and the label says so.
export const getChartThresholds = (
	metric: HealthMetric,
	limits: HealthLimits,
): ChartThreshold[] => {
	const { check } = HEALTH_METRIC_CONFIG[metric]
	const { criticalLimit, warningLimit } = limits[check ?? SCORE_RULE]
	return [
		{ tier: "Critical", value: criticalLimit },
		{ tier: "Warning", value: warningLimit },
	].flatMap(({ tier, value }) =>
		value === null
			? []
			: [
					{
						value,
						// The score is worse the lower it is; a check the higher it is.
						label: check
							? `${tier} at or above ${formatRatio(value)}`
							: `${tier} below ${value}`,
					},
				],
	)
}

// Tier bands of a view, clipped to the scale: for the score, high is healthy; for a check, low is.
export const getChartBands = (
	metric: HealthMetric,
	limits: HealthLimits,
	scale: ChartScale,
): ChartBand[] => {
	const { check } = HEALTH_METRIC_CONFIG[metric]
	const { warningLimit, criticalLimit } = limits[check ?? SCORE_RULE]
	let bands: ChartBand[]
	if (!check) {
		const critical = criticalLimit ?? scale.min
		const warning = warningLimit ?? critical
		bands = [
			{ from: warning, to: scale.max, tier: "healthy" },
			{ from: critical, to: warning, tier: "warning" },
			{ from: scale.min, to: critical, tier: "critical" },
		]
	} else {
		const critical = criticalLimit ?? scale.max
		const warning = warningLimit ?? critical
		bands = [
			{ from: scale.min, to: warning, tier: "healthy" },
			{ from: warning, to: critical, tier: "warning" },
			{ from: critical, to: scale.max, tier: "critical" },
		]
	}
	return bands
		.map(band => ({
			...band,
			from: Math.max(band.from, scale.min),
			to: Math.min(band.to, scale.max),
		}))
		.filter(band => band.to > band.from)
}

// Smallest "nice" step (1, 2, 2.5, 5 × 10^n) that covers the range in about `count` steps.
const getNiceStep = (range: number, count: number): number => {
	const rough = range / count
	const magnitude = 10 ** Math.floor(Math.log10(rough))
	const normalized = rough / magnitude
	const nice =
		normalized <= 1
			? 1
			: normalized <= 2
				? 2
				: normalized <= 2.5
					? 2.5
					: normalized <= 5
						? 5
						: 10
	return nice * magnitude
}

// Y scale of a view: the score is always 0–100; ratios start at 0 and end just above the data and its limits, at most 100%.
export const getChartScale = (
	metric: HealthMetric,
	points: FusionHistoryPoint[],
	series: ChartSeries,
	thresholds: ChartThreshold[],
): ChartScale => {
	if (!HEALTH_METRIC_CONFIG[metric].check) {
		return {
			min: 0,
			max: 100,
			ticks: [0, 25, 50, 75, 100].map(value => ({
				value,
				label: String(value),
			})),
		}
	}

	let highest = 0
	for (const point of points) {
		highest = Math.max(highest, series.getValue(point))
	}
	for (const threshold of thresholds) {
		highest = Math.max(highest, threshold.value)
	}
	// A little headroom above the data, but a share of files or rows never goes past 100%.
	const top = Math.min(Math.max(highest, 0.01) * 1.1, 1)
	const step = getNiceStep(top, 4)
	const max = Math.min(Math.ceil(top / step - 1e-9) * step, 1)
	const ticks: ChartAxisTick[] = []
	// Integer multiples of the step, so repeated addition never drifts off a tick.
	for (let index = 0; index * step <= max + step / 1000; index++) {
		const value = index * step
		ticks.push({ value, label: `${Math.round(value * 1000) / 10}%` })
	}
	return { min: 0, max, ticks }
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	weekday: "short",
	day: "numeric",
})

const HOUR_FORMAT = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	hour: "2-digit",
	minute: "2-digit",
	hour12: false,
})

// Time window the chart covers: the selected range ending when the points were fetched, as
// Fusion counts the range back from its own "now". The caller passes that moment, so the axis
// moves only when the data does. A newest point ahead of it moves the end to that point, so it
// stays on the chart.
export const getChartTimeDomain = (
	points: FusionHistoryPoint[],
	days: HistoryRangeDays,
	fetchedAt: number,
): [number, number] => {
	const end =
		points.length > 0
			? Math.max(fetchedAt, points[points.length - 1].ts)
			: fetchedAt
	return [end - days * DAY_MS, end]
}

// X ticks: one per UTC day at midnight, or every four hours on the 1-day range.
export const getChartTimeTicks = (
	[start, end]: [number, number],
	days: HistoryRangeDays,
): ChartAxisTick[] => {
	const step = days === 1 ? 4 * HOUR_MS : DAY_MS
	const format = days === 1 ? HOUR_FORMAT : WEEKDAY_FORMAT
	const ticks: ChartAxisTick[] = []
	for (
		let value = Math.ceil(start / step) * step;
		value <= end;
		value += step
	) {
		ticks.push({
			value,
			label: format.format(new Date(value)).replace(",", ""),
		})
	}
	return ticks
}

// Index of the point nearest to a time among the points inside the drawn time domain, by binary
// search over the oldest-first points; -1 when the domain holds none. A point outside the domain
// is clipped off the plot, so it cannot be picked.
export const findNearestPointIndex = (
	points: FusionHistoryPoint[],
	ts: number,
	[start, end]: [number, number],
): number => {
	// A time off the plot (the pointer over a margin) picks from the plot's nearest edge.
	const target = Math.min(Math.max(ts, start), end)
	// First point at or after the target; points.length when every point is before it.
	let low = 0
	let high = points.length
	while (low < high) {
		const mid = Math.floor((low + high) / 2)
		if (points[mid].ts < target) low = mid + 1
		else high = mid
	}
	// The nearest point is one of the target's two neighbours, if the domain holds them.
	const before = low > 0 && points[low - 1].ts >= start ? low - 1 : -1
	const after = low < points.length && points[low].ts <= end ? low : -1
	if (before < 0 || after < 0) return Math.max(before, after)
	return target - points[before].ts < points[after].ts - target ? before : after
}

// SVG path of one series as a step line: a value holds until the next snapshot changes it,
// and the newest value holds up to `end`, the right edge of the chart.
export const buildStepPath = (
	points: FusionHistoryPoint[],
	getValue: (point: FusionHistoryPoint) => number,
	toX: (ts: number) => number,
	toY: (value: number) => number,
	end: number,
): string => {
	if (points.length === 0) return ""
	const commands: string[] = []
	let previousY = 0
	points.forEach((point, index) => {
		const x = toX(point.ts).toFixed(1)
		const y = toY(getValue(point))
		if (index === 0) {
			commands.push(`M${x},${y.toFixed(1)}`)
		} else if (y === previousY) {
			commands.push(`H${x}`)
		} else {
			commands.push(`H${x}V${y.toFixed(1)}`)
		}
		previousY = y
	})
	commands.push(`H${toX(end).toFixed(1)}`)
	return commands.join("")
}

// Index of the neighbouring compaction-run point in a direction, or -1 when there is none.
export const findAdjacentRunIndex = (
	runIndexes: number[],
	from: number,
	direction: 1 | -1,
): number => {
	if (direction === 1) return runIndexes.find(index => index > from) ?? -1
	for (let position = runIndexes.length - 1; position >= 0; position--) {
		if (runIndexes[position] < from) return runIndexes[position]
	}
	return -1
}
