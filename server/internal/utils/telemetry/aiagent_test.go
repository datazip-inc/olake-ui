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
	for _, tc := range []struct {
		agentName string
		want      string
	}{
		{agentName: "", want: ""},
		{agentName: "claude-code", want: "claude-code"},
		// surrounding spaces are trimmed and the name is lower-cased
		{agentName: " Codex ", want: "codex"},
		{agentName: "cursor_1.2", want: "cursor_1.2"},
		// free text is never sent
		{agentName: "my agent", want: otherAIAgentName},
		{agentName: "/home/agent", want: otherAIAgentName},
		{agentName: strings.Repeat("a", 33), want: otherAIAgentName},
		{agentName: strings.Repeat("a", 32), want: strings.Repeat("a", 32)},
	} {
		if got := AIAgentName(WithAIAgent(context.Background(), tc.agentName)); got != tc.want {
			t.Errorf("agent name %q: AIAgentName = %q, want %q", tc.agentName, got, tc.want)
		}
	}
}
