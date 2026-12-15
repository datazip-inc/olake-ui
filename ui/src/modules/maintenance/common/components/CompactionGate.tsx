import { Outlet } from "react-router"

import HomeRedirect from "@/core/modules/HomeRedirect"
import { useOptimizationStatus } from "@/core/platform/hooks/useOptimizationStatus"

const CompactionGate: React.FC = () => {
	const { data, isLoading } = useOptimizationStatus()

	// While loading, render nothing to avoid a flash redirect
	if (isLoading) return null

	if (data?.enabled) {
		return <Outlet />
	}

	return <HomeRedirect />
}

export default CompactionGate
