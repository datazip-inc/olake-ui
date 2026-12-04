import { API_CONFIG } from "@/config"
import { api } from "@/core/api"

import type { GetOverviewSummaryApiResponse } from "../types"

export const overviewService = {
	// Lake totals and tables per health tier; an empty catalog list means every catalog.
	getSummary: async (catalogs: string[]) => {
		const response = await api.get<GetOverviewSummaryApiResponse>(
			API_CONFIG.ENDPOINTS.OPT.OVERVIEW_SUMMARY,
			{ params: catalogs.length > 0 ? { catalog: catalogs.join(",") } : {} },
		)
		return response.data
	},
}
