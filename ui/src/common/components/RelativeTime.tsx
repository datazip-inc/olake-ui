import { useNow } from "@/common/hooks"
import { getRelativeTimeString } from "@/common/utils"

interface RelativeTimeProps {
	timestamp: number
}

// "just now", "5m ago": counts up on its own while the page stays open, without a refetch.
const RelativeTime: React.FC<RelativeTimeProps> = ({ timestamp }) => {
	useNow()
	return <>{getRelativeTimeString(timestamp)}</>
}

export default RelativeTime
