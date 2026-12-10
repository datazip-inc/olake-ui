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
				<span className="truncate text-sm leading-5 text-olake-text">
					{item.before !== undefined && <>{item.before} → </>}
					<span className="font-medium">{item.after}</span>
				</span>
			</div>
		))}
	</div>
)

export default RunImpactPanel
