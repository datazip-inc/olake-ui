import { Tooltip } from "antd"

import type { RunImpactItem } from "../../types"

// What one run did, shown under its row: table totals before and after a compaction,
// or the counts of a cleanup.
const RunImpactPanel: React.FC<{ items: RunImpactItem[] }> = ({ items }) => (
	<div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
		{items.map(item => (
			<div
				key={item.label}
				className="flex flex-col gap-0.5 rounded-md border border-olake-border-secondary bg-white px-3 py-2.5"
			>
				<span className="text-xs leading-[18px] text-olake-text-tertiary">
					{item.label}
				</span>
				<Tooltip
					title={
						item.before !== undefined
							? `${item.before} → ${item.after}`
							: item.after
					}
				>
					<span className="flex min-w-0 gap-1 text-sm leading-5 text-olake-text">
						{item.before !== undefined && (
							<>
								<span className="min-w-0 truncate">{item.before}</span>
								<span className="shrink-0">→</span>
							</>
						)}
						<span className="min-w-0 truncate font-medium">{item.after}</span>
					</span>
				</Tooltip>
			</div>
		))}
	</div>
)

export default RunImpactPanel
