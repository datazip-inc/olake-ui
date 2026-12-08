import { Button, Segmented, Spin } from "antd"
import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router"

import { PageErrorState } from "@/common/components"
import { ErrorLogsModal } from "@/common/components/modals"

import {
	DEFAULT_TABLE_CONFIG_FORM,
	MAINTENANCE_TAB,
	MAINTENANCE_TAB_DESCRIPTION,
	OPTIMIZE_SCHEDULES,
	TABLE_DETAIL_QUERY_PARAM,
} from "../../constants"
import { useTableDetails, useUpdateTableConfig } from "../../hooks"
import type {
	MaintenanceTabKey,
	TableConfigFormModel,
	TableRef,
} from "../../types"
import {
	getNextRunsAcross,
	isTableConfigFormValid,
	mapTableConfigFormToApiRequest,
	type TableConfigHalves,
} from "../../utils"
import CleanupTabContent from "../modals/CleanupTabContent"
import ConfigurationSuccessModal from "../modals/ConfigurationSuccessModal"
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
	// The half on show lives in the URL: a health check's Configure button asks for the half
	// that fixes it, and a reload or a shared link opens the same half.
	const [searchParams, setSearchParams] = useSearchParams()
	const section: MaintenanceTabKey =
		searchParams.get(TABLE_DETAIL_QUERY_PARAM.SECTION) ===
		MAINTENANCE_TAB.CLEANUP
			? MAINTENANCE_TAB.CLEANUP
			: MAINTENANCE_TAB.OPTIMIZE
	const setSection = (next: MaintenanceTabKey) =>
		setSearchParams(
			previous => {
				const params = new URLSearchParams(previous)
				if (next === MAINTENANCE_TAB.OPTIMIZE) {
					params.delete(TABLE_DETAIL_QUERY_PARAM.SECTION)
				} else {
					params.set(TABLE_DETAIL_QUERY_PARAM.SECTION, next)
				}
				return params
			},
			{ replace: true },
		)
	const [form, setForm] = useState<TableConfigFormModel>(
		DEFAULT_TABLE_CONFIG_FORM,
	)
	// The saved config the form was last measured against: a half that still equals it holds no
	// edits. Set to the submitted form after a save, so the refetch replaces the form even when
	// Fusion stores a value differently from how it was sent.
	const loadedRef = useRef<TableConfigFormModel | null>(null)
	const [errorLogs, setErrorLogs] = useState<string[] | null>(null)
	// Next runs of the saved schedules, shown once a save succeeds.
	const [savedRuns, setSavedRuns] = useState<{
		optimizeRuns: string[]
		cleanupRuns: string[]
	} | null>(null)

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

	// The form follows the saved config: on load, after each save, and on any other refetch
	// (the header's Maintenance switch). A half with unsaved edits keeps them.
	useEffect(() => {
		if (!savedOptimize || !savedCleanup) return
		const loaded = loadedRef.current
		loadedRef.current = { optimize: savedOptimize, cleanup: savedCleanup }
		setForm(current => ({
			optimize:
				!loaded ||
				JSON.stringify(current.optimize) === JSON.stringify(loaded.optimize)
					? savedOptimize
					: current.optimize,
			cleanup:
				!loaded ||
				JSON.stringify(current.cleanup) === JSON.stringify(loaded.cleanup)
					? savedCleanup
					: current.cleanup,
		}))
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
	// Only those are validated and written; an unchanged half is left as the table has it.
	const dirty: TableConfigHalves = {
		optimize: JSON.stringify(form.optimize) !== JSON.stringify(savedOptimize),
		cleanup: JSON.stringify(form.cleanup) !== JSON.stringify(savedCleanup),
	}
	const dirtySections = SECTION_OPTIONS.filter(({ value }) => dirty[value]).map(
		option => option.label,
	)
	const isDirty = dirtySections.length > 0
	const canSave = isDirty && isTableConfigFormValid(form, dirty)

	const handleSave = () => {
		const submitted = form
		saveConfig(mapTableConfigFormToApiRequest(submitted, dirty), {
			onSuccess: result => {
				if (result.success) {
					loadedRef.current = submitted
					const { optimize, cleanup } = submitted
					setSavedRuns({
						optimizeRuns: optimize.optimizationEnabled
							? getNextRunsAcross(
									OPTIMIZE_SCHEDULES.map(schedule => optimize[schedule.key]),
								)
							: [],
						cleanupRuns: cleanup.expireSnapshots
							? getNextRunsAcross([cleanup.cron])
							: [],
					})
					return
				}
				setErrorLogs(result.logs ?? (result.message ? [result.message] : []))
			},
		})
	}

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

			<ConfigurationSuccessModal
				open={savedRuns !== null}
				onClose={() => setSavedRuns(null)}
				optimizeRuns={savedRuns?.optimizeRuns}
				cleanupRuns={savedRuns?.cleanupRuns}
			/>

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
