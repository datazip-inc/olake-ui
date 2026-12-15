import { ArrowLeftIcon } from "@phosphor-icons/react"
import { useIsFetching } from "@tanstack/react-query"
import { Spin } from "antd"
import { useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"

import { TruncatedText } from "@/common/components"

import { RunLogsPanel } from "../components"
import {
	ALL_SOURCE_KEY,
	RUN_LOGS_TYPE_QUERY_PARAM,
	RUN_TYPE,
	TABLE_DETAIL_QUERY_PARAM,
	TABLE_DETAIL_TAB,
	tableKeys,
} from "../constants"
import { getTableDetailPath } from "../utils"

const RunLogs: React.FC = () => {
	const navigate = useNavigate()
	const [searchParams] = useSearchParams()
	const { catalog, database, tableName, runId } = useParams<{
		catalog: string
		database: string
		tableName: string
		runId: string
	}>()

	// react-router has already decoded the params.
	const decodedTableName = tableName ?? ""
	const decodedCatalog = catalog ?? ""
	const decodedDatabase = database ?? ""
	const decodedRunId = runId ?? ""
	// The Runs tab passes the run kind along; the logs API itself does not say which kind it is.
	// TODO: read the run kind from Fusion's /logs/process/{id} once it returns processType, instead of ?runType=.
	const isExpiryRun =
		searchParams.get(RUN_LOGS_TYPE_QUERY_PARAM) === RUN_TYPE.EXPIRY
	const isLoading =
		useIsFetching({
			queryKey: tableKeys.processLogs(decodedRunId),
		}) > 0

	const [selectedSourceKey, setSelectedSourceKey] = useState(ALL_SOURCE_KEY)
	// Back returns to the table's Runs tab with what came along in the URL: its filters, its
	// page and the one run it was opened on. runType is the logs page's own.
	const runsParams = Object.fromEntries(searchParams)
	delete runsParams[RUN_LOGS_TYPE_QUERY_PARAM]
	const runsPath = getTableDetailPath(
		{
			catalog: decodedCatalog,
			database: decodedDatabase,
			name: decodedTableName,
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
						<TruncatedText text={decodedTableName} />
					</div>
					<span className="text-sm text-olake-text-secondary">
						Run ID {decodedRunId}
					</span>
				</div>
			</div>
			<RunLogsPanel
				runId={decodedRunId}
				isExpiryRun={isExpiryRun}
				selectedSourceKey={selectedSourceKey}
				onSelectSource={setSelectedSourceKey}
			/>
		</div>
	)
}

export default RunLogs
