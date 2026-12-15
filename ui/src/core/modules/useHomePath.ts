import { useIngestionStatus } from "@/core/platform/hooks/useIngestionStatus"
import { useOptimizationStatus } from "@/core/platform/hooks/useOptimizationStatus"

/**
 * Landing page of the first enabled module: Jobs when ingestion is on, otherwise Catalogs
 * (Fusion-only installs, where a catalog must be added before any table shows), otherwise
 * Settings. Returns null while the module statuses load.
 *
 * Kept free of the module registry on purpose: the module gates use it, and the registry imports
 * the modules, so importing the registry here would create an import cycle.
 */
export const useHomePath = (): string | null => {
	const ingestion = useIngestionStatus()
	const optimization = useOptimizationStatus()

	if (ingestion.isLoading || optimization.isLoading) return null
	if (ingestion.data?.enabled ?? true) return "/jobs"
	if (optimization.data?.enabled) return "/maintenance/catalogs"
	return "/settings"
}
