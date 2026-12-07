package dto

import (
	"testing"

	"github.com/gin-gonic/gin/binding"
)

func TestReportRequestContactMustBeEmail(t *testing.T) {
	base := ReportRequest{Group: ReportGroupCheck, RunID: "test-connection-1", Flow: "create"}

	for _, tc := range []struct {
		contact string
		valid   bool
	}{
		{"", true},
		{"jane@example.com", true},
		{"@jane", false},
		{"jane", false},
	} {
		req := base
		req.Contact = tc.contact
		err := binding.Validator.ValidateStruct(&req)
		if tc.valid && err != nil {
			t.Errorf("contact %q: unexpected error %s", tc.contact, err)
		}
		if !tc.valid && err == nil {
			t.Errorf("contact %q: expected a validation error", tc.contact)
		}
	}
}
