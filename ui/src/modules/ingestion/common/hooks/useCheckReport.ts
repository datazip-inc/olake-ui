import { useState } from "react"

import { ReportContext, ReportUIFlow } from "@/common/types"
import { EntityTestRequest } from "@/modules/ingestion/common/types"
import { getConnectorInLowerCase } from "@/modules/ingestion/common/utils"

// Builds the report context for a failed test connection. Call recordFailure
// with what was tested each time a test fails; for a destination tested during
// job creation, pass the job's source type: the test ran in that driver's image,
// tagged with the destination's version.
export const useCheckReport = (uiFlow: ReportUIFlow) => {
	const [report, setReport] = useState<ReportContext | null>(null)

	const recordFailure = (
		side: "source" | "destination",
		tested: EntityTestRequest,
		sourceType?: string,
	) => {
		const type = getConnectorInLowerCase(tested.type)
		if (side === "source") {
			setReport({
				group: "check",
				ui_flow: uiFlow,
				operation: "source_check",
				source_type: type,
				source_version: tested.version,
			})
			return
		}
		setReport({
			group: "check",
			ui_flow: uiFlow,
			operation: "destination_check",
			destination_type: type,
			destination_version: tested.version,
			source_type: sourceType ? getConnectorInLowerCase(sourceType) : undefined,
		})
	}

	return { report, recordFailure }
}
