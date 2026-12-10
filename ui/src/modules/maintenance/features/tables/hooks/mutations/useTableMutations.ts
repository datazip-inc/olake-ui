import { useMutation, useQueryClient } from "@tanstack/react-query"

import { overviewKeys } from "@/modules/maintenance/features/overview/constants"

import { tableKeys } from "../../constants"
import { tableService } from "../../services"
import type {
	BulkUpdateTablesConfigRequest,
	CancelRunRequest,
	RefreshTableHealthResult,
	TableDetailsApiResponse,
	TableRef,
	ToggleTableMaintenanceRequest,
	UpdateTableConfigApiRequest,
	UpdateTableConfigApiResponse,
} from "../../types"
import {
	getMaintenanceToggleRequest,
	groupTablesByDatabase,
	isHealthCheckPending,
	mapTableDetailsResponseToTableDetailsApiModel,
	mergeConfigResults,
} from "../../utils"

// A config write changes the lists, each written table's /details and the Overview's counts,
// so those are refetched. The server has Fusion refresh each table before it answers the save:
// the refetched lists already show the new state, and the refresh can add a point to the
// table's health history, so that is refetched too. Files and snapshots do not change.
// The promise settles when the lists, the details and the Overview have landed; the history is
// a large payload that no spinner waits for.
const useInvalidateAfterConfigWrite = () => {
	const queryClient = useQueryClient()
	return (tables: TableRef[]) => {
		for (const { catalog, database, name } of tables) {
			void queryClient.invalidateQueries({
				queryKey: tableKeys.healthHistories(catalog, database, name),
			})
		}
		return Promise.all([
			queryClient.invalidateQueries({ queryKey: tableKeys.lists() }),
			queryClient.invalidateQueries({ queryKey: overviewKeys.all() }),
			...tables.map(({ catalog, database, name }) =>
				queryClient.invalidateQueries({
					queryKey: tableKeys.details(catalog, database, name),
				}),
			),
		])
	}
}

// Flips a table's maintenance switch.
export const useToggleTableMaintenance = () => {
	const invalidateAfterConfigWrite = useInvalidateAfterConfigWrite()

	return useMutation({
		// Returned, so the mutation stays pending until the refetches land: the row's switch then
		// goes from its spinner straight to the new value.
		onSuccess: (_data, { catalog, database, name }) =>
			invalidateAfterConfigWrite([{ catalog, database, name }]),
		mutationFn: async ({
			catalog,
			database,
			name,
			enabled,
		}: ToggleTableMaintenanceRequest) => {
			// Switching on seeds defaults where the table has none, so its current config is read
			// first; switching off needs nothing from it.
			const details = enabled
				? mapTableDetailsResponseToTableDetailsApiModel(
						await tableService.getTableDetails(catalog, database, name),
					)
				: undefined

			return tableService.updateTableConfig(
				catalog,
				database,
				name,
				getMaintenanceToggleRequest(enabled, details),
			)
		},
	})
}

// Writes one config to tables anywhere in the lake: one call per catalog and database.
export const useBulkUpdateTablesConfig = () => {
	const invalidateAfterConfigWrite = useInvalidateAfterConfigWrite()

	return useMutation({
		onSuccess: (_data, { tables }) => {
			void invalidateAfterConfigWrite(tables)
		},
		mutationFn: async ({
			tables,
			config,
		}: BulkUpdateTablesConfigRequest): Promise<UpdateTableConfigApiResponse> => {
			const results = await Promise.all(
				groupTablesByDatabase(tables).map(async group => {
					const [{ catalog, database }] = group
					const result = await tableService.bulkUpdateTableConfig(
						catalog,
						database,
						{ tables: group.map(table => table.name), sql_input: config },
					)
					return { catalog, database, result }
				}),
			)
			return mergeConfigResults(results)
		},
	})
}

export const useUpdateTableConfig = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	const invalidateAfterConfigWrite = useInvalidateAfterConfigWrite()

	return useMutation({
		onSuccess: () => {
			void invalidateAfterConfigWrite([{ catalog, database, name: tableName }])
		},
		mutationFn: (payload: UpdateTableConfigApiRequest) =>
			tableService.updateTableConfig(catalog, database, tableName, payload),
	})
}

export const useCancelTableRun = () => {
	const queryClient = useQueryClient()

	return useMutation({
		// Returned, so the mutation stays pending until the runs are read again: the run's Cancel
		// stays disabled until the row shows its new state, and cannot be sent a second time.
		onSuccess: (_data, { catalog, database, name }) =>
			Promise.all([
				queryClient.invalidateQueries({
					queryKey: tableKeys.allRuns(catalog, database, name),
				}),
				queryClient.invalidateQueries({ queryKey: tableKeys.lists() }),
			]),
		mutationFn: ({ catalog, database, name, runId }: CancelRunRequest) =>
			tableService.cancelTableRun(catalog, database, name, runId),
	})
}

// Refreshes the table now. Fusion answers with the table's /details, which replaces the cached
// one, so no second /details call is made; the history is fetched again since it gained a point,
// unless Fusion is still checking: then it gains its point when that check lands.
export const useRefreshTableHealth = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (): Promise<RefreshTableHealthResult> => {
			const detailsKey = tableKeys.details(catalog, database, tableName)
			// The cached /details can be minutes old while Fusion checks again every minute, so the
			// baseline is read fresh right before the refresh. It is a plain call, not a fetch of
			// the shared query: a failure there would put the page into its error state in the
			// middle of a refresh. If the read fails, the cached value still serves: the refresh
			// itself must not depend on it.
			const before = await tableService
				.getTableDetails(catalog, database, tableName, true)
				.catch(() =>
					queryClient.getQueryData<TableDetailsApiResponse>(detailsKey),
				)
			const checkedBefore = before?.result?.health?.checkedAt
			const response = await tableService.refreshTable(
				catalog,
				database,
				tableName,
			)
			// A /details read still in flight (the still-checking poll) would write its older
			// answer over this one.
			await queryClient.cancelQueries({ queryKey: detailsKey })
			queryClient.setQueryData<TableDetailsApiResponse>(detailsKey, response)

			const stillChecking = isHealthCheckPending(response, checkedBefore)
			if (!stillChecking) {
				void queryClient.invalidateQueries({
					queryKey: tableKeys.healthHistories(catalog, database, tableName),
				})
			}
			return {
				stillChecking,
				checkedAt: response.result?.health?.checkedAt ?? null,
			}
		},
	})
}

export const useDownloadProcessLogFile = () => {
	return useMutation({
		mutationFn: ({
			processId,
			fileId,
		}: {
			processId: string
			fileId: string
		}) => tableService.downloadProcessLogFile(processId, fileId),
	})
}

export const useDownloadProcessLogsArchive = () => {
	return useMutation({
		mutationFn: (processId: string) =>
			tableService.downloadProcessLogsArchive(processId),
	})
}
