import { useEffect, useState } from "react"

export const NOW_TICK_MS = 30_000

// The current time, updated every intervalMs, so a component that shows a relative time
// ("5m ago") re-renders while the page stays open. It only redraws; it fetches nothing.
export const useNow = (intervalMs = NOW_TICK_MS): number => {
	const [now, setNow] = useState(() => Date.now())

	useEffect(() => {
		const id = window.setInterval(() => setNow(Date.now()), intervalMs)
		return () => window.clearInterval(id)
	}, [intervalMs])

	return now
}
