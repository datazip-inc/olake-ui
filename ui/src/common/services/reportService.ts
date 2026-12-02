import { Report, ReportRequest, ReportSentResponse } from "@/common/types"
import { API_CONFIG } from "@/config"
import { api } from "@/core/api"

const reportsURL = () => API_CONFIG.ENDPOINTS.ETL.REPORTS(API_CONFIG.PROJECT_ID)

// Both calls go through the OLake server, which masks credentials before
// anything leaves it. The report modal shows its own errors, so the global
// error toast is off.
export const reportService = {
	preview: async (request: ReportRequest): Promise<Report> => {
		const response = await api.post<Report>(
			`${reportsURL()}/preview`,
			request,
			{
				disableErrorNotification: true,
			},
		)
		return response.data
	},

	send: async (request: ReportRequest): Promise<ReportSentResponse> => {
		const response = await api.post<ReportSentResponse>(reportsURL(), request, {
			disableErrorNotification: true,
		})
		return response.data
	},
}
