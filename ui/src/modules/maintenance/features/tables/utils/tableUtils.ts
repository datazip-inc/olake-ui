import { LATEST_RUN_SLOTS } from "../constants"
import type {
	FusionLastRuns,
	FusionTableListItem,
	GetTableListApiResponse,
	LatestRun,
	LatestRunsByKind,
	Table,
	TableRef,
} from "../types"

// Stable id of a table across catalogs, also its row key.
export const getTableId = ({ catalog, database, name }: TableRef): string =>
	`${catalog}/${database}/${name}`

// Path of a table's detail page, optionally on a given tab with extra query params.
export const getTableDetailPath = (
	{ catalog, database, name }: TableRef,
	params?: Record<string, string>,
): string => {
	const path = `/maintenance/tables/${encodeURIComponent(catalog)}/${encodeURIComponent(database)}/${encodeURIComponent(name)}`
	const search = new URLSearchParams(params).toString()
	return search ? `${path}?${search}` : path
}

// Page number kept in a URL query param: 1 when the param is absent or not a page number.
export const getPageParam = (params: URLSearchParams, key: string): number => {
	const page = Number.parseInt(params.get(key) ?? "", 10)
	return Number.isNaN(page) || page < 1 ? 1 : page
}

// Latest run per job as the Last Run Status cell shows it.
const mapLatestRuns = (lastRuns: FusionLastRuns): LatestRunsByKind =>
	Object.fromEntries(
		LATEST_RUN_SLOTS.map(({ key }) => {
			const last = lastRuns[key]
			const run: LatestRun = last && {
				status: last.status,
				runId: last.processId,
				finishTime: last.finishTime ?? undefined,
			}
			return [key, run]
		}),
	) as LatestRunsByKind

const mapFusionTableListItemToTable = (item: FusionTableListItem): Table => {
	const ref: TableRef = {
		catalog: item.catalog,
		database: item.db,
		name: item.table,
	}
	return {
		...ref,
		id: getTableId(ref),
		healthScore: item.healthScore,
		healthStatus: item.healthStatus,
		dataSize: item.dataSize,
		olakeCreated: item.olakeCreated,
		// The Status toggle covers both features; off switches both off.
		maintenanceEnabled: item.optimizingEnabled || item.cleanupEnabled,
		lastRuns: mapLatestRuns(item.lastRuns),
		problems: item.problems ?? [],
	}
}

// One page of Fusion's table list as rows, with the total across all pages.
export const mapGetTableListResponseToTables = (
	response: GetTableListApiResponse,
): { tables: Table[]; total: number } => ({
	tables: (response.result?.list ?? []).map(mapFusionTableListItemToTable),
	total: response.result?.total ?? 0,
})

// Snapshot ids are 19 digits; the first eight identify one well enough in a card.
export const shortenSnapshotId = (snapshotId: string): string =>
	snapshotId.length > 8 ? `${snapshotId.slice(0, 8)}…` : snapshotId
