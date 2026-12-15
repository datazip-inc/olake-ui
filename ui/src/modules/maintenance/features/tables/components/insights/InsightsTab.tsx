import { Spin } from "antd"

import HealthHistoryCard from "./HealthHistoryCard"
import HealthScoreCard from "./HealthScoreCard"
import TableMetricsSection from "./TableMetricsSection"
import UpcomingRunsCard from "./UpcomingRunsCard"
import { useTableDetails, useTableHealthRefresh } from "../../hooks"
import type { MaintenanceTabKey, TableConfigField, TableRef } from "../../types"

type Props = {
	table: TableRef
	onConfigure: (section: MaintenanceTabKey, schedule: TableConfigField) => void
	onOpenRun: (processId: string) => void
	onViewRuns: () => void
}

// Insights tab: current health, upcoming runs, table metrics and the health history.
const InsightsTab: React.FC<Props> = ({
	table,
	onConfigure,
	onOpenRun,
	onViewRuns,
}) => {
	const { catalog, database, name } = table
	// Both refresh buttons run the same check: the score and the metrics come from it.
	const { health, isPending, isRefreshing, stillChecking, refresh } =
		useTableHealthRefresh(catalog, database, name)
	const { data: details } = useTableDetails(catalog, database, name)

	// A /details that failed with nothing to show never gets here: the page shows its own error
	// state for the same query. The health and the details come from that one call, so they
	// arrive together.
	if (isPending || !health || !details) {
		return (
			<div className="flex h-56 items-center justify-center">
				<Spin size="large" />
			</div>
		)
	}

	return (
		<div className="flex flex-col gap-6">
			<div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<HealthScoreCard
					health={health}
					isRefreshing={isRefreshing}
					stillChecking={stillChecking}
					onRefresh={refresh}
					onConfigure={onConfigure}
				/>
				<UpcomingRunsCard config={details.optimize} />
			</div>

			<TableMetricsSection
				health={health}
				isRefreshing={isRefreshing}
				onRefresh={refresh}
			/>

			<HealthHistoryCard
				catalog={catalog}
				database={database}
				tableName={name}
				onOpenRun={onOpenRun}
				onViewRuns={onViewRuns}
			/>
		</div>
	)
}

export default InsightsTab
