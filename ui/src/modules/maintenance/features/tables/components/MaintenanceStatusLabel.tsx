import { Tooltip } from "antd"
import clsx from "clsx"

type Props = {
	// Compaction or cleanup is on.
	active: boolean
	// Size and spacing, set by where the label sits.
	className?: string
}

// Read-only label of a table's maintenance: Active when compaction or cleanup is on. Both are
// changed on the table's Configuration tab.
const MaintenanceStatusLabel: React.FC<Props> = ({ active, className }) => (
	<Tooltip
		title={
			active
				? "Compaction or cleanup is on for this table"
				: "Compaction and cleanup are off. Turn them on in the Configuration tab."
		}
	>
		<span
			className={clsx(
				"inline-flex cursor-default items-center",
				active
					? "bg-olake-success-bg text-olake-success-text"
					: "bg-olake-surface-muted text-olake-text-secondary",
				className,
			)}
		>
			<span
				className={clsx(
					"size-2 shrink-0 rounded-full",
					active ? "bg-olake-success" : "bg-olake-text-disabled",
				)}
			/>
			{active ? "Active" : "Disabled"}
		</span>
	</Tooltip>
)

export default MaintenanceStatusLabel
