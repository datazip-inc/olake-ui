import { useEffect } from "react"

// Goes to the last page when a paged list shrank, or a URL names a page past its end. Waits while
// `enabled` is false: the list shows placeholder data, or a view that is not paged.
export const usePageClamp = ({
	page,
	totalPages,
	total,
	setPage,
	enabled = true,
}: {
	page: number
	totalPages: number
	total: number
	setPage: (page: number) => void
	enabled?: boolean
}) => {
	useEffect(() => {
		if (enabled && total > 0 && page > totalPages) setPage(totalPages)
	}, [enabled, total, page, totalPages, setPage])
}
