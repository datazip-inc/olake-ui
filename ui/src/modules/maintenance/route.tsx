import { lazy } from "react"
import { RouteObject } from "react-router"

const lazyComponents = {
	Overview: lazy(() => import("./features/overview/pages/Overview")),
	Tables: lazy(() => import("./features/tables/pages/Tables")),
	TableDetail: lazy(() => import("./features/tables/pages/TableDetail")),
	RunsRedirect: lazy(() => import("./features/tables/pages/RunsRedirect")),
	RunLogs: lazy(() => import("./features/tables/pages/RunLogs")),
	Catalogs: lazy(() => import("./features/catalogs/pages/Catalogs")),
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
		element: <lazyComponents.RunsRedirect />,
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
