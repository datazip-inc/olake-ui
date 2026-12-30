import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router"

import { TABLE_LIST_QUERY_PARAM } from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"

import {
	DEFAULT_TABLE_SORT,
	PAGE_SIZE,
	SORT_ORDER,
	TABLE_LIST_SEARCH_SESSION_KEY,
	TABLE_SORT_KEY,
	TABLE_SOURCE,
	TABLE_STATUS_FILTER_OPTIONS,
} from "../constants"
import type {
	SortOrder,
	TableListQuery,
	TableSortKey,
	TableSource,
} from "../types"
import { getPageParam } from "../utils"

// Typing pauses this long before the search reaches the URL and Fusion.
const SEARCH_DEBOUNCE_MS = 300

const STATUS_VALUES = new Set<string>(
	TABLE_STATUS_FILTER_OPTIONS.map(option => option.value),
)
const SOURCE_VALUES = new Set<string>(Object.values(TABLE_SOURCE))
const SORT_VALUES = new Set<string>(Object.values(TABLE_SORT_KEY))

const getListParam = (params: URLSearchParams, key: string): string[] =>
	(params.get(key) ?? "")
		.split(",")
		.map(value => value.trim())
		.filter(Boolean)

const getOptimizationFilter = (
	params: URLSearchParams,
): boolean | undefined => {
	const value = params.get(TABLE_LIST_QUERY_PARAM.OPTIMIZATION)
	if (value === "on") return true
	if (value === "off") return false
	return undefined
}

// Filters, sort and page of the Tables page, kept in the URL: the Overview links to a
// filtered list, and the view survives a reload or a trip to a table and back.
export const useTableListFilters = () => {
	const [searchParams, setSearchParams] = useSearchParams()

	const search = searchParams.get(TABLE_LIST_QUERY_PARAM.SEARCH) ?? ""
	const catalogs = getListParam(searchParams, TABLE_LIST_QUERY_PARAM.CATALOG)
	const databases = getListParam(searchParams, TABLE_LIST_QUERY_PARAM.DATABASE)
	const statuses = getListParam(
		searchParams,
		TABLE_LIST_QUERY_PARAM.STATUS,
	).filter(value => STATUS_VALUES.has(value)) as HealthStatus[]
	const optimization = getOptimizationFilter(searchParams)
	const sourceParam = searchParams.get(TABLE_LIST_QUERY_PARAM.SOURCE) ?? ""
	const source = SOURCE_VALUES.has(sourceParam)
		? (sourceParam as TableSource)
		: undefined
	const sortParam = searchParams.get(TABLE_LIST_QUERY_PARAM.SORT) ?? ""
	const sort = SORT_VALUES.has(sortParam)
		? (sortParam as TableSortKey)
		: DEFAULT_TABLE_SORT.sort
	const order: SortOrder =
		searchParams.get(TABLE_LIST_QUERY_PARAM.ORDER) === SORT_ORDER.DESC
			? SORT_ORDER.DESC
			: DEFAULT_TABLE_SORT.order
	const page = getPageParam(searchParams, TABLE_LIST_QUERY_PARAM.PAGE)

	// Remembered for a table page's Back link; per tab, and kept across a reload.
	const listSearch = searchParams.toString()
	useEffect(() => {
		sessionStorage.setItem(TABLE_LIST_SEARCH_SESSION_KEY, listSearch)
	}, [listSearch])

	// The input updates at once; the URL (and so the request) follows after a pause.
	const [searchInput, setSearchInput] = useState(search)
	// The value this hook wrote to the URL and has not seen come back yet. When it does, the
	// input is left alone: it may already hold a key typed since. Any other change of the URL
	// (Back, a link) still replaces the input.
	const writtenSearchRef = useRef<string | null>(null)
	useEffect(() => {
		const written = writtenSearchRef.current
		writtenSearchRef.current = null
		if (search !== written) setSearchInput(search)
	}, [search])

	// Every filter change goes back to page 1; an empty value drops its param.
	const setParams = (changes: Record<string, string | undefined>) =>
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				if (!(TABLE_LIST_QUERY_PARAM.PAGE in changes)) {
					next.delete(TABLE_LIST_QUERY_PARAM.PAGE)
				}
				for (const [key, value] of Object.entries(changes)) {
					if (value) next.set(key, value)
					else next.delete(key)
				}
				return next
			},
			{ replace: true },
		)

	// setSearchParams is not stable in react-router 7: it reads the URL of the render it came
	// from. The timer calls the latest one, so a change made during the delay is not undone.
	const setParamsRef = useRef(setParams)
	useEffect(() => {
		setParamsRef.current = setParams
	})

	useEffect(() => {
		if (searchInput.trim() === search) return
		const timer = setTimeout(() => {
			const next = searchInput.trim()
			writtenSearchRef.current = next
			setParamsRef.current({ [TABLE_LIST_QUERY_PARAM.SEARCH]: next })
		}, SEARCH_DEBOUNCE_MS)
		return () => clearTimeout(timer)
	}, [searchInput, search])

	const query: TableListQuery = {
		search: search || undefined,
		catalogs,
		databases,
		statuses,
		optimizing: optimization,
		source,
		sort,
		order,
		page,
		pageSize: PAGE_SIZE,
	}

	// Whether the list is narrowed at all; sort and page only reorder it.
	const hasFilters =
		!!search ||
		catalogs.length > 0 ||
		databases.length > 0 ||
		statuses.length > 0 ||
		optimization !== undefined ||
		!!source

	return {
		query,
		hasFilters,
		searchInput,
		setSearchInput,
		catalogs,
		databases,
		statuses,
		optimization,
		source,
		sort,
		order,
		page,
		// Databases belong to catalogs, so a new catalog choice starts without a database filter.
		setCatalogs: (next: string[]) =>
			setParams({
				[TABLE_LIST_QUERY_PARAM.CATALOG]: next.join(","),
				[TABLE_LIST_QUERY_PARAM.DATABASE]: undefined,
			}),
		// Takes names out of the catalog filter and keeps the database filter: dropping a name no
		// catalog has (an old link) is not a new catalog choice.
		removeCatalogs: (names: string[]) =>
			setParams({
				[TABLE_LIST_QUERY_PARAM.CATALOG]: catalogs
					.filter(name => !names.includes(name))
					.join(","),
			}),
		setDatabases: (next: string[]) =>
			setParams({ [TABLE_LIST_QUERY_PARAM.DATABASE]: next.join(",") }),
		setStatuses: (next: HealthStatus[]) =>
			setParams({ [TABLE_LIST_QUERY_PARAM.STATUS]: next.join(",") }),
		setOptimization: (next: boolean | undefined) =>
			setParams({
				[TABLE_LIST_QUERY_PARAM.OPTIMIZATION]:
					next === undefined ? undefined : next ? "on" : "off",
			}),
		setSource: (next: TableSource | undefined) =>
			setParams({ [TABLE_LIST_QUERY_PARAM.SOURCE]: next }),
		// Clicking the active column flips its direction; a new column starts worst or smallest first.
		toggleSort: (key: TableSortKey) =>
			setParams({
				[TABLE_LIST_QUERY_PARAM.SORT]: key,
				[TABLE_LIST_QUERY_PARAM.ORDER]:
					key === sort && order === SORT_ORDER.ASC
						? SORT_ORDER.DESC
						: SORT_ORDER.ASC,
			}),
		setPage: (next: number) =>
			setParams({
				[TABLE_LIST_QUERY_PARAM.PAGE]: next > 1 ? String(next) : undefined,
			}),
	} as const
}
