package handlers

import (
	"github.com/gin-gonic/gin"

	"github.com/datazip-inc/olake-ui/server/internal/utils"
)

func (h *Handler) GetOptimizationStatus(c *gin.Context) {
	utils.SuccessResponse(c, "optimization status retrieved successfully", map[string]interface{}{
		"enabled": h.appSvc.Optimization() != nil,
	})
}

func (h *Handler) GetIngestionStatus(c *gin.Context) {
	utils.SuccessResponse(c, "ingestion status retrieved successfully", map[string]interface{}{
		"enabled": h.IngestionEnabled(),
	})
}

// IngestionEnabled reports whether the ingestion module (sources, destinations, jobs) is on.
func (h *Handler) IngestionEnabled() bool {
	return h.appSvc.IngestionEnabled()
}
