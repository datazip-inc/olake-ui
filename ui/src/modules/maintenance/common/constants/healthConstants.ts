import type { TagColor } from "@/common/components"

import type { HealthCheckStatus, HealthStatus } from "../types"

export const HEALTH_STATUS = {
	HEALTHY: "HEALTHY",
	WARNING: "WARNING",
	CRITICAL: "CRITICAL",
	NOT_DETERMINED: "NOT_DETERMINED",
} as const

export const HEALTH_CHECK = {
	SMALL_FILES: "SMALL_FILES",
	MEDIUM_FILES: "MEDIUM_FILES",
	EQUALITY_DELETES: "EQUALITY_DELETES",
	POSITION_DELETES: "POSITION_DELETES",
	SNAPSHOT_BUILDUP: "SNAPSHOT_BUILDUP",
} as const

// Fusion's score tiers: Healthy 80–100, Warning 50–79, Critical below 50.
export const HEALTH_SCORE_WARNING_BELOW = 80
export const HEALTH_SCORE_CRITICAL_BELOW = 50

export const HEALTH_STATUS_CONFIG: Record<
	HealthStatus,
	{
		label: string
		tagColor: TagColor
		textClass: string
		bgClass: string
		dotClass: string
	}
> = {
	[HEALTH_STATUS.HEALTHY]: {
		label: "Healthy",
		tagColor: "success",
		textClass: "text-olake-success",
		bgClass: "bg-olake-success-bg",
		dotClass: "bg-olake-success",
	},
	[HEALTH_STATUS.WARNING]: {
		label: "Warning",
		tagColor: "warning",
		textClass: "text-olake-warning",
		bgClass: "bg-olake-warning-bg",
		dotClass: "bg-olake-warning",
	},
	[HEALTH_STATUS.CRITICAL]: {
		label: "Critical",
		tagColor: "error",
		textClass: "text-olake-error",
		bgClass: "bg-olake-error-bg",
		dotClass: "bg-olake-error",
	},
	[HEALTH_STATUS.NOT_DETERMINED]: {
		label: "Not determined",
		tagColor: "muted",
		textClass: "text-olake-text-tertiary",
		bgClass: "bg-olake-surface-muted",
		dotClass: "bg-olake-text-disabled",
	},
}

// Status of one health check against its limits.
export const HEALTH_CHECK_STATUS = {
	OK: "OK",
	WARNING: "WARNING",
	CRITICAL: "CRITICAL",
} as const

// The table tier each check status reads as, so a check takes its name and colours from
// HEALTH_STATUS_CONFIG ("Healthy", not "OK").
export const CHECK_STATUS_HEALTH: Record<HealthCheckStatus, HealthStatus> = {
	[HEALTH_CHECK_STATUS.OK]: HEALTH_STATUS.HEALTHY,
	[HEALTH_CHECK_STATUS.WARNING]: HEALTH_STATUS.WARNING,
	[HEALTH_CHECK_STATUS.CRITICAL]: HEALTH_STATUS.CRITICAL,
}
