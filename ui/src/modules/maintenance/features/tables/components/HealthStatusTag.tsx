import { Tag } from "@/common/components"
import { HEALTH_STATUS_CONFIG } from "@/modules/maintenance/common/constants"
import type { HealthStatus } from "@/modules/maintenance/common/types"

// Pill showing a table's health tier.
const HealthStatusTag: React.FC<{ status: HealthStatus }> = ({ status }) => {
	const config = HEALTH_STATUS_CONFIG[status]
	return (
		<Tag
			color={config.tagColor}
			className="text-xs"
		>
			{config.label}
		</Tag>
	)
}

export default HealthStatusTag
