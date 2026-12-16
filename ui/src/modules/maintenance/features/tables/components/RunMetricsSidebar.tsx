import { ArrowSquareOutIcon, XIcon } from "@phosphor-icons/react"
import { Button, Drawer, Spin, Tooltip } from "antd"

import type { RunMetricRow } from "../types"

type RunMetricsSidebarProps = {
	open: boolean
	onClose: () => void
	rows: RunMetricRow[]
	loading?: boolean
	runId?: string
}

const RunMetricsSidebar: React.FC<RunMetricsSidebarProps> = ({
	open,
	onClose,
	rows,
	loading = false,
	runId,
}) => {
	return (
		<Drawer
			placement="right"
			open={open}
			onClose={onClose}
			destroyOnHidden
			width={707}
			closeIcon={null}
			styles={{
				body: {
					padding: 0,
					overflowY: "auto",
				},
			}}
		>
			<div className="flex min-h-full flex-col bg-olake-surface">
				<div className="relative px-7 pb-5 pt-10">
					<Button
						type="text"
						icon={<XIcon size={24} />}
						onClick={onClose}
						className="absolute right-4 top-4 text-olake-text-tertiary"
					/>
					<div className="flex items-center gap-x-2 pr-12">
						<h2 className="font-sans text-xl font-medium leading-7 text-olake-text">
							Run Metrics for{" "}
							<span className="text-olake-primary">Run ID {runId ?? "--"}</span>
						</h2>
						<Tooltip title="Learn more">
							<a
								href="https://olake.io/docs/iceberg-maintenance/metrics/#run-metrics"
								className="text-olake-icon-muted"
								target="_blank"
								rel="noopener noreferrer"
								aria-label="Learn more"
							>
								<ArrowSquareOutIcon className="size-5" />
							</a>
						</Tooltip>
					</div>
				</div>

				{loading ? (
					<div className="flex h-40 items-center justify-center">
						<Spin />
					</div>
				) : rows.length === 0 ? (
					<div className="px-7 py-8 font-sans text-sm font-normal leading-5 text-olake-text-tertiary">
						No metrics found.
					</div>
				) : (
					<div className="flex flex-col">
						{rows.map(item => {
							const isLongValue =
								item.label === "Fail Reason" ||
								item.value.includes("\n") ||
								item.value.length > 100

							if (isLongValue) {
								return (
									<div
										key={item.label}
										className="flex flex-col gap-2 border-b border-olake-border px-6 py-4"
									>
										<p className="font-sans text-base font-normal leading-6 text-olake-text">
											{item.label}
										</p>
										<pre className="max-h-80 w-full overflow-auto whitespace-pre-wrap rounded-md border border-olake-border bg-olake-surface-muted p-3 text-left font-mono text-xs font-normal leading-5 text-olake-text [overflow-wrap:anywhere]">
											{item.value}
										</pre>
									</div>
								)
							}

							return (
								<div
									key={item.label}
									className="flex min-h-16 items-center justify-between gap-6 border-b border-olake-border px-6 py-4"
								>
									<p className="shrink-0 whitespace-nowrap font-sans text-base font-normal leading-6 text-olake-text">
										{item.label}
									</p>
									<p className="min-w-0 flex-1 break-words text-right font-sans text-base font-medium leading-6 text-olake-text [overflow-wrap:anywhere]">
										{item.value}
									</p>
								</div>
							)
						})}
					</div>
				)}
			</div>
		</Drawer>
	)
}

export default RunMetricsSidebar
