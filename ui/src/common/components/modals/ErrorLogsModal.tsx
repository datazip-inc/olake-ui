import { CopySimpleIcon, MegaphoneIcon } from "@phosphor-icons/react"
import { Button, Modal } from "antd"
import clsx from "clsx"
import { useEffect, useState } from "react"

import { ErrorIcon } from "@/assets"
import type { LogEntry, ReportContext } from "@/common/types"
import {
	copyToClipboard,
	getLogLevelClass,
	getLogTextColor,
	reportedConnector,
} from "@/common/utils"
import { AnalyticsEvent, trackEvent } from "@/core/analytics"

import ReportIssuePanel from "./ReportIssuePanel"

const ErrorLogsModal = ({
	open,
	onClose,
	title,
	subtitle = "Please check your connection and try again",
	error,
	logs,
	logsTitle = "Error",
	onAction,
	actionButtonText = "Try Again",
	report,
	runId,
}: {
	open: boolean
	onClose: () => void
	title: string
	subtitle?: React.ReactNode
	error: string
	// when given, shown as a log list (level + message) instead of the error text
	logs?: LogEntry[]
	// heading of the error box (defaults to "Error")
	logsTitle?: string
	onAction?: () => void
	actionButtonText?: string
	// When set together with runId, the modal offers to report the failed run
	// to the OLake team.
	report?: ReportContext | null
	runId?: string
}) => {
	const [reporting, setReporting] = useState(false)
	const canReport = !!report && !!runId

	// Each failure opens on its error, not on a report left open before.
	useEffect(() => {
		if (!open) setReporting(false)
	}, [open])

	const handleAction = () => {
		onAction?.()
	}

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
		await copyToClipboard(logs ? JSON.stringify(logs, null, 4) : error)
	}

	const handleClose = () => {
		onClose()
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
					!(reporting && report && runId) && "h-[560px]",
				)}
			>
				{reporting && report && runId ? (
					<ReportIssuePanel
						context={report}
						runId={runId}
						errorMessage={error}
						onBack={() => setReporting(false)}
						onClose={onClose}
					/>
				) : (
					<>
						<div className="mt-12 flex w-full max-w-[80%] shrink-0 flex-col items-center gap-x-3 gap-y-1 self-center px-4 text-center">
							<img
								src={ErrorIcon}
								alt="Error"
							/>
							<h2 className="text-xl font-medium leading-7 text-olake-text">
								{title}
							</h2>
							{subtitle && (
								<p className="text-sm leading-[22px] text-olake-text-tertiary">
									{subtitle}
								</p>
							)}
						</div>

						<div className="mt-4 flex min-h-0 w-[573px] flex-1 flex-col self-center overflow-hidden rounded-lg bg-olake-surface-muted">
							<div className="flex shrink-0 items-start justify-between px-4 py-4">
								<div className="text-sm font-bold leading-[22px] text-olake-text">
									{logsTitle}
								</div>
								<button
									type="button"
									onClick={handleCopyLogs}
									className="group flex items-center gap-1 text-xs font-medium leading-5 text-olake-text-secondary"
								>
									<CopySimpleIcon
										className="group-hover:scale-105 group-active:scale-95"
										size={16}
									/>
									<span>Copy Error</span>
								</button>
							</div>

							<div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
								{logs ? (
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
														"whitespace-pre-wrap break-words font-mono text-xs leading-4",
														getLogTextColor(log.level),
													)}
												>
													{log.message}
												</p>
											</div>
										))}
									</div>
								) : (
									<pre className="whitespace-pre-wrap font-mono text-xs leading-4 text-olake-error">
										{error}
									</pre>
								)}
							</div>
						</div>

						<div className="mb-6 mt-6 flex w-[573px] shrink-0 items-center justify-end gap-2 self-center">
							{onAction && (
								<Button
									type={canReport ? "default" : "primary"}
									onClick={handleAction}
								>
									{actionButtonText}
								</Button>
							)}
							<Button onClick={handleClose}>Close</Button>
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

export default ErrorLogsModal
