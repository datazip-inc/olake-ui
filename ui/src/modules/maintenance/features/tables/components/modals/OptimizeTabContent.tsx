import { InputNumber } from "antd"

import { restrictNumericInput } from "@/common/utils"

import { DEFAULT_TARGET_FILE_SIZE, OPTIMIZE_SCHEDULES } from "../../constants"
import type { OptimizeConfigFormModel, TableConfigField } from "../../types"
import { toggleOptimization, updateOptimizeSchedule } from "../../utils"
import AdvancedConfigRow from "../AdvancedConfigRow"
import AdvancedConfigSection from "../AdvancedConfigSection"
import FeatureToggleRow from "../FeatureToggleRow"
import ScheduleSection from "../ScheduleSection"

type OptimizeTabContentProps = {
	value: OptimizeConfigFormModel
	onChange: (next: OptimizeConfigFormModel) => void
	toggleLabel?: string
	// Saved config; when given, each schedule shows whether it has unsaved changes.
	savedValue?: OptimizeConfigFormModel
	// The field that blocks the save, when there is one; its input is marked.
	errorField?: TableConfigField
	// The schedule to bring into view, by its table property.
	focusedSchedule?: TableConfigField
	// The user flipped the switch itself (a picked schedule can flip it too).
	onSwitch?: (enabled: boolean) => void
}

const OptimizeTabContent: React.FC<OptimizeTabContentProps> = ({
	value,
	onChange,
	toggleLabel = "Optimization",
	savedValue,
	errorField,
	focusedSchedule,
	onSwitch,
}) => (
	<>
		<div className="pt-6">
			<FeatureToggleRow
				label={toggleLabel}
				checked={value.optimizationEnabled}
				onChange={optimizationEnabled => {
					onChange(toggleOptimization(value, optimizationEnabled))
					onSwitch?.(optimizationEnabled)
				}}
			/>
		</div>
		{OPTIMIZE_SCHEDULES.map((schedule, index) => (
			<ScheduleSection
				key={schedule.key}
				title={schedule.title}
				tooltip={schedule.tooltip}
				value={value[schedule.key]}
				onChange={cron =>
					onChange(updateOptimizeSchedule(value, schedule.key, cron))
				}
				customDefault={schedule.customDefault}
				isFirst={index === 0}
				savedValue={savedValue?.[schedule.key]}
				focused={schedule.field === focusedSchedule}
			/>
		))}
		<AdvancedConfigSection className="border-t border-olake-border-secondary">
			<AdvancedConfigRow
				label="Target file size"
				tooltip="Desired file size after compaction; full optimization creates files of this size."
			>
				<InputNumber
					min={1}
					precision={0}
					value={value.targetFileSize || null}
					onChange={targetFileSize =>
						onChange({ ...value, targetFileSize: targetFileSize ?? 0 })
					}
					onKeyDown={restrictNumericInput}
					placeholder={String(DEFAULT_TARGET_FILE_SIZE)}
					status={errorField === "target_file_size" ? "error" : undefined}
					addonAfter="MB"
					className="w-32"
				/>
			</AdvancedConfigRow>
		</AdvancedConfigSection>
	</>
)

export default OptimizeTabContent
