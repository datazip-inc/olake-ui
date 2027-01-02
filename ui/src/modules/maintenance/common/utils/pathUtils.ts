import { TABLE_LIST_QUERY_PARAM } from "../constants"

// Paths of the maintenance pages, so every link between them is built the same way.

type SearchInit = ConstructorParameters<typeof URLSearchParams>[0]

interface TablePathRef {
	catalog: string
	database: string
	name: string
}

const withSearch = (path: string, params?: SearchInit): string => {
	const search = new URLSearchParams(params).toString()
	return search ? `${path}?${search}` : path
}

// The Overview, narrowed to one catalog when one is given.
export const getOverviewPath = (catalog?: string): string =>
	withSearch(
		"/maintenance/overview",
		catalog ? { [TABLE_LIST_QUERY_PARAM.CATALOG]: catalog } : undefined,
	)

// The Tables list with the given filters, keyed as TABLE_LIST_QUERY_PARAM names them.
export const getTableListPath = (params?: SearchInit): string =>
	withSearch("/maintenance/tables", params)

// A table's page, optionally on a given tab with extra query params.
export const getTableDetailPath = (
	{ catalog, database, name }: TablePathRef,
	params?: SearchInit,
): string =>
	withSearch(
		`/maintenance/tables/${encodeURIComponent(catalog)}/${encodeURIComponent(database)}/${encodeURIComponent(name)}`,
		params,
	)

// The logs page of one run of a table.
export const getRunLogsPath = (
	table: TablePathRef,
	runId: string,
	params?: SearchInit,
): string =>
	withSearch(
		`${getTableDetailPath(table)}/runs/${encodeURIComponent(runId)}/logs`,
		params,
	)
