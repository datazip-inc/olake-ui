import { lazy } from "react"
import { Navigate, RouteObject, useParams, useSearchParams } from "react-router"

import {
	TABLE_DETAIL_QUERY_PARAM,
	TABLE_DETAIL_TAB,
} from "./features/tables/constants"
import { getTableDetailPath } from "./features/tables/utils/tableUtils"

const lazyComponents = {
	Overview: lazy(() => import("./features/overview/pages/Overview")),
	Tables: lazy(() => import("./features/tables/pages/Tables")),
	TableDetail: lazy(() => import("./features/tables/pages/TableDetail")),
	RunLogs: lazy(() => import("./features/tables/pages/RunLogs")),
	Catalogs: lazy(() => import("./features/catalogs/pages/Catalogs")),
}

// The run history page became the Runs tab of the table; old links keep working.
// eslint-disable-next-line react-refresh/only-export-components
const RunsRedirect = () => {
	const { catalog = "", database = "", tableName = "" } = useParams()
	const [searchParams] = useSearchParams()
	return (
		<Navigate
			to={getTableDetailPath(
				{ catalog, database, name: tableName },
				{
					...Object.fromEntries(searchParams),
					[TABLE_DETAIL_QUERY_PARAM.TAB]: TABLE_DETAIL_TAB.RUNS,
				},
			)}
			replace
		/>
	)
}

export const maintenanceRoutes: RouteObject[] = [
	{
		path: "maintenance/overview",
		element: <lazyComponents.Overview />,
	},
	{
		path: "maintenance/tables",
		element: <lazyComponents.Tables />,
	},
	{
		path: "maintenance/tables/:catalog/:database/:tableName",
		element: <lazyComponents.TableDetail />,
	},
	{
		path: "maintenance/tables/:catalog/:database/:tableName/runs",
		element: <RunsRedirect />,
	},
	{
		path: "maintenance/tables/:catalog/:database/:tableName/runs/:runId/logs",
		element: <lazyComponents.RunLogs />,
	},
	{
		path: "maintenance/catalogs",
		element: <lazyComponents.Catalogs />,
	},
]
