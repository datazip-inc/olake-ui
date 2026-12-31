import type { FilterConfigCondition } from "@/modules/ingestion/common/types"

// Cast a filter value to the column's native type before saving the catalog.
export const castFilterConditionValue = (
	cond: FilterConfigCondition,
	columnSchema?: { type: string[] },
): FilterConfigCondition => {
	if (cond.value === null || cond.value === "<null>") {
		return { ...cond, value: null }
	}

	if (!columnSchema) return cond

	const nonNullTypes = columnSchema.type.filter(t => t !== "null")
	if (nonNullTypes.length === 0) return cond

	const type = nonNullTypes[0]
	let castValue: any = String(cond.value).trim()

	switch (type) {
		case "string":
			// Whitespace is part of the value the destination compares against.
			castValue = String(cond.value)
			break
		case "integer_small":
		case "integer":
			castValue = castValue === "" ? null : parseInt(castValue, 10)
			break
		case "number_small":
		case "number":
			castValue = castValue === "" ? null : parseFloat(castValue)
			break
		case "boolean":
			castValue = castValue.toLowerCase() === "true"
			break
		// arrays and objects are sent as string
	}

	return { ...cond, value: castValue }
}
