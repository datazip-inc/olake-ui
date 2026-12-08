import { useNow } from "@/common/hooks"
import {
	formatTimeUntil,
	formatUtcDayTime,
} from "@/modules/maintenance/common/utils"

import { UPCOMING_RUN_SCHEDULES } from "../../constants"
import type { OptimizeConfigFormModel } from "../../types"
import { getCronConfigLabel, getNextRunTime } from "../../utils"

type Props = {
	config: OptimizeConfigFormModel
}

// Next run of each compaction level, worked out in the browser from the table's crons.
const UpcomingRunsCard: React.FC<Props> = ({ config }) => {
	// Re-renders while the tab stays open, so a run that has started moves on to the next one
	// (getNextRunTime reads the current time) and "in N min" counts down.
	const now = useNow()

	return (
		<div className="flex flex-col rounded-lg border border-olake-border bg-white">
			<div className="flex flex-col gap-0.5 px-5 py-4">
				<span className="text-[15px] font-medium leading-[22px] text-olake-text">
					Upcoming runs
				</span>
				<span className="text-[13px] leading-5 text-olake-text-tertiary">
					{config.optimizationEnabled
						? "From this table's schedules, in UTC"
						: "Compaction is off, so no runs will start"}
				</span>
			</div>

			{UPCOMING_RUN_SCHEDULES.map(schedule => {
				const cron = config[schedule.key]
				const nextRun = config.optimizationEnabled ? getNextRunTime(cron) : null
				return (
					<div
						key={schedule.key}
						className="flex items-center justify-between gap-4 border-t border-olake-border-secondary px-5 py-3.5"
					>
						<div className="flex min-w-0 flex-col">
							<span className="text-sm leading-[22px] text-olake-text">
								{schedule.label}
							</span>
							<span className="truncate text-xs leading-5 text-olake-text-tertiary">
								{getCronConfigLabel(cron)}
							</span>
						</div>
						{nextRun === null ? (
							<span className="shrink-0 text-xs leading-5 text-olake-text-tertiary">
								Not scheduled
							</span>
						) : (
							<div className="flex shrink-0 flex-col items-end">
								<span className="text-sm leading-[22px] text-olake-text">
									{formatUtcDayTime(nextRun)}
								</span>
								<span className="text-xs leading-5 text-olake-text-tertiary">
									{formatTimeUntil(nextRun, now)}
								</span>
							</div>
						)}
					</div>
				)
			})}
		</div>
	)
}

export default UpcomingRunsCard
