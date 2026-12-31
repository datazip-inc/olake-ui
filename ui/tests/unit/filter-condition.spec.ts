import { expect, test } from "@playwright/test"

import { castFilterConditionValue } from "../../src/modules/ingestion/features/jobs/utils/filterCondition"

for (const value of [
	" paid ",
	" leading",
	"trailing ",
	"\tpaid\n",
	"   ",
	"",
]) {
	test(`preserves string filter ${JSON.stringify(value)}`, () => {
		const condition = { column: "status", operator: "=" as const, value }
		const result = castFilterConditionValue(condition, {
			type: ["null", "string"],
		})

		expect(result).toEqual(condition)
		expect(condition.value).toBe(value)
	})
}

for (const [type, value, expected] of [
	["integer", " 42 ", 42],
	["integer_small", " -7 ", -7],
	["number", " 3.5 ", 3.5],
	["number_small", " 2.5 ", 2.5],
	["boolean", " TRUE ", true],
	["boolean", " false ", false],
	["integer", "   ", null],
	["number", "   ", null],
] as const) {
	test(`converts ${type} filter ${JSON.stringify(value)}`, () => {
		expect(
			castFilterConditionValue(
				{ column: "value", operator: "=", value },
				{ type: [type] },
			).value,
		).toBe(expected)
	})
}

for (const value of [null, "<null>"]) {
	test(`preserves the null filter ${JSON.stringify(value)}`, () => {
		expect(
			castFilterConditionValue(
				{ column: "status", operator: "=", value },
				{ type: ["null", "string"] },
			).value,
		).toBeNull()
	})
}
