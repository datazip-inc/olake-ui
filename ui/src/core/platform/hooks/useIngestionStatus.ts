import { useQuery } from "@tanstack/react-query"

import { platformService } from "../services"

export const useIngestionStatus = () => {
	return useQuery({
		queryKey: ["platform", "ingestion-status"],
		queryFn: () => platformService.getIngestionStatus(),
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		retry: 1,
	})
}
