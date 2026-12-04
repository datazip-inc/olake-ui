import { Button, Segmented, Spin } from "antd"
import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"

import { PageErrorState } from "@/common/components"
import { ErrorLogsModal } from "@/common/components/modals"
import { notificationService } from "@/core/notifications"

import {
	DEFAULT_TABLE_CONFIG_FORM,
	MAINTENANCE_TAB,
	MAINTENANCE_TAB_DESCRIPTION,
	TABLE_DETAIL_QUERY_PARAM,
} from "../../constants"
import { useTableDetails, useUpdateTableConfig } from "../../hooks"
import type {
	MaintenanceTabKey,
	TableConfigFormModel,
	TableRef,
} from "../../types"
import {
	isTableConfigFormValid,
	mapTableConfigFormToApiRequest,
} from "../../utils"
import CleanupTabContent from "../modals/CleanupTabContent"
import OptimizeTabContent from "../modals/OptimizeTabContent"
import SectionBanner from "../SectionBanner"

type Props = {
	table: TableRef
}

// The same two halves as the bulk configure modal, named as the table page names them.
const SECTION_OPTIONS: Array<{ value: MaintenanceTabKey; label: string }> = [
	{ value: MAINTENANCE_TAB.OPTIMIZE, label: "Compaction" },
	{ value: MAINTENANCE_TAB.CLEANUP, label: "Cleanup" },
]

// Configuration tab: the table's compaction and cleanup settings, saved together.
const ConfigurationTab: React.FC<Props> = ({ table }) => {
	const { catalog, database, name } = table
	// A health check's Configure button asks for the half that fixes it.
	const [searchParams] = useSearchParams()
	const [section, setSection] = useState<MaintenanceTabKey>(
		searchParams.get(TABLE_DETAIL_QUERY_PARAM.SECTION) ===
			MAINTENANCE_TAB.CLEANUP
			? MAINTENANCE_TAB.CLEANUP
			: MAINTENANCE_TAB.OPTIMIZE,
	)
	const [form, setForm] = useState<TableConfigFormModel>(
		DEFAULT_TABLE_CONFIG_FORM,
	)
	const [errorLogs, setErrorLogs] = useState<string[] | null>(null)

	const {
		data: saved,
		isPending,
		isError,
		refetch,
	} = useTableDetails(catalog, database, name)
	const { mutate: saveConfig, isPending: isSaving } = useUpdateTableConfig(
		catalog,
		database,
		name,
	)

	const savedOptimize = saved?.optimize
	const savedCleanup = saved?.cleanup

	// The form follows the saved config: on load, and again after each save.
	useEffect(() => {
		if (savedOptimize && savedCleanup) {
			setForm({ optimize: savedOptimize, cleanup: savedCleanup })
		}
	}, [savedOptimize, savedCleanup])

	if (isError) {
		return (
			<PageErrorState
				title="Failed to load configuration"
				description="Unable to fetch the schedule configuration. Please try again."
				onRetry={() => void refetch()}
			/>
		)
	}

	if (isPending || !savedOptimize || !savedCleanup) {
		return (
			<div className="flex h-56 items-center justify-center">
				<Spin size="large" />
			</div>
		)
	}

	const savedForm: TableConfigFormModel = {
		optimize: savedOptimize,
		cleanup: savedCleanup,
	}
	// One save covers both halves, so say which of them hold changes, shown or not.
	const dirtySections = SECTION_OPTIONS.filter(({ value }) =>
		value === MAINTENANCE_TAB.OPTIMIZE
			? JSON.stringify(form.optimize) !== JSON.stringify(savedOptimize)
			: JSON.stringify(form.cleanup) !== JSON.stringify(savedCleanup),
	).map(option => option.label)
	const isDirty = dirtySections.length > 0
	const canSave = isDirty && isTableConfigFormValid(form, true)

	const handleSave = () =>
		saveConfig(mapTableConfigFormToApiRequest(form, true), {
			onSuccess: result => {
				if (result.success) {
					notificationService.success("Configuration saved")
					return
				}
				setErrorLogs(result.logs ?? (result.message ? [result.message] : []))
			},
		})

	return (
		<>
			<div className="flex flex-col">
				<Segmented<MaintenanceTabKey>
					value={section}
					onChange={setSection}
					options={SECTION_OPTIONS}
					className="w-fit"
				/>
				<SectionBanner className="mt-5 rounded-lg">
					{MAINTENANCE_TAB_DESCRIPTION[section]}
				</SectionBanner>

				{section === MAINTENANCE_TAB.OPTIMIZE ? (
					<OptimizeTabContent
						value={form.optimize}
						savedValue={savedOptimize}
						toggleLabel="Compaction"
						onChange={optimize =>
							setForm(previous => ({ ...previous, optimize }))
						}
					/>
				) : (
					<CleanupTabContent
						value={form.cleanup}
						onChange={cleanup =>
							setForm(previous => ({ ...previous, cleanup }))
						}
					/>
				)}
			</div>

			{/* Stays in view on a long form; one save for both halves. */}
			<div className="sticky bottom-0 -mx-6 flex items-center gap-3 border-t border-olake-border bg-white px-6 py-4">
				<Button
					type="primary"
					onClick={handleSave}
					loading={isSaving}
					disabled={!canSave}
				>
					Save Changes
				</Button>
				<Button
					onClick={() => setForm(savedForm)}
					disabled={!isDirty || isSaving}
				>
					Cancel
				</Button>
				{isDirty && (
					<span className="text-xs leading-5 text-olake-text-tertiary">
						Unsaved changes in {dirtySections.join(" and ")}
					</span>
				)}
			</div>

			<ErrorLogsModal
				open={errorLogs !== null}
				onClose={() => setErrorLogs(null)}
				title="Failed to update maintenance configuration"
				error={(errorLogs ?? []).join("\n")}
				onAction={() => {
					setErrorLogs(null)
					handleSave()
				}}
				actionButtonText="Retry"
			/>
		</>
	)
}

export default ConfigurationTab
