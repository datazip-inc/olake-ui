package telemetry

import (
	"context"
	"strings"
)

// ClientHeader names the API client. An AI agent sends its name in it (ai-skills, claude-code, cursor).
const ClientHeader = "X-OLake-Client"

type aiAgentCtxKey struct{}

// WithAIAgent marks ctx as a request from an AI agent when the client header has any value.
func WithAIAgent(ctx context.Context, client string) context.Context {
	if strings.TrimSpace(client) == "" {
		return ctx
	}
	return context.WithValue(ctx, aiAgentCtxKey{}, true)
}

// IsAIAgent reports whether ctx carries a request from an AI agent.
func IsAIAgent(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	isAIAgent, _ := ctx.Value(aiAgentCtxKey{}).(bool)
	return isAIAgent
}
