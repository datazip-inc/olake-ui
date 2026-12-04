import { API_CONFIG } from "@/config/apiConfig"

export const overviewKeys = {
	all: () => ["projects", API_CONFIG.PROJECT_ID, "overview"] as const,

	summary: (catalogs: string[]) =>
		[...overviewKeys.all(), "summary", catalogs] as const,
}
