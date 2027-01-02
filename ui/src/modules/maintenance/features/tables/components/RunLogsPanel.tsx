import {
	ArrowsClockwiseIcon,
	DownloadSimpleIcon,
	MagnifyingGlassIcon,
} from "@phosphor-icons/react"
import { Button, Input, message, Select } from "antd"
import clsx from "clsx"
import { useEffect, useMemo, useState } from "react"
import { Virtuoso } from "react-virtuoso"

import { getLogLevelClass, getLogTextColor } from "@/common/utils/utils"

import {
	ALL_LOGS_LABEL,
	ALL_SOURCE_KEY,
	DRIVER_SOURCE_KEY,
	RUN_LOG_GRID_COLS,
	RUN_LOG_SOURCE_STYLES,
} from "../constants"
import {
	useDownloadProcessLogFile,
	useDownloadProcessLogsArchive,
	useProcessLogs,
} from "../hooks"
import type { RunLogEntry } from "../types"
import {
	getPrimaryLogTitle,
	getProcessLogFileId,
	getTaskSourceLabel,
} from "../utils"

type RunLogsPanelProps = {
	runId: string
	isExpiryRun: boolean
	selectedSourceKey: string
	onSelectSource: (sourceKey: string) => void
}

const RunLogsPanel: React.FC<RunLogsPanelProps> = ({
	runId,
	isExpiryRun,
	selectedSourceKey,
	onSelectSource,
}) => {
	const { data, isFetching, refetch } = useProcessLogs(runId)
	const downloadLogFile = useDownloadProcessLogFile()
	const downloadArchive = useDownloadProcessLogsArchive()

	// Expiry runs have one log, so All Logs there is just the driver log.
	const sourceKey =
		isExpiryRun && selectedSourceKey === ALL_SOURCE_KEY
			? DRIVER_SOURCE_KEY
			: selectedSourceKey
	const isAllSources = sourceKey === ALL_SOURCE_KEY
	const logs = data?.logsBySource[sourceKey] ?? []

	const title = isAllSources
		? ALL_LOGS_LABEL
		: sourceKey === DRIVER_SOURCE_KEY
			? getPrimaryLogTitle(isExpiryRun)
			: getTaskSourceLabel(getProcessLogFileId(sourceKey))

	// Subtasks with errors come first (the API mapping sorts them) and show in red.
	const sourceOptions = [
		{ value: ALL_SOURCE_KEY, label: ALL_LOGS_LABEL },
		{ value: DRIVER_SOURCE_KEY, label: getPrimaryLogTitle(isExpiryRun) },
		...(data?.taskSources ?? []).map(source => ({
			value: source.key,
			label: source.label,
			className: source.hasError ? "text-olake-error" : undefined,
		})),
	]

	const handleDownload = () => {
		const onSuccess = () => message.success("Downloading logs...")
		// All Logs downloads the archive with the driver and every subtask log.
		if (isAllSources) {
			downloadArchive.mutate(runId, { onSuccess })
			return
		}
		downloadLogFile.mutate(
			{ processId: runId, fileId: getProcessLogFileId(sourceKey) },
			{ onSuccess },
		)
	}

	const [searchTerm, setSearchTerm] = useState("")

	const filteredLogs = useMemo(() => {
		const normalizedSearch = searchTerm.trim().toLowerCase()
		if (!normalizedSearch) return logs

		return logs.filter(log =>
			`${log.date} ${log.time} ${log.level} ${log.message}`
				.toLowerCase()
				.includes(normalizedSearch),
		)
	}, [logs, searchTerm])

	useEffect(() => {
		setSearchTerm("")
	}, [selectedSourceKey])

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-olake-border pt-5">
			<div className="px-6">
				<h2 className="font-sans text-base font-medium leading-7 text-olake-text">
					{title}
				</h2>
				<div className="mt-3 flex items-center gap-3">
					{!isExpiryRun && (
						<Select
							value={selectedSourceKey}
							onChange={onSelectSource}
							options={sourceOptions}
							showSearch
							optionFilterProp="label"
							className="w-[200px]"
						/>
					)}
					<div className="flex h-8 w-[364px] overflow-hidden rounded-md border border-olake-border">
						<Input
							value={searchTerm}
							onChange={e => setSearchTerm(e.target.value)}
							placeholder="Search Logs"
							className="h-8 border-0 text-sm"
						/>
						<button
							type="button"
							className="flex h-8 w-8 items-center justify-center border-l border-olake-border"
						>
							<MagnifyingGlassIcon size={14} />
						</button>
					</div>
					<Button
						icon={<ArrowsClockwiseIcon size={14} />}
						loading={isFetching}
						onClick={() => refetch()}
					/>
					<Button
						icon={<DownloadSimpleIcon size={14} />}
						loading={downloadLogFile.isPending || downloadArchive.isPending}
						disabled={logs.length === 0}
						onClick={handleDownload}
					>
						Download Logs
					</Button>
				</div>
			</div>

			<div className="mt-5 min-h-0 flex-1 border-t border-olake-border">
				{filteredLogs.length === 0 ? (
					<div className="px-6 py-8 font-sans text-sm font-normal leading-5 text-olake-text-tertiary">
						{logs.length === 0
							? "No logs are available for this selection."
							: "No logs match your search criteria."}
					</div>
				) : (
					<Virtuoso
						key={selectedSourceKey}
						style={{ height: "100%" }}
						data={filteredLogs}
						itemContent={(_index, row) => (
							<RunLogRow
								row={row}
								showSource={isAllSources}
							/>
						)}
					/>
				)}
			</div>
		</div>
	)
}

const RunLogRow: React.FC<{ row: RunLogEntry; showSource: boolean }> = ({
	row,
	showSource,
}) => {
	const levelKey = row.level.toLowerCase()
	const normalizedStackTrace = row.stackTrace
		? row.stackTrace.replace(/\\n/g, "\n").replace(/\\t/g, "\t")
		: null
	const sourceStyle =
		RUN_LOG_SOURCE_STYLES[
			row.sourceKey === DRIVER_SOURCE_KEY ? "driver" : "subtask"
		]

	return (
		<div
			className={clsx(
				"relative grid items-start border-b border-olake-border py-2 pl-[30px] pr-5",
				showSource
					? [RUN_LOG_GRID_COLS.withSource, sourceStyle.rowClass]
					: RUN_LOG_GRID_COLS.withoutSource,
			)}
		>
			{/* short source accent, vertically centred in the row */}
			{showSource && (
				<span
					className={clsx(
						"absolute left-1 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full",
						sourceStyle.accentClass,
					)}
				/>
			)}
			<span className="font-mono text-[10px] font-medium leading-[17px] text-olake-body">
				{row.date}
			</span>
			<span className="font-mono text-[10px] font-medium leading-[17px] text-olake-body">
				{row.time}
			</span>
			{showSource && (
				<span className="min-w-0 pr-2">
					<span
						className={clsx(
							"inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 font-sans text-[10px] font-semibold uppercase leading-4",
							sourceStyle.badgeClass,
						)}
					>
						<sourceStyle.Icon
							size={10}
							className="shrink-0"
						/>
						<span className="truncate">{row.sourceLabel}</span>
					</span>
				</span>
			)}
			<span>
				<span
					className={clsx(
						"inline-flex h-5 items-center rounded-[20px] px-2 font-sans text-[10px] font-medium leading-5",
						getLogLevelClass(levelKey),
					)}
				>
					{row.level}
				</span>
			</span>
			<span
				className={clsx(
					"min-w-0 whitespace-normal break-words font-mono text-[10px] font-medium leading-[17px] [overflow-wrap:anywhere]",
					getLogTextColor(levelKey),
				)}
			>
				{row.message}
				{normalizedStackTrace && (
					<pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-[10px] font-medium leading-[17px] text-olake-body [overflow-wrap:anywhere]">
						{normalizedStackTrace}
					</pre>
				)}
			</span>
		</div>
	)
}

export default RunLogsPanel
