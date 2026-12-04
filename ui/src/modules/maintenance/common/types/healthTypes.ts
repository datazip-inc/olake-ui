import { HEALTH_CHECK, HEALTH_CHECK_STATUS, HEALTH_STATUS } from "../constants"

type ValueOf<T> = T[keyof T]

// Table tier Fusion derives from the health score.
export type HealthStatus = ValueOf<typeof HEALTH_STATUS>

// Checks the health score is built from and the UI shows.
export type HealthCheckId = ValueOf<typeof HEALTH_CHECK>

export type HealthCheckStatus = ValueOf<typeof HEALTH_CHECK_STATUS>
