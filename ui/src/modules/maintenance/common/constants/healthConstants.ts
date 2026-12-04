import type { TagColor } from "@/common/components"

import type { HealthCheckId, HealthStatus } from "../types"

export const HEALTH_STATUS = {
	HEALTHY: "HEALTHY",
	WARNING: "WARNING",
	CRITICAL: "CRITICAL",
	NOT_DETERMINED: "NOT_DETERMINED",
} as const

export const HEALTH_CHECK = {
	FRAGMENTS: "FRAGMENTS",
	UNDERSIZED_FILES: "UNDERSIZED_FILES",
	EQUALITY_DELETES: "EQUALITY_DELETES",
	POSITION_DELETES: "POSITION_DELETES",
	SNAPSHOT_BUILDUP: "SNAPSHOT_BUILDUP",
} as const

export const HEALTH_CHECK_STATUS = {
	OK: "OK",
	WARNING: "WARNING",
	CRITICAL: "CRITICAL",
} as const

// Fusion's score tiers: Healthy 80–100, Warning 50–79, Critical below 50.
export const HEALTH_SCORE_WARNING_BELOW = 80
export const HEALTH_SCORE_CRITICAL_BELOW = 50

export const HEALTH_STATUS_CONFIG: Record<
	HealthStatus,
	{
		label: string
		scoreRange: string
		tagColor: TagColor
		textClass: string
		dotClass: string
	}
> = {
	[HEALTH_STATUS.HEALTHY]: {
		label: "Healthy",
		scoreRange: `Score ${HEALTH_SCORE_WARNING_BELOW}-100`,
		tagColor: "success",
		textClass: "text-olake-success",
		dotClass: "bg-olake-success",
	},
	[HEALTH_STATUS.WARNING]: {
		label: "Warning",
		scoreRange: `Score ${HEALTH_SCORE_CRITICAL_BELOW}-${HEALTH_SCORE_WARNING_BELOW - 1}`,
		tagColor: "warning",
		textClass: "text-olake-warning",
		dotClass: "bg-olake-warning",
	},
	[HEALTH_STATUS.CRITICAL]: {
		label: "Critical",
		scoreRange: `Score below ${HEALTH_SCORE_CRITICAL_BELOW}`,
		tagColor: "error",
		textClass: "text-olake-error",
		dotClass: "bg-olake-error",
	},
	[HEALTH_STATUS.NOT_DETERMINED]: {
		label: "Not determined",
		scoreRange: "Not checked yet",
		tagColor: "muted",
		textClass: "text-olake-text-tertiary",
		dotClass: "bg-olake-text-disabled",
	},
}

// Problem tags of a table. Fragments and undersized files read as one "Small file" problem.
export const HEALTH_PROBLEM_LABEL: Record<HealthCheckId, string> = {
	[HEALTH_CHECK.FRAGMENTS]: "Small file",
	[HEALTH_CHECK.UNDERSIZED_FILES]: "Small file",
	[HEALTH_CHECK.EQUALITY_DELETES]: "Equality Delete",
	[HEALTH_CHECK.POSITION_DELETES]: "Position Delete",
	[HEALTH_CHECK.SNAPSHOT_BUILDUP]: "Snapshot Buildup",
}
