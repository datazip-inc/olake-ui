import { FunnelIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"
import { Badge, Button, Input, Popover, Select, Spin, theme } from "antd"

import type { HealthStatus } from "@/modules/maintenance/common/types"

import {
	TABLE_OPTIMIZATION_FILTER_OPTIONS,
	TABLE_SOURCE_FILTER_OPTIONS,
	TABLE_STATUS_FILTER_OPTIONS,
} from "../constants"
import type { TableSource } from "../types"
import FilterChips from "./FilterChips"

type Props = {
	search: string
	onSearchChange: (value: string) => void
	catalogOptions: string[]
	isCatalogsPending: boolean
	catalogs: string[]
	onCatalogsChange: (catalogs: string[]) => void
	// Databases of the chosen catalogs, or of every catalog when none is chosen.
	databaseOptions: string[]
	isDatabasesLoading: boolean
	databases: string[]
	onDatabasesChange: (databases: string[]) => void
	// The database dropdown opened: its options are requested only from then on.
	onDatabasesOpen: () => void
	statuses: HealthStatus[]
	onStatusesChange: (statuses: HealthStatus[]) => void
	optimization: boolean | undefined
	onOptimizationChange: (optimization: boolean | undefined) => void
	source: TableSource | undefined
	onSourceChange: (source: TableSource | undefined) => void
}

const ALL = "all"

// Chip values for the two "more filters" groups; "all" clears the filter.
const OPTIMIZATION_CHIPS = [
	{ key: ALL, label: "All" },
	...TABLE_OPTIMIZATION_FILTER_OPTIONS.map(option => ({
		key: String(option.value),
		label: option.label,
	})),
]

const SOURCE_CHIPS = [
	{ key: ALL, label: "All" },
	...TABLE_SOURCE_FILTER_OPTIONS.map(option => ({
		key: option.value as string,
		label: option.label,
	})),
]

const TableListFilterBar: React.FC<Props> = ({
	search,
	onSearchChange,
	catalogOptions,
	isCatalogsPending,
	catalogs,
	onCatalogsChange,
	databaseOptions,
	isDatabasesLoading,
	databases,
	onDatabasesChange,
	onDatabasesOpen,
	statuses,
	onStatusesChange,
	optimization,
	onOptimizationChange,
	source,
	onSourceChange,
}) => {
	const { token } = theme.useToken()
	const activeMoreFilters =
		Number(optimization !== undefined) + Number(source !== undefined)

	const moreFilters = (
		<div className="flex w-[360px] flex-col gap-4 p-1">
			<div className="flex flex-col gap-2">
				<span className="text-sm font-medium leading-[22px] text-olake-text">
					Optimization
				</span>
				<FilterChips
					options={OPTIMIZATION_CHIPS}
					value={optimization === undefined ? ALL : String(optimization)}
					onChange={key =>
						onOptimizationChange(key === ALL ? undefined : key === "true")
					}
				/>
			</div>
			<div className="flex flex-col gap-2">
				<span className="text-sm font-medium leading-[22px] text-olake-text">
					Source
				</span>
				<FilterChips
					options={SOURCE_CHIPS}
					value={source ?? ALL}
					onChange={key =>
						onSourceChange(key === ALL ? undefined : (key as TableSource))
					}
				/>
			</div>
		</div>
	)

	return (
		// Takes the row's free width and never goes under 680px, what its fields need at their
		// smallest (search 200, three dropdowns of 128, the filter button, the gaps): the page's
		// buttons then wrap to the next row instead of being overlapped.
		<div className="flex min-w-[680px] flex-1 items-center gap-4">
			<div className="flex h-8 w-[479px] min-w-[200px] shrink overflow-hidden rounded-md border border-olake-border">
				<Input
					value={search}
					onChange={e => onSearchChange(e.target.value)}
					placeholder="Search Tables, namespace"
					aria-label="Search tables"
					allowClear
					className="h-full border-0"
				/>
				<div className="flex h-full w-8 shrink-0 items-center justify-center border-l border-olake-border">
					<MagnifyingGlassIcon size={16} />
				</div>
			</div>

			{/* The dropdowns give up some width before the row's buttons are pushed out of a narrow window. */}
			<Select
				mode="multiple"
				value={catalogs}
				onChange={onCatalogsChange}
				options={catalogOptions.map(name => ({ label: name, value: name }))}
				loading={isCatalogsPending}
				placeholder="All Catalogs"
				aria-label="Filter by catalog"
				maxTagCount="responsive"
				allowClear
				className="w-48 min-w-32"
			/>

			<Select
				mode="multiple"
				value={databases}
				onChange={onDatabasesChange}
				options={databaseOptions.map(name => ({ label: name, value: name }))}
				loading={isDatabasesLoading}
				onOpenChange={open => {
					if (open) onDatabasesOpen()
				}}
				// The options load once the dropdown opens: no "No data" while they are on the way.
				notFoundContent={isDatabasesLoading ? <Spin size="small" /> : undefined}
				placeholder="All Databases"
				aria-label="Filter by database"
				maxTagCount="responsive"
				allowClear
				className="w-48 min-w-32"
			/>

			<Select
				mode="multiple"
				value={statuses}
				onChange={onStatusesChange}
				options={TABLE_STATUS_FILTER_OPTIONS}
				placeholder="Status"
				aria-label="Filter by health status"
				maxTagCount="responsive"
				allowClear
				className="w-44 min-w-32"
			/>

			<Popover
				content={moreFilters}
				trigger="click"
				placement="bottomLeft"
				arrow={false}
			>
				<Badge
					count={activeMoreFilters}
					size="small"
					color={token.colorPrimary}
				>
					<Button
						aria-label="More filters"
						className="size-8 shrink-0 p-0"
						icon={<FunnelIcon size={16} />}
					/>
				</Badge>
			</Popover>
		</div>
	)
}

export default TableListFilterBar
