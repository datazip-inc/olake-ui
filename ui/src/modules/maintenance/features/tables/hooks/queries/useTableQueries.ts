import {
	keepPreviousData,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query"
import { isAxiosError } from "axios"

import { HEALTH_STATUS } from "@/modules/maintenance/common/constants"

import { DEFAULT_TABLE_SORT, tableKeys } from "../../constants"
import { tableService } from "../../services"
import type {
	FileSizeLimits,
	HistoryRangeDays,
	TableFilesQuery,
	TableListQuery,
	TablePageQuery,
	TableRunsQuery,
} from "../../types"
import {
	mapGetHealthHistoryResponseToHealthHistory,
	mapGetTableFilesResponseToTableFiles,
	mapGetTableListResponseToTables,
	mapGetTableRunsResponseToTableRuns,
	mapGetTableSnapshotsResponseToTableSnapshots,
	mapProcessLogsResponse,
	mapTableDetailsResponseToTableDetailsViewModel,
	mapTableDetailsResponseToTableHealth,
	mapTableDetailsResponseToTableStructure,
} from "../../utils"

// Rows the Action Required card loads per page.
const ACTION_REQUIRED_PAGE_SIZE = 5

export const useTableList = (query: TableListQuery) => {
	return useQuery({
		queryKey: tableKeys.list(query),
		queryFn: () => tableService.getTableList(query),
		select: mapGetTableListResponseToTables,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}

// Critical and Warning tables, worst first, five at a time, with their problem tags.
export const useActionRequiredTables = (catalogs: string[], enabled = true) => {
	return useInfiniteQuery({
		queryKey: tableKeys.actionRequired(catalogs),
		queryFn: ({ pageParam }) =>
			tableService.getTableList({
				...DEFAULT_TABLE_SORT,
				catalogs,
				statuses: [HEALTH_STATUS.CRITICAL, HEALTH_STATUS.WARNING],
				page: pageParam,
				pageSize: ACTION_REQUIRED_PAGE_SIZE,
				includeProblems: true,
			}),
		initialPageParam: 1,
		getNextPageParam: (lastPage, allPages) => {
			const loaded = allPages.reduce(
				(count, page) => count + (page.result?.list?.length ?? 0),
				0,
			)
			return loaded < (lastPage.result?.total ?? 0)
				? allPages.length + 1
				: undefined
		},
		select: data => {
			const pages = data.pages.map(mapGetTableListResponseToTables)
			return {
				tables: pages.flatMap(page => page.tables),
				total: pages[pages.length - 1]?.total ?? 0,
			}
		},
		enabled,
		refetchOnWindowFocus: false,
	})
}

// The three hooks below read the same /details call, each through its own selector.
export const useTableDetails = (
	catalog: string,
	database: string,
	tableName: string,
	enabled = true,
) => {
	return useQuery({
		queryKey: tableKeys.details(catalog, database, tableName),
		queryFn: () => tableService.getTableDetails(catalog, database, tableName),
		select: mapTableDetailsResponseToTableDetailsViewModel,
		enabled: enabled && !!catalog && !!database && !!tableName,
		refetchOnWindowFocus: false,
	})
}

export const useTableHealth = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	return useQuery({
		queryKey: tableKeys.details(catalog, database, tableName),
		queryFn: () => tableService.getTableDetails(catalog, database, tableName),
		select: mapTableDetailsResponseToTableHealth,
		enabled: !!catalog && !!database && !!tableName,
		refetchOnWindowFocus: false,
	})
}

export const useTableStructure = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	return useQuery({
		queryKey: tableKeys.details(catalog, database, tableName),
		queryFn: () => tableService.getTableDetails(catalog, database, tableName),
		select: mapTableDetailsResponseToTableStructure,
		enabled: !!catalog && !!database && !!tableName,
		refetchOnWindowFocus: false,
	})
}

export const useTableHealthHistory = (
	catalog: string,
	database: string,
	tableName: string,
	days: HistoryRangeDays,
) => {
	return useQuery({
		queryKey: tableKeys.healthHistory(catalog, database, tableName, days),
		queryFn: () =>
			tableService.getHealthHistory(catalog, database, tableName, days),
		select: mapGetHealthHistoryResponseToHealthHistory,
		enabled: !!catalog && !!database && !!tableName,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}

export const useTableRuns = (query: TableRunsQuery) => {
	return useQuery({
		queryKey: tableKeys.runs(query),
		queryFn: () => tableService.getTableRuns(query),
		select: mapGetTableRunsResponseToTableRuns,
		enabled: !!query.catalog && !!query.database && !!query.tableName,
		// An unknown or expired run (deep link) stays 404; retrying only repeats it.
		retry: (failureCount, error) =>
			!(isAxiosError(error) && error.response?.status === 404) &&
			failureCount < 3,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}

export const useTableFiles = (
	query: TableFilesQuery,
	sizeLimits: FileSizeLimits | undefined,
) => {
	return useQuery({
		queryKey: tableKeys.files(query),
		queryFn: () => tableService.getTableFiles(query),
		// Size labels need the table's limits, so the list waits for /details.
		select: data =>
			sizeLimits
				? mapGetTableFilesResponseToTableFiles(data, sizeLimits)
				: { files: [], total: 0 },
		enabled: !!sizeLimits,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}

export const useTableSnapshots = (query: TablePageQuery) => {
	return useQuery({
		queryKey: tableKeys.snapshots(query),
		queryFn: () => tableService.getTableSnapshots(query),
		select: mapGetTableSnapshotsResponseToTableSnapshots,
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
	})
}

export const useProcessLogs = (runId: string) => {
	return useQuery({
		queryKey: tableKeys.processLogs(runId),
		queryFn: () => tableService.getProcessLogs(runId),
		select: mapProcessLogsResponse,
		enabled: !!runId,
		// always fetch fresh data
		staleTime: 0,
		gcTime: 0,
		refetchOnWindowFocus: false,
	})
}
