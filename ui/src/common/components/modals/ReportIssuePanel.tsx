import {
	CheckCircleIcon,
	CopySimpleIcon,
	ShieldCheckIcon,
} from "@phosphor-icons/react"
import { useMutation } from "@tanstack/react-query"
import { Alert, Button, Input, message } from "antd"
import { AxiosError } from "axios"
import { useEffect, useRef, useState } from "react"

import { reportService } from "@/common/services/reportService"
import { ReportContext, TestConnectionError } from "@/common/types"
import { copyToClipboard } from "@/common/utils"
import { AnalyticsEvent, trackEvent } from "@/core/analytics"

const NOTE_MAX_LENGTH = 2000
const CONTACT_MAX_LENGTH = 200

const describeError = (error: unknown): string => {
	if (error instanceof AxiosError) {
		return (
			error.response?.data?.message ??
			"Could not reach your OLake server. Check your network and try again."
		)
	}
	return error instanceof Error ? error.message : "Unknown error"
}

// The report form shown inside a failure modal. Everything goes through the
// OLake server, which masks credentials, so the preview is exactly what is sent.
const ReportIssuePanel = ({
	context,
	testConnectionError,
	onBack,
	onClose,
}: {
	context: ReportContext
	testConnectionError: TestConnectionError | null
	onBack: () => void
	onClose: () => void
}) => {
	const [note, setNote] = useState("")
	const [contact, setContact] = useState("")
	const [showPreview, setShowPreview] = useState(false)
	const sendErrorRef = useRef<HTMLDivElement>(null)

	const request = {
		...context,
		error_message: testConnectionError?.message ?? "",
		logs: testConnectionError?.logs ?? [],
		note: note.trim(),
		contact: contact.trim(),
	}

	const preview = useMutation({ mutationFn: reportService.preview })
	const send = useMutation({
		mutationFn: reportService.send,
		onSuccess: () => {
			trackEvent(AnalyticsEvent.ReportSent, {
				kind: context.kind,
				type: context.connector_type,
				version: context.connector_version,
			})
		},
	})

	// The panel scrolls, so bring the error and its Copy report fallback into view.
	useEffect(() => {
		if (send.isError) {
			sendErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
		}
	}, [send.isError])

	const handleTogglePreview = () => {
		if (!showPreview) preview.mutate(request)
		setShowPreview(!showPreview)
	}

	// The fallback when the report cannot reach OLake: the user can paste it in
	// the OLake community Slack or a GitHub issue instead.
	const handleCopyReport = async () => {
		try {
			const report = await reportService.preview(request)
			await copyToClipboard(JSON.stringify(report, null, 2), "Report")
		} catch (error) {
			message.error(`Could not build the report: ${describeError(error)}`)
		}
	}

	if (send.isSuccess) {
		return (
			<div className="flex w-[573px] flex-1 flex-col items-center justify-center gap-3 self-center pb-16 text-center">
				<CheckCircleIcon
					size={32}
					weight="fill"
					className="text-olake-success"
				/>
				<p className="text-xl font-medium leading-7 text-olake-text">
					Report sent
				</p>
				<p className="text-sm leading-[22px] text-olake-text-secondary">
					Thank you. The OLake team uses these reports to make setup easier.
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
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="mt-10 flex flex-col items-center gap-1 self-center text-center">
				<p className="text-xl font-medium leading-7 text-olake-text">
					Report this issue to OLake
				</p>
				<p className="text-sm leading-[22px] text-olake-text-secondary">
					Help us find out what makes destination setup hard
				</p>
			</div>

			<div className="mt-6 flex min-h-0 w-[573px] flex-1 flex-col gap-4 self-center overflow-auto">
				<div className="flex gap-2 rounded-lg border border-primary-100 bg-primary-50 p-3">
					<ShieldCheckIcon
						size={20}
						weight="fill"
						className="shrink-0 text-olake-primary"
					/>
					<div className="text-sm leading-[22px] text-olake-text">
						<p className="font-medium">No sensitive info is shared.</p>
						<p className="text-olake-text-secondary">
							Passwords, keys and tokens are removed on your OLake server before
							the report is sent. The error, logs, versions and your other
							destination settings, such as hostnames and bucket names, are
							included so we can see what went wrong.
						</p>
					</div>
				</div>

				<label className="flex flex-col gap-1 text-sm text-olake-text">
					What were you trying to do? (optional)
					<Input.TextArea
						value={note}
						onChange={e => setNote(e.target.value)}
						maxLength={NOTE_MAX_LENGTH}
						autoSize={{ minRows: 2, maxRows: 4 }}
						placeholder="For example: connecting to a Glue catalog in another AWS account"
					/>
				</label>

				<label className="flex flex-col gap-1 text-sm text-olake-text">
					Email or Slack handle, if you want us to follow up (optional)
					<Input
						value={contact}
						onChange={e => setContact(e.target.value)}
						maxLength={CONTACT_MAX_LENGTH}
					/>
				</label>

				<div>
					<button
						type="button"
						onClick={handleTogglePreview}
						aria-expanded={showPreview}
						className="text-sm text-olake-primary hover:underline"
					>
						{showPreview ? "Hide what is sent" : "View what is sent"}
					</button>
					{showPreview && (
						<pre className="mt-2 max-h-[200px] overflow-auto whitespace-pre-wrap break-all rounded-lg bg-olake-surface-muted p-3 font-mono text-xs leading-4 text-olake-text-secondary">
							{preview.isPending && "Building preview..."}
							{preview.isError && describeError(preview.error)}
							{preview.data && JSON.stringify(preview.data, null, 2)}
						</pre>
					)}
				</div>

				{send.isError && (
					<div ref={sendErrorRef}>
						<Alert
							type="error"
							showIcon
							message="Could not send the report"
							description={
								<div className="flex flex-col gap-2">
									<span>{describeError(send.error)}</span>
									<span>
										You can copy the report and share it in the OLake community
										Slack instead.
									</span>
									<Button
										size="small"
										className="w-fit"
										icon={<CopySimpleIcon size={14} />}
										onClick={handleCopyReport}
									>
										Copy report
									</Button>
								</div>
							}
						/>
					</div>
				)}
			</div>

			<div className="mb-8 mt-6 flex w-[573px] items-center gap-2 self-center">
				<Button
					type="primary"
					loading={send.isPending}
					onClick={() => send.mutate(request)}
				>
					Send report
				</Button>
				<Button
					onClick={onBack}
					disabled={send.isPending}
				>
					Back
				</Button>
			</div>
		</div>
	)
}

export default ReportIssuePanel
