import { useEffect, useState } from "react"

// Width of an element in px, kept up to date as it resizes; 0 until it is measured.
export const useElementWidth = (ref: React.RefObject<HTMLElement | null>) => {
	const [width, setWidth] = useState(0)
	useEffect(() => {
		const element = ref.current
		if (!element) return
		const observer = new ResizeObserver(([entry]) =>
			setWidth(Math.floor(entry.contentRect.width)),
		)
		observer.observe(element)
		return () => observer.disconnect()
	}, [ref])
	return width
}
