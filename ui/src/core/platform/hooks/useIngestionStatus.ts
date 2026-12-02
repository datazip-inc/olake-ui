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

/**
 * Whether the ingestion module is on. Ingestion is the default, so this stays true while the
 * status is loading and when the server does not know the endpoint (older servers).
 */
export const useIngestionEnabled = (): boolean => {
	return useIngestionStatus().data?.enabled ?? true
}
