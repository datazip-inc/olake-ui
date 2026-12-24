// Backend API Types
export interface GetOverviewSummaryApiResponse {
	result?: {
		catalogCnt?: number
		tableCnt?: number
		tableTotalSize?: number
		// Tables per health tier. Absent on a Fusion that predates the health contract.
		health?: {
			healthy: number
			warning: number
			critical: number
			// Tables with no health yet; the other counts leave them out.
			notDetermined?: number
			optimizingOff: number
			// Oldest check among the counted tables, epoch milliseconds.
			checkedAt: number | null
		}
	}
}

// Frontend Domain Types
export interface OverviewSummary {
	catalogCount: number
	tableCount: number
	totalSize: number
	healthy: number
	warning: number
	critical: number
	// Tables with no health yet; not in tableCount or any other count here.
	notChecked: number
	// Tables with compaction off; they are still scored.
	compactionOff: number
	checkedAt: number | null
}
