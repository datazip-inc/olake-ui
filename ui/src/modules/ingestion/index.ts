import type { AppModule } from "@/core/modules/types"
import { useIngestionEnabled } from "@/core/platform/hooks/useIngestionStatus"

import IngestionGate from "./common/components/IngestionGate"
import { ingestionNavModule } from "./nav"
import { ingestionRoutes } from "./route"

/**
 * Ingestion module descriptor, gated by the server's ingestion status
 * (off in Fusion-only installs, ENABLE_INGESTION=false).
 */
export const ingestionModule: AppModule = {
	nav: ingestionNavModule,
	routes: ingestionRoutes,
	gate: IngestionGate,
	useEnabled: useIngestionEnabled,
}
