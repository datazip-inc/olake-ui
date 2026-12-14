import {
	CopySimpleIcon,
	FolderDashedIcon,
	MegaphoneIcon,
	WarningCircleIcon,
	XCircleIcon,
} from "@phosphor-icons/react"
import { Button, Modal } from "antd"
import clsx from "clsx"
import { useEffect, useState } from "react"

import { ReportContext, TestConnectionError } from "@/common/types"
import {
	copyToClipboard,
	getLogLevelClass,
	getLogTextColor,
	reportedConnector,
} from "@/common/utils"
import { AnalyticsEvent, trackEvent } from "@/core/analytics"

import ReportIssuePanel from "./ReportIssuePanel"

type ConnectionType = "source" | "destination" | "catalog"

const connectionLabelMap: Record<ConnectionType, string> = {
	source: "source",
	destination: "destination",
	catalog: "catalog",
}

const TestConnectionFailureModal = ({
	open,
	onClose,
	connectionType = "source",
	testConnectionError,
	report,
}: {
	open: boolean
	onClose: () => void
	connectionType?: ConnectionType
	testConnectionError: TestConnectionError | null
	// When set, and the failed check names its run, the modal offers to report
	// the failure to the OLake team.
	report?: ReportContext | null
}) => {
	const [reporting, setReporting] = useState(false)

	// Each failure opens on its error, not on a report left open before.
	useEffect(() => {
		if (!open) setReporting(false)
	}, [open])

	const entityLabel = connectionLabelMap[connectionType]
	const title =
		connectionType === "catalog"
			? "Failed to add catalog"
			: `Failed to test ${entityLabel} connection`
	const subtitle = "Please check your connection and try again"

	const logs = testConnectionError?.logs ?? []
	const fallbackMessage = testConnectionError?.message ?? ""

	const runId = testConnectionError?.operation_id
	const canReport = !!report && !!runId

	const handleOpenReport = () => {
		if (!report) return
		trackEvent(AnalyticsEvent.ReportClicked, {
			group: report.group,
			operation: report.operation,
			type: reportedConnector(report),
		})
		setReporting(true)
	}

	const handleCopyLogs = async () => {
		const logsJson = JSON.stringify(logs || [], null, 4)
		await copyToClipboard(logsJson)
	}

	return (
		<Modal
			open={open}
			footer={null}
			closable={false}
			centered
			width={680}
			destroyOnHidden
			styles={{
				content: {
					padding: 0,
					overflow: "hidden",
					borderRadius: 20,
				},
				body: {
					padding: 0,
				},
			}}
		>
			{/* The report form is short, so it sizes to its content. */}
			<div
				className={clsx(
					"flex flex-col bg-white",
					!(reporting && report && runId) && "h-[672px]",
				)}
			>
				{reporting && report && runId ? (
					<ReportIssuePanel
						context={report}
						runId={runId}
						errorMessage={fallbackMessage}
						onBack={() => setReporting(false)}
						onClose={onClose}
					/>
				) : (
					<>
						<div className="mt-16 flex w-[261px] flex-col items-center gap-3 self-center text-center">
							<div className="grid size-8">
								<FolderDashedIcon
									size={32}
									weight="regular"
									className="col-start-1 row-start-1 text-olake-error"
								/>
								<XCircleIcon
									size={12}
									weight="fill"
									className="col-start-1 row-start-1 place-self-end text-olake-error"
								/>
							</div>
							<p className="whitespace-nowrap text-xl font-medium leading-7 text-olake-text">
								{title}
							</p>
							<p className="whitespace-nowrap text-sm leading-[22px] text-olake-text-secondary">
								{subtitle}
							</p>
						</div>

						<div className="mt-4 h-[373px] w-[573px] self-center overflow-hidden rounded-lg bg-olake-surface-muted">
							<div className="flex h-[73px] items-start justify-between px-4 pb-0 pt-4">
								<div className="flex items-center gap-1">
									<WarningCircleIcon
										size={16}
										weight="fill"
										className="text-olake-error"
									/>
									<span className="text-sm leading-[22px] text-olake-error">
										Error logs
									</span>
								</div>
								<button
									type="button"
									onClick={handleCopyLogs}
									className="flex items-center gap-1 text-xs font-medium leading-5 text-olake-text-secondary"
								>
									<CopySimpleIcon size={16} />
									<span>Copy Error</span>
								</button>
							</div>

							<div className="h-[300px] overflow-auto px-4 pb-4">
								{logs.length > 0 ? (
									<div className="space-y-2 text-xs">
										{logs.map((log, index) => (
											<div
												key={`${log.time}-${index}`}
												className="flex items-start gap-2"
											>
												<span
													className={clsx(
														"rounded-md px-2 py-[2px] font-mono text-[10px] capitalize leading-4",
														getLogLevelClass(log.level),
													)}
												>
													{log.level}
												</span>
												<p
													className={clsx(
														"whitespace-pre-wrap font-mono text-xs leading-4",
														getLogTextColor(log.level),
													)}
												>
													{log.message}
												</p>
											</div>
										))}
									</div>
								) : (
									<pre className="whitespace-pre-wrap font-mono text-xs leading-4 text-olake-text-secondary">
										{fallbackMessage || "No error logs available."}
									</pre>
								)}
							</div>
						</div>

						<div className="mt-8 flex w-[573px] items-center justify-end gap-2 self-center">
							<Button onClick={onClose}>Cancel</Button>
							{canReport && (
								<Button
									type="primary"
									icon={<MegaphoneIcon size={16} />}
									onClick={handleOpenReport}
								>
									Report
								</Button>
							)}
						</div>
					</>
				)}
			</div>
		</Modal>
	)
}

export default TestConnectionFailureModal
