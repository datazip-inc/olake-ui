import {
	ArrowClockwiseIcon,
	CheckCircleIcon,
	WarningIcon,
} from "@phosphor-icons/react"
import { Button, Tooltip } from "antd"
import clsx from "clsx"

import { getRelativeTimeString } from "@/common/utils"
import {
	HEALTH_CHECK_STATUS,
	HEALTH_STATUS,
	HEALTH_STATUS_CONFIG,
} from "@/modules/maintenance/common/constants"
import type { HealthCheckStatus } from "@/modules/maintenance/common/types"
import { formatAddedLatency } from "@/modules/maintenance/common/utils"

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

const CHECK_STATUS_TEXT_CLASS: Record<HealthCheckStatus, string> = {
	[HEALTH_CHECK_STATUS.OK]: "text-olake-success",
	[HEALTH_CHECK_STATUS.WARNING]: "text-olake-warning",
	[HEALTH_CHECK_STATUS.CRITICAL]: "text-olake-error",
}

const STATUS_PILL_CLASS = {
	[HEALTH_STATUS.HEALTHY]: "bg-olake-success-bg",
	[HEALTH_STATUS.WARNING]: "bg-olake-warning-bg",
	[HEALTH_STATUS.CRITICAL]: "bg-olake-error-bg",
	[HEALTH_STATUS.NOT_DETERMINED]: "bg-olake-surface-muted",
}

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
			<Tooltip title="How much longer queries take because of this check, as a multiple of a clean table's time">
				<div className="flex shrink-0 flex-col items-end">
					<span className={clsx("text-[32px] leading-10", statusClass)}>
						{formatAddedLatency(row.addedLatency)}
					</span>
					<span className="text-xs leading-5 text-olake-text-tertiary">
						latency
					</span>
				</div>
			</Tooltip>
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
					<span className="text-[40px] font-medium leading-[44px] text-olake-text">
						{isChecked ? `${health.score}%` : "—"}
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
						<span className="text-xs leading-5 text-olake-text-tertiary">
							{stillChecking
								? "Still checking, this table is large"
								: isChecked && health.checkedAt
									? `Health score out of 100 · checked ${getRelativeTimeString(health.checkedAt)}`
									: "This table has not been checked yet"}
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
