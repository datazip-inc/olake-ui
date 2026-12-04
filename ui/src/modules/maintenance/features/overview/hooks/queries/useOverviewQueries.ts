import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { overviewKeys } from "../../constants"
import { overviewService } from "../../services"
import { mapGetOverviewSummaryResponseToSummary } from "../../utils"

export const useOverviewSummary = (catalogs: string[]) => {
	return useQuery({
		queryKey: overviewKeys.summary(catalogs),
		queryFn: () => overviewService.getSummary(catalogs),
		select: mapGetOverviewSummaryResponseToSummary,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}
