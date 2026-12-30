import { HEALTH_CHECK, HEALTH_CHECK_STATUS, HEALTH_STATUS } from "../constants"
import type { ValueOf } from "./utilityTypes"

// Table tier Fusion derives from the health score.
export type HealthStatus = ValueOf<typeof HEALTH_STATUS>

// Checks the health score is built from and the UI shows.
export type HealthCheckId = ValueOf<typeof HEALTH_CHECK>

// Status of one health check against its limits.
export type HealthCheckStatus = ValueOf<typeof HEALTH_CHECK_STATUS>
