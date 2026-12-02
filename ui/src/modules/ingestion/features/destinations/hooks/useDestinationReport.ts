import { useRef, useState } from "react"

import { ReportContext, ReportFlow } from "@/common/types"
import { EntityTestRequest } from "@/modules/ingestion/common/types"
import { getConnectorInLowerCase } from "@/modules/ingestion/common/utils"

// Builds the report context for the destination test connection failure modal.
// Call recordFailure with the tested destination, and the job's source type
// during job creation, each time a test fails. The attempt count tells the
// OLake team how long the user has been stuck.
export const useDestinationReport = (flow: ReportFlow) => {
	const failures = useRef(0)
	const [report, setReport] = useState<ReportContext | null>(null)

	const recordFailure = (
		destination: EntityTestRequest,
		sourceType?: string,
	) => {
		failures.current += 1
		setReport({
			kind: "destination_test_connection",
			connector_type: getConnectorInLowerCase(destination.type),
			connector_version: destination.version,
			config: destination.config,
			flow,
			source_type: sourceType || undefined,
			attempt: failures.current,
		})
	}

	return { report, recordFailure }
}
