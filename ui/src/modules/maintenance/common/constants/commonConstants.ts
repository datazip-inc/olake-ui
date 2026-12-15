// Shown in place of a value that is absent or cannot be worked out.
export const NO_VALUE = "—"

// Maintenance data is read again by its own triggers (a save, a refresh button, a poll), not
// each time the window regains focus.
export const MAINTENANCE_QUERY_DEFAULTS = {
	refetchOnWindowFocus: false,
} as const

// Query params the Tables page keeps in the URL, so filters survive a reload and other pages can
// link to a filtered list. The Overview keeps its own catalog filter under the same key.
export const TABLE_LIST_QUERY_PARAM = {
	SEARCH: "search",
	CATALOG: "catalog",
	DATABASE: "database",
	STATUS: "status",
	OPTIMIZATION: "optimization",
	SOURCE: "source",
	SORT: "sort",
	ORDER: "order",
	PAGE: "page",
} as const
