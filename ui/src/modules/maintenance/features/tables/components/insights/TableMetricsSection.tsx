import { ArrowClockwiseIcon } from "@phosphor-icons/react"
import { Button } from "antd"
import clsx from "clsx"

import { HEALTH_CHECK_STATUS } from "@/modules/maintenance/common/constants"

import type { TableHealth } from "../../types"
import { shortenSnapshotId } from "../../utils"

type Props = {
	health: TableHealth
	isRefreshing: boolean
	onRefresh: () => void
}

// Totals of the table at the snapshot its health was checked on.
const TableMetricsSection: React.FC<Props> = ({
	health,
	isRefreshing,
	onRefresh,
}) => {
	if (health.metrics.length === 0) return null

	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center justify-between">
				<span className="text-xs leading-5 text-olake-text-tertiary">
					Table metrics
					{health.snapshotId &&
						` at snapshot ${shortenSnapshotId(health.snapshotId)}`}
				</span>
				<Button
					type="text"
					size="small"
					loading={isRefreshing}
					icon={<ArrowClockwiseIcon size={14} />}
					onClick={onRefresh}
					className="text-[13px] text-olake-text-tertiary"
				>
					Refresh metrics
				</Button>
			</div>
			<div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
				{health.metrics.map(metric => (
					<div
						key={metric.key}
						className="flex min-h-[120px] flex-col rounded-lg border border-olake-border px-[18px] py-4"
					>
						<span className="text-[21px] leading-[30px] text-olake-text">
							{metric.value}
						</span>
						<span className="mt-auto text-[13px] leading-5 text-olake-text-secondary">
							{metric.label}
						</span>
						{metric.note && (
							<span
								className={clsx(
									"text-xs leading-[18px]",
									metric.noteStatus === undefined
										? "text-olake-text-tertiary"
										: metric.noteStatus === HEALTH_CHECK_STATUS.OK
											? "text-olake-success"
											: metric.noteStatus === HEALTH_CHECK_STATUS.WARNING
												? "text-olake-warning"
												: "text-olake-error",
								)}
							>
								{metric.note}
							</span>
						)}
					</div>
				))}
			</div>
		</div>
	)
}

export default TableMetricsSection
