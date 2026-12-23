import { SortAscendingIcon, SortDescendingIcon } from "@phosphor-icons/react"
import clsx from "clsx"

import { SORT_ORDER } from "../constants"
import type { SortOrder } from "../types"

// Column header that sorts the list; the icon shows the direction when this column is the active sort.
const SortableHeader: React.FC<{
	label: string
	active: boolean
	order: SortOrder
	onClick: () => void
}> = ({ label, active, order, onClick }) => {
	// Phosphor names these the other way round: SortAscendingIcon draws the down arrow.
	const Icon =
		active && order === SORT_ORDER.DESC ? SortAscendingIcon : SortDescendingIcon
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={`Sort by ${label}`}
			className="inline-flex items-center gap-1.5"
		>
			<span>{label}</span>
			<Icon
				size={14}
				className={clsx(
					active ? "text-olake-primary" : "text-olake-text-tertiary",
				)}
			/>
		</button>
	)
}

export default SortableHeader
