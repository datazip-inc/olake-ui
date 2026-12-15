import {
	ArrowClockwiseIcon,
	CheckCircleIcon,
	InfoIcon,
	WarningIcon,
} from "@phosphor-icons/react"
import { Button, Tooltip } from "antd"
import clsx from "clsx"

import { RelativeTime } from "@/common/components"
import {
	HEALTH_STATUS_CONFIG,
	NO_VALUE,
} from "@/modules/maintenance/common/constants"

import {
	CHECK_STATUS_HEALTH,
	HEALTH_CHECK_STATUS,
	HEALTH_SCORE_HELP,
	SUGGESTED_RUN_CONFIG,
} from "../../constants"
import type {
	HealthCheckRow,
	MaintenanceTabKey,
	TableConfigField,
	TableHealth,
} from "../../types"
import { formatAddedLatency } from "../../utils"

type Props = {
	health: TableHealth
	isRefreshing: boolean
	// Fusion is still checking a large table; the health shown is the previous one.
	stillChecking: boolean
	onRefresh: () => void
	// Opens the Configuration tab at the schedule of the suggested run.
	onConfigure: (section: MaintenanceTabKey, schedule: TableConfigField) => void
}

// Focus ring of a tooltip's trigger, shown to keyboard users only.
const HELP_TRIGGER_FOCUS_CLASS =
	"rounded outline-none focus-visible:ring-2 focus-visible:ring-olake-primary/30"

// Lines of a tooltip that explains a number, one paragraph each. Opens on focus as well as on
// hover, so the trigger passed in has to take focus (tabIndex).
const HelpTooltip: React.FC<{ lines: string[]; children: React.ReactNode }> = ({
	lines,
	children,
}) => (
	<Tooltip
		trigger={["hover", "focus"]}
		title={
			<div className="flex flex-col gap-2">
				{lines.map(line => (
					<p key={line}>{line}</p>
				))}
			</div>
		}
	>
		{children}
	</Tooltip>
)

const CheckRow: React.FC<{ row: HealthCheckRow }> = ({ row }) => {
	const isOk = row.status === HEALTH_CHECK_STATUS.OK
	const Icon = isOk ? CheckCircleIcon : WarningIcon
	const statusClass =
		HEALTH_STATUS_CONFIG[CHECK_STATUS_HEALTH[row.status]].textClass

	return (
		<div className="flex items-center justify-between gap-6 border-t border-olake-border-secondary px-5 py-4">
			<div className="flex min-w-0 items-center gap-2">
				<Icon
					size={18}
					className={clsx("shrink-0", statusClass)}
				/>
				<span className="text-sm leading-[22px] text-olake-text">
					{row.title}
				</span>
				{/* Fusion's sentence on where the check stands, kept in a tooltip. */}
				{row.reason && (
					<HelpTooltip lines={[row.reason]}>
						<span
							tabIndex={0}
							role="img"
							aria-label={`About ${row.title}`}
							className={clsx(
								"flex shrink-0 cursor-help text-olake-text-tertiary",
								HELP_TRIGGER_FOCUS_CLASS,
							)}
						>
							<InfoIcon size={16} />
						</span>
					</HelpTooltip>
				)}
			</div>
			<div className="flex shrink-0 flex-col items-end">
				<span className={clsx("text-[32px] leading-10", statusClass)}>
					{formatAddedLatency(row.addedLatency)}
				</span>
				<HelpTooltip lines={[row.latencyHelp]}>
					<span
						tabIndex={0}
						className={clsx(
							"flex cursor-help items-center gap-1 text-xs leading-5 text-olake-text-tertiary",
							HELP_TRIGGER_FOCUS_CLASS,
						)}
					>
						<InfoIcon size={16} />
						Latency
					</span>
				</HelpTooltip>
			</div>
		</div>
	)
}

// Score, tier and the per-check breakdown of one table's health.
const HealthScoreCard: React.FC<Props> = ({
	health,
	isRefreshing,
	stillChecking,
	onRefresh,
	onConfigure,
}) => {
	const config = HEALTH_STATUS_CONFIG[health.status]
	const isChecked = health.score !== null
	const suggestedRun = health.suggestedRun
		? SUGGESTED_RUN_CONFIG[health.suggestedRun]
		: undefined

	const statusPill = (
		<span
			// Takes focus only when it has a reason to show.
			tabIndex={health.reason ? 0 : undefined}
			className={clsx(
				"inline-flex h-[22px] w-fit items-center gap-1.5 rounded-full px-2 text-xs leading-5",
				config.bgClass,
				config.textClass,
				health.reason && "cursor-help",
				health.reason && HELP_TRIGGER_FOCUS_CLASS,
			)}
		>
			<span className={clsx("size-2 rounded-full", config.dotClass)} />
			{config.label}
		</span>
	)

	return (
		<div className="flex flex-col rounded-lg border border-olake-border bg-white">
			<div className="flex items-center justify-between gap-4 px-5 py-4">
				<div className="flex min-w-0 items-center gap-5">
					<span className="flex items-baseline gap-1.5 whitespace-nowrap">
						<span className="text-[40px] font-medium leading-[44px] text-olake-text">
							{isChecked ? health.score : NO_VALUE}
						</span>
						{/* A table not checked yet has no score, so nothing to put over 100. */}
						{isChecked && (
							<span className="text-xl leading-[44px] text-olake-text-tertiary">
								/100
							</span>
						)}
					</span>
					<div className="flex min-w-0 flex-col gap-1">
						{/* Fusion's reason for the tier, when it sends one: a score of 80+ can still read
						    Warning, because a Critical check holds it there. */}
						{health.reason ? (
							<HelpTooltip lines={[health.reason]}>{statusPill}</HelpTooltip>
						) : (
							statusPill
						)}
						<span className="flex items-center gap-1 text-xs leading-5 text-olake-text-tertiary">
							<HelpTooltip lines={HEALTH_SCORE_HELP}>
								<span
									tabIndex={0}
									role="img"
									aria-label="How the health score is worked out"
									className={clsx(
										"flex shrink-0 cursor-help text-olake-text-tertiary",
										HELP_TRIGGER_FOCUS_CLASS,
									)}
								>
									<InfoIcon size={14} />
								</span>
							</HelpTooltip>
							<span>
								{stillChecking ? (
									"Still checking, this table is large"
								) : isChecked && health.checkedAt ? (
									<>
										Health score out of 100 · checked{" "}
										<RelativeTime timestamp={health.checkedAt} />
									</>
								) : (
									"This table has not been checked yet"
								)}
							</span>
						</span>
					</div>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					{/* The run that fixes the check adding the most query time. */}
					{suggestedRun && (
						<Button
							type="primary"
							size="small"
							onClick={() =>
								onConfigure(suggestedRun.section, suggestedRun.schedule)
							}
						>
							{suggestedRun.label}
						</Button>
					)}
					<Tooltip title="Check health now">
						<Button
							type="text"
							aria-label="Refresh health score"
							loading={isRefreshing}
							icon={<ArrowClockwiseIcon size={16} />}
							onClick={onRefresh}
						/>
					</Tooltip>
				</div>
			</div>

			{health.checks.map(row => (
				<CheckRow
					key={row.key}
					row={row}
				/>
			))}
			{health.checks.length === 0 && !stillChecking && (
				<p className="border-t border-olake-border-secondary px-5 py-6 text-sm leading-[22px] text-olake-text-secondary">
					No health checks yet. Refresh to check this table now.
				</p>
			)}
		</div>
	)
}

export default HealthScoreCard
