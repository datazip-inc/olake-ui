import {
	ArrowLeftIcon,
	DownloadSimpleIcon,
	HardDrivesIcon,
} from "@phosphor-icons/react"
import { Button, message } from "antd"
import clsx from "clsx"

import { TruncatedText } from "@/common/components"

import { DRIVER_SOURCE_KEY } from "../constants"
import { useDownloadProcessLogsArchive, useProcessLogs } from "../hooks"
import { getPrimaryLogTitle } from "../utils"
import SubtaskList from "./SubtaskList"

type RunLogSidebarProps = {
	tableName: string
	runId: string
	// Expiry runs are one AMS job with a single log; compaction runs add Spark subtasks.
	isExpiryRun: boolean
	selectedSourceKey: string
	onSelectSource: (sourceKey: string) => void
	onBack: () => void
}

const RunLogSidebar: React.FC<RunLogSidebarProps> = ({
	tableName,
	runId,
	isExpiryRun,
	selectedSourceKey,
	onSelectSource,
	onBack,
}) => {
	const { data } = useProcessLogs(runId)
	const downloadArchive = useDownloadProcessLogsArchive()
	const hasAnyLogs = Object.values(data?.logsBySource ?? {}).some(
		logEntries => logEntries.length > 0,
	)

	return (
		<div className="h-full w-[360px] shrink-0 overflow-y-auto border-r border-olake-border px-4 pb-6 pt-6">
			<button
				type="button"
				onClick={onBack}
				className="mb-2 flex w-full min-w-0 items-center gap-1 font-sans text-sm font-normal leading-[22px] text-olake-text-secondary"
			>
				<ArrowLeftIcon
					size={14}
					className="shrink-0"
				/>
				<span className="shrink-0">Run Logs /</span>
				<TruncatedText text={tableName} />
			</button>

			<h1 className="font-sans text-xl font-medium leading-7 text-olake-text">
				Run logs for <span className="text-olake-primary">Run ID {runId}</span>
			</h1>
			<p className="mt-1 font-sans text-sm font-normal leading-[22px] text-olake-text">
				{isExpiryRun ? "View cleanup logs" : "View spark driver & subtask logs"}
			</p>

			{/* The archive bundles driver + subtask logs; a cleanup run has one log, which the panel's Download Logs already covers. */}
			{!isExpiryRun && (
				<div className="mt-4 flex items-center gap-2">
					<Button
						size="small"
						className="!h-8"
						icon={<DownloadSimpleIcon size={14} />}
						loading={downloadArchive.isPending}
						disabled={!hasAnyLogs}
						onClick={() =>
							downloadArchive.mutate(runId, {
								onSuccess: () => message.success("Downloading logs..."),
							})
						}
					>
						Logs
					</Button>
				</div>
			)}

			<div className="mt-5 space-y-3">
				<button
					type="button"
					onClick={() => onSelectSource(DRIVER_SOURCE_KEY)}
					className={clsx(
						"flex h-7 w-full items-center gap-[9px] rounded-md px-2",
						selectedSourceKey === DRIVER_SOURCE_KEY
							? "bg-olake-surface-muted"
							: "bg-transparent",
					)}
				>
					<HardDrivesIcon
						size={16}
						className="text-olake-text-secondary"
					/>
					<span className="font-sans text-sm font-normal leading-[22px] text-olake-text-secondary">
						{getPrimaryLogTitle(isExpiryRun)}
					</span>
				</button>

				{!isExpiryRun && (
					<SubtaskList
						sources={data?.taskSources ?? []}
						selectedSourceKey={selectedSourceKey}
						onSelectSource={onSelectSource}
					/>
				)}
			</div>
		</div>
	)
}

export default RunLogSidebar
