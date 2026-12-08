import { Modal } from "antd"
import { useState } from "react"

import { ReportContext } from "@/common/types"

import ReportIssuePanel from "./ReportIssuePanel"

// The report form on its own, for failures without a failure modal, such as a
// failed sync run in the job history. It is open while mounted.
const ReportIssueModal = ({
	onClose,
	context,
	runId,
}: {
	onClose: () => void
	context: ReportContext
	runId: string
}) => {
	// While a report sends, Esc and a click outside must not close the dialog:
	// the send would go on unseen, and the user might send it again.
	const [sending, setSending] = useState(false)
	return (
		<Modal
			open
			footer={null}
			closable={false}
			centered
			width={680}
			destroyOnHidden
			onCancel={onClose}
			keyboard={!sending}
			maskClosable={!sending}
			styles={{
				content: { padding: 0, overflow: "hidden", borderRadius: 20 },
				body: { padding: 0 },
			}}
		>
			<div className="flex h-[560px] flex-col bg-white">
				<ReportIssuePanel
					context={context}
					runId={runId}
					onBack={onClose}
					onClose={onClose}
					onSendingChange={setSending}
				/>
			</div>
		</Modal>
	)
}

export default ReportIssueModal
