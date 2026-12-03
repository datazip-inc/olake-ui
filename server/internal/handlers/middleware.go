package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/datazip-inc/olake-ui/server/internal/constants"
	"github.com/datazip-inc/olake-ui/server/internal/utils"
	"github.com/datazip-inc/olake-ui/server/internal/utils/telemetry"
)

// AIAgentMiddleware marks the request context when an AI agent made the call,
// so telemetry can count agent-driven work.
func AIAgentMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if agentName := c.GetHeader(telemetry.AIAgentNameHeader); agentName != "" {
			c.Request = c.Request.WithContext(telemetry.WithAIAgent(c.Request.Context(), agentName))
		}
		c.Next()
	}
}

func (h *Handler) AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !h.sessions.enabled {
			c.Next()
			return
		}

		userID, ok := h.sessions.GetUserID(c)
		if !ok {
			utils.ErrorResponse(c, http.StatusUnauthorized, "Unauthorized, try login again", nil)
			c.Abort()
			return
		}
		c.Set(constants.ContextUserIDKey, userID)
		c.Next()
	}
}
