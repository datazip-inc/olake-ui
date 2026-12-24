import { TableIcon, WarningIcon, XIcon } from "@phosphor-icons/react"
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
	MIN_BULK_TABLES,
} from "../../constants"
import { useBulkUpdateTablesConfig } from "../../hooks"
import type {
	MaintenanceTabKey,
	TableConfigField,
	TableConfigFormModel,
	TableRef,
} from "../../types"
import {
	getBulkConfigFields,
	getChangedConfigFields,
	getConfigResultLogs,
	getNextRunsAfterSave,
	getTableConfigError,
	getTableId,
	mapTableConfigFormToApiRequest,
} from "../../utils"
import SectionBanner from "../SectionBanner"

const MAX_VISIBLE_TABLES = 5

const SelectedTablesHeader: React.FC<{
	tables: TableRef[]
	onRemoveTable: (table: TableRef) => void
}> = ({ tables, onRemoveTable }) => {
	const [isExpanded, setIsExpanded] = useState(false)

	const visibleTables = isExpanded
		? tables
		: tables.slice(0, MAX_VISIBLE_TABLES)
	const hiddenCount = tables.length - MAX_VISIBLE_TABLES

	return (
		<div className="mt-4 w-full">
			<span className="text-sm leading-[22px] text-olake-text">
				Tables Selected ({tables.length})
			</span>
			<div className="mt-2 flex w-full flex-wrap gap-2">
				{visibleTables.map(table => {
					// The selection can span catalogs and databases, so same-named tables are told
					// apart by their full id.
					const tableId = getTableId(table)
					return (
						<Tooltip
							key={tableId}
							title={tableId}
						>
							<div className="flex h-7 items-center gap-2 rounded bg-olake-surface-muted px-3 py-0.5">
								<TableIcon className="size-4 shrink-0 text-olake-text" />
								<span className="block min-w-0 max-w-[240px] truncate text-sm text-olake-text">
									{table.name}
								</span>
								<button
									type="button"
									onClick={() => onRemoveTable(table)}
									aria-label={`Remove ${tableId}`}
									className="inline-flex items-center text-olake-text-tertiary hover:text-olake-text"
								>
									<XIcon className="size-4" />
								</button>
							</div>
						</Tooltip>
					)
				})}
				{hiddenCount > 0 && !isExpanded && (
					<button
						type="button"
						onClick={() => setIsExpanded(true)}
						className="flex h-7 items-center gap-2 rounded bg-olake-surface-muted px-3.5 py-0.5"
					>
						<span className="text-sm font-medium text-olake-text">
							+{hiddenCount} more
						</span>
					</button>
				)}
				{isExpanded && tables.length > MAX_VISIBLE_TABLES && (
					<button
						type="button"
						onClick={() => setIsExpanded(false)}
						className="flex h-7 items-center gap-2 rounded bg-olake-surface-muted px-3.5 py-0.5"
					>
						<span className="text-sm font-medium text-olake-text">
							View less
						</span>
					</button>
				)}
			</div>
			{tables.length < MIN_BULK_TABLES && (
				<p className="mt-2 flex items-center gap-1 text-xs leading-5 text-olake-text-secondary">
					<WarningIcon className="size-3.5 shrink-0" />
					Select {MIN_BULK_TABLES} or more tables to enable bulk configure.
				</p>
			)}
		</div>
	)
}

type ConfigureOptimizationModalBulkProps = {
	open: boolean
	// Closes the modal and keeps the selection: Cancel, Esc, or no table left to configure.
	onClose: () => void
	// The save went through and its confirmation closed: the bulk edit is over.
	onSaved: () => void
	// Tables may sit in different catalogs and databases.
	tables: TableRef[]
	onRemoveTable: (table: TableRef) => void
}

enum ActiveOptimizationModalState {
	SUCCESS = "success",
	ERROR_LOGS = "error-logs",
}

// Writes one form to many tables. The form starts from defaults, so a value that differs from
// the default is not the same as a value the user chose (switching a feature off on many tables
// is one). The save therefore writes the fields the user touched, plus every field of a half
// the user switched on with its switch; every other field keeps each table's own value.
const ConfigureOptimizationModalBulk: React.FC<
	ConfigureOptimizationModalBulkProps
> = ({ open, onClose, onSaved, tables, onRemoveTable }) => {
	const { mutate, isPending: isSaving } = useBulkUpdateTablesConfig()
	const [activeTab, setActiveTab] = useState<MaintenanceTabKey>(
		MAINTENANCE_TAB.OPTIMIZE,
	)
	const [form, setForm] = useState<TableConfigFormModel>(
		DEFAULT_TABLE_CONFIG_FORM,
	)
	// The request fields the user changed at any point, also when changed back since.
	const [touched, setTouched] = useState<TableConfigField[]>([])
	// Halves whose switch the user turned on: their shown values are written as a whole.
	const [switchedOn, setSwitchedOn] = useState<MaintenanceTabKey[]>([])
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
			setTouched([])
			setSwitchedOn([])
		}
	}, [open])

	const { optimize, cleanup } = form
	const fields = getBulkConfigFields(form, touched, switchedOn)
	const configError = getTableConfigError(form, fields)

	const handleSwitch = (half: MaintenanceTabKey, enabled: boolean) =>
		setSwitchedOn(prev => [
			...prev.filter(other => other !== half),
			...(enabled ? [half] : []),
		])

	// Every change marks the fields it changed as touched.
	const handleChange = (next: TableConfigFormModel) => {
		const changed = getChangedConfigFields(form, next)
		setTouched(prev => [
			...prev,
			...changed.filter(field => !prev.includes(field)),
		])
		setForm(next)
	}

	// One save for both tabs: every written property goes out in a single ALTER TABLE batch.
	const handleSave = () =>
		mutate(
			{ tables, config: mapTableConfigFormToApiRequest(form, fields) },
			{
				onSuccess: result => {
					if (result.success) {
						setActiveModal(ActiveOptimizationModalState.SUCCESS)
						return
					}
					setErrorLogs(getConfigResultLogs(result))
					setActiveModal(ActiveOptimizationModalState.ERROR_LOGS)
				},
			},
		)

	const handleClose = () => {
		if (isSaving) return
		setActiveModal(null)
		onClose()
	}

	const saveBlockedReason =
		tables.length < MIN_BULK_TABLES
			? `Select at least ${MIN_BULK_TABLES} tables to save`
			: fields.length === 0
				? "Change a setting to save"
				: configError?.message

	const nextRuns = getNextRunsAfterSave(form, fields)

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
							Bulk Optimization
						</h2>
						<SelectedTablesHeader
							tables={tables}
							onRemoveTable={onRemoveTable}
						/>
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
								errorField={configError?.field}
								onChange={next => handleChange({ ...form, optimize: next })}
								onSwitch={enabled =>
									handleSwitch(MAINTENANCE_TAB.OPTIMIZE, enabled)
								}
							/>
						) : (
							<CleanupTabContent
								value={cleanup}
								errorField={configError?.field}
								onChange={next => handleChange({ ...form, cleanup: next })}
								onSwitch={enabled =>
									handleSwitch(MAINTENANCE_TAB.CLEANUP, enabled)
								}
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
								disabled={!!saveBlockedReason}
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
				onClose={() => {
					setActiveModal(null)
					onSaved()
				}}
				optimizeRuns={nextRuns.optimizeRuns}
				cleanupRuns={nextRuns.cleanupRuns}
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

export default ConfigureOptimizationModalBulk
