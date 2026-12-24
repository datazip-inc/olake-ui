import { useSearchParams } from "react-router"

import {
	PAGE_SIZE,
	RUN_HISTORY_QUERY_PARAM,
	RUN_STATUS,
	RUN_STATUS_FILTER_STATUSES,
	RUN_TYPE_FILTER,
	RUN_TYPE_FILTER_PROCESS_TYPES,
	RUNS_RANGE_DAYS,
	TABLE_DETAIL_QUERY_PARAM,
} from "../constants"
import type {
	RunHistoryFilter,
	RunTypeFilter,
	TableRef,
	TableRunsQuery,
} from "../types"
import { getPageParam } from "../utils"

const TYPE_FILTER_VALUES = new Set<string>(Object.values(RUN_TYPE_FILTER))

// Links from the old Run History page name every compaction run `optimization`.
const LEGACY_COMPACTION_TYPE_FILTER = "optimization"

const getStatusFilter = (params: URLSearchParams): RunHistoryFilter =>
	params.get(RUN_HISTORY_QUERY_PARAM.STATUS) === RUN_STATUS.FAILED
		? "failed"
		: "all"

const getTypeFilter = (params: URLSearchParams): RunTypeFilter => {
	const value = params.get(RUN_HISTORY_QUERY_PARAM.TYPE)
	if (value === LEGACY_COMPACTION_TYPE_FILTER) return RUN_TYPE_FILTER.COMPACTION
	return value && TYPE_FILTER_VALUES.has(value)
		? (value as RunTypeFilter)
		: RUN_TYPE_FILTER.ALL
}

const applyFilterToSearchParams = (
	params: URLSearchParams,
	queryParamKey: string,
	queryValue?: string,
) => {
	if (queryValue) {
		params.set(queryParamKey, queryValue)
		return
	}
	params.delete(queryParamKey)
}

// Filters and page of the Runs tab, kept in the `status`, `type` and `page` query params: a
// link can open a filtered page, and the view survives a reload or a trip to a run's logs. A
// `run` param opens one run instead (from the health chart or the table list).
export const useRunHistoryFilters = (table: TableRef) => {
	const [searchParams, setSearchParams] = useSearchParams()
	const activeFilter = getStatusFilter(searchParams)
	const activeTypeFilter = getTypeFilter(searchParams)
	const currentPage = getPageParam(searchParams, RUN_HISTORY_QUERY_PARAM.PAGE)
	const openedRunId =
		searchParams.get(TABLE_DETAIL_QUERY_PARAM.RUN) ?? undefined

	// The opened run is asked for by its id alone, however old it is: no filters, first page.
	const query: TableRunsQuery = {
		catalog: table.catalog,
		database: table.database,
		tableName: table.name,
		page: openedRunId ? 1 : currentPage,
		pageSize: PAGE_SIZE,
		status: openedRunId ? undefined : RUN_STATUS_FILTER_STATUSES[activeFilter],
		runType: openedRunId
			? undefined
			: RUN_TYPE_FILTER_PROCESS_TYPES[activeTypeFilter],
		days: openedRunId ? undefined : RUNS_RANGE_DAYS,
		processId: openedRunId,
	}

	// Replaces the history entry, so Back leaves the tab instead of undoing one click.
	const setQueryParam = (key: string, value?: string) =>
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				// A filter change goes back to page 1; a page change sets its own page next.
				next.delete(RUN_HISTORY_QUERY_PARAM.PAGE)
				applyFilterToSearchParams(next, key, value)
				return next
			},
			{ replace: true },
		)

	const setCurrentPage = (page: number) =>
		setQueryParam(
			RUN_HISTORY_QUERY_PARAM.PAGE,
			page > 1 ? String(page) : undefined,
		)

	const handleFilterChange = (nextFilter: RunHistoryFilter) =>
		setQueryParam(
			RUN_HISTORY_QUERY_PARAM.STATUS,
			RUN_STATUS_FILTER_STATUSES[nextFilter],
		)

	const handleTypeFilterChange = (nextFilter: RunTypeFilter) =>
		setQueryParam(
			RUN_HISTORY_QUERY_PARAM.TYPE,
			nextFilter === RUN_TYPE_FILTER.ALL ? undefined : nextFilter,
		)

	// Back to every run, under the filters and page the URL still has.
	const showAllRuns = () =>
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				next.delete(TABLE_DETAIL_QUERY_PARAM.RUN)
				return next
			},
			{ replace: true },
		)

	return {
		activeFilter,
		activeTypeFilter,
		currentPage,
		setCurrentPage,
		openedRunId,
		showAllRuns,
		query,
		handleFilterChange,
		handleTypeFilterChange,
	} as const
}
