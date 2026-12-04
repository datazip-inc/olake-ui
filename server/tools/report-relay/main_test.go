package main

import (
	"testing"
	"time"
)

func TestUploadToken(t *testing.T) {
	r := &relay{signingKey: []byte("key")}
	now := time.Unix(1_800_000_000, 0)
	token := r.signToken("rpt_1", "1700000000.000100", now)

	id, threadTS, err := r.verifyToken(token, now.Add(time.Minute))
	if err != nil || id != "rpt_1" || threadTS != "1700000000.000100" {
		t.Fatalf("verifyToken = %q, %q, %v", id, threadTS, err)
	}

	if _, _, err := r.verifyToken(token, now.Add(tokenTTL+time.Second)); err == nil {
		t.Error("an expired token was accepted")
	}
	other := &relay{signingKey: []byte("other key")}
	if _, _, err := other.verifyToken(token, now); err == nil {
		t.Error("a token signed with another key was accepted")
	}
	forged := (&relay{signingKey: []byte("key")}).signToken("rpt_2", "1700000000.000100", now)
	if _, _, err := r.verifyToken(forged[:len(forged)-2]+"xx", now); err == nil {
		t.Error("a token with a bad signature was accepted")
	}
	for _, bad := range []string{"", "no-dot", "!!!.sig"} {
		if _, _, err := r.verifyToken(bad, now); err == nil {
			t.Errorf("malformed token %q was accepted", bad)
		}
	}
}
