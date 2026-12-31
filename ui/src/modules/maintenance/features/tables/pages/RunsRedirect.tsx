import { Navigate, useParams, useSearchParams } from "react-router"

import { getTableDetailPath } from "@/modules/maintenance/common/utils"

import { TABLE_DETAIL_QUERY_PARAM, TABLE_DETAIL_TAB } from "../constants"

// The run history page became the Runs tab of the table; old links keep working.
const RunsRedirect: React.FC = () => {
	const { catalog = "", database = "", tableName = "" } = useParams()
	const [searchParams] = useSearchParams()
	return (
		<Navigate
			to={getTableDetailPath(
				{ catalog, database, name: tableName },
				{
					...Object.fromEntries(searchParams),
					[TABLE_DETAIL_QUERY_PARAM.TAB]: TABLE_DETAIL_TAB.RUNS,
				},
			)}
			replace
		/>
	)
}

export default RunsRedirect
