import { Select, Spin } from "antd"
import { useEffect } from "react"
import { useNavigate, useSearchParams } from "react-router"

import { PageErrorState, RelativeTime } from "@/common/components"
import { HEALTH_STATUS } from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"
import { useCatalogs } from "@/modules/maintenance/features/catalogs/hooks"
import { TableEmptyState } from "@/modules/maintenance/features/tables/components"
import { TABLE_LIST_QUERY_PARAM } from "@/modules/maintenance/features/tables/constants"
import { getTableDetailPath } from "@/modules/maintenance/features/tables/utils"

import {
	ActionRequiredCard,
	LakeSizeCard,
	TableHealthCard,
} from "../components"
import { useOverviewSummary } from "../hooks"

const ALL_CATALOGS = ""

const Overview: React.FC = () => {
	const navigate = useNavigate()
	// The catalog filter lives in the URL, so Back from a table keeps it.
	const [searchParams, setSearchParams] = useSearchParams()
	const catalogParam =
		searchParams.get(TABLE_LIST_QUERY_PARAM.CATALOG) ?? ALL_CATALOGS
	const setSelectedCatalog = (catalog: string) =>
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				if (catalog) next.set(TABLE_LIST_QUERY_PARAM.CATALOG, catalog)
				else next.delete(TABLE_LIST_QUERY_PARAM.CATALOG)
				return next
			},
			{ replace: true },
		)

	const {
		data: catalogs = [],
		isPending: isCatalogsPending,
		isSuccess: isCatalogsSuccess,
		isFetching: isCatalogsFetching,
		isError: isCatalogsError,
		refetch: refetchCatalogs,
	} = useCatalogs()
	// A ?catalog= naming no known catalog (an old link, a deleted catalog) shows the whole lake
	// and leaves the URL. Checked only on a settled list, so a catalog created a moment ago is
	// kept while the list refetches.
	const isUnknownCatalog =
		!!catalogParam &&
		isCatalogsSuccess &&
		!isCatalogsFetching &&
		!catalogs.some(catalog => catalog.name === catalogParam)
	const selectedCatalog = isUnknownCatalog ? ALL_CATALOGS : catalogParam
	const catalogFilter = selectedCatalog ? [selectedCatalog] : []
	useEffect(() => {
		if (!isUnknownCatalog) return
		setSearchParams(
			previous => {
				const next = new URLSearchParams(previous)
				next.delete(TABLE_LIST_QUERY_PARAM.CATALOG)
				return next
			},
			{ replace: true },
		)
	}, [isUnknownCatalog, setSearchParams])
	const {
		data: summary,
		isPending: isSummaryPending,
		isError: isSummaryError,
		refetch: refetchSummary,
	} = useOverviewSummary(catalogFilter)

	// Opens the Tables page filtered to the given tiers and to the catalog picked here.
	const openTables = (statuses: HealthStatus[]) => {
		const params = new URLSearchParams({
			[TABLE_LIST_QUERY_PARAM.STATUS]: statuses.join(","),
		})
		if (selectedCatalog) {
			params.set(TABLE_LIST_QUERY_PARAM.CATALOG, selectedCatalog)
		}
		navigate(`/maintenance/tables?${params.toString()}`)
	}

	if (isCatalogsError || isSummaryError) {
		return (
			<div className="min-h-full bg-white px-6 pt-6">
				<PageErrorState
					title="Failed to load the overview"
					description="Please check your connection and try again."
					onRetry={() => {
						void refetchCatalogs()
						void refetchSummary()
					}}
				/>
			</div>
		)
	}

	if (!isCatalogsPending && catalogs.length === 0) {
		return <TableEmptyState />
	}

	return (
		<div className="min-h-full bg-white px-6 pb-8 pt-9">
			<h1 className="text-xl font-medium leading-7 text-olake-heading-strong">
				Overview
			</h1>
			<p className="mt-1 text-sm leading-[22px] text-olake-heading-strong">
				How healthy are your Iceberg Tables across all catalogs
			</p>

			<div className="mt-7 flex items-center justify-between gap-4">
				<Select
					value={selectedCatalog}
					onChange={setSelectedCatalog}
					options={[
						{ label: "All Catalogs", value: ALL_CATALOGS },
						...catalogs.map(catalog => ({
							label: catalog.name,
							value: catalog.name,
						})),
					]}
					loading={isCatalogsPending}
					aria-label="Catalog"
					className="w-[285px]"
				/>
				{!!summary?.checkedAt && (
					<span className="text-sm leading-[22px] text-olake-text-tertiary">
						Health updated <RelativeTime timestamp={summary.checkedAt} />
					</span>
				)}
			</div>

			{isSummaryPending || !summary ? (
				<div className="flex h-64 items-center justify-center">
					<Spin size="large" />
				</div>
			) : (
				<>
					<div className="mt-5 grid grid-cols-1 gap-[18px] xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)]">
						<TableHealthCard
							summary={summary}
							onSelectStatus={status => openTables([status])}
						/>
						<LakeSizeCard
							summary={summary}
							filtered={!!selectedCatalog}
						/>
					</div>

					<div className="mt-[30px]">
						<ActionRequiredCard
							catalogs={catalogFilter}
							criticalCount={summary.critical}
							hasProblems={summary.critical + summary.warning > 0}
							allHealthy={
								summary.tableCount > 0 && summary.healthy === summary.tableCount
							}
							onViewAll={() =>
								openTables([HEALTH_STATUS.CRITICAL, HEALTH_STATUS.WARNING])
							}
							onViewTable={table => navigate(getTableDetailPath(table))}
						/>
					</div>
				</>
			)}
		</div>
	)
}

export default Overview
