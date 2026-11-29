import { ArrowLeftIcon } from "@phosphor-icons/react"
import { useIsFetching } from "@tanstack/react-query"
import { Spin } from "antd"
import { useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"

import { TruncatedText } from "@/common/components"
import { getTableDetailPath } from "@/modules/maintenance/common/utils"

import { RunLogsPanel } from "../components"
import {
	ALL_SOURCE_KEY,
	RUN_TYPE,
	TABLE_DETAIL_QUERY_PARAM,
	TABLE_DETAIL_TAB,
	tableKeys,
} from "../constants"
import { useProcessLogs } from "../hooks"

const RunLogs: React.FC = () => {
	const navigate = useNavigate()
	const [searchParams] = useSearchParams()
	// react-router hands the params over decoded.
	const {
		catalog = "",
		database = "",
		tableName = "",
		runId = "",
	} = useParams<{
		catalog: string
		database: string
		tableName: string
		runId: string
	}>()

	// The logs API says which kind of run this is, so the page works from any link to it.
	const { data: processLogs } = useProcessLogs(runId)
	const isExpiryRun = processLogs?.processType === RUN_TYPE.EXPIRY
	const isLoading =
		useIsFetching({
			queryKey: tableKeys.processLogs(runId),
		}) > 0

	const [selectedSourceKey, setSelectedSourceKey] = useState(ALL_SOURCE_KEY)
	// Back returns to the table's Runs tab with what came along in the URL: its filters, its
	// page and the one run it was opened on.
	const runsParams = Object.fromEntries(searchParams)
	const runsPath = getTableDetailPath(
		{
			catalog,
			database,
			name: tableName,
		},
		{ ...runsParams, [TABLE_DETAIL_QUERY_PARAM.TAB]: TABLE_DETAIL_TAB.RUNS },
	)

	return (
		<div className="relative flex h-full min-h-0 flex-col">
			{isLoading && (
				<div className="absolute inset-0 z-10 flex items-center justify-center bg-white">
					<Spin size="large" />
				</div>
			)}
			<div className="flex items-center gap-2 px-6 py-3">
				<button
					type="button"
					onClick={() => navigate(runsPath)}
					aria-label="Back to run history"
					className="shrink-0 rounded-md p-1.5 hover:bg-olake-surface-muted"
				>
					<ArrowLeftIcon className="size-5" />
				</button>
				<div className="min-w-0">
					<div className="text-2xl font-bold">
						<TruncatedText text={tableName} />
					</div>
					<span className="text-sm text-olake-text-secondary">
						Run ID {runId}
					</span>
				</div>
			</div>
			<RunLogsPanel
				runId={runId}
				isExpiryRun={isExpiryRun}
				selectedSourceKey={selectedSourceKey}
				onSelectSource={setSelectedSourceKey}
			/>
		</div>
	)
}

export default RunLogs
