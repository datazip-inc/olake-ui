import { CheckCircleIcon, ShieldCheckIcon, XIcon } from "@phosphor-icons/react"
import { useMutation } from "@tanstack/react-query"
import { Alert, Button, Input } from "antd"
import { AxiosError } from "axios"
import { useEffect, useRef, useState } from "react"

import { reportService } from "@/common/services/reportService"
import { ReportContext } from "@/common/types"
import { reportedConnector } from "@/common/utils"
import { AnalyticsEvent, trackEvent } from "@/core/analytics"

const CONTACT_MAX_LENGTH = 200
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

// The report form shown inside a failure modal. The OLake server reads the
// failed run, removes credentials and sends the report; the run's logs follow in
// the background, so the user does not wait for them.
const ReportIssuePanel = ({
	context,
	runId,
	errorMessage,
	onBack,
	onClose,
}: {
	context: ReportContext
	runId: string
	// What the page showed, used only when the server cannot read the failure.
	errorMessage?: string
	onBack: () => void
	onClose: () => void
}) => {
	const [contact, setContact] = useState("")
	const sendErrorRef = useRef<HTMLDivElement>(null)

	const send = useMutation({
		mutationFn: reportService.send,
		onSuccess: () => {
			trackEvent(AnalyticsEvent.ReportSent, {
				group: context.group,
				operation: context.operation,
				type: reportedConnector(context),
			})
		},
	})

	// The panel scrolls, so bring the error into view.
	useEffect(() => {
		if (send.isError) {
			sendErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
		}
	}, [send.isError])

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
			<div className="relative flex w-full flex-1 flex-col items-center justify-center gap-3 pb-16 text-center">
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
					<br />
					Report ID: <span className="font-mono">{send.data.id}</span>
				</p>
				<Button
					type="primary"
					className="mt-6"
					onClick={onClose}
				>
					Close
				</Button>
			</div>
		)
	}

	return (
		<div className="relative flex min-h-0 flex-1 flex-col">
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
						No sensitive info is shared. Passwords, keys and tokens are removed
						on your OLake server before the report is sent.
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
					<div ref={sendErrorRef}>
						<Alert
							type="error"
							showIcon
							message="Could not send the report"
							description={describeError(send.error)}
						/>
					</div>
				)}
			</div>

			<div className="mb-8 mt-6 flex w-[573px] items-center justify-end gap-2 self-center">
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
