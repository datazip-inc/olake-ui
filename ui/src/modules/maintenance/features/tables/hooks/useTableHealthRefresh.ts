import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import {
	STILL_CHECKING_MAX_MS,
	STILL_CHECKING_REFETCH_MS,
	tableKeys,
} from "../constants"
import { useRefreshTableHealth } from "./mutations/useTableMutations"
import { useTableHealth } from "./queries/useTableQueries"

// A table's health with its "check now" action. Fusion answers a refresh within its wait; the
// check of a large table takes longer, and the answer then still carries the earlier health.
// Until a newer one lands, `stillChecking` is true and /details is read again on a timer.
// Best effort: Fusion does not say whether a check is running, and its own check, every minute,
// also moves the check time, so the hint can go before the refresh's result is in.
export const useTableHealthRefresh = (
	catalog: string,
	database: string,
	tableName: string,
) => {
	const queryClient = useQueryClient()
	// Check time of the health Fusion answered with while it was still checking (null for a
	// table never checked); undefined when no check is awaited.
	const [awaitedSince, setAwaitedSince] = useState<number | null>()
	const isAwaiting = awaitedSince !== undefined
	const { data: health, isPending } = useTableHealth(
		catalog,
		database,
		tableName,
		isAwaiting ? STILL_CHECKING_REFETCH_MS : undefined,
	)
	const { mutate, isPending: isRefreshing } = useRefreshTableHealth(
		catalog,
		database,
		tableName,
	)

	// The awaited check has landed once the health on show is no longer the one Fusion answered
	// with. The history gained a point with it, so that is read again.
	const hasLanded = isAwaiting && !!health && health.checkedAt !== awaitedSince
	useEffect(() => {
		if (!hasLanded) return
		setAwaitedSince(undefined)
		void queryClient.invalidateQueries({
			queryKey: tableKeys.healthHistories(catalog, database, tableName),
		})
	}, [hasLanded, queryClient, catalog, database, tableName])

	// A check that never lands (it failed in Fusion) must not hold the hint and the timer for good.
	useEffect(() => {
		if (awaitedSince === undefined) return
		const timer = setTimeout(
			() => setAwaitedSince(undefined),
			STILL_CHECKING_MAX_MS,
		)
		return () => clearTimeout(timer)
	}, [awaitedSince])

	return {
		health,
		isPending,
		isRefreshing,
		stillChecking: isAwaiting && !hasLanded,
		refresh: () =>
			mutate(undefined, {
				onSuccess: result =>
					setAwaitedSince(result.stillChecking ? result.checkedAt : undefined),
			}),
	}
}
