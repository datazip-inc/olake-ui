import { useQueries, useQuery } from "@tanstack/react-query"

import { catalogKeys } from "../../constants"
import { catalogService } from "../../services"
import {
	mapGetCatalogResponseToFormData,
	mapGetCatalogsResponseToCatalogs,
	mapCatalogSpecResponse,
} from "../../utils"

export const useCatalogs = (enabled = true) => {
	return useQuery({
		queryKey: catalogKeys.list(),
		queryFn: () => catalogService.getCatalogs(),
		select: data => mapGetCatalogsResponseToCatalogs(data),
		enabled,
		refetchOnWindowFocus: false,
	})
}

export const useIcebergDestinations = (enabled = true) => {
	return useQuery({
		queryKey: catalogKeys.icebergDestinations(),
		queryFn: () => catalogService.getIcebergDestinations(),
		enabled,
		refetchOnWindowFocus: false,
	})
}

// Databases of several catalogs as one sorted list without duplicates. Each catalog is its own
// cached query, so a catalog already asked for is not fetched again when the choice changes.
export const useCatalogsDatabases = (
	catalogNames: string[],
	enabled = true,
) => {
	return useQueries({
		queries: catalogNames.map(catalogName => ({
			queryKey: catalogKeys.databases(catalogName),
			queryFn: () => catalogService.getCatalogDatabases(catalogName),
			enabled,
			refetchOnWindowFocus: false,
		})),
		combine: results => ({
			databases: [
				...new Set(results.flatMap(result => result.data?.result ?? [])),
			].sort((a, b) => a.localeCompare(b)),
			// isLoading, not isPending: a query that is not enabled yet is pending but loads nothing.
			isLoading: results.some(result => result.isLoading),
		}),
	})
}

export const useCatalogDetails = (catalogName: string) => {
	return useQuery({
		queryKey: catalogKeys.detail(catalogName),
		queryFn: () => catalogService.getCatalog(catalogName),
		select: mapGetCatalogResponseToFormData,
		enabled: !!catalogName,
		refetchOnWindowFocus: false,
	})
}

/** Cached forever in-memory; evicted from cache after 24h of non-use */
export const useCatalogSpec = (isEditMode: boolean, enabled = true) => {
	return useQuery({
		queryKey: catalogKeys.spec(),
		queryFn: ({ signal }) => catalogService.getCatalogSpec(signal),
		select: data => mapCatalogSpecResponse(data, isEditMode),
		enabled,
		staleTime: Infinity,
		gcTime: 24 * 60 * 60 * 1000, // 24 hours
	})
}
