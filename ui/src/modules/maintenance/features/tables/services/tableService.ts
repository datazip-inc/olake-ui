import { AxiosError } from "axios"

import { API_CONFIG } from "@/config"
import { api } from "@/core/api"

import type {
	GetHealthHistoryApiResponse,
	GetProcessLogsApiResponse,
	GetTableFilesApiResponse,
	GetTableListApiResponse,
	GetTableRunsApiResponse,
	GetTableSnapshotsApiResponse,
	HistoryRangeDays,
	TableDetailsApiResponse,
	TableFilesQuery,
	TableListQuery,
	TablePageQuery,
	TableRunsQuery,
	UpdateTableConfigApiRequest,
	UpdateTableConfigApiResponse,
	UpdateTablesConfigApiRequest,
} from "../types"

// Fusion waits up to 10 s for a health check before answering "still checking".
const HEALTH_REFRESH_TIMEOUT_MS = 20000

// A config write runs SQL through Fusion's terminal; the server waits up to 5 minutes for it.
const CONFIG_UPDATE_TIMEOUT_MS = 5 * 60 * 1000

export const tableService = {
	// Every table across catalogs; filtering, sorting and paging happen in Fusion.
	getTableList: async ({
		search,
		catalogs,
		databases,
		statuses,
		optimizing,
		source,
		sort,
		order,
		page,
		pageSize,
		includeProblems,
	}: TableListQuery) => {
		const searchParams = new URLSearchParams({
			sort,
			order,
			page: String(page),
			pageSize: String(pageSize),
		})
		if (search) searchParams.set("search", search)
		if (catalogs?.length) searchParams.set("catalog", catalogs.join(","))
		if (databases?.length) searchParams.set("db", databases.join(","))
		if (statuses?.length) searchParams.set("status", statuses.join(","))
		if (optimizing !== undefined) {
			searchParams.set("optimizing", String(optimizing))
		}
		if (source) searchParams.set("source", source)
		if (includeProblems) searchParams.set("include", "problems")

		const response = await api.get<GetTableListApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE_LIST}?${searchParams.toString()}`,
		)
		return response.data
	},

	getTableDetails: async (
		catalog: string,
		database: string,
		tableName: string,
	) => {
		const response = await api.get<TableDetailsApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/details`,
		)
		return response.data
	},

	getHealthHistory: async (
		catalog: string,
		database: string,
		tableName: string,
		days: HistoryRangeDays,
	) => {
		const response = await api.get<GetHealthHistoryApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/health-history?days=${days}`,
			// A week of per-minute checks is a large payload.
			{ timeout: 60000 },
		)
		return response.data
	},

	// Refreshes the table now: Fusion reloads its settings, checks its health (waiting up to 10 s)
	// and answers with the same payload as /details. When the check is still running, the health in
	// the answer is the one stored before.
	refreshTable: async (
		catalog: string,
		database: string,
		tableName: string,
	) => {
		const response = await api.post<TableDetailsApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/refresh`,
			undefined,
			{ timeout: HEALTH_REFRESH_TIMEOUT_MS },
		)
		return response.data
	},

	// Every live file of the table: without a specId Fusion ignores the partition segment.
	// `order` sorts the whole list by file size before the page is cut.
	getTableFiles: async ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
		order,
	}: TableFilesQuery) => {
		const searchParams = new URLSearchParams({
			page: String(page),
			pageSize: String(pageSize),
		})
		if (order) {
			searchParams.set("sort", "fileSize")
			searchParams.set("order", order)
		}

		const response = await api.get<GetTableFilesApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/partitions/all/files?${searchParams.toString()}`,
		)
		return response.data
	},

	getTableSnapshots: async ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
	}: TablePageQuery) => {
		const response = await api.get<GetTableSnapshotsApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/snapshots?page=${page}&pageSize=${pageSize}`,
		)
		return response.data
	},

	getTableRuns: async ({
		catalog,
		database,
		tableName,
		page,
		pageSize,
		status,
		runType,
		days,
		processId,
	}: TableRunsQuery) => {
		const searchParams = new URLSearchParams({
			page: String(page),
			pageSize: String(pageSize),
		})
		if (status) {
			searchParams.set("status", status)
		}
		// Fusion lists compaction and snapshot-expiry runs together; `type` narrows the list
		// to one process type or a comma-separated list of them (MINOR,MAJOR,FULL).
		if (runType) {
			searchParams.set("type", runType)
		}
		if (days) searchParams.set("days", String(days))
		if (processId) searchParams.set("processId", processId)

		const response = await api.get<GetTableRunsApiResponse>(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/optimizing-processes?${searchParams.toString()}`,
			// A deep link to an unknown run answers 404; the page shows its own state, not a toast.
			processId ? { disableErrorNotification: true } : undefined,
		)
		return response.data
	},

	// Stops a run in flight; Fusion closes it.
	cancelTableRun: async (
		catalog: string,
		database: string,
		tableName: string,
		runId: string,
	) => {
		const response = await api.post(
			`${API_CONFIG.ENDPOINTS.OPT.TABLE(catalog, database, tableName)}/optimizing-processes/${encodeURIComponent(runId)}/cancel`,
			undefined,
			{ showNotification: true },
		)
		return response.data
	},

	bulkUpdateTableConfig: async (
		catalog: string,
		database: string,
		payload: UpdateTablesConfigApiRequest,
	): Promise<UpdateTableConfigApiResponse> => {
		try {
			const response = await api.put<UpdateTableConfigApiResponse>(
				API_CONFIG.ENDPOINTS.OPT.TABLES_CONFIG(catalog, database),
				payload,
				{ disableErrorNotification: true, timeout: CONFIG_UPDATE_TIMEOUT_MS },
			)
			return response.data
		} catch (error) {
			console.error("Error bulk updating table config:", error)
			const errorMessage =
				error instanceof AxiosError
					? (error.response?.data?.message ??
						"Network error - please check your connection")
					: "Unknown error occurred"
			return { success: false, message: errorMessage }
		}
	},

	updateTableConfig: async (
		catalog: string,
		database: string,
		tableName: string,
		payload: UpdateTableConfigApiRequest,
	): Promise<UpdateTableConfigApiResponse> => {
		try {
			const request: UpdateTablesConfigApiRequest = {
				tables: [tableName],
				sql_input: payload,
			}

			const response = await api.put<UpdateTableConfigApiResponse>(
				API_CONFIG.ENDPOINTS.OPT.TABLES_CONFIG(catalog, database),
				request,
				{ disableErrorNotification: true, timeout: CONFIG_UPDATE_TIMEOUT_MS },
			)
			return response.data
		} catch (error) {
			console.error("Error updating table config:", error)
			const errorMessage =
				error instanceof AxiosError
					? (error.response?.data?.message ??
						"Network error - please check your connection")
					: "Unknown error occurred"
			return {
				success: false,
				message: errorMessage,
				logs: [errorMessage],
			}
		}
	},
	getProcessLogs: async (runId: string) => {
		const response = await api.get<GetProcessLogsApiResponse>(
			API_CONFIG.ENDPOINTS.OPT.PROCESS(runId),
		)
		return response.data
	},

	downloadProcessLogFile: async (
		processId: string,
		fileId: string,
	): Promise<void> => {
		const path = `${API_CONFIG.ENDPOINTS.OPT.PROCESS(processId)}/file/${encodeURIComponent(fileId)}`
		const url = `${API_CONFIG.BASE_URL}${path}`

		try {
			// Pre-flight check to verify endpoint is accessible
			// Check endpoint with minimal data transfer
			await api.get(url, {
				headers: { Range: "bytes=0-0" },
				responseType: "blob",
			})

			// if successful, trigger download
			const link = document.createElement("a")
			link.href = url
			link.style.display = "none"
			document.body.appendChild(link)
			link.click()
			document.body.removeChild(link)
		} catch (error) {
			throw error
		}
	},

	downloadProcessLogsArchive: async (processId: string): Promise<void> => {
		const path = `${API_CONFIG.ENDPOINTS.OPT.PROCESS(processId)}/download`
		const url = `${API_CONFIG.BASE_URL}${path}`

		try {
			// Pre-flight check to verify endpoint is accessible
			// Check endpoint with minimal data transfer
			await api.get(url, {
				headers: { Range: "bytes=0-0" },
				responseType: "blob",
			})

			// if successful, trigger download
			const link = document.createElement("a")
			link.href = url
			link.style.display = "none"
			document.body.appendChild(link)
			link.click()
			document.body.removeChild(link)
		} catch (error) {
			throw error
		}
	},
}
