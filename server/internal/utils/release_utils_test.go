package utils

import (
	"testing"

	"github.com/datazip-inc/olake-ui/server/internal/models/dto"
)

func TestBuildReleasesResponseIncludesFusion(t *testing.T) {
	release := func(version string) []*dto.ReleaseMetadataResponse {
		return []*dto.ReleaseMetadataResponse{{Version: version}}
	}
	fetched := map[ReleaseType][]*dto.ReleaseMetadataResponse{
		ReleaseFeatures:    release("v1.0.0"),
		ReleaseOlakeUI:     release("v1.0.0"),
		ReleaseWorker:      release("v1.0.0"),
		ReleaseOlakeHelm:   release("v1.0.0"),
		ReleaseOlake:       release("v1.0.0"),
		ReleaseOlakeFusion: release("v0.2.2"),
	}

	resp, err := BuildReleasesResponse("v0.9.0", "v0.9.0", fetched)
	if err != nil {
		t.Fatalf("BuildReleasesResponse: %v", err)
	}
	if resp.OlakeFusion == nil || len(resp.OlakeFusion.Releases) != 1 {
		t.Fatalf("expected one Fusion release, got %+v", resp.OlakeFusion)
	}
	if got := resp.OlakeFusion.Releases[0].Version; got != "v0.2.2" {
		t.Errorf("Fusion version = %s, want v0.2.2", got)
	}

	found := false
	for _, src := range ReleaseSources {
		if src.Type == ReleaseOlakeFusion && src.Repo == "olake-fusion" {
			found = true
		}
	}
	if !found {
		t.Error("ReleaseSources has no olake-fusion entry")
	}
}
