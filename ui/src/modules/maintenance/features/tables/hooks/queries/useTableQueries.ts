import {
	type InfiniteData,
	keepPreviousData,
	queryOptions,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { useCallback } from "react"

import {
	HEALTH_STATUS,
	MAINTENANCE_QUERY_DEFAULTS,
} from "@/modules/maintenance/common/constants"

import { DEFAULT_TABLE_SORT, tableKeys } from "../../constants"
import { tableService } from "../../services"
import type {
	FileSizeLimits,
	GetTableFilesApiResponse,
	GetTableListApiResponse,
	HistoryRangeDays,
	Table,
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

// Rows per request when tables are counted from the list: the most Fusion allows.
const COUNT_PAGE_SIZE = 500

export const useTableList = (query: TableListQuery) => {
	return useQuery({
		queryKey: tableKeys.list(query),
		queryFn: () => tableService.getTableList(query),
		select: mapGetTableListResponseToTables,
		placeholderData: keepPreviousData,
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}

// The loaded pages as one list, each table once: scores change between two page requests, so a
// table can move from one page to the next and come back twice. Its first row keeps its place.
// Defined once, so react-query runs it only when the pages change.
const selectActionRequiredTables = (
	data: InfiniteData<GetTableListApiResponse>,
) => {
	const pages = data.pages.map(mapGetTableListResponseToTables)
	const tablesById = new Map<string, Table>()
	for (const table of pages.flatMap(page => page.tables)) {
		if (!tablesById.has(table.id)) tablesById.set(table.id, table)
	}
	return {
		tables: [...tablesById.values()],
		total: pages[pages.length - 1]?.total ?? 0,
	}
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
		select: selectActionRequiredTables,
		enabled,
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}

// Tables with compaction off that still have cleanup on, counted from the table list. Tables not
// checked yet are left out, as the summary leaves them out of compactionOff; the list has them
// last, so compactionOff rows cover every checked one. With none off, nothing is fetched.
// TODO: once Fusion's overview summary sends a maintenance-on count (compaction or cleanup), read
// that in LakeSizeCard and remove this hook: it loads every compaction-off table for one number.
export const useCleanupOnlyCount = (
	catalogs: string[],
	compactionOff: number,
) => {
	return useQuery({
		queryKey: tableKeys.cleanupOnlyCount(catalogs, compactionOff),
		queryFn: async () => {
			const pages = await Promise.all(
				Array.from(
					{ length: Math.ceil(compactionOff / COUNT_PAGE_SIZE) },
					(_, index) =>
						tableService.getTableList({
							...DEFAULT_TABLE_SORT,
							catalogs,
							optimizing: false,
							page: index + 1,
							pageSize: COUNT_PAGE_SIZE,
						}),
				),
			)
			return pages
				.flatMap(page => mapGetTableListResponseToTables(page).tables)
				.filter(
					table =>
						table.maintenanceActive &&
						table.healthStatus !== HEALTH_STATUS.NOT_DETERMINED,
				).length
		},
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}

// The three hooks below read the same /details call, each through its own selector.
const tableDetailsOptions = (
	catalog: string,
	database: string,
	tableName: string,
) =>
	queryOptions({
		queryKey: tableKeys.details(catalog, database, tableName),
		queryFn: () => tableService.getTableDetails(catalog, database, tableName),
		enabled: !!catalog && !!database && !!tableName,
		...MAINTENANCE_QUERY_DEFAULTS,
	})

export const useTableDetails = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	return useQuery({
		...tableDetailsOptions(catalog, database, tableName),
		select: mapTableDetailsResponseToTableDetailsViewModel,
	})
}

// refetchInterval (ms) reads /details again on a timer, while a check is awaited. A failed read
// ends the timer: every further try would only raise the error toast again.
export const useTableHealth = (
	catalog: string,
	database: string,
	tableName: string,
	refetchInterval?: number,
) => {
	return useQuery({
		...tableDetailsOptions(catalog, database, tableName),
		select: mapTableDetailsResponseToTableHealth,
		refetchInterval: query =>
			query.state.status === "error" ? false : (refetchInterval ?? false),
	})
}

export const useTableStructure = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	return useQuery({
		...tableDetailsOptions(catalog, database, tableName),
		select: mapTableDetailsResponseToTableStructure,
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
		...MAINTENANCE_QUERY_DEFAULTS,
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
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}

export const useTableFiles = (
	query: TableFilesQuery,
	sizeLimits: FileSizeLimits | undefined,
) => {
	// Size labels need the table's limits, so the list waits for /details.
	// Kept between renders, so react-query maps the files again only when they or the limits change.
	const select = useCallback(
		(data: GetTableFilesApiResponse) =>
			sizeLimits
				? mapGetTableFilesResponseToTableFiles(data, sizeLimits)
				: { files: [], total: 0 },
		[sizeLimits],
	)

	return useQuery({
		queryKey: tableKeys.files(query),
		queryFn: () => tableService.getTableFiles(query),
		select,
		enabled: !!sizeLimits,
		placeholderData: keepPreviousData,
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}

export const useTableSnapshots = (query: TablePageQuery) => {
	return useQuery({
		queryKey: tableKeys.snapshots(query),
		queryFn: () => tableService.getTableSnapshots(query),
		select: mapGetTableSnapshotsResponseToTableSnapshots,
		placeholderData: keepPreviousData,
		...MAINTENANCE_QUERY_DEFAULTS,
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
		...MAINTENANCE_QUERY_DEFAULTS,
	})
}
