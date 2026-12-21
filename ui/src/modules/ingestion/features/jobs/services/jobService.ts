import { OperationAccepted } from "@/common/types"
import { runOperation } from "@/common/utils"
import { API_CONFIG } from "@/config/apiConfig"
import { api } from "@/core/api"
import { StreamDifferenceResponse } from "@/modules/ingestion/common/types"
import { normalizeConnectorType } from "@/modules/ingestion/common/utils"

import {
	Job,
	JobBase,
	JobTask,
	StreamDifferenceRequest,
	TaskLogsDirection,
	TaskLogsPaginationParams,
	TaskLogsResponse,
} from "../types"

export const jobService = {
	getJobs: async (showNotification?: boolean): Promise<Job[]> => {
		try {
			const response = await api.get<Job[]>(
				API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID),
				{ timeout: 0, showNotification: showNotification },
			)

			const jobs = response.data.map(job => ({
				...job,
				destination: {
					...job.destination,
					type: normalizeConnectorType(job.destination.type),
				},
			}))

			return jobs
		} catch (error) {
			console.error("Error fetching jobs from API:", error)
			throw error
		}
	},

	getJob: async (id: string): Promise<Job> => {
		try {
			const response = await api.get<Job>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}`,
				{ timeout: 300000 },
			)

			const job = {
				...response.data,
				destination: {
					...response.data.destination,
					type: normalizeConnectorType(response.data.destination.type),
				},
			}

			return job
		} catch (error) {
			console.error("Error fetching job from API:", error)
			throw error
		}
	},

	createJob: async (job: JobBase): Promise<Job> => {
		try {
			const response = await api.post<Job>(
				API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID),
				job,
				{ timeout: 300000 },
			)
			return response.data
		} catch (error) {
			console.error("Error creating job:", error)
			throw error
		}
	},

	updateJob: async (id: string, job: Partial<Job>): Promise<Job> => {
		try {
			const response = await api.put<Job>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}`,
				job,
				{ timeout: 300000, showNotification: true },
			)
			return response.data
		} catch (error) {
			console.error("Error updating job:", error)
			throw error
		}
	},

	deleteJob: async (id: number): Promise<void> => {
		try {
			await api.delete(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}`,
				{ showNotification: true },
			)
		} catch (error) {
			console.error("Error deleting job:", error)
			throw error
		}
	},

	cancelJob: async (id: string): Promise<string> => {
		try {
			const response = await api.get<any>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}/cancel`,
				{ showNotification: true },
			)
			return response.data.message
		} catch (error) {
			console.error("Error canceling job:", error)
			throw error
		}
	},

	syncJob: async (id: string): Promise<any> => {
		try {
			const response = await api.post<any>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}/sync`,
				{},
				{ timeout: 0, showNotification: true }, // Disable timeout for this request since it can take longer
			)
			return response.data
		} catch (error) {
			console.error("Error syncing job:", error)
			throw error
		}
	},

	// showNotification shows the server's toast; a background status check turns
	// it off.
	getJobTasks: async (
		id: string,
		showNotification = true,
	): Promise<JobTask[]> => {
		try {
			const response = await api.get<JobTask[]>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${id}/tasks`,
				{ timeout: 0, showNotification }, // Disable timeout for this request
			)
			return response.data
		} catch (error) {
			console.error("Error fetching job tasks:", error)
			throw error
		}
	},

	getTaskLogs: async (
		jobId: string,
		taskId: string,
		filePath: string,
		params: TaskLogsPaginationParams = {
			source: "all",
			cursor: "",
			limit: 1000,
			direction: TaskLogsDirection.Older,
		},
	): Promise<TaskLogsResponse> => {
		try {
			const { source, cursor, limit, direction } = params
			const query = new URLSearchParams({
				source,
				cursor,
				limit: String(limit),
				direction,
			})

			const response = await api.post<TaskLogsResponse>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/tasks/${taskId}/logs?${query.toString()}`,
				{ file_path: filePath },
				{ showNotification: false }, // no toast for logs
			)

			return response.data
		} catch (error) {
			console.error("Error fetching task logs:", error)
			throw error
		}
	},

	//This either pauses or resumes the job
	activateJob: async (jobId: string, activate: boolean): Promise<any> => {
		try {
			const response = await api.post<any>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/activate`,
				{ activate },
				{ showNotification: true },
			)
			return response.data
		} catch (error) {
			console.error("Error toggling job activation:", error)
			throw error
		}
	},

	clearDestination: async (jobId: string): Promise<{ message: string }> => {
		try {
			const response = await api.post<{ message: string }>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/clear-destination`,
			)

			return response.data
		} catch (error) {
			console.error("Error clearing destination:", error)
			throw error
		}
	},
	getClearDestinationStatus: async (
		jobId: string,
	): Promise<{ running: boolean }> => {
		try {
			const response = await api.get<{ running: boolean }>(
				`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/clear-destination`,
			)

			return response.data
		} catch (error) {
			console.error("Error fetching clear destination status:", error)
			throw error
		}
	},
	getStreamDifference: async (
		jobId: string,
		request: StreamDifferenceRequest,
	): Promise<{ difference_streams: StreamDifferenceResponse }> => {
		try {
			// Runs a connector container, so the POST only starts it and the diff is
			// collected by polling.
			return await runOperation<{
				difference_streams: StreamDifferenceResponse
			}>(async () => {
				const response = await api.post<OperationAccepted>(
					`${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/stream-difference`,
					request,
					// Untimed: unlike the other submits, this body *is* the streams
					// catalog and has been seen near 10 MB. Uploading that on a slow link
					// takes well over a minute, and the upload is never idle.
					{ timeout: 0 },
				)
				return response.data
			})
		} catch (error) {
			console.error("Error getting stream difference:", error)
			throw error
		}
	},

	downloadTaskLogs: async (jobId: string, filePath: string): Promise<void> => {
		const params = new URLSearchParams({
			file_path: filePath,
		})

		const url = `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.ETL.JOBS(API_CONFIG.PROJECT_ID)}/${jobId}/logs/download?${params.toString()}`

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
