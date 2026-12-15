import { QuestionIcon } from "@phosphor-icons/react"
import { Input, Select, Tooltip, type RefSelectProps } from "antd"
import clsx from "clsx"
import { useEffect, useId, useRef } from "react"

import { Tag } from "@/common/components"

import { CONFIG_FORM_WIDTH_CLASS, CRON_FREQUENCY_OPTIONS } from "../constants"
import type { CronConfigOption } from "../types"
import { getCronConfigError, getCronFromConfig, getNextRuns } from "../utils"
import RunTimeChips from "./RunTimeChips"

type ScheduleSectionProps = {
	title: string
	// Small secondary note shown after the title.
	subtitle?: string
	value: CronConfigOption
	onChange: (next: CronConfigOption) => void
	// Custom box placeholder, and the cron saved when the box is left empty.
	customDefault: string
	isFirst?: boolean
	tooltip?: string
	// The saved schedule; when given, a badge tells whether this one differs from it.
	// Leave undefined to show no badge.
	savedValue?: CronConfigOption
	// Asked for by the score card's suggested run: scrolled into view, its frequency focused.
	focused?: boolean
}

const ScheduleSection: React.FC<ScheduleSectionProps> = ({
	title,
	subtitle,
	value,
	onChange,
	customDefault,
	isFirst = false,
	tooltip,
	savedValue,
	focused = false,
}) => {
	// Several schedules share a form, so each one's fields get their own ids.
	const id = useId()
	const frequencyId = `${id}-frequency`
	const cronId = `${id}-cron`
	const cron = getCronFromConfig(value, customDefault)
	const nextRuns = getNextRuns(cron)
	// Compared as the save sends them, so the badge and the form's "Unsaved changes" agree.
	const changed =
		savedValue && getCronFromConfig(savedValue, customDefault) !== cron
	const cronError =
		value.frequency === "custom"
			? getCronConfigError(value, customDefault)
			: null

	const sectionRef = useRef<HTMLDivElement>(null)
	const frequencyRef = useRef<RefSelectProps>(null)
	useEffect(() => {
		if (!focused) return
		frequencyRef.current?.focus({ preventScroll: true })
		sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
	}, [focused])

	return (
		<div
			ref={sectionRef}
			className={clsx(!isFirst && "border-t border-olake-border-secondary")}
		>
			<div
				className={clsx("flex flex-col gap-4 py-8", CONFIG_FORM_WIDTH_CLASS)}
			>
				{/* Section heading */}
				<div className="flex items-center gap-1">
					<span className="text-base font-medium leading-6 text-olake-text">
						{title}
					</span>
					{subtitle && (
						<span className="text-xs leading-5 text-olake-text-tertiary">
							{subtitle}
						</span>
					)}
					{tooltip && (
						<Tooltip title={tooltip}>
							<QuestionIcon
								size={14}
								className="cursor-help text-olake-text-tertiary"
							/>
						</Tooltip>
					)}
					{changed !== undefined && (
						<Tag
							color={changed ? "primary" : "muted"}
							className="ml-1"
						>
							{changed ? "Unsaved Changes" : "No Changes"}
						</Tag>
					)}
				</div>

				{/* Form row */}
				<div className="flex gap-4">
					{/* Frequency */}
					<div className="flex w-[233px] flex-col gap-2">
						<label
							htmlFor={frequencyId}
							className="text-sm leading-[22px] text-olake-text"
						>
							Frequency
						</label>
						<Select
							ref={frequencyRef}
							id={frequencyId}
							value={value.frequency}
							onChange={next =>
								onChange({ ...value, frequency: next, customCron: "" })
							}
							options={CRON_FREQUENCY_OPTIONS}
							className="w-full"
						/>
					</div>

					{value.frequency === "custom" && (
						<div className="flex w-[346px] flex-col gap-2">
							<label
								htmlFor={cronId}
								className="text-sm leading-[22px] text-olake-text"
							>
								Cron Expression
							</label>
							<Input
								id={cronId}
								value={value.customCron}
								onChange={e =>
									onChange({ ...value, customCron: e.target.value })
								}
								placeholder={customDefault}
								status={cronError ? "error" : undefined}
								className="font-mono text-[13px]"
							/>
							{cronError && (
								<p className="text-xs leading-5 text-olake-error">
									{cronError}
								</p>
							)}
						</div>
					)}
				</div>

				{/* Next 3 Runs */}
				{nextRuns.length > 0 && (
					<div className="flex flex-col gap-2">
						<span className="text-sm font-medium leading-6 text-olake-text">
							Next 3 Runs
						</span>
						<RunTimeChips runs={nextRuns} />
					</div>
				)}
			</div>
		</div>
	)
}

export default ScheduleSection
