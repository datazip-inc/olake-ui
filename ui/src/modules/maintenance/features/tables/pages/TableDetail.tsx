import { ArrowLeftIcon, TableIcon } from "@phosphor-icons/react"
import { Tabs } from "antd"
import { useState } from "react"
import { Link, useParams, useSearchParams } from "react-router"

import { PageErrorState, Tag, TruncatedText } from "@/common/components"
import { getRelativeTimeString } from "@/common/utils"

import {
	ConfigurationTab,
	InsightsTab,
	MaintenanceStatusLabel,
	RunsTab,
	TableDetailsTab,
} from "../components"
import {
	RUN_HISTORY_QUERY_PARAM,
	RUN_STATUS,
	TABLE_DETAIL_QUERY_PARAM,
	TABLE_DETAIL_TAB,
	TABLE_DETAIL_TAB_ITEMS,
	TABLE_LIST_SEARCH_SESSION_KEY,
} from "../constants"
import { useTableDetails } from "../hooks"
import type { TableDetailTabKey, TableRef } from "../types"

const TAB_VALUES = new Set<string>(Object.values(TABLE_DETAIL_TAB))

// One table: its health, configuration, runs and structure, one tab each.
const TableDetail: React.FC = () => {
	const { catalog, database, tableName } = useParams<{
		catalog: string
		database: string
		tableName: string
	}>()
	const [searchParams, setSearchParams] = useSearchParams()

	const table: TableRef = {
		catalog: catalog ?? "",
		database: database ?? "",
		name: tableName ?? "",
	}
	const tabParam = searchParams.get(TABLE_DETAIL_QUERY_PARAM.TAB) ?? ""
	const activeTab: TableDetailTabKey = TAB_VALUES.has(tabParam)
		? (tabParam as TableDetailTabKey)
		: TABLE_DETAIL_TAB.INSIGHTS

	// The Configuration tab holds its unsaved edits itself, so once opened it stays mounted and
	// is only hidden while another tab is on show.
	const isConfigurationActive = activeTab === TABLE_DETAIL_TAB.CONFIGURATION
	const [configurationOpened, setConfigurationOpened] = useState(
		isConfigurationActive,
	)
	if (isConfigurationActive && !configurationOpened) {
		setConfigurationOpened(true)
	}

	const {
		data: details,
		isError,
		refetch,
	} = useTableDetails(table.catalog, table.database, table.name)
	// Active when compaction or cleanup is on; both are changed on the Configuration tab.
	const maintenanceActive =
		!!details &&
		(details.enabledForOptimization || details.snapshotExpiryEnabled)

	// Back returns to the Tables list as it was last shown: its filters, sort and page.
	const listSearch = sessionStorage.getItem(TABLE_LIST_SEARCH_SESSION_KEY)
	const listPath = listSearch
		? `/maintenance/tables?${listSearch}`
		: "/maintenance/tables"

	// Opens a tab with only the params it is given; each tab's own params start clean.
	const openTab = (tab: TableDetailTabKey, params?: Record<string, string>) =>
		setSearchParams({
			...(tab === TABLE_DETAIL_TAB.INSIGHTS
				? {}
				: { [TABLE_DETAIL_QUERY_PARAM.TAB]: tab }),
			...params,
		})

	// Only when there is nothing to show: a refetch that fails behind a loaded page keeps the
	// page, so the Configuration tab does not lose its unsaved edits.
	if (isError && !details) {
		return (
			<div className="min-h-full bg-white px-6 pt-6">
				<PageErrorState
					title="Failed to load table"
					description={`${table.catalog}.${table.database}.${table.name} could not be loaded.`}
					onRetry={() => void refetch()}
				/>
			</div>
		)
	}

	return (
		<div className="flex min-h-full flex-col bg-white">
			<div className="flex flex-col gap-1 px-6 pt-6">
				<Link
					to={listPath}
					className="mb-1 flex w-fit items-center gap-1 text-sm leading-[22px] text-olake-text-secondary hover:text-olake-text"
				>
					<ArrowLeftIcon
						size={14}
						className="shrink-0"
					/>
					Back to Tables
				</Link>
				<div className="flex min-w-0 items-center gap-2">
					<h1 className="min-w-0 text-xl font-medium leading-7 text-olake-heading-strong">
						<TruncatedText text={table.name} />
					</h1>
					{details?.olakeCreated && (
						<span className="shrink-0">
							<Tag>OLake</Tag>
						</span>
					)}
				</div>
				<p className="text-sm leading-[22px] text-olake-text-secondary">
					{table.catalog} · {table.database}
				</p>
			</div>

			{/* The table at a glance, and whether any of its maintenance is on. Same columns as the
			    Insights tab: the bar ends where the health score card does, the label where the
			    upcoming runs card does. */}
			<div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<div className="flex h-11 min-w-0 items-center justify-between gap-4 rounded-lg bg-olake-surface-muted px-4">
					<div className="flex min-w-0 items-center gap-2">
						<TableIcon
							size={16}
							className="shrink-0 text-olake-text"
						/>
						<TruncatedText
							text={table.name}
							className="text-sm leading-[22px] text-olake-text"
						/>
					</div>
					{!!details?.lastCommitTime && (
						<span className="shrink-0 text-xs leading-5 text-olake-text-tertiary">
							Latest snapshot {getRelativeTimeString(details.lastCommitTime)}
						</span>
					)}
				</div>
				{details && (
					<MaintenanceStatusLabel
						active={maintenanceActive}
						className="h-11 gap-2 justify-self-end rounded-lg px-4 text-sm leading-[22px]"
					/>
				)}
			</div>

			<Tabs
				activeKey={activeTab}
				onChange={key => openTab(key as TableDetailTabKey)}
				items={TABLE_DETAIL_TAB_ITEMS}
				className="mt-3 [&_.ant-tabs-nav-wrap]:px-6 [&_.ant-tabs-nav]:mb-0"
			/>

			<div className="flex-1 px-6 pt-6">
				{activeTab === TABLE_DETAIL_TAB.INSIGHTS && (
					<div className="pb-6">
						<InsightsTab
							table={table}
							onConfigure={(section, schedule) =>
								openTab(TABLE_DETAIL_TAB.CONFIGURATION, {
									[TABLE_DETAIL_QUERY_PARAM.SECTION]: section,
									[TABLE_DETAIL_QUERY_PARAM.SCHEDULE]: schedule,
								})
							}
							// Failed runs are the ones the chart cannot show.
							onViewRuns={() =>
								openTab(TABLE_DETAIL_TAB.RUNS, {
									[RUN_HISTORY_QUERY_PARAM.STATUS]: RUN_STATUS.FAILED,
								})
							}
							onOpenRun={processId =>
								openTab(TABLE_DETAIL_TAB.RUNS, {
									[TABLE_DETAIL_QUERY_PARAM.RUN]: processId,
								})
							}
						/>
					</div>
				)}
				{configurationOpened && (
					<div hidden={!isConfigurationActive}>
						<ConfigurationTab table={table} />
					</div>
				)}
				{activeTab === TABLE_DETAIL_TAB.RUNS && (
					<div className="pb-6">
						<RunsTab table={table} />
					</div>
				)}
				{activeTab === TABLE_DETAIL_TAB.DETAILS && (
					<div className="pb-6">
						<TableDetailsTab table={table} />
					</div>
				)}
			</div>
		</div>
	)
}

export default TableDetail
