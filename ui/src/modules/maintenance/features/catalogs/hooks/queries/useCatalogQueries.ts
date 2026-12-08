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

export const useCatalogDatabases = (catalogName: string) => {
	return useQuery({
		queryKey: catalogKeys.databases(catalogName),
		queryFn: () => catalogService.getCatalogDatabases(catalogName),
		enabled: !!catalogName,
		refetchOnWindowFocus: false,
		select: data =>
			(data.result ?? []).slice().sort((a, b) => a.localeCompare(b)),
	})
}

// Databases of several catalogs as one sorted list without duplicates. Each catalog is the same
// query as useCatalogDatabases, so the two share a cache.
export const useCatalogsDatabases = (catalogNames: string[]) => {
	return useQueries({
		queries: catalogNames.map(catalogName => ({
			queryKey: catalogKeys.databases(catalogName),
			queryFn: () => catalogService.getCatalogDatabases(catalogName),
			refetchOnWindowFocus: false,
		})),
		combine: results => ({
			databases: [
				...new Set(results.flatMap(result => result.data?.result ?? [])),
			].sort((a, b) => a.localeCompare(b)),
			isPending: results.some(result => result.isPending),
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
