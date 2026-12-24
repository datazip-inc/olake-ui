import RunImpactPanel from "./RunImpactPanel"
import type { TableRun } from "../../types"

const HEADING_CLASS = "text-xs font-medium leading-5 text-olake-text-tertiary"

// Under a successful run's row: the table before and after it, and what the run itself read,
// wrote and reported.
const RunExpandedRow: React.FC<{ run: TableRun }> = ({ run }) => {
	// "No details" only reads right when the row would otherwise be empty.
	const showDetails = run.details.length > 0 || run.impact.length === 0

	return (
		<div className="flex flex-col gap-4">
			{run.impact.length > 0 && (
				<section className="flex flex-col gap-2">
					<h4 className={HEADING_CLASS}>Impact</h4>
					<RunImpactPanel items={run.impact} />
				</section>
			)}
			{showDetails && (
				<section className="flex flex-col gap-2">
					<h4 className={HEADING_CLASS}>Run details</h4>
					{run.details.length > 0 ? (
						<dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-2 xl:grid-cols-3">
							{run.details.map(item => (
								<div
									key={item.label}
									className="flex items-baseline justify-between gap-3 border-b border-olake-border-secondary pb-1.5 text-sm leading-5"
								>
									<dt className="text-olake-text-tertiary">{item.label}</dt>
									<dd className="text-right text-olake-text">
										{item.before !== undefined && <>{item.before} → </>}
										<span className="font-medium">{item.after}</span>
									</dd>
								</div>
							))}
						</dl>
					) : (
						<p className="text-sm leading-5 text-olake-text-tertiary">
							No details recorded for this run.
						</p>
					)}
				</section>
			)}
		</div>
	)
}

export default RunExpandedRow
