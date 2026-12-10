// Shown in place of a value that is absent or cannot be worked out.
export const NO_VALUE = "—"

// Maintenance data is read again by its own triggers (a save, a refresh button, a poll), not
// each time the window regains focus.
export const MAINTENANCE_QUERY_DEFAULTS = {
	refetchOnWindowFocus: false,
} as const
