import {
	CheckCircleIcon,
	CopySimpleIcon,
	ShieldCheckIcon,
	XIcon,
} from "@phosphor-icons/react"
import { useMutation } from "@tanstack/react-query"
import { Alert, Button, Input } from "antd"
import { AxiosError } from "axios"
import { useEffect, useState } from "react"

import { OLAKE_COMMUNITY_SLACK_URL } from "@/common/constants"
import { reportService } from "@/common/services/reportService"
import { ReportContext } from "@/common/types"
import { copyToClipboard, reportedConnector } from "@/common/utils"
import { AnalyticsEvent, trackEvent } from "@/core/analytics"

const CONTACT_MAX_LENGTH = 200
// The form and the sent view share one height, so the dialog keeps its size
// once the report is sent. A long error scrolls inside the form.
const PANEL_HEIGHT = "h-[380px]"
// A light check before sending; the server validates the email too.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const describeError = (error: unknown): string => {
	if (error instanceof AxiosError) {
		return (
			error.response?.data?.message ??
			"Could not reach your OLake server. Check your network and try again."
		)
	}
	return error instanceof Error ? error.message : "Unknown error"
}

// The report's ID with a button that copies it.
const ReportID = ({ reportId }: { reportId: string }) => (
	<div className="flex items-center gap-1 rounded-md border border-olake-border bg-olake-surface-muted py-1 pl-3 pr-1">
		<span className="text-sm text-olake-text-secondary">Report ID</span>
		<code className="ml-1 font-mono text-sm text-olake-text">{reportId}</code>
		<button
			type="button"
			aria-label="Copy report ID"
			onClick={() => copyToClipboard(reportId, "Report ID")}
			className="group p-1 text-olake-text-secondary hover:text-olake-text"
		>
			<CopySimpleIcon
				className="group-hover:scale-105 group-active:scale-95"
				size={16}
			/>
		</button>
	</div>
)

const ReportIssuePanel = ({
	context,
	runId,
	errorMessage,
	onBack,
	onClose,
	onSendingChange,
}: {
	context: ReportContext
	runId: string
	// What the page showed, used only when the server cannot read the failure.
	errorMessage?: string
	onBack: () => void
	onClose: () => void
	onSendingChange?: (sending: boolean) => void
}) => {
	const [contact, setContact] = useState("")

	const eventProperties = {
		group: context.group,
		operation: context.operation,
		type: reportedConnector(context),
	}
	const send = useMutation({
		mutationFn: reportService.send,
		onSuccess: () => {
			trackEvent(AnalyticsEvent.ReportSent, eventProperties)
		},
		onError: error => {
			// The HTTP status, or "network" when the server could not be reached.
			// The message is left out, since it can quote the run's error.
			trackEvent(AnalyticsEvent.ReportFailed, {
				...eventProperties,
				status:
					error instanceof AxiosError
						? String(error.response?.status ?? "network")
						: "unknown",
			})
		},
	})

	useEffect(() => {
		onSendingChange?.(send.isPending)
	}, [send.isPending, onSendingChange])

	const trimmedContact = contact.trim()
	const contactInvalid =
		trimmedContact !== "" && !EMAIL_PATTERN.test(trimmedContact)

	const handleSend = () =>
		send.mutate({
			...context,
			run_id: runId,
			error_message: errorMessage || undefined,
			contact: trimmedContact || undefined,
		})

	const closeButton = (
		<button
			type="button"
			aria-label="Close"
			onClick={onClose}
			disabled={send.isPending}
			className="absolute right-5 top-5 rounded-md p-1 text-olake-text-secondary hover:bg-olake-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
		>
			<XIcon size={18} />
		</button>
	)

	if (send.isSuccess) {
		return (
			<div
				className={`relative flex w-full flex-col items-center justify-center gap-3 px-8 text-center ${PANEL_HEIGHT}`}
			>
				{closeButton}
				<CheckCircleIcon
					size={32}
					weight="fill"
					className="text-olake-success"
				/>
				<p className="text-xl font-medium leading-7 text-olake-text">
					Report sent
				</p>
				<p className="text-sm leading-[22px] text-olake-text-secondary">
					Thank you. The OLake team uses these reports to fix what goes wrong.
				</p>
				{send.data.report_id && (
					<>
						<ReportID reportId={send.data.report_id} />
						<p className="text-xs text-olake-text-secondary">
							Track the status of this issue in the{" "}
							<a
								href={OLAKE_COMMUNITY_SLACK_URL}
								target="_blank"
								rel="noopener noreferrer"
								className="text-olake-primary hover:underline"
							>
								OLake community
							</a>{" "}
							using the report ID above.
						</p>
					</>
				)}
			</div>
		)
	}

	return (
		<div className={`relative flex flex-col ${PANEL_HEIGHT}`}>
			{closeButton}
			<div className="mt-10 flex flex-col items-center gap-1 self-center text-center">
				<p className="text-xl font-medium leading-7 text-olake-text">
					Report this issue to OLake
				</p>
				<p className="text-sm leading-[22px] text-olake-text-secondary">
					Help us find out what went wrong
				</p>
			</div>

			<div className="mt-6 flex min-h-0 w-[573px] flex-1 flex-col gap-4 self-center overflow-auto">
				<div className="flex gap-2 rounded-lg border border-primary-100 bg-primary-50 p-3">
					<ShieldCheckIcon
						size={20}
						weight="fill"
						className="shrink-0 text-olake-primary"
					/>
					<p className="text-sm font-medium leading-[22px] text-olake-text">
						Passwords, keys and tokens are removed before the report is sent.
					</p>
				</div>

				<label className="flex flex-col gap-1 text-sm text-olake-text">
					Email, if you want us to follow up (optional)
					<Input
						type="email"
						value={contact}
						onChange={e => setContact(e.target.value)}
						maxLength={CONTACT_MAX_LENGTH}
						status={contactInvalid ? "error" : undefined}
						aria-invalid={contactInvalid}
					/>
					{contactInvalid && (
						<span className="text-xs text-olake-error">
							Enter a valid email address
						</span>
					)}
				</label>

				{send.isError && (
					<Alert
						type="error"
						showIcon
						message="Could not send the report"
						description={describeError(send.error)}
					/>
				)}
			</div>

			<div className="mb-8 mt-6 flex w-[573px] items-center justify-end gap-2 self-center">
				{send.isPending && (
					<span className="mr-auto text-sm text-olake-text-secondary">
						Sending the run&apos;s logs. Large logs can take a few minutes.
					</span>
				)}
				<Button
					onClick={onBack}
					disabled={send.isPending}
				>
					Back
				</Button>
				<Button
					type="primary"
					loading={send.isPending}
					disabled={contactInvalid}
					onClick={handleSend}
				>
					Send report
				</Button>
			</div>
		</div>
	)
}

export default ReportIssuePanel
