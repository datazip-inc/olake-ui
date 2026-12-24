import { useEffect } from "react"

// Goes to the last page when a paged list shrank, or a URL names a page past its end; to page 1
// when the list is empty, or its API gives total 0 for a page past the end (runs). Waits while
// `enabled` is false: the list is not loaded, shows placeholder data, or is a view that is not
// paged.
export const usePageClamp = ({
	page,
	totalPages,
	setPage,
	enabled = true,
}: {
	page: number
	totalPages: number
	setPage: (page: number) => void
	enabled?: boolean
}) => {
	useEffect(() => {
		if (enabled && page > totalPages) setPage(totalPages)
	}, [enabled, page, totalPages, setPage])
}
