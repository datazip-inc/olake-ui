import { Select, Spin } from "antd"
import { useState } from "react"
import { useNavigate } from "react-router"

import { PageErrorState } from "@/common/components"
import { getRelativeTimeString } from "@/common/utils"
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
	const [selectedCatalog, setSelectedCatalog] = useState(ALL_CATALOGS)
	const catalogFilter = selectedCatalog ? [selectedCatalog] : []

	const {
		data: catalogs = [],
		isPending: isCatalogsPending,
		isError: isCatalogsError,
		refetch: refetchCatalogs,
	} = useCatalogs()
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
						Health updated {getRelativeTimeString(summary.checkedAt)}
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
