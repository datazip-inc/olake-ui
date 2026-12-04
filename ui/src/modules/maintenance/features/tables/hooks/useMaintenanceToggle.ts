import { useState } from "react"

import type { TableRef, ToggleTableMaintenanceRequest } from "../types"
import { getTableId } from "../utils"
import { useToggleTableMaintenance } from "./mutations/useTableMutations"

// The maintenance switch of a table, wherever it is shown: runs the toggle, tells which table
// is mid-flight, and keeps the logs of a failed toggle so the caller can offer a retry.
export const useMaintenanceToggle = () => {
	const { mutate, isPending, variables } = useToggleTableMaintenance()
	const [errorLogs, setErrorLogs] = useState<string[] | null>(null)
	const [failedRequest, setFailedRequest] =
		useState<ToggleTableMaintenanceRequest | null>(null)

	const toggle = (request: ToggleTableMaintenanceRequest) =>
		mutate(request, {
			onSuccess: result => {
				if (result.success) return
				setFailedRequest(request)
				setErrorLogs(result.logs ?? (result.message ? [result.message] : []))
			},
		})

	return {
		toggle,
		isPendingFor: (table: TableRef) =>
			isPending && !!variables && getTableId(variables) === getTableId(table),
		errorLogs,
		clearError: () => setErrorLogs(null),
		retry: () => {
			setErrorLogs(null)
			if (failedRequest) toggle(failedRequest)
		},
	} as const
}
