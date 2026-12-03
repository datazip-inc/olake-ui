package telemetry

import (
	"context"
	"testing"
)

func TestWithAIAgent(t *testing.T) {
	for client, want := range map[string]bool{
		"":            false,
		"   ":         false,
		"ai-skills":   true,
		"claude-code": true,
		"cursor":      true,
	} {
		if got := IsAIAgent(WithAIAgent(context.Background(), client)); got != want {
			t.Errorf("client %q: IsAIAgent = %v, want %v", client, got, want)
		}
	}
	//nolint:staticcheck // a nil ctx must not panic
	if IsAIAgent(nil) {
		t.Error("IsAIAgent(nil) = true, want false")
	}
}
