import { ReportRequest, ReportSentResponse } from "@/common/types"
import { API_CONFIG } from "@/config"
import { api } from "@/core/api"

// The OLake server reads the run, masks credentials and sends the report. It
// answers once OLake has the report; the run's files follow in the background.
// The report panel shows its own errors, so the global error toast is off.
export const reportService = {
	send: async (request: ReportRequest): Promise<ReportSentResponse> => {
		const response = await api.post<ReportSentResponse>(
			API_CONFIG.ENDPOINTS.ETL.REPORTS(API_CONFIG.PROJECT_ID),
			request,
			{ disableErrorNotification: true },
		)
		return response.data
	},
}
