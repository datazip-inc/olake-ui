import { API_CONFIG } from "@/config/apiConfig"

import type {
	HistoryRangeDays,
	TableFilesQuery,
	TableListQuery,
	TablePageQuery,
	TableRunsQuery,
} from "../types"

export const tableKeys = {
	all: () => ["projects", API_CONFIG.PROJECT_ID, "tables"] as const,

	lists: () => [...tableKeys.all(), "list"] as const,
	list: (query: TableListQuery) => [...tableKeys.lists(), query] as const,
	// Pages of the Overview's Action Required card.
	actionRequired: (catalogs: string[]) =>
		[...tableKeys.lists(), "actionRequired", catalogs] as const,
	// Count behind the Overview's "tables with maintenance on".
	cleanupOnlyCount: (catalogs: string[], compactionOff: number) =>
		[
			...tableKeys.lists(),
			"cleanupOnlyCount",
			catalogs,
			compactionOff,
		] as const,

	table: (catalog: string, database: string, tableName: string) =>
		[...tableKeys.all(), "table", catalog, database, tableName] as const,
	// Every runs page of one table, whatever its filters.
	allRuns: (catalog: string, database: string, tableName: string) =>
		[...tableKeys.table(catalog, database, tableName), "runs"] as const,
	runs: ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
		status,
		runType,
		days,
		processId,
	}: TableRunsQuery) =>
		[
			...tableKeys.allRuns(catalog, database, tableName),
			{ page, pageSize, status, runType, days, processId },
		] as const,
	details: (catalog: string, database: string, tableName: string) =>
		[...tableKeys.table(catalog, database, tableName), "details"] as const,
	healthHistories: (catalog: string, database: string, tableName: string) =>
		[
			...tableKeys.table(catalog, database, tableName),
			"healthHistory",
		] as const,
	healthHistory: (
		catalog: string,
		database: string,
		tableName: string,
		days: HistoryRangeDays,
	) =>
		[...tableKeys.healthHistories(catalog, database, tableName), days] as const,
	files: ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
		order,
	}: TableFilesQuery) =>
		[
			...tableKeys.table(catalog, database, tableName),
			"files",
			{ page, pageSize, order },
		] as const,
	snapshots: ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
	}: TablePageQuery) =>
		[
			...tableKeys.table(catalog, database, tableName),
			"snapshots",
			{ page, pageSize },
		] as const,
	processLogs: (runId: string) =>
		[...tableKeys.all(), "processLogs", runId] as const,
}
