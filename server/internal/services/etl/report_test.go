package etl

import (
	"bytes"
	"context"
	"net"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUploadOnce(t *testing.T) {
	// uploadSecret stands for the part of a Slack upload URL that works as a credential.
	const uploadSecret = "SECRET-UPLOAD-TOKEN"
	uploadURL := "https://files.slack.com/upload/v1/" + uploadSecret
	content := []byte("0123456789")
	file := reportFile{name: "olake-run-files.tar.gz", content: bytes.NewReader(content), size: int64(len(content))}

	// A port nothing listens on, so every upload fails before it reaches a server.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	closedAddr := listener.Addr().String()
	require.NoError(t, listener.Close())

	tests := []struct {
		name string
		// url replaces uploadURL when set.
		url       string
		cancel    bool
		wantErr   string
		wantRetry bool
	}{
		{
			name:      "connection refused",
			wantErr:   "failed to upload olake-run-files.tar.gz to files.slack.com: dial tcp " + closedAddr,
			wantRetry: true,
		},
		{
			name:    "request cancelled",
			cancel:  true,
			wantErr: "failed to upload olake-run-files.tar.gz to files.slack.com: context canceled",
		},
		{
			// A control character makes the URL fail to parse, and the parse error quotes it.
			name:    "malformed upload URL",
			url:     uploadURL + "\x7f",
			wantErr: "failed to create the upload of olake-run-files.tar.gz: net/url: invalid control character in URL",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			if tt.cancel {
				cancel()
			}
			r := &reporter{uploadClient: &http.Client{Transport: &http.Transport{
				DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
					return (&net.Dialer{}).DialContext(ctx, network, closedAddr)
				},
			}}}

			target := uploadURL
			if tt.url != "" {
				target = tt.url
			}
			retry, err := r.uploadOnce(ctx, target, file)
			require.Error(t, err)
			assert.Equal(t, tt.wantRetry, retry)
			assert.Contains(t, err.Error(), tt.wantErr)
			// The upload URL works as a credential, so the error, which reaches the logs and the
			// API's answer, names only the host.
			assert.NotContains(t, err.Error(), uploadSecret)
			assert.NotContains(t, err.Error(), "/upload/v1")
		})
	}
}
