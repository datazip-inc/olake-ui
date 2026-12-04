import { Navigate } from "react-router"

import { useHomePath } from "./useHomePath"

/** Redirects to the landing page of the first enabled module. */
const HomeRedirect: React.FC = () => {
	const homePath = useHomePath()

	// While loading, render nothing to avoid a flash redirect
	if (!homePath) return null

	return (
		<Navigate
			to={homePath}
			replace
		/>
	)
}

export default HomeRedirect
