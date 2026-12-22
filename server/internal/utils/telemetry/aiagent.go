package telemetry

import (
	"context"
	"regexp"
	"strings"
)

// AIAgentNameHeader carries the name of the AI agent making the call (claude-code, codex, cursor);
// its presence marks the call as agent-driven, and its value is sent as ai_agent_name.
const AIAgentNameHeader = "X-OLAKE-AI-AGENT-NAME"

const (
	// maxAIAgentNameLen bounds the name; a longer or odd value is sent as otherAIAgentName.
	maxAIAgentNameLen = 32
	otherAIAgentName  = "other"
)

// aiAgentNameRe is what a name may hold, so free text (a user name, a path) never reaches the events.
var aiAgentNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*$`)

type aiAgentCtxKey struct{}

// WithAIAgent marks ctx as a request from an AI agent when the agent name header has any value,
// and keeps the name, cleaned by NormalizeAIAgentName.
func WithAIAgent(ctx context.Context, agentName string) context.Context {
	if strings.TrimSpace(agentName) == "" {
		return ctx
	}
	return context.WithValue(ctx, aiAgentCtxKey{}, NormalizeAIAgentName(agentName))
}

// IsAIAgent reports whether ctx carries a request from an AI agent.
func IsAIAgent(ctx context.Context) bool {
	return AIAgentName(ctx) != ""
}

// AIAgentName returns the agent that made the request (claude-code, codex), or "" when no agent did.
func AIAgentName(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	name, _ := ctx.Value(aiAgentCtxKey{}).(string)
	return name
}

// NormalizeAIAgentName lower-cases and trims a non-empty name; a name longer than maxAIAgentNameLen or with
// characters other than [a-z0-9._-] gives otherAIAgentName. The olake CLI cleans it the same way.
func NormalizeAIAgentName(name string) string {
	name = strings.ToLower(strings.TrimSpace(name))
	if len(name) > maxAIAgentNameLen || !aiAgentNameRe.MatchString(name) {
		return otherAIAgentName
	}
	return name
}
