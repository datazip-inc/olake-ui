import { FunnelIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"
import { Badge, Button, Input, Popover, Select } from "antd"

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
	isDatabasesPending: boolean
	databases: string[]
	onDatabasesChange: (databases: string[]) => void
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
	isDatabasesPending,
	databases,
	onDatabasesChange,
	statuses,
	onStatusesChange,
	optimization,
	onOptimizationChange,
	source,
	onSourceChange,
}) => {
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
		<div className="flex min-w-0 items-center gap-4">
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
				className="w-48 shrink-0"
			/>

			<Select
				mode="multiple"
				value={databases}
				onChange={onDatabasesChange}
				options={databaseOptions.map(name => ({ label: name, value: name }))}
				loading={isDatabasesPending}
				placeholder="All Databases"
				aria-label="Filter by database"
				maxTagCount="responsive"
				allowClear
				className="w-48 shrink-0"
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
				className="w-44 shrink-0"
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
					color="#193AE6"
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
