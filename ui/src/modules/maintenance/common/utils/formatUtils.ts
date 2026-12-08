import {
	HEALTH_SCORE_CRITICAL_BELOW,
	HEALTH_SCORE_WARNING_BELOW,
	HEALTH_STATUS,
} from "../constants"
import type { HealthStatus } from "../types"

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"]

// Splits a byte count into a rounded value and its binary unit, e.g. { value: "2.36", unit: "TB" }.
// The unit and the decimals are picked from the rounded value, so rounding never crosses a
// boundary: 1048575 reads "1.00 MB", not "1024 KB"; 99.96 MB reads "100 MB", not "100.0 MB".
export const splitBytes = (bytes: number): { value: string; unit: string } => {
	if (!Number.isFinite(bytes) || bytes <= 0) return { value: "0", unit: "B" }
	const lastUnit = BYTE_UNITS.length - 1
	let exponent = Math.min(
		Math.floor(Math.log(bytes) / Math.log(1024)),
		lastUnit,
	)
	if (exponent < lastUnit && Math.round(bytes / 1024 ** exponent) >= 1024) {
		exponent += 1
	}
	const scaled = bytes / 1024 ** exponent
	// Three significant digits: 2.36 TB, 48.7 MB, 950 GB.
	const digits =
		exponent === 0 || Number(scaled.toFixed(1)) >= 100
			? 0
			: Number(scaled.toFixed(2)) >= 10
				? 1
				: 2
	return { value: scaled.toFixed(digits), unit: BYTE_UNITS[exponent] }
}

// "2.36 TB"
export const formatBytes = (bytes: number): string => {
	const { value, unit } = splitBytes(bytes)
	return `${value} ${unit}`
}

// A value rounded to one decimal, as formatCount prints it.
const roundToOneDecimal = (value: number): number => Number(value.toFixed(1))

// Compact count: 10300000 -> "10.3 M", 365200 -> "365.2 K", 96 -> "96".
// A unit starts where the one below would round to 1000 of itself: 999950 -> "1.0 M", not "1000.0 K".
export const formatCount = (count: number): string => {
	if (!Number.isFinite(count)) return "--"
	const abs = Math.abs(count)
	if (roundToOneDecimal(abs / 1e6) >= 1000) {
		return `${(count / 1e9).toFixed(1)} B`
	}
	if (roundToOneDecimal(abs / 1e3) >= 1000) {
		return `${(count / 1e6).toFixed(1)} M`
	}
	if (abs >= 1e4) return `${(count / 1e3).toFixed(1)} K`
	return count.toLocaleString("en-US")
}

// Ratio (0–1) as a percentage: one decimal under 10%, none above. 0.076 -> "7.6%", 0.21 -> "21%".
// A share too small to show in one decimal reads "<0.1%" instead of a misleading "0.0%".
// The decimals follow the rounded value: 0.0995 -> "10%", not "10.0%".
export const formatRatio = (ratio: number): string => {
	if (!Number.isFinite(ratio)) return "--"
	const percent = ratio * 100
	if (percent === 0) return "0%"
	if (percent < 0.05) return "<0.1%"
	return `${percent.toFixed(Number(percent.toFixed(1)) < 10 ? 1 : 0)}%`
}

// Health score as the Insights card shows it: 54 -> "54/100"; a table not checked yet has none.
export const formatHealthScore = (score: number | null): string =>
	score === null ? "—" : `${score}/100`

// Latency a health check adds, as a multiple of a clean table's query time: 0.816 -> "+0.82x".
// An amount too small for two decimals reads "<0.01x" instead of a misleading "+0.00x".
export const formatAddedLatency = (added: number): string => {
	if (!Number.isFinite(added)) return "--"
	if (added <= 0) return "0x"
	if (added < 0.005) return "<0.01x"
	return `+${added.toFixed(2)}x`
}

// Tier of a score, for points that carry a score but no status (history points, run rows).
export const getHealthStatusForScore = (score: number | null): HealthStatus => {
	if (score === null || score < 0) return HEALTH_STATUS.NOT_DETERMINED
	if (score < HEALTH_SCORE_CRITICAL_BELOW) return HEALTH_STATUS.CRITICAL
	if (score < HEALTH_SCORE_WARNING_BELOW) return HEALTH_STATUS.WARNING
	return HEALTH_STATUS.HEALTHY
}

const UTC_PARTS_FORMAT = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	weekday: "short",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
	hour12: false,
})

const getUtcParts = (timestamp: number): Record<string, string> | null => {
	const date = new Date(timestamp)
	if (Number.isNaN(date.getTime())) return null
	const parts: Record<string, string> = {}
	for (const part of UTC_PARTS_FORMAT.formatToParts(date)) {
		parts[part.type] = part.value
	}
	return parts
}

// Epoch milliseconds as a short UTC date and time: "25 Nov, 18:05".
export const formatUtcDayTime = (timestamp: number): string => {
	const parts = getUtcParts(timestamp)
	if (!parts) return "--"
	return `${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`
}

// Epoch milliseconds as a UTC date and time to the second: "Wed 25 Nov, 18:05:00".
export const formatUtcWeekdayTime = (timestamp: number): string => {
	const parts = getUtcParts(timestamp)
	if (!parts) return "--"
	return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}:${parts.second}`
}

// Time left until a future moment: "in 3 d", "in 4 h 15 min", "in 12 min".
export const formatTimeUntil = (
	timestamp: number,
	now = Date.now(),
): string => {
	const totalMinutes = Math.floor((timestamp - now) / 60000)
	if (totalMinutes < 1) return "in under a minute"
	const days = Math.floor(totalMinutes / 1440)
	const hours = Math.floor((totalMinutes % 1440) / 60)
	const minutes = totalMinutes % 60
	if (days > 0) return hours > 0 ? `in ${days} d ${hours} h` : `in ${days} d`
	if (hours > 0) {
		return minutes > 0 ? `in ${hours} h ${minutes} min` : `in ${hours} h`
	}
	return `in ${minutes} min`
}
