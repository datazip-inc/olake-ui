import { CaretUpIcon } from "@phosphor-icons/react"
import clsx from "clsx"
import { useState } from "react"

import { CONFIG_FORM_WIDTH_CLASS } from "../constants"

type AdvancedConfigSectionProps = {
	children: React.ReactNode
	className?: string
}

// Collapsible "Advanced Config" block used by both configure tabs; open by default.
const AdvancedConfigSection: React.FC<AdvancedConfigSectionProps> = ({
	children,
	className,
}) => {
	const [open, setOpen] = useState(true)

	return (
		<div className={className}>
			<button
				type="button"
				aria-expanded={open}
				className={clsx(
					"flex w-full items-center justify-between py-2",
					CONFIG_FORM_WIDTH_CLASS,
				)}
				onClick={() => setOpen(prev => !prev)}
			>
				<span className="text-base font-medium leading-6 text-olake-text">
					Advanced Config
				</span>
				<CaretUpIcon
					size={16}
					className={clsx(
						"text-olake-text-tertiary transition-transform",
						!open && "rotate-180",
					)}
				/>
			</button>
			{open && (
				<div
					className={clsx(
						"flex flex-col gap-4 pb-8 pt-2",
						CONFIG_FORM_WIDTH_CLASS,
					)}
				>
					{children}
				</div>
			)}
		</div>
	)
}

export default AdvancedConfigSection
