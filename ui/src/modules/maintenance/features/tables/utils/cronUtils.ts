import { Cron } from "croner"

import {
	CRON_FREQUENCY_OPTIONS,
	KNOWN_CRON_TRIGGER_INTERVALS,
} from "../constants"
import type { CronConfigOption } from "../types"

// The cron a schedule stands for; "" for "never". A custom expression is trimmed and its inner
// whitespace collapsed to single spaces, so the value that was validated is the value sent. An
// empty Custom box stands for the schedule's own default, which the box shows as placeholder.
export const getCronFromConfig = (
	config: CronConfigOption,
	customDefault: string,
): string => {
	if (config.frequency === "never") return ""
	return config.frequency === "custom"
		? config.customCron.trim().replace(/\s+/g, " ") || customDefault
		: config.frequency
}

// Returns null if the cron expression is valid, or an error string if error.
export const isValidCronExpression = (cron: string): string | null => {
	// Fields may be separated by any run of whitespace.
	const parts = cron.trim().split(/\s+/)
	// Optimization supports 5 field cron expressions only
	if (parts.length !== 5)
		return `Cron expression must have 5 fields, but got ${parts.length}`

	try {
		new Cron(cron)
		return null
	} catch (error) {
		return error instanceof Error ? error.message : "Invalid cron expression"
	}
}

// Validation message for a schedule, or null when it is "never" or a valid expression.
export const getCronConfigError = (
	config: CronConfigOption,
	customDefault: string,
): string | null => {
	const cron = getCronFromConfig(config, customDefault)
	return cron ? isValidCronExpression(cron) : null
}

// Maps a raw cron string to dropdown state: preset strings become a frequency value, anything else a custom entry.
export const mapTriggerIntervalToCronConfigOption = (
	triggerInterval: string,
): CronConfigOption => {
	if (triggerInterval === "") {
		return { frequency: "never", customCron: "" }
	}

	if (KNOWN_CRON_TRIGGER_INTERVALS.has(triggerInterval)) {
		return {
			frequency: triggerInterval,
			customCron: "",
		}
	}

	return {
		frequency: "custom",
		customCron: triggerInterval,
	}
}

// When a scheduled run starts, as every next-run list shows it: "Fri, 06 Nov 2026 10:42 GMT"
// (UTC, seconds dropped).
export const formatRunTime = (run: Date | number): string =>
	new Date(run).toUTCString().replace(/:\d{2} GMT$/, " GMT")

// Next `count` fire times of one expression; empty for "never" or an invalid expression.
const getUpcomingRunDates = (cron: string, count: number): Date[] => {
	const normalized = cron.trim()
	if (!normalized || isValidCronExpression(normalized)) return []
	try {
		return new Cron(normalized, { timezone: "UTC" }).nextRuns(count)
	} catch {
		return []
	}
}

// Earliest `count` upcoming runs across several schedules' crons, merged and sorted.
// Two schedules firing in the same minute show as one upcoming time.
export const getNextRunsAcross = (crons: string[], count = 3): string[] => {
	const byTime = new Map<number, Date>()
	for (const cron of crons) {
		for (const run of getUpcomingRunDates(cron, count)) {
			byTime.set(run.getTime(), run)
		}
	}
	return [...byTime.values()]
		.sort((a, b) => a.getTime() - b.getTime())
		.slice(0, count)
		.map(formatRunTime)
}

export const getNextRuns = (cron: string): string[] =>
	getUpcomingRunDates(cron, 3).map(formatRunTime)

// Next fire time of a schedule in epoch milliseconds; null for "never" or an invalid expression.
export const getNextRunTime = (
	config: CronConfigOption,
	customDefault: string,
): number | null =>
	getUpcomingRunDates(
		getCronFromConfig(config, customDefault),
		1,
	)[0]?.getTime() ?? null

const WEEKDAYS = [
	"Sundays",
	"Mondays",
	"Tuesdays",
	"Wednesdays",
	"Thursdays",
	"Fridays",
	"Saturdays",
]

const isNumber = (field: string) => /^\d+$/.test(field)

const formatClock = (hour: string, minute: string) =>
	`${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`

// Plain words for the common cron shapes ("Every 6 h", "Daily at 02:00", "Sundays at 03:00");
// null for anything else, which is then shown as the expression itself.
const describeCron = (cron: string): string | null => {
	const fields = cron.trim().split(/\s+/)
	if (fields.length !== 5) return null
	const [minute, hour, dayOfMonth, month, dayOfWeek] = fields
	if (dayOfMonth !== "*" || month !== "*") return null

	const minuteStep = minute.match(/^\*\/(\d+)$/)
	const hourStep = hour.match(/^\*\/(\d+)$/)
	if (dayOfWeek === "*") {
		if (minuteStep && hour === "*") return `Every ${minuteStep[1]} min`
		if (!isNumber(minute)) return null
		const offset = minute === "0" ? "" : ` at :${minute.padStart(2, "0")}`
		if (hour === "*") return `Every hour${offset}`
		if (hourStep) return `Every ${hourStep[1]} h${offset}`
		if (isNumber(hour)) return `Daily at ${formatClock(hour, minute)}`
		return null
	}
	if (isNumber(dayOfWeek) && isNumber(hour) && isNumber(minute)) {
		// 0 and 7 are both Sunday
		return `${WEEKDAYS[Number(dayOfWeek) % 7]} at ${formatClock(hour, minute)}`
	}
	return null
}

// How a schedule reads in a list: the preset's name, plain words for a common custom cron,
// or the expression itself.
export const getCronConfigLabel = (
	config: CronConfigOption,
	customDefault: string,
): string => {
	if (config.frequency === "custom") {
		const cron = getCronFromConfig(config, customDefault)
		return describeCron(cron) ?? cron
	}
	return (
		CRON_FREQUENCY_OPTIONS.find(option => option.value === config.frequency)
			?.label ?? config.frequency
	)
}
