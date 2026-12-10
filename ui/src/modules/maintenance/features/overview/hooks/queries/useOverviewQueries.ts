import { useQuery } from "@tanstack/react-query"

import { MAINTENANCE_QUERY_DEFAULTS } from "@/modules/maintenance/common/constants"

import { overviewKeys } from "../../constants"
import { overviewService } from "../../services"
import { mapGetOverviewSummaryResponseToSummary } from "../../utils"

export const useOverviewSummary = (catalogs: string[]) => {
	return useQuery({
		queryKey: overviewKeys.summary(catalogs),
		queryFn: () => overviewService.getSummary(catalogs),
		select: mapGetOverviewSummaryResponseToSummary,
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}
