import { Outlet } from "react-router"

import HomeRedirect from "@/core/modules/HomeRedirect"
import { useIngestionStatus } from "@/core/platform/hooks/useIngestionStatus"

/** Route gate for Jobs, Sources and Destinations: Fusion-only installs have no ingestion. */
const IngestionGate: React.FC = () => {
	const { data, isLoading } = useIngestionStatus()

	// While loading, render nothing to avoid a flash redirect
	if (isLoading) return null

	if (data?.enabled ?? true) {
		return <Outlet />
	}

	return <HomeRedirect />
}

export default IngestionGate
