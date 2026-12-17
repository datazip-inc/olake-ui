package telemetry

import (
	"context"
	"strings"
	"testing"
)

func TestWithAIAgent(t *testing.T) {
	for agentName, want := range map[string]bool{
		"":            false,
		"   ":         false,
		"ai-skills":   true,
		"claude-code": true,
		"cursor":      true,
	} {
		if got := IsAIAgent(WithAIAgent(context.Background(), agentName)); got != want {
			t.Errorf("agent name %q: IsAIAgent = %v, want %v", agentName, got, want)
		}
	}
	//nolint:staticcheck // a nil ctx must not panic
	if IsAIAgent(nil) || AIAgentName(nil) != "" {
		t.Error("nil ctx: want no agent")
	}
}

func TestAIAgentName(t *testing.T) {
	for agentName, want := range map[string]string{
		"":                      "",
		"claude-code":           "claude-code",
		" Codex ":               "codex",
		"cursor_1.2":            "cursor_1.2",
		"unknown":               otherAIAgentName,
		"/home/agent":           otherAIAgentName,
		strings.Repeat("a", 33): otherAIAgentName,
		strings.Repeat("a", 32): strings.Repeat("a", 32),
	} {
		if got := AIAgentName(WithAIAgent(context.Background(), agentName)); got != want {
			t.Errorf("agent name %q: AIAgentName = %q, want %q", agentName, got, want)
		}
	}
}
