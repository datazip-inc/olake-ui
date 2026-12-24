import type { ValueOf } from "@/modules/maintenance/common/types"

import { FILE_SIZE_LABEL, TABLE_DETAILS_VIEW } from "../constants"
import type { SortOrder } from "./tableTypes"

// Backend API Types
export interface FusionSchemaField {
	fieldId?: number
	field: string
	type: string
	required: boolean
	comment?: string | null
}

export interface FusionTableFile {
	path: string
	file?: string
	fileType: string
	fileSize: number
	// Added by the health contract; absent on an older Fusion.
	records?: number
	partition?: string
}

export interface GetTableFilesApiResponse {
	result?: {
		list?: FusionTableFile[]
		total?: number
	}
}

export interface FusionSnapshot {
	snapshotId: string
	commitTime: number
	operation: string
	// Who wrote the snapshot: FUSION, OLAKE_GO or EXTERNAL.
	producer: string
	summary?: Record<string, string>
}

export interface GetTableSnapshotsApiResponse {
	result?: {
		list?: FusionSnapshot[]
		total?: number
	}
}

// Frontend Domain Types
export type TableDetailsView = ValueOf<typeof TABLE_DETAILS_VIEW>

export type FileSizeLabel = ValueOf<typeof FILE_SIZE_LABEL>

export interface SchemaField {
	id: string
	fieldId: string
	name: string
	type: string
	nullability: "required" | "optional"
}

export interface TableProperty {
	key: string
	value: string
}

// Size bands every "small file" decision uses, from the table's optimizing settings.
export interface FileSizeLimits {
	targetSize: number
	// At or under this a data file is a small file.
	smallFileSize: number
	// Up to this a data file is a medium file.
	minTargetSize: number
}

export interface TableStructure {
	schema: SchemaField[]
	properties: TableProperty[]
	sizeLimits: FileSizeLimits
}

export interface TableFile {
	id: string
	path: string
	content: string
	// Size band of a data file; delete files have none.
	sizeLabel?: FileSizeLabel
	size: string
	records: string
}

export interface TableSnapshot {
	id: string
	committedAt: string
	snapshotId: string
	operation: string
	committedBy: string
	addedFiles: string
	deletedFiles: string
	records: string
}

export interface TablePageQuery {
	catalog: string
	database: string
	tableName: string
	page: number
	pageSize: number
}

export interface TableFilesQuery extends TablePageQuery {
	// Sorts the whole list by file size; undefined keeps Fusion's own order.
	order?: SortOrder
}
