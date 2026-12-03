import { Navigate, Outlet } from "react-router"

import { useSettingsEnabled } from "@/core/modules/useSettingsEnabled"

/** Sends Fusion-only installs, which have no Settings page, back to the home page. */
const SettingsGate: React.FC = () => {
	const settingsEnabled = useSettingsEnabled()

	// While loading, render nothing to avoid a flash redirect
	if (settingsEnabled === null) return null
	if (!settingsEnabled)
		return (
			<Navigate
				to="/"
				replace
			/>
		)

	return <Outlet />
}

export default SettingsGate
