package telemetry

import (
	"context"
	"strings"
)

// AIAgentNameHeader carries the name of the AI agent making the call (ai-skills, claude-code, cursor);
// its presence marks the call as agent-driven.
const AIAgentNameHeader = "X-OLAKE-AI-AGENT-NAME"

type aiAgentCtxKey struct{}

// WithAIAgent marks ctx as a request from an AI agent when the agent name header has any value.
func WithAIAgent(ctx context.Context, agentName string) context.Context {
	if strings.TrimSpace(agentName) == "" {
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
