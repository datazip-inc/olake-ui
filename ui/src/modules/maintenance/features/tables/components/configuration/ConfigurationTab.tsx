import { Button, Segmented, Spin, Tooltip } from "antd"
import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router"

import { ErrorLogsModal } from "@/common/components/modals"

import {
	MAINTENANCE_TAB,
	MAINTENANCE_TAB_DESCRIPTION,
	TABLE_CONFIG_FIELDS,
	TABLE_DETAIL_QUERY_PARAM,
} from "../../constants"
import { useTableDetails, useUpdateTableConfig } from "../../hooks"
import type {
	MaintenanceTabKey,
	TableConfigField,
	TableConfigFormModel,
	TableConfigNextRuns,
	TableRef,
} from "../../types"
import {
	getChangedConfigFields,
	getConfigResultLogs,
	getNextRunsAfterSave,
	getTableConfigError,
	getTableConfigFieldsToSave,
	mapTableConfigFormToApiRequest,
	mergeSavedConfigIntoForm,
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
	// The half on show lives in the URL: the score card's Configure button asks for the half
	// of the run it suggests, and a reload or a shared link opens the same half.
	const [searchParams, setSearchParams] = useSearchParams()
	const section: MaintenanceTabKey =
		searchParams.get(TABLE_DETAIL_QUERY_PARAM.SECTION) ===
		MAINTENANCE_TAB.CLEANUP
			? MAINTENANCE_TAB.CLEANUP
			: MAINTENANCE_TAB.OPTIMIZE
	// A schedule asked for by the score card's suggested run. It is dropped from the URL once
	// shown, so the button focuses it again on its next click and a reload does not.
	const focusedSchedule = (searchParams.get(
		TABLE_DETAIL_QUERY_PARAM.SCHEDULE,
	) ?? undefined) as TableConfigField | undefined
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
	// null until the saved config has been copied in, so the form never shows defaults as edits.
	const [form, setForm] = useState<TableConfigFormModel | null>(null)
	// The saved config the form was last measured against: a field that still equals it holds
	// no edit. Set to the submitted form while a save is on its way, so the refetch after it
	// replaces every field even when Fusion stores a value differently from how it was sent.
	const loadedRef = useRef<TableConfigFormModel | null>(null)
	const [errorLogs, setErrorLogs] = useState<string[] | null>(null)
	// Next runs of the saved schedules, shown once a save succeeds.
	const [savedRuns, setSavedRuns] = useState<TableConfigNextRuns | null>(null)

	const { data: saved } = useTableDetails(catalog, database, name)
	const { mutate: saveConfig, isPending: isSaving } = useUpdateTableConfig(
		catalog,
		database,
		name,
	)

	const savedOptimize = saved?.optimize
	const savedCleanup = saved?.cleanup

	// The form follows the saved config: on load, after each save, and on any other refetch
	// (a bulk configure). A field with an unsaved edit keeps it; every other
	// field takes the new saved value, so a later save does not write an old one back.
	useEffect(() => {
		if (!savedOptimize || !savedCleanup) return
		const next = { optimize: savedOptimize, cleanup: savedCleanup }
		const loaded = loadedRef.current
		loadedRef.current = next
		setForm(current =>
			loaded && current
				? mergeSavedConfigIntoForm(current, loaded, next)
				: next,
		)
	}, [savedOptimize, savedCleanup])

	// Runs after the schedule's own effect has focused it, and only once the form is on show.
	const isFormReady = form !== null
	useEffect(() => {
		if (!focusedSchedule || !isFormReady) return
		setSearchParams(
			previous => {
				const params = new URLSearchParams(previous)
				params.delete(TABLE_DETAIL_QUERY_PARAM.SCHEDULE)
				return params
			},
			{ replace: true },
		)
	}, [focusedSchedule, isFormReady, setSearchParams])

	// Only while there is no config yet. A failed first load never gets here: the page shows its
	// own error state for the same query. A failed background refetch keeps the form, which may
	// hold edits.
	if (!savedOptimize || !savedCleanup || !form) {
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
	// A save writes only the fields that differ from the saved config, and only those are
	// validated: a field nobody edited is left as the table has it.
	const changedFields = getChangedConfigFields(savedForm, form)
	// One save covers both halves, so say which of them hold changes, shown or not.
	const dirtySections = SECTION_OPTIONS.filter(({ value }) =>
		TABLE_CONFIG_FIELDS[value].some(field => changedFields.includes(field)),
	).map(option => option.label)
	const isDirty = changedFields.length > 0
	const fieldsToSave = getTableConfigFieldsToSave(changedFields, saved)
	// The form can differ from the saved one without anything to save ("Custom" with the saved
	// cron typed in): Cancel undoes that too.
	const hasEdits = JSON.stringify(form) !== JSON.stringify(savedForm)
	const configError = getTableConfigError(form, fieldsToSave)
	const canSave = isDirty && !configError

	// The save stays pending until the table's settings are read again, so the form already
	// shows the saved config when it ends. A failed save puts the form's baseline back before
	// its refetch lands: edits that were not applied stay, those that were no longer count.
	const handleSave = () => {
		const submitted = form
		const loadedBefore = loadedRef.current
		loadedRef.current = submitted
		saveConfig(mapTableConfigFormToApiRequest(submitted, fieldsToSave), {
			onSuccess: result => {
				if (result.success) {
					setSavedRuns(getNextRunsAfterSave(submitted))
					return
				}
				loadedRef.current = loadedBefore
				setErrorLogs(getConfigResultLogs(result))
			},
			onError: () => {
				loadedRef.current = loadedBefore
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
						errorField={configError?.field}
						focusedSchedule={focusedSchedule}
						toggleLabel="Compaction"
						onChange={optimize =>
							setForm(previous => previous && { ...previous, optimize })
						}
					/>
				) : (
					<CleanupTabContent
						value={form.cleanup}
						savedValue={savedCleanup}
						errorField={configError?.field}
						focusedSchedule={focusedSchedule}
						onChange={cleanup =>
							setForm(previous => previous && { ...previous, cleanup })
						}
					/>
				)}
			</div>

			{/* Stays in view on a long form; one save for both halves. */}
			<div className="sticky bottom-0 -mx-6 flex items-center gap-3 border-t border-olake-border bg-white px-6 py-4">
				{/* Says what blocks the save when a changed field cannot be written. */}
				<Tooltip title={configError?.message}>
					<Button
						type="primary"
						onClick={handleSave}
						loading={isSaving}
						disabled={!canSave}
					>
						Save Changes
					</Button>
				</Tooltip>
				<Button
					onClick={() => setForm(savedForm)}
					disabled={!hasEdits || isSaving}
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
					// The refetch can show that the failed save was applied after all.
					if (canSave) handleSave()
				}}
				actionButtonText="Retry"
			/>
		</>
	)
}

export default ConfigurationTab
