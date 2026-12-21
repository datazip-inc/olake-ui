import type { ReportContext } from "@/common/types"

// reportedConnector names the connector a report is about, for analytics.
export const reportedConnector = (context: ReportContext) =>
	context.operation === "destination_check"
		? context.destination_type
		: context.source_type
