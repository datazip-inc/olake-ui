import clsx from "clsx"

type SectionBannerProps = {
	children: React.ReactNode
	className?: string
}

// One-line description of a maintenance feature, shown above its settings.
const SectionBanner: React.FC<SectionBannerProps> = ({
	children,
	className,
}) => (
	<div
		className={clsx(
			"bg-olake-surface-muted px-4 py-2 text-sm leading-6 text-olake-text-secondary",
			className,
		)}
	>
		{children}
	</div>
)

export default SectionBanner
