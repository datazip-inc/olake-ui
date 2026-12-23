import type { AppModule } from "@/core/modules/types"
import { useIngestionStatus } from "@/core/platform/hooks/useIngestionStatus"

import IngestionGate from "./common/components/IngestionGate"
import { ingestionNavModule } from "./nav"
import { ingestionRoutes } from "./route"

/**
 * Ingestion module descriptor, gated by the server's ingestion status
 * (off in Fusion-only installs, ENABLE_INGESTION=false). It stays on while the status loads and
 * when an older server does not know the endpoint.
 */
export const ingestionModule: AppModule = {
	nav: ingestionNavModule,
	routes: ingestionRoutes,
	gate: IngestionGate,
	useEnabled: () => useIngestionStatus().data?.enabled ?? true,
}
