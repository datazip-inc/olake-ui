import { HEALTH_CHECK } from "@/modules/maintenance/common/constants"
import type { HealthCheckId } from "@/modules/maintenance/common/types"

// Problem tags of a table. Small and medium files read as one "Small file" problem.
export const HEALTH_PROBLEM_LABEL: Record<HealthCheckId, string> = {
	[HEALTH_CHECK.SMALL_FILES]: "Small file",
	[HEALTH_CHECK.MEDIUM_FILES]: "Small file",
	[HEALTH_CHECK.EQUALITY_DELETES]: "Equality Delete",
	[HEALTH_CHECK.POSITION_DELETES]: "Position Delete",
	[HEALTH_CHECK.SNAPSHOT_BUILDUP]: "Snapshot Buildup",
}
