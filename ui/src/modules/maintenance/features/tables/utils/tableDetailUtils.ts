import { formatTimestampToUtcDateTime, toSentenceCase } from "@/common/utils"
import { NO_VALUE } from "@/modules/maintenance/common/constants"
import { formatBytes } from "@/modules/maintenance/common/utils"

import {
	DEFAULT_FRAGMENT_RATIO,
	DEFAULT_MIN_TARGET_SIZE_RATIO,
	FILE_CONTENT_LABEL,
	FILE_SIZE_LABEL,
	FRAGMENT_RATIO_PROPERTY_KEY,
	FUSION_DEFAULT_TARGET_SIZE_BYTES,
	MIN_TARGET_SIZE_RATIO_PROPERTY_KEY,
	TARGET_FILE_SIZE_PROPERTY_KEY,
} from "../constants"
import type {
	FileSizeLabel,
	FileSizeLimits,
	GetTableFilesApiResponse,
	GetTableSnapshotsApiResponse,
	TableDetailsApiResponse,
	TableFile,
	TableSnapshot,
	TableStructure,
} from "../types"
import { formatCount } from "./formatUtils"
import { getCommittedByLabel } from "./healthHistoryUtils"

// Fusion file types that hold table rows; delete files carry no size label.
const DATA_FILE_TYPES = new Set(["BASE_FILE", "INSERT_FILE"])

// Positive number from a table property, or the fallback when it is absent or not a number.
const parsePositiveNumber = (raw: string | undefined, fallback: number) => {
	const parsed = Number(raw)
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

// The size bands health and optimizing share, from the table's own settings or Fusion's defaults.
const getFileSizeLimits = (
	properties: Record<string, string>,
): FileSizeLimits => {
	const targetSize = parsePositiveNumber(
		properties[TARGET_FILE_SIZE_PROPERTY_KEY],
		FUSION_DEFAULT_TARGET_SIZE_BYTES,
	)
	return {
		targetSize,
		smallFileSize:
			targetSize /
			parsePositiveNumber(
				properties[FRAGMENT_RATIO_PROPERTY_KEY],
				DEFAULT_FRAGMENT_RATIO,
			),
		minTargetSize:
			targetSize *
			parsePositiveNumber(
				properties[MIN_TARGET_SIZE_RATIO_PROPERTY_KEY],
				DEFAULT_MIN_TARGET_SIZE_RATIO,
			),
	}
}

const getFileSizeLabel = (
	fileSize: number,
	limits: FileSizeLimits,
): FileSizeLabel => {
	if (fileSize <= limits.smallFileSize) return FILE_SIZE_LABEL.SMALL
	if (fileSize <= limits.minTargetSize) return FILE_SIZE_LABEL.MEDIUM
	if (fileSize <= limits.targetSize) return FILE_SIZE_LABEL.TARGET
	return FILE_SIZE_LABEL.LARGE
}

// Schema, properties and size limits of a table, all from the one /details call.
export const mapTableDetailsResponseToTableStructure = (
	data: TableDetailsApiResponse,
): TableStructure => {
	const properties = data.result?.properties ?? {}
	return {
		schema: (data.result?.schema ?? []).map((field, index) => ({
			id: `${field.fieldId ?? index}-${field.field}`,
			fieldId: field.fieldId === undefined ? NO_VALUE : String(field.fieldId),
			name: field.field,
			type: field.type,
			nullability: field.required ? "required" : "optional",
		})),
		properties: Object.entries(properties)
			.map(([key, value]) => ({ key, value }))
			.sort((a, b) => a.key.localeCompare(b.key)),
		sizeLimits: getFileSizeLimits(properties),
	}
}

// Files are listed from the table's data/ or metadata/ folder down; the warehouse prefix is noise.
// The last such folder counts: a table or a warehouse folder can be named "data" too.
const shortenFilePath = (path: string): string => {
	const match = path.match(/^.*\/((?:data|metadata)\/.*)$/)
	return match ? match[1] : path
}

export const mapGetTableFilesResponseToTableFiles = (
	response: GetTableFilesApiResponse,
	sizeLimits: FileSizeLimits,
): { files: TableFile[]; total: number } => ({
	files: (response.result?.list ?? []).map((file, index) => {
		const content =
			FILE_CONTENT_LABEL[file.fileType] ??
			toSentenceCase(file.fileType.replace(/_/g, " "))
		return {
			id: `${file.path}-${index}`,
			path: shortenFilePath(file.path),
			content,
			sizeLabel: DATA_FILE_TYPES.has(file.fileType)
				? getFileSizeLabel(file.fileSize, sizeLimits)
				: undefined,
			size: formatBytes(file.fileSize),
			records:
				file.records === undefined ? NO_VALUE : formatCount(file.records),
		}
	}),
	total: response.result?.total ?? 0,
})

// Sum of counts from a snapshot summary, where every value is a string and absent means zero.
const formatSnapshotSummaryCount = (
	...values: Array<string | undefined>
): string => {
	const total = values.reduce((sum, value) => sum + Number(value ?? 0), 0)
	return Number.isFinite(total) ? formatCount(total) : NO_VALUE
}

export const mapGetTableSnapshotsResponseToTableSnapshots = (
	response: GetTableSnapshotsApiResponse,
): { snapshots: TableSnapshot[]; total: number } => ({
	snapshots: (response.result?.list ?? []).map(snapshot => ({
		id: snapshot.snapshotId,
		// Snapshots are kept for a long time, so the date carries its year.
		committedAt: formatTimestampToUtcDateTime(snapshot.commitTime),
		snapshotId: snapshot.snapshotId,
		operation: snapshot.operation,
		committedBy: getCommittedByLabel(snapshot.producer),
		// Data and delete files together, as Fusion counts them for a health history point.
		addedFiles: formatSnapshotSummaryCount(
			snapshot.summary?.["added-data-files"],
			snapshot.summary?.["added-delete-files"],
		),
		deletedFiles: formatSnapshotSummaryCount(
			snapshot.summary?.["deleted-data-files"],
			snapshot.summary?.["removed-delete-files"],
		),
		// A snapshot without a recorded total has an unknown row count, not zero rows.
		records:
			snapshot.summary?.["total-records"] === undefined
				? NO_VALUE
				: formatSnapshotSummaryCount(snapshot.summary["total-records"]),
	})),
	total: response.result?.total ?? 0,
})
