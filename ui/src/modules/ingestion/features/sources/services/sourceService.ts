import { SUBMIT_TIMEOUT_MS } from "@/common/constants"
import {
	OperationAccepted,
	SpecResponse,
	TestConnectionResponse,
} from "@/common/types"
import { awaitOperation, OperationError, runOperation } from "@/common/utils"
import { API_CONFIG } from "@/config"
import { trackTestConnection } from "@/core/analytics/analyticsUtils"
import { api } from "@/core/api"
import {
	DiscoverResponse,
	Entity,
	EntityBase,
	EntityTestRequest,
} from "@/modules/ingestion/common/types"
import { describeConnectionFailure } from "@/modules/ingestion/common/utils"

export const sourceService = {
	getSources: async (): Promise<Entity[]> => {
		try {
			const response = await api.get<Entity[]>(
				API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID),
				{ timeout: 0 }, // Disable timeout for this request since it can take longer
			)

			return response.data.map(item => ({
				...item,
				config: JSON.parse(item.config),
			}))
		} catch (error) {
			console.error("Error fetching sources from API:", error)
			throw error
		}
	},

	getSource: async (id: string): Promise<Entity> => {
		try {
			const response = await api.get<Entity>(
				`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/${id}`,
			)

			const source = {
				...response.data,
				config: JSON.parse(response.data.config),
			}

			return source
		} catch (error) {
			console.error("Error fetching source from API:", error)
			throw error
		}
	},

	createSource: async (source: EntityBase) => {
		try {
			const response = await api.post<EntityBase>(
				API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID),
				source,
			)
			return response.data
		} catch (error) {
			console.error("Error creating source:", error)
			throw error
		}
	},

	updateSource: async (id: string, source: EntityBase) => {
		try {
			const response = await api.put<Entity>(
				`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/${id}`,
				{
					name: source.name,
					type: source.type.toLowerCase(),
					version: source.version,
					config:
						typeof source.config === "string"
							? source.config
							: JSON.stringify(source.config),
				},
				// 60s: a version upgrade converts every legacy job of the source in this request
				{ timeout: 60000, showNotification: true },
			)
			return response.data
		} catch (error) {
			console.error("Error updating source:", error)
			throw error
		}
	},

	deleteSource: async (id: string) => {
		try {
			await api.delete(
				`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/${id}`,
				{ showNotification: true },
			)
		} catch (error) {
			console.error("Error deleting source:", error)
			throw error
		}
	},

	testSourceConnection: async (
		source: EntityTestRequest,
		existing: boolean = false,
		signal?: AbortSignal,
	) => {
		// The check's operation ID names the run if the user reports a failure.
		let operation_id: string | undefined
		try {
			// The POST only starts the check; the result arrives by polling.
			const data = await runOperation<TestConnectionResponse>(async () => {
				const response = await api.post<OperationAccepted>(
					`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/test`,
					{
						type: source.type.toLowerCase(),
						version: source.version,
						config: source.config,
					},
					{
						timeout: SUBMIT_TIMEOUT_MS,
						signal,
						disableErrorNotification: true,
					},
				)
				operation_id = response.data.operation_id
				return response.data
			}, signal)

			trackTestConnection(true, source, data, existing)
			return {
				success: true,
				message: "success",
				data,
				operation_id,
			}
		} catch (error) {
			// a cancelled test is not a failed connection; let the caller see the abort
			if (signal?.aborted) throw error
			console.error("Error testing source connection:", error)
			const errorMessage = describeConnectionFailure(error)
			return {
				success: false,
				message: errorMessage,
				operation_id,
				data: {
					connection_result: {
						message: errorMessage,
						status: "FAILED" as const,
					},
					logs: [
						{
							level: "error",
							time: new Date().toISOString(),
							message: errorMessage,
						},
					],
				},
			}
		}
	},

	getSourceVersions: async (type: string) => {
		try {
			const response = await api.get<{ version: string[] }>(
				`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/versions`,
				{
					params: { type },
					// Untimed: does a container-registry lookup server-side, which has no
					// deadline of its own and falls back to locally cached images.
					timeout: 0,
				},
			)
			return response.data
		} catch (error) {
			console.error("Error getting source versions:", error)
			throw error
		}
	},

	getSourceSpec: async (
		type: string,
		version: string,
		signal?: AbortSignal,
		available_query_engines = false,
	) => {
		try {
			// The POST only starts the spec fetch; the result arrives by polling. The one
			// exception is a query-engine request against an image too old to support it:
			// there is nothing to run, so the server answers 200 with the final (empty)
			// spec straight away.
			const response = await api.post<OperationAccepted | SpecResponse>(
				`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/spec`,
				{
					type: type.toLowerCase(),
					version,
					available_query_engines,
				},
				{
					timeout: SUBMIT_TIMEOUT_MS,
					signal,
					disableErrorNotification: true,
				},
			)
			if (response.status !== 202) {
				return response.data as SpecResponse
			}
			return await awaitOperation<SpecResponse>(
				(response.data as OperationAccepted).operation_id,
				signal,
			)
		} catch (error: any) {
			console.error("Error getting source spec:", error)
			const serverMessage = error?.response?.data?.message
			throw new Error(
				serverMessage ?? error?.message ?? "Failed to fetch source spec",
			)
		}
	},

	//fetches source specific streams
	getSourceStreams: async (
		name: string,
		type: string,
		version: string,
		config: string,
		job_name: string,
		job_id?: number,
		max_discover_threads?: number | null,
		target_query_engines?: string[],
		destination_config?: string,
		signal?: AbortSignal,
	) => {
		try {
			// The POST only starts discovery; the catalog arrives by polling.
			return await runOperation<DiscoverResponse>(async () => {
				const response = await api.post<OperationAccepted>(
					`${API_CONFIG.ENDPOINTS.ETL.SOURCES(API_CONFIG.PROJECT_ID)}/streams`,
					{
						name,
						type,
						job_name,
						job_id: job_id ? job_id : -1,
						version,
						config,
						max_discover_threads,
						target_query_engines,
						destination_config,
					},
					{
						timeout: SUBMIT_TIMEOUT_MS,
						signal,
						disableErrorNotification: true,
					},
				)
				return response.data
			}, signal)
		} catch (error: any) {
			console.error("Error getting source streams:", error)
			// A discover that ran and failed keeps its operation ID for a report.
			if (error instanceof OperationError) throw error
			const serverMessage = error?.response?.data?.message
			throw new Error(
				serverMessage ?? error?.message ?? "Failed to get source streams",
			)
		}
	},
}
