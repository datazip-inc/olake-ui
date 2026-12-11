import { ReportRequest, ReportResponse } from "@/common/types"
import { API_CONFIG } from "@/config"
import { api } from "@/core/api"

// The server sends the report with the run's logs and answers once it is
// delivered. Large logs take minutes to upload, so the call waits a little
// longer than the server's own 10 minute limit, instead of the usual 10 s.
const REPORT_TIMEOUT_MS = 11 * 60 * 1000

// The report panel shows its own errors, so the global error toast is off.
export const reportService = {
	send: async (request: ReportRequest): Promise<ReportResponse> => {
		const response = await api.post<ReportResponse>(
			API_CONFIG.ENDPOINTS.ETL.REPORTS(API_CONFIG.PROJECT_ID),
			request,
			{ disableErrorNotification: true, timeout: REPORT_TIMEOUT_MS },
		)
		return response.data
	},
}
