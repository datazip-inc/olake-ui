import { InputNumber, Select } from "antd"

import { restrictNumericInput } from "@/common/utils"

import {
	CLEANUP_SCHEDULE,
	DEFAULT_KEEP_DURATION_VALUE,
	DEFAULT_MIN_SNAPSHOTS_TO_KEEP,
	KEEP_DURATION_UNIT_OPTIONS,
	MIN_SNAPSHOTS_TO_KEEP_LOWEST,
} from "../../constants"
import type {
	CleanupConfigFormModel,
	KeepDurationUnit,
	TableConfigField,
} from "../../types"
import { toggleSnapshotExpiry, updateCleanupSchedule } from "../../utils"
import AdvancedConfigRow from "../AdvancedConfigRow"
import AdvancedConfigSection from "../AdvancedConfigSection"
import FeatureToggleRow from "../FeatureToggleRow"
import ScheduleSection from "../ScheduleSection"

type CleanupTabContentProps = {
	value: CleanupConfigFormModel
	onChange: (next: CleanupConfigFormModel) => void
	// Saved config; when given, the schedule shows whether it has unsaved changes.
	savedValue?: CleanupConfigFormModel
	// The field that blocks the save, when there is one; its input is marked.
	errorField?: TableConfigField
	// The schedule to bring into view, by its table property.
	focusedSchedule?: TableConfigField
	// The user flipped the switch itself (a picked schedule can flip it too).
	onSwitch?: (enabled: boolean) => void
}

const CleanupTabContent: React.FC<CleanupTabContentProps> = ({
	value,
	onChange,
	savedValue,
	errorField,
	focusedSchedule,
	onSwitch,
}) => (
	<>
		<div className="pt-6">
			<FeatureToggleRow
				label="Expire Snapshots"
				checked={value.expireSnapshots}
				onChange={expireSnapshots => {
					onChange(toggleSnapshotExpiry(value, expireSnapshots))
					onSwitch?.(expireSnapshots)
				}}
			/>
		</div>

		<AdvancedConfigSection className="pt-6">
			<AdvancedConfigRow
				label="Remove snapshots older than"
				tooltip="Snapshots older than this are expired on each cleanup run."
			>
				<InputNumber
					min={1}
					precision={0}
					value={value.keepDuration.value || null}
					onChange={next =>
						onChange({
							...value,
							keepDuration: { ...value.keepDuration, value: next ?? 0 },
						})
					}
					onKeyDown={restrictNumericInput}
					placeholder={String(DEFAULT_KEEP_DURATION_VALUE)}
					status={errorField === "snapshot_keep_duration" ? "error" : undefined}
					addonAfter={
						<Select<KeepDurationUnit>
							value={value.keepDuration.unit}
							onChange={unit =>
								onChange({
									...value,
									keepDuration: { ...value.keepDuration, unit },
								})
							}
							options={KEEP_DURATION_UNIT_OPTIONS}
							className="w-24"
							aria-label="Keep duration unit"
						/>
					}
					className="w-48"
				/>
			</AdvancedConfigRow>
			<AdvancedConfigRow
				label="Minimum snapshots to keep"
				tooltip={`Cleanup never drops below this many snapshots, even if they are older than the limit. Fusion requires at least ${MIN_SNAPSHOTS_TO_KEEP_LOWEST}.`}
			>
				{/* Not Fusion's floor: the input would silently raise a lower number to it, where the
				    validation says what is wrong. */}
				<InputNumber
					min={1}
					precision={0}
					value={value.minSnapshotsToKeep || null}
					onChange={minSnapshotsToKeep =>
						onChange({ ...value, minSnapshotsToKeep: minSnapshotsToKeep ?? 0 })
					}
					onKeyDown={restrictNumericInput}
					placeholder={String(DEFAULT_MIN_SNAPSHOTS_TO_KEEP)}
					status={
						errorField === "snapshot_keep_min_count" ? "error" : undefined
					}
					className="w-20"
				/>
			</AdvancedConfigRow>
		</AdvancedConfigSection>

		<ScheduleSection
			title={CLEANUP_SCHEDULE.title}
			subtitle={CLEANUP_SCHEDULE.subtitle}
			tooltip={CLEANUP_SCHEDULE.tooltip}
			value={value.cron}
			onChange={cron => onChange(updateCleanupSchedule(value, cron))}
			customDefault={CLEANUP_SCHEDULE.customDefault}
			savedValue={savedValue?.cron}
			focused={CLEANUP_SCHEDULE.field === focusedSchedule}
		/>
	</>
)

export default CleanupTabContent
