import clsx from "clsx"

import StatusSwitch from "./StatusSwitch"

type FeatureToggleRowProps = {
	label: string
	checked: boolean
	onChange: (checked: boolean) => void
	// The switch is waiting on a save of its own.
	loading?: boolean
}

// "Feature on/off" bar, tinted green while the feature is on. In a config form it is saved
// together with the rest of the form.
const FeatureToggleRow: React.FC<FeatureToggleRowProps> = ({
	label,
	checked,
	onChange,
	loading,
}) => (
	<div
		className={clsx(
			"flex h-11 items-center justify-between rounded-lg px-4 transition-colors",
			checked ? "bg-olake-success-bg" : "bg-olake-surface-muted",
		)}
	>
		<span
			className={clsx(
				"text-base leading-6",
				checked ? "text-success" : "text-olake-text-secondary",
			)}
		>
			{label}
		</span>
		<StatusSwitch
			checked={checked}
			onChange={onChange}
			loading={loading}
			aria-label={label}
		/>
	</div>
)

export default FeatureToggleRow
