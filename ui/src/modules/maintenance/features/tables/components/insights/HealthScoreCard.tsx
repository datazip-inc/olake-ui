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
	HEALTH_CHECK_STATUS,
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import { formatAddedLatency } from "@/modules/maintenance/common/utils"

import { CHECK_STATUS_TEXT_CLASS, HEALTH_SCORE_HELP } from "../../constants"
import type {
	HealthCheckRow,
	MaintenanceTabKey,
	TableHealth,
} from "../../types"

type Props = {
	health: TableHealth
	isRefreshing: boolean
	// Fusion is still checking a large table; the health shown is the previous one.
	stillChecking: boolean
	onRefresh: () => void
	// Opens the half of the Configuration tab that fixes a check.
	onConfigure: (section: MaintenanceTabKey) => void
}

const STATUS_PILL_CLASS = {
	[HEALTH_STATUS.HEALTHY]: "bg-olake-success-bg",
	[HEALTH_STATUS.WARNING]: "bg-olake-warning-bg",
	[HEALTH_STATUS.CRITICAL]: "bg-olake-error-bg",
	[HEALTH_STATUS.NOT_DETERMINED]: "bg-olake-surface-muted",
}

// Lines of a tooltip that explains a number, one paragraph each.
const HelpTooltip: React.FC<{ lines: string[]; children: React.ReactNode }> = ({
	lines,
	children,
}) => (
	<Tooltip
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

const CheckRow: React.FC<{
	row: HealthCheckRow
	onConfigure: (section: MaintenanceTabKey) => void
}> = ({ row, onConfigure }) => {
	const isOk = row.status === HEALTH_CHECK_STATUS.OK
	const Icon = isOk ? CheckCircleIcon : WarningIcon
	const statusClass = CHECK_STATUS_TEXT_CLASS[row.status]

	return (
		<div className="flex items-start justify-between gap-6 border-t border-olake-border-secondary px-5 py-4">
			<div className="flex min-w-0 flex-col gap-2">
				<div className="flex items-center gap-2">
					<Icon
						size={18}
						className={clsx("shrink-0", statusClass)}
					/>
					<span className="text-sm leading-[22px] text-olake-text">
						{row.title}
					</span>
				</div>
				{row.reasons.map(reason => (
					<p
						key={reason}
						className="text-xs leading-5 text-olake-text-secondary"
					>
						{reason}
					</p>
				))}
				{!isOk && (
					<Button
						size="small"
						className="w-fit"
						onClick={() => onConfigure(row.configSection)}
					>
						Configure
					</Button>
				)}
			</div>
			<div className="flex shrink-0 flex-col items-end">
				<span className={clsx("text-[32px] leading-10", statusClass)}>
					{formatAddedLatency(row.addedLatency)}
				</span>
				<HelpTooltip lines={[row.latencyHelp]}>
					<span className="flex cursor-help items-center gap-1 text-xs leading-5 text-olake-text-tertiary">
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

	return (
		<div className="flex flex-col rounded-lg border border-olake-border bg-white">
			<div className="flex items-center justify-between gap-4 px-5 py-4">
				<div className="flex min-w-0 items-center gap-5">
					<span className="flex items-baseline gap-1.5 whitespace-nowrap">
						<span className="text-[40px] font-medium leading-[44px] text-olake-text">
							{isChecked ? health.score : "—"}
						</span>
						<span className="text-xl leading-[44px] text-olake-text-tertiary">
							/100
						</span>
					</span>
					<div className="flex min-w-0 flex-col gap-1">
						<span
							className={clsx(
								"inline-flex h-[22px] w-fit items-center gap-1.5 rounded-full px-2 text-xs leading-5",
								STATUS_PILL_CLASS[health.status],
								config.textClass,
							)}
						>
							<span className={clsx("size-2 rounded-full", config.dotClass)} />
							{config.label}
						</span>
						<span className="flex items-center gap-1 text-xs leading-5 text-olake-text-tertiary">
							<HelpTooltip lines={HEALTH_SCORE_HELP}>
								<InfoIcon
									size={14}
									aria-label="How the health score is worked out"
									className="shrink-0 cursor-help text-olake-text-tertiary"
								/>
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

			{health.checks.map(row => (
				<CheckRow
					key={row.key}
					row={row}
					onConfigure={onConfigure}
				/>
			))}
			{health.checks.length === 0 && (
				<p className="border-t border-olake-border-secondary px-5 py-6 text-sm leading-[22px] text-olake-text-secondary">
					No health checks yet. Refresh to check this table now.
				</p>
			)}
		</div>
	)
}

export default HealthScoreCard
