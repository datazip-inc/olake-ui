import type { HealthCheckStatus } from "@/modules/maintenance/common/types"
import type { TableProblem } from "@/modules/maintenance/features/tables/types"

import { HEALTH_PROBLEM_LABEL } from "../constants"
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
		notChecked: result.health?.notDetermined ?? 0,
		compactionOff: result.health?.optimizingOff ?? 0,
		checkedAt: result.health?.checkedAt ?? null,
	}
}

// A table's problem tags with the status each is coloured by. Small and medium files read as one
// "Small file" tag; Fusion lists problems worst first, so a tag keeps its first, worse, status.
export const getProblemTags = (
	problems: TableProblem[],
): Array<{ label: string; status: HealthCheckStatus }> => {
	const tags = new Map<string, HealthCheckStatus>()
	for (const problem of problems) {
		const label = HEALTH_PROBLEM_LABEL[problem.check]
		if (!tags.has(label)) tags.set(label, problem.status)
	}
	return [...tags].map(([label, status]) => ({ label, status }))
}
