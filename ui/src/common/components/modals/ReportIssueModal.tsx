import { Modal } from "antd"

import { ReportContext } from "@/common/types"

import ReportIssuePanel from "./ReportIssuePanel"

// The report form on its own, for failures without a failure modal, such as a
// failed sync run in the job history.
const ReportIssueModal = ({
	open,
	onClose,
	context,
	runId,
}: {
	open: boolean
	onClose: () => void
	context: ReportContext
	runId: string
}) => (
	<Modal
		open={open}
		footer={null}
		closable={false}
		centered
		width={680}
		destroyOnHidden
		onCancel={onClose}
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
			/>
		</div>
	</Modal>
)

export default ReportIssueModal
