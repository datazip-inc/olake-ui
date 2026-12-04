import { useIngestionStatus } from "@/core/platform/hooks/useIngestionStatus"
import { useOptimizationStatus } from "@/core/platform/hooks/useOptimizationStatus"

/**
 * Whether the System Settings page is available. Its alerts only cover ingestion jobs, so
 * Fusion-only installs have no Settings page. It stays on when no module is enabled, since
 * Settings is then the home page. Returns null while the module statuses load.
 */
export const useSettingsEnabled = (): boolean | null => {
	const ingestion = useIngestionStatus()
	const optimization = useOptimizationStatus()

	if (ingestion.isLoading || optimization.isLoading) return null
	return (ingestion.data?.enabled ?? true) || !optimization.data?.enabled
}
