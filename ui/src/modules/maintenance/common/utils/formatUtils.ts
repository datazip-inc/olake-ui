import { NO_VALUE } from "../constants"

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"]

// Splits a byte count into a rounded value and its binary unit, e.g. { value: "2.36", unit: "TB" }.
// The unit and the decimals are picked from the rounded value, so rounding never crosses a
// boundary: 1048575 reads "1.00 MB", not "1024 KB"; 99.96 MB reads "100 MB", not "100.0 MB".
export const splitBytes = (bytes: number): { value: string; unit: string } => {
	// Under one byte there is no unit to pick (the exponent would be negative).
	if (!Number.isFinite(bytes) || bytes < 1) return { value: "0", unit: "B" }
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

// Health score as the Tables list and the Overview show it: 54 -> "54/100"; a table not checked
// yet has none.
export const formatHealthScore = (score: number | null): string =>
	score === null ? NO_VALUE : `${score}/100`

// "16 tables" / "1 table"
export const pluralize = (count: number, noun: string): string =>
	`${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`
