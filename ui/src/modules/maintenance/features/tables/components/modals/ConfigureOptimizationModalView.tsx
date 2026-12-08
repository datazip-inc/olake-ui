import { Button, Modal, Tabs, Tooltip } from "antd"
import { useEffect, useState } from "react"

import { ErrorLogsModal } from "@/common/components/modals"

import CleanupTabContent from "./CleanupTabContent"
import ConfigurationSuccessModal from "./ConfigurationSuccessModal"
import OptimizeTabContent from "./OptimizeTabContent"
import {
	DEFAULT_TABLE_CONFIG_FORM,
	DEFAULT_TABLE_MODAL_STYLES,
	MAINTENANCE_TAB,
	MAINTENANCE_TAB_DESCRIPTION,
	MAINTENANCE_TAB_ITEMS,
	OPTIMIZE_SCHEDULES,
} from "../../constants"
import type {
	MaintenanceTabKey,
	TableConfigFormModel,
	UpdateTableConfigApiRequest,
} from "../../types"
import {
	getBulkConfigHalves,
	getNextRunsAcross,
	isTableConfigFormValid,
	mapTableConfigFormToApiRequest,
	type TableConfigHalves,
} from "../../utils"
import SectionBanner from "../SectionBanner"

export type SaveCallbacks = {
	onSuccess: () => void
	onError: (logs: string[]) => void
}

export type ConfigureOptimizationModalViewProps = {
	open: boolean
	onClose: () => void
	title?: string
	headerChip?: React.ReactNode
	disableSaveReason?: string
	onSave: (
		payload: UpdateTableConfigApiRequest,
		callbacks: SaveCallbacks,
	) => void
	isSaving: boolean
}

enum ActiveOptimizationModalState {
	SUCCESS = "success",
	ERROR_LOGS = "error-logs",
}

const NOTHING_TOUCHED: TableConfigHalves = { optimize: false, cleanup: false }

// Writes one form to many tables. The form starts from defaults, so only the halves the user
// changed or switched on are written: the other half keeps each table's own settings.
const ConfigureOptimizationModalView: React.FC<
	ConfigureOptimizationModalViewProps
> = ({
	open,
	onClose,
	title = "Configure Optimization",
	headerChip,
	disableSaveReason,
	onSave,
	isSaving,
}) => {
	const [activeTab, setActiveTab] = useState<MaintenanceTabKey>(
		MAINTENANCE_TAB.OPTIMIZE,
	)
	const [form, setForm] = useState<TableConfigFormModel>(
		DEFAULT_TABLE_CONFIG_FORM,
	)
	const [touched, setTouched] = useState<TableConfigHalves>(NOTHING_TOUCHED)
	const [activeModal, setActiveModal] =
		useState<ActiveOptimizationModalState | null>(null)
	const [errorLogs, setErrorLogs] = useState<string[]>([])

	// Reset everything on close.
	useEffect(() => {
		if (!open) {
			setActiveTab(MAINTENANCE_TAB.OPTIMIZE)
			setActiveModal(null)
			setErrorLogs([])
			setForm(DEFAULT_TABLE_CONFIG_FORM)
			setTouched(NOTHING_TOUCHED)
		}
	}, [open])

	const { optimize, cleanup } = form
	const included = getBulkConfigHalves(form, touched)
	const isIncluded = included.optimize || included.cleanup

	// One save for both tabs: every property goes out in a single ALTER TABLE batch.
	const handleSave = () => {
		const payload: UpdateTableConfigApiRequest = mapTableConfigFormToApiRequest(
			form,
			included,
		)

		onSave(payload, {
			onSuccess: () => setActiveModal(ActiveOptimizationModalState.SUCCESS),
			onError: logs => {
				setErrorLogs(logs)
				setActiveModal(ActiveOptimizationModalState.ERROR_LOGS)
			},
		})
	}

	const handleClose = () => {
		if (isSaving) return
		setActiveModal(null)
		onClose()
	}

	const compactionCrons = OPTIMIZE_SCHEDULES.map(
		schedule => optimize[schedule.key],
	)
	const saveBlockedReason =
		disableSaveReason ?? (isIncluded ? undefined : "Change a setting to save")
	const canSave = !saveBlockedReason && isTableConfigFormValid(form, included)

	const optimizeRuns = included.optimize
		? optimize.optimizationEnabled
			? getNextRunsAcross(compactionCrons)
			: []
		: undefined
	const cleanupRuns = included.cleanup
		? cleanup.expireSnapshots
			? getNextRunsAcross([cleanup.cron])
			: []
		: undefined

	return (
		<>
			<Modal
				open={open && activeModal === null}
				onCancel={handleClose}
				footer={null}
				closable={false}
				maskClosable={!isSaving}
				keyboard={!isSaving}
				centered
				width={696}
				destroyOnHidden
				styles={DEFAULT_TABLE_MODAL_STYLES}
			>
				<div className="flex h-[808px] flex-col overflow-hidden bg-white">
					{/* Header */}
					<div className="px-8 pt-10">
						<h2 className="text-xl font-medium leading-7 text-olake-text">
							{title}
						</h2>
						{headerChip}
						<Tabs
							activeKey={activeTab}
							onChange={key => setActiveTab(key as MaintenanceTabKey)}
							className="mt-2 [&_.ant-tabs-nav]:mb-0"
							items={MAINTENANCE_TAB_ITEMS}
						/>
					</div>

					{/* Scrollable content */}
					<div className="flex-1 overflow-y-auto px-8">
						{/* The banner spans the full modal width, so it cancels the body padding. */}
						<SectionBanner className="-mx-8 px-8">
							{MAINTENANCE_TAB_DESCRIPTION[activeTab]}
						</SectionBanner>
						{activeTab === MAINTENANCE_TAB.OPTIMIZE ? (
							<OptimizeTabContent
								value={optimize}
								onChange={next => {
									setTouched(prev => ({ ...prev, optimize: true }))
									setForm(prev => ({ ...prev, optimize: next }))
								}}
							/>
						) : (
							<CleanupTabContent
								value={cleanup}
								onChange={next => {
									setTouched(prev => ({ ...prev, cleanup: true }))
									setForm(prev => ({ ...prev, cleanup: next }))
								}}
							/>
						)}
					</div>

					{/* Footer: one save for both tabs */}
					<div className="flex h-20 shrink-0 items-center gap-3 border-t border-olake-border pl-8">
						<Tooltip title={saveBlockedReason}>
							<Button
								type="primary"
								onClick={handleSave}
								loading={isSaving}
								disabled={!canSave}
							>
								Complete Configuration
							</Button>
						</Tooltip>
						<Button
							onClick={handleClose}
							disabled={isSaving}
						>
							Cancel
						</Button>
					</div>
				</div>
			</Modal>

			<ConfigurationSuccessModal
				open={open && activeModal === ActiveOptimizationModalState.SUCCESS}
				onClose={handleClose}
				optimizeRuns={optimizeRuns}
				cleanupRuns={cleanupRuns}
			/>

			<ErrorLogsModal
				open={open && activeModal === ActiveOptimizationModalState.ERROR_LOGS}
				onClose={() => setActiveModal(null)}
				title="Failed to update optimization configuration"
				error={errorLogs.join("\n")}
				onAction={() => {
					setActiveModal(null)
					handleSave()
				}}
				actionButtonText="Retry"
			/>
		</>
	)
}

export default ConfigureOptimizationModalView
