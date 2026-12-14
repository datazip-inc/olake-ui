package telemetry

import (
	"context"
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
	if IsAIAgent(nil) {
		t.Error("IsAIAgent(nil) = true, want false")
	}
}
