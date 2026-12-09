import {
	HEALTH_SCORE_CRITICAL_BELOW,
	HEALTH_SCORE_WARNING_BELOW,
} from "@/modules/maintenance/common/constants"
import type { HealthCheckId } from "@/modules/maintenance/common/types"

import {
	HEALTH_CHECK_LABEL,
	HEALTH_METRIC,
	HEALTH_METRIC_CONFIG,
} from "../constants"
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

export interface ChartSeries {
	key: string
	label: string
	// Second series of a view is drawn lighter and dashed, so the two never rely on colour alone.
	secondary: boolean
	getValue: (point: FusionHistoryPoint) => number
}

export interface ChartThreshold {
	value: number
	label: string
}

// A stretch of the value axis drawn in its tier's colour behind the lines.
export interface ChartBand {
	from: number
	to: number
	tier: "healthy" | "warning" | "critical"
}

export interface ChartAxisTick {
	value: number
	label: string
}

export interface ChartScale {
	min: number
	max: number
	ticks: ChartAxisTick[]
}

// True for the chart view that plots the score rather than check ratios.
const isScoreMetric = (metric: HealthMetric): boolean =>
	metric === HEALTH_METRIC.SCORE

// Lines a chart view draws: the score, or one line per check of the view.
export const getChartSeries = (metric: HealthMetric): ChartSeries[] => {
	const config = HEALTH_METRIC_CONFIG[metric]
	if (isScoreMetric(metric)) {
		return [
			{
				key: metric,
				label: config.label,
				secondary: false,
				getValue: point => point.score,
			},
		]
	}
	return config.checks.map((check: HealthCheckId, index) => ({
		key: check,
		label: HEALTH_CHECK_LABEL[check],
		secondary: index > 0,
		getValue: point => getPointCheckValue(point, check),
	}))
}

// Limit lines of a view: the score tiers, or one line per distinct limit of the view's checks.
// A line names the checks it applies to ("Fragment ratio: warning at or above 20%") unless every
// check of the view shares it ("Critical at or above 50%"). A check reaches a tier at its limit,
// not only past it, and the label says so.
export const getChartThresholds = (
	metric: HealthMetric,
	limits: HealthLimits,
): ChartThreshold[] => {
	if (isScoreMetric(metric)) {
		return [
			{
				value: HEALTH_SCORE_WARNING_BELOW,
				label: `Warning below ${HEALTH_SCORE_WARNING_BELOW}`,
			},
			{
				value: HEALTH_SCORE_CRITICAL_BELOW,
				label: `Critical below ${HEALTH_SCORE_CRITICAL_BELOW}`,
			},
		]
	}
	const { checks } = HEALTH_METRIC_CONFIG[metric]
	const thresholds: ChartThreshold[] = []
	for (const [tier, key] of [
		["Critical", "criticalLimit"],
		["Warning", "warningLimit"],
	] as const) {
		const checksByLimit = new Map<number, HealthCheckId[]>()
		for (const check of checks) {
			const value = limits[check][key]
			if (value !== null) {
				checksByLimit.set(value, [...(checksByLimit.get(value) ?? []), check])
			}
		}
		for (const [value, limitChecks] of checksByLimit) {
			const label = `${tier} at or above ${formatRatio(value)}`
			thresholds.push({
				value,
				label:
					limitChecks.length === checks.length
						? label
						: `${limitChecks.map(check => HEALTH_CHECK_LABEL[check]).join(" and ")}: ${label.toLowerCase()}`,
			})
		}
	}
	return thresholds
}

// Tier bands of a view, clipped to the scale: for the score, high is healthy; for a check, low is.
// A view of several checks draws none, since its checks' limits can differ.
export const getChartBands = (
	metric: HealthMetric,
	limits: HealthLimits,
	scale: ChartScale,
): ChartBand[] => {
	let bands: ChartBand[]
	if (isScoreMetric(metric)) {
		bands = [
			{ from: HEALTH_SCORE_WARNING_BELOW, to: scale.max, tier: "healthy" },
			{
				from: HEALTH_SCORE_CRITICAL_BELOW,
				to: HEALTH_SCORE_WARNING_BELOW,
				tier: "warning",
			},
			{ from: scale.min, to: HEALTH_SCORE_CRITICAL_BELOW, tier: "critical" },
		]
	} else {
		const { checks } = HEALTH_METRIC_CONFIG[metric]
		if (checks.length !== 1) return []
		const { warningLimit, criticalLimit } = limits[checks[0]]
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
	series: ChartSeries[],
	thresholds: ChartThreshold[],
): ChartScale => {
	if (isScoreMetric(metric)) {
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
		for (const line of series) {
			highest = Math.max(highest, line.getValue(point))
		}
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
