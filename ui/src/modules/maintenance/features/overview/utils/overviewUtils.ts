import type { GetOverviewSummaryApiResponse, OverviewSummary } from "../types"

export const mapGetOverviewSummaryResponseToSummary = (
	response: GetOverviewSummaryApiResponse,
): OverviewSummary => {
	const result = response.result ?? {}
	return {
		catalogCount: result.catalogCnt ?? 0,
		tableCount: result.tableCnt ?? 0,
		totalSize: result.tableTotalSize ?? 0,
		healthy: result.health?.healthy ?? 0,
		warning: result.health?.warning ?? 0,
		critical: result.health?.critical ?? 0,
		compactionOff: result.health?.optimizingOff ?? 0,
		checkedAt: result.health?.checkedAt ?? null,
	}
}

// "16 tables" / "1 table"
export const pluralize = (count: number, noun: string): string =>
	`${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`
