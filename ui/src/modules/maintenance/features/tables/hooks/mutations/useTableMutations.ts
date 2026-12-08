import { useMutation, useQueryClient } from "@tanstack/react-query"

import { overviewKeys } from "@/modules/maintenance/features/overview/constants"

import {
	DEFAULT_CLEANUP_CONFIG,
	DEFAULT_OPTIMIZE_CONFIG,
	tableKeys,
} from "../../constants"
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
	getConfigResultLogs,
	mapCleanupConfigToApiRequest,
	mapOptimizeConfigToApiRequest,
	mapTableDetailsResponseToTableDetailsApiModel,
} from "../../utils"

// Config writes change the lists, the table's /details and the Overview's counts, not its
// health history, files or snapshots, so only those are refetched. The server has Fusion refresh
// each table before it answers the save, so the refetched lists already show the new state.
// The promise settles when the refetches have landed.
const useInvalidateAfterConfigWrite = () => {
	const queryClient = useQueryClient()
	return (tables: TableRef[]) =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: tableKeys.lists() }),
			queryClient.invalidateQueries({ queryKey: overviewKeys.all() }),
			...tables.map(({ catalog, database, name }) =>
				queryClient.invalidateQueries({
					queryKey: tableKeys.details(catalog, database, name),
				}),
			),
		])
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
			// The switch covers both features: on enables optimization and snapshot expiry,
			// off disables both. Never-configured tables get the defaults on the way up.
			let config: UpdateTableConfigApiRequest = {
				enabled_for_optimization: enabled.toString(),
				snapshot_expiry_enabled: enabled.toString(),
			}

			if (enabled) {
				const details = mapTableDetailsResponseToTableDetailsApiModel(
					await tableService.getTableDetails(catalog, database, name),
				)

				// Optimize defaults are seeded per property too, so a target file size the table
				// already has is not overwritten when only the crons are missing.
				const optimizeDefaults = mapOptimizeConfigToApiRequest(
					DEFAULT_OPTIMIZE_CONFIG,
				)
				if (!details.optimizationConfigured) {
					config = {
						minor_cron: optimizeDefaults.minor_cron,
						major_cron: optimizeDefaults.major_cron,
						full_cron: optimizeDefaults.full_cron,
						...config,
					}
				}
				if (details.targetFileSize === undefined) {
					config = {
						target_file_size: optimizeDefaults.target_file_size,
						...config,
					}
				}

				// Cleanup defaults are seeded per property, only where the table has none, so every
				// saved value survives the toggle, including a cron of "" (the user picked "Never").
				const cleanupDefaults = mapCleanupConfigToApiRequest(
					DEFAULT_CLEANUP_CONFIG,
				)
				config = {
					...(details.snapshotExpiryCron === undefined
						? { snapshot_expiry_cron: cleanupDefaults.snapshot_expiry_cron }
						: {}),
					...(details.snapshotKeepDuration === undefined
						? { snapshot_keep_duration: cleanupDefaults.snapshot_keep_duration }
						: {}),
					...(details.snapshotKeepMinCount === undefined
						? {
								snapshot_keep_min_count:
									cleanupDefaults.snapshot_keep_min_count,
							}
						: {}),
					...config,
				}
			}

			return tableService.updateTableConfig(catalog, database, name, config)
		},
	})
}

// Tables of one catalog and database, the unit Fusion's config endpoint works on.
const groupTablesByDatabase = (tables: TableRef[]) => {
	const groups = new Map<string, TableRef[]>()
	for (const table of tables) {
		const key = `${table.catalog}/${table.database}`
		groups.set(key, [...(groups.get(key) ?? []), table])
	}
	return [...groups.values()]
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

			const failed = results.filter(({ result }) => !result.success)
			return {
				success: failed.length === 0,
				// Each failed group's logs, prefixed with where they came from.
				logs: failed.flatMap(({ catalog, database, result }) => [
					`${catalog}.${database}:`,
					...getConfigResultLogs(result),
				]),
			}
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
		onSuccess: (_data, { catalog, database, name }) => {
			void queryClient.invalidateQueries({
				queryKey: tableKeys.allRuns(catalog, database, name),
			})
			void queryClient.invalidateQueries({ queryKey: tableKeys.lists() })
		},
		mutationFn: ({ catalog, database, name, runId }: CancelRunRequest) =>
			tableService.cancelTableRun(catalog, database, name, runId),
	})
}

// Refreshes the table now. Fusion answers with the table's /details, which replaces the cached
// one, so no second /details call is made; the history is fetched again since it gained a point.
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
			// baseline is read fresh right before the refresh. If that read fails, the cached value
			// still serves: the refresh itself must not depend on it.
			const before = await queryClient
				.fetchQuery({
					queryKey: detailsKey,
					queryFn: () =>
						tableService.getTableDetails(catalog, database, tableName),
					staleTime: 0,
				})
				.catch(() =>
					queryClient.getQueryData<TableDetailsApiResponse>(detailsKey),
				)
			const checkedBefore = before?.result?.health?.checkedAt
			const response = await tableService.refreshTable(
				catalog,
				database,
				tableName,
			)
			queryClient.setQueryData<TableDetailsApiResponse>(detailsKey, response)

			// A check that outlives Fusion's wait leaves the stored health, with its old checkedAt.
			const checkedAfter = response.result?.health?.checkedAt
			if (checkedAfter != null && checkedAfter === checkedBefore) {
				return { stillChecking: true }
			}
			void queryClient.invalidateQueries({
				queryKey: tableKeys.healthHistories(catalog, database, tableName),
			})
			return { stillChecking: false }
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
