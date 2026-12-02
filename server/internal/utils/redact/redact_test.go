package redact

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestConfigMasksCredentialsAndKeepsIdentifiers(t *testing.T) {
	config := `{
		"type": "ICEBERG",
		"writer": {
			"catalog_type": "jdbc",
			"jdbc_url": "jdbc:postgresql://admin:hunter22@db.internal:5432/iceberg",
			"jdbc_username": "admin",
			"jdbc_password": "hunter22",
			"s3_access_key": "AKIAABCDEFGHIJKLMNOP",
			"s3_secret_key": "wJalrXUtnFEMI/K7MDENG",
			"aws_session_token": "",
			"rest_auth_type": "oauth2",
			"credential": "client:clientsecret",
			"hive_sasl_enabled": true,
			"s3_endpoint": "https://s3.us-east-1.amazonaws.com",
			"iceberg_s3_path": "s3://customer-bucket/warehouse",
			"gcp": {"service_account": {"private_key": "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----"}}
		}
	}`

	masked, secrets, err := Config(config)
	if err != nil {
		t.Fatalf("Config returned error: %s", err)
	}

	out, err := json.Marshal(masked)
	if err != nil {
		t.Fatalf("marshal masked config: %s", err)
	}
	got := string(out)

	for _, secret := range []string{"hunter22", "AKIAABCDEFGHIJKLMNOP", "wJalrXUtnFEMI", "clientsecret", "BEGIN PRIVATE KEY"} {
		if strings.Contains(got, secret) {
			t.Errorf("masked config still contains %q: %s", secret, got)
		}
	}

	for _, kept := range []string{
		`"catalog_type":"jdbc"`,
		`"jdbc_username":"admin"`,
		`"rest_auth_type":"oauth2"`,
		`"hive_sasl_enabled":true`,
		`"aws_session_token":""`,
		`s3://customer-bucket/warehouse`,
		`db.internal:5432`,
		`https://s3.us-east-1.amazonaws.com`,
	} {
		if !strings.Contains(got, kept) {
			t.Errorf("masked config lost %s: %s", kept, got)
		}
	}

	if len(secrets) == 0 {
		t.Fatal("expected credential values to be collected")
	}
}

func TestConfigRejectsInvalidJSON(t *testing.T) {
	if _, _, err := Config("{not json"); err == nil {
		t.Fatal("expected an error for invalid JSON")
	}
}

func TestText(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		secrets []string
		absent  string
		present string
	}{
		{
			name:    "known secret echoed back",
			input:   "login failed for password hunter22 on db.internal",
			secrets: []string{"hunter22"},
			absent:  "hunter22",
			present: "db.internal",
		},
		{
			name:    "URL credentials",
			input:   "dial postgres://admin:topsecret@db.internal:5432/iceberg failed",
			absent:  "topsecret",
			present: "postgres://admin:***@db.internal:5432/iceberg",
		},
		{
			name:    "key value pair",
			input:   `config error: s3_secret_key="abcd1234", region=us-east-1`,
			absent:  "abcd1234",
			present: "region=us-east-1",
		},
		{
			name:    "AWS access key ID",
			input:   "InvalidAccessKeyId: AKIAABCDEFGHIJKLMNOP does not exist",
			absent:  "AKIAABCDEFGHIJKLMNOP",
			present: "does not exist",
		},
		{
			name:    "bearer token",
			input:   "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
			absent:  "eyJhbGciOiJIUzI1NiJ9",
			present: "Authorization",
		},
		{
			name:    "ARN is kept",
			input:   "AccessDenied for arn:aws:iam::123456789012:role/olake",
			present: "arn:aws:iam::123456789012:role/olake",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := Text(tc.input, tc.secrets)
			if tc.absent != "" && strings.Contains(got, tc.absent) {
				t.Errorf("Text(%q) = %q, still contains %q", tc.input, got, tc.absent)
			}
			if tc.present != "" && !strings.Contains(got, tc.present) {
				t.Errorf("Text(%q) = %q, lost %q", tc.input, got, tc.present)
			}
		})
	}
}
