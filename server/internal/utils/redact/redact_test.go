package redact

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Credentials shared by the connector configs below.
const (
	sshKey  = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAA\n-----END OPENSSH PRIVATE KEY-----"
	tlsKey  = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n-----END PRIVATE KEY-----"
	tlsCert = "-----BEGIN CERTIFICATE-----\nMIIDdzCCAl+gAwIBAgIE\n-----END CERTIFICATE-----"
)

var (
	sshConfig = `"ssh_config": {"host": "bastion.acme.io", "port": 22, "username": "jump", "private_key": ` + quote(sshKey) + `, "passphrase": "ssh-phrase-7", "password": "ssh-pass-7"}`
	sslBlock  = `"ssl": {"mode": "verify-full", "server_ca": ` + quote(tlsCert) + `, "client_cert": ` + quote(tlsCert) + `, "client_key": ` + quote(tlsKey) + `, "client_key_path": "/certs/client.key"}`
)

func quote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// TestConfig runs a realistic config for every connector, with each credential field set. The
// field names come from the connector config structs in the olake repo (drivers/*/internal/config.go,
// destination/iceberg/config.go, destination/parquet/config.go, utils/ssh.go, utils/ssl.go and
// pkg/kafka/types.go). Destination configs are wrapped the way the UI sends them.
func TestConfig(t *testing.T) {
	tests := []struct {
		name   string
		config string
		// absent must not appear anywhere in the masked config.
		absent []string
		// echoed are whole credential field values. A connector can print one in an error, and
		// Text must remove it there using the values Config collected.
		echoed []string
		// kept must appear in the masked config as they are: the identifiers a maintainer needs.
		kept    []string
		wantErr bool
	}{
		{
			name: "postgres",
			config: `{"host": "pg.acme.internal", "port": 5432, "database": "orders", "username": "olake_user", "password": "pg-Pass-1",
				"jdbc_url_params": {"connectTimeout": "20", "password": "param-pass-1"}, ` + sslBlock + `,
				"update_method": {"replication_slot": "olake_slot", "publication": "olake_pub", "initial_wait_time": 120},
				"max_threads": 10, "retry_count": 3, "schemas": ["public"], ` + sshConfig + `}`,
			absent: []string{"pg-Pass-1", "param-pass-1", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA", "ssh-phrase-7", "ssh-pass-7"},
			echoed: []string{"pg-Pass-1", "param-pass-1", "ssh-phrase-7", "ssh-pass-7", sshKey, tlsKey},
			kept:   []string{"pg.acme.internal", `"olake_user"`, "olake_slot", "olake_pub", "bastion.acme.io", `"jump"`, "verify-full", "/certs/client.key", `"connectTimeout":"20"`},
		},
		{
			name: "mysql",
			config: `{"hosts": "mysql.acme.internal", "port": 3306, "database": "shop", "username": "olake", "password": "my-Pass-2",
				"jdbc_url_params": {"tls": "true"}, ` + sslBlock + `, "update_method": {"initial_wait_time": 10},
				"max_threads": 5, "backoff_retry_count": 3, ` + sshConfig + `}`,
			absent: []string{"my-Pass-2", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA", "ssh-phrase-7", "ssh-pass-7"},
			echoed: []string{"my-Pass-2", "ssh-phrase-7", "ssh-pass-7"},
			kept:   []string{"mysql.acme.internal", `"olake"`, `"shop"`},
		},
		{
			name: "oracle",
			config: `{"host": "ora.acme.internal", "port": 1521, "username": "OLAKE", "password": "ora-Pass-3", "service_name": "ORCLPDB1", "sid": "ORCL",
				"jdbc_url_params": {}, ` + sslBlock + `, "max_threads": 5, "backoff_retry_count": 3, ` + sshConfig + `}`,
			absent: []string{"ora-Pass-3", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA"},
			echoed: []string{"ora-Pass-3"},
			kept:   []string{"ora.acme.internal", "ORCLPDB1", `"ORCL"`},
		},
		{
			name: "mongodb",
			config: `{"hosts": ["mongo-0.acme.internal:27017", "mongo-1.acme.internal:27017"], "username": "olake", "password": "mongo-Pass-4",
				"authdb": "admin", "replica_set": "rs0", "read_preference": "secondaryPreferred", "srv": false, "database": "app",
				"use_iam": false, "additional_params": {"authMechanismProperties": "AWS_SESSION_TOKEN:mongo-session-4"},
				` + sslBlock + `, "max_threads": 5, "chunking_strategy": "split-vector", ` + sshConfig + `}`,
			absent: []string{"mongo-Pass-4", "mongo-session-4", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA"},
			echoed: []string{"mongo-Pass-4"},
			kept:   []string{"mongo-0.acme.internal:27017", "rs0", "secondaryPreferred", `"authdb":"admin"`, "split-vector"},
		},
		{
			name: "mssql",
			config: `{"host": "sql.acme.internal", "port": 1433, "database": "erp", "username": "sa_olake", "password": "ms-Pass-5",
				"jdbc_url_params": {"encrypt": "true"}, ` + sslBlock + `, "manage_capture_instances": true,
				"primary_config": {"host": "sql-primary.acme.internal", "port": 1433, "username": "sa_primary", "password": "ms-Primary-5"},
				"max_threads": 5, "retry_count": 3, ` + sshConfig + `}`,
			absent: []string{"ms-Pass-5", "ms-Primary-5", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA"},
			echoed: []string{"ms-Pass-5", "ms-Primary-5"},
			kept:   []string{"sql.acme.internal", "sql-primary.acme.internal", `"sa_olake"`, `"sa_primary"`, `"manage_capture_instances":true`},
		},
		{
			name: "db2",
			config: `{"host": "db2.acme.internal", "port": 50000, "database": "SAMPLE", "username": "db2inst1", "password": "db2-Pass-6",
				"jdbc_url_params": {"securityMechanism": "9"}, ` + sslBlock + `, "max_threads": 5, "retry_count": 3, ` + sshConfig + `}`,
			absent: []string{"db2-Pass-6", "MIIEvQIBADANBgkqhkiG9w0B", "b3BlbnNzaC1rZXktdjEAAAA"},
			echoed: []string{"db2-Pass-6"},
			kept:   []string{"db2.acme.internal", `"db2inst1"`, `"SAMPLE"`},
		},
		{
			name: "kafka with SASL PLAIN and schema registry",
			config: `{"bootstrap_servers": "b-1.kafka.acme.io:9096,b-2.kafka.acme.io:9096", "consumer_group_id": "olake-cg",
				"protocol": {"security_protocol": "SASL_SSL", "sasl_mechanism": "SCRAM-SHA-512",
					"sasl_jaas_config": "org.apache.kafka.common.security.scram.ScramLoginModule required username=\"kuser\" password=\"kafka-Pass-7\";",
					"tls_skip_verify": false, ` + sslBlock + `},
				"schema_registry": {"endpoint": "https://registry.acme.io", "username": "sr-user", "password": "sr-Pass-7", "bearer_token": "sr-bearer-token-7"},
				"max_threads": 3, "backoff_retry_count": 3, "threads_equal_total_partitions": true, "topic_pattern": "orders\\..*"}`,
			absent: []string{"kafka-Pass-7", "sr-Pass-7", "sr-bearer-token-7", "MIIEvQIBADANBgkqhkiG9w0B"},
			echoed: []string{"sr-Pass-7", "sr-bearer-token-7"},
			kept:   []string{"b-1.kafka.acme.io:9096", "olake-cg", "SCRAM-SHA-512", "SASL_SSL", "https://registry.acme.io", `"sr-user"`, `"sasl_jaas_config":"***"`},
		},
		{
			name: "kafka with OAUTHBEARER client secret",
			config: `{"bootstrap_servers": "kafka.acme.io:9093", "consumer_group_id": "olake-cg",
				"protocol": {"security_protocol": "SASL_SSL", "sasl_mechanism": "OAUTHBEARER",
					"sasl_jaas_config": "org.apache.kafka.common.security.oauthbearer.OAuthBearerLoginModule required clientId=\"olake\" clientSecret=\"oauth-Secret-8\";"}}`,
			absent: []string{"oauth-Secret-8"},
			kept:   []string{"kafka.acme.io:9093", "OAUTHBEARER", `"sasl_jaas_config":"***"`},
		},
		{
			name: "s3 source",
			config: `{"bucket_name": "acme-raw", "region": "us-east-1", "path_prefix": "events/", "access_key_id": "AKIAZZZZZZZZZZZZZZZZ",
				"secret_access_key": "s3-Secret-9/AbCdEf", "endpoint": "https://minio.acme.internal:9000", "file_format": "parquet",
				"compression": "gzip", "max_threads": 10, "retry_count": 3, "file_pattern": ".*\\.parquet",
				"csv": {"delimiter": ",", "has_header": true, "skip_rows": 0, "quote_character": "\""}, "json": {"line_delimited": true},
				"parquet": {"streaming_enabled": true}, "xml": {"row_identifier": "record"}}`,
			absent: []string{"AKIAZZZZZZZZZZZZZZZZ", "s3-Secret-9/AbCdEf"},
			echoed: []string{"AKIAZZZZZZZZZZZZZZZZ", "s3-Secret-9/AbCdEf"},
			kept:   []string{"acme-raw", "us-east-1", "events/", "https://minio.acme.internal:9000", `"row_identifier":"record"`},
		},
		{
			name:   "s3 source with MinIO style access key",
			config: `{"bucket_name": "acme-raw", "region": "us-east-1", "access_key_id": "minioadmin-key-10", "secret_access_key": "minio-Secret-10"}`,
			absent: []string{"minioadmin-key-10", "minio-Secret-10"},
			echoed: []string{"minioadmin-key-10", "minio-Secret-10"},
			kept:   []string{"acme-raw"},
		},
		{
			name: "iceberg glue",
			config: `{"type": "ICEBERG", "writer": {"catalog_type": "glue", "iceberg_s3_path": "s3://acme-lake/warehouse", "iceberg_db": "olake_db",
				"aws_region": "ap-south-1", "aws_access_key": "AKIAYYYYYYYYYYYYYYYY", "aws_secret_key": "ice-Secret-11", "aws_session_token": "ice-session-11",
				"aws_profile": "default", "s3_endpoint": "", "s3_use_ssl": true, "s3_path_style": false,
				"glue_additional_config": true, "glue_endpoint": "https://glue.ap-south-1.amazonaws.com", "glue_access_key": "glue-access-11",
				"glue_secret_key": "glue-Secret-11", "glue_region": "ap-south-1", "glue_catalog_id": "123456789012", "no_identifier_fields": false}}`,
			absent: []string{"AKIAYYYYYYYYYYYYYYYY", "ice-Secret-11", "ice-session-11", "glue-access-11", "glue-Secret-11"},
			echoed: []string{"AKIAYYYYYYYYYYYYYYYY", "ice-Secret-11", "ice-session-11", "glue-access-11", "glue-Secret-11"},
			kept:   []string{"s3://acme-lake/warehouse", "olake_db", "ap-south-1", "123456789012", `"catalog_type":"glue"`, `"s3_endpoint":""`, `"aws_profile":"default"`},
		},
		{
			name: "iceberg jdbc",
			config: `{"type": "ICEBERG", "writer": {"catalog_type": "jdbc", "jdbc_url": "jdbc:postgresql://iceuser:url-Pass-12@pg-catalog.acme.internal:5432/iceberg",
				"jdbc_username": "iceuser", "jdbc_password": "jdbc-Pass-12", "iceberg_s3_path": "s3a://acme-lake/olake", "s3_endpoint": "http://minio:9000",
				"aws_access_key": "minio", "aws_secret_key": "minio-Secret-12", "aws_region": "us-east-1"}}`,
			absent: []string{"url-Pass-12", "jdbc-Pass-12", "minio-Secret-12"},
			echoed: []string{"jdbc-Pass-12", "minio-Secret-12"},
			kept:   []string{"pg-catalog.acme.internal:5432/iceberg", `"jdbc_username":"iceuser"`, "s3a://acme-lake/olake"},
		},
		{
			name: "iceberg rest with oauth2",
			config: `{"type": "ICEBERG", "writer": {"catalog_type": "rest", "rest_catalog_url": "https://polaris.acme.io/api/catalog", "catalog_name": "lake",
				"rest_auth_type": "oauth2", "oauth2_uri": "https://polaris.acme.io/api/catalog/v1/oauth/tokens", "scope": "PRINCIPAL_ROLE:ALL",
				"credential": "client-id-13:client-Secret-13", "token": "rest-bearer-13", "rest_signing_name": "s3tables", "rest_signing_region": "us-east-1",
				"rest_signing_v_4": true, "rest_access_delegation": "vended-credentials", "iceberg_s3_path": "s3://acme-lake/rest"}}`,
			absent: []string{"client-Secret-13", "rest-bearer-13"},
			echoed: []string{"client-id-13:client-Secret-13", "rest-bearer-13"},
			kept:   []string{"https://polaris.acme.io/api/catalog", "https://polaris.acme.io/api/catalog/v1/oauth/tokens", "PRINCIPAL_ROLE:ALL", "vended-credentials", `"rest_auth_type":"oauth2"`, "s3tables"},
		},
		{
			name: "iceberg hive",
			config: `{"type": "ICEBERG", "writer": {"catalog_type": "hive", "hive_uri": "thrift://hive.acme.internal:9083", "hive_clients": 5, "hive_sasl_enabled": false,
				"iceberg_s3_path": "s3://acme-lake/hive", "aws_access_key": "AKIAXXXXXXXXXXXXXXXX", "aws_secret_key": "hive-Secret-14"}}`,
			absent: []string{"AKIAXXXXXXXXXXXXXXXX", "hive-Secret-14"},
			echoed: []string{"hive-Secret-14"},
			kept:   []string{"thrift://hive.acme.internal:9083", `"hive_sasl_enabled":false`},
		},
		{
			name: "iceberg rest on GCP (BigLake)",
			config: `{"type": "ICEBERG", "writer": {"catalog_type": "rest", "rest_catalog_url": "https://biglake.googleapis.com/iceberg/v1/restcatalog",
				"gcp_project_id": "acme-prod-123", "gcp_auth_scopes": "https://www.googleapis.com/auth/cloud-platform",
				"gcp_service_account_json": ` + quote(`{"type": "service_account", "project_id": "acme-prod-123", "private_key_id": "gcp-keyid-15", "private_key": "`+strings.ReplaceAll(tlsKey, "\n", `\n`)+`", "client_email": "olake@acme-prod-123.iam.gserviceaccount.com", "client_id": "1098765"}`) + `,
				"iceberg_s3_path": "gs://acme-lake/biglake"}}`,
			absent: []string{"gcp-keyid-15", "MIIEvQIBADANBgkqhkiG9w0B"},
			kept:   []string{"acme-prod-123", "gs://acme-lake/biglake", "https://biglake.googleapis.com/iceberg/v1/restcatalog"},
		},
		{
			name: "parquet on S3",
			config: `{"type": "PARQUET", "writer": {"storage_type": "s3", "s3_bucket": "acme-parquet", "s3_region": "eu-west-1", "s3_path": "olake/out",
				"s3_access_key": "AKIAWWWWWWWWWWWWWWWW", "s3_secret_key": "pq-Secret-16", "s3_endpoint": "", "max_file_size_mb": 128}}`,
			absent: []string{"AKIAWWWWWWWWWWWWWWWW", "pq-Secret-16"},
			echoed: []string{"AKIAWWWWWWWWWWWWWWWW", "pq-Secret-16"},
			kept:   []string{"acme-parquet", "eu-west-1", "olake/out", `"max_file_size_mb":128`},
		},
		{
			name:   "parquet on local disk",
			config: `{"type": "PARQUET", "writer": {"storage_type": "local", "local_path": "/mnt/olake/parquet"}}`,
			absent: nil,
			kept:   []string{"/mnt/olake/parquet", `"storage_type":"local"`},
		},
		{
			name: "parquet on Azure with account key",
			config: `{"type": "PARQUET", "writer": {"storage_type": "azure", "azure_auth_type": "account_key", "azure_storage_account_name": "acmestore",
				"azure_storage_account_key": "az-AccountKey-17==", "azure_container_name": "lake", "azure_path": "olake/out",
				"azure_endpoint": "https://acmestore.blob.core.windows.net"}}`,
			absent: []string{"az-AccountKey-17=="},
			echoed: []string{"az-AccountKey-17=="},
			kept:   []string{"acmestore", `"azure_container_name":"lake"`, "https://acmestore.blob.core.windows.net", `"azure_auth_type":"account_key"`},
		},
		{
			name: "parquet on Azure with SAS token",
			config: `{"type": "PARQUET", "writer": {"storage_type": "azure", "azure_auth_type": "sas_token", "azure_storage_account_name": "acmestore",
				"azure_sas_token": "sv=2022-11-02&ss=b&srt=co&sp=rwl&se=2027-01-01&sig=az-Sig-18%3D", "azure_container_name": "lake"}}`,
			absent: []string{"az-Sig-18"},
			kept:   []string{"acmestore", `"azure_auth_type":"sas_token"`},
		},
		{
			name: "parquet on Azure with connection string",
			config: `{"type": "PARQUET", "writer": {"storage_type": "azure", "azure_auth_type": "connection_string", "azure_container_name": "lake",
				"azure_connection_string": "DefaultEndpointsProtocol=https;AccountName=acmestore;AccountKey=az-ConnKey-19==;EndpointSuffix=core.windows.net"}}`,
			absent: []string{"az-ConnKey-19"},
			kept:   []string{`"azure_container_name":"lake"`, `"azure_auth_type":"connection_string"`},
		},
		{
			name: "parquet on Azure with managed identity",
			config: `{"type": "PARQUET", "writer": {"storage_type": "azure", "azure_auth_type": "managed_identity", "azure_storage_account_name": "acmestore",
				"azure_client_id": "6f1c2d3e-0000-4a5b-8c9d-1234567890ab", "azure_container_name": "lake"}}`,
			absent: nil,
			kept:   []string{"6f1c2d3e-0000-4a5b-8c9d-1234567890ab", "acmestore"},
		},
		{
			name:   "empty and boolean credential fields stay visible",
			config: `{"type": "ICEBERG", "writer": {"aws_session_token": "", "hive_sasl_enabled": true, "rest_auth_type": "oauth2"}}`,
			kept:   []string{`"aws_session_token":""`, `"hive_sasl_enabled":true`, `"rest_auth_type":"oauth2"`},
		},
		{
			name:    "invalid JSON",
			config:  "{not json",
			wantErr: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			masked, secrets, err := Config(tt.config)
			if tt.wantErr {
				assert.Error(t, err)
				return
			}
			require.NoError(t, err)
			out, err := json.Marshal(masked)
			require.NoError(t, err)
			got := string(out)

			for _, absent := range tt.absent {
				assert.NotContains(t, got, absent)
			}
			for _, kept := range tt.kept {
				assert.Contains(t, got, kept)
			}
			for _, value := range tt.echoed {
				assert.NotContains(t, Text("connection failed using "+value+" on host", secrets), value)
			}
		})
	}
}

// TestText covers credentials that reach free text, such as an error message, with or without
// the values a config holds.
func TestText(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		secrets []string
		absent  string
		present string
	}{
		{"known secret echoed back", "login failed for password hunter22 on db.internal", []string{"hunter22"}, "hunter22", "db.internal"},
		{"secret containing another is removed whole", "auth failed: hunter22secret", []string{"hunter22secret", "hunter22"}, "secret", "auth failed"},
		{"URL credentials", "dial postgres://admin:topsecret@db.internal:5432/iceberg failed", nil, "topsecret", "postgres://admin:***@db.internal:5432/iceberg"},
		{"key value pair", `config error: s3_secret_key="abcd1234", region=us-east-1`, nil, "abcd1234", "region=us-east-1"},
		{"upper case key value pair", `DB_PASSWORD=Sup3rSecret host=db`, nil, "Sup3rSecret", "host=db"},
		{"AWS access key ID", "InvalidAccessKeyId: AKIAABCDEFGHIJKLMNOP does not exist", nil, "AKIAABCDEFGHIJKLMNOP", "does not exist"},
		{"bearer token", "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig", nil, "eyJhbGciOiJIUzI1NiJ9", "Authorization"},
		{"credentials after an earlier replacement", "AKIAABCDEFGHIJKLMNOP then Token: abcd1234efgh", nil, "abcd1234efgh", "then"},
		{"private key block", "bad key: " + tlsKey, nil, "MIIEvQIBADANBgkqhkiG9w0B", "bad key"},
		{"ARN is kept", "AccessDenied for arn:aws:iam::123456789012:role/olake", nil, "", "arn:aws:iam::123456789012:role/olake"},
		{"postgres DSN", "dial postgres://olake:pg-Pass-1@pg.acme.internal:5432/orders: timeout", nil, "pg-Pass-1", "pg.acme.internal:5432/orders"},
		{"mongodb URI", "mongodb+srv://olake:mongo-Pass-4@cluster0.acme.mongodb.net/?retryWrites=true failed", nil, "mongo-Pass-4", "cluster0.acme.mongodb.net"},
		{"JAAS line", `invalid sasl.jaas.config: ScramLoginModule required username="kuser" password="kafka-Pass-7";`, nil, "kafka-Pass-7", `username="kuser"`},
		{"Azure connection string", "failed to parse DefaultEndpointsProtocol=https;AccountName=acmestore;AccountKey=az-ConnKey-19==;EndpointSuffix=core.windows.net", nil, "az-ConnKey-19", "AccountName=acmestore"},
		{"Azure SAS URL", "403 for https://acmestore.blob.core.windows.net/lake?sv=2022-11-02&sp=rwl&sig=az-Sig-18%3D: AuthenticationFailed", nil, "az-Sig-18", "acmestore.blob.core.windows.net/lake"},
		{"AWS secret in env style", "AWS_SECRET_ACCESS_KEY=ice-Secret-11 rejected", nil, "ice-Secret-11", "rejected"},
		{"JSON echo of a config", `bad config: {"jdbc_password":"jdbc-Pass-12","jdbc_url":"x"}`, nil, "jdbc-Pass-12", `"jdbc_url":"x"`},
		{"bearer token", "401 Authorization: Bearer rest-bearer-13-abcdef", nil, "rest-bearer-13-abcdef", "401"},
		{"quoted password in a JSON log line", `{"message":"connect failed: password=\"hunter22\" host=db"}`, nil, "hunter22", `password=\"***\" host=db"}`},
		{"JSON echo in a JSON log line", `{"message":"config {\"password\":\"hunter22\"}"}`, nil, "hunter22", `{\"password\":\"***\"}"}`},
		{"escaped backslash in a value", `{"message":"password=\"ab\\cd\" ok"}`, nil, "cd", `password=\"***\" ok"}`},
		{"known secret with a quote and a backslash in a JSON log line", `{"message":"auth with pa\"ss\\word failed"}`, []string{`pa"ss\word`}, "word", `{"message":"auth with *** failed"}`},
		{"quoted password escaped twice, as in worker.log", `{"message":"failed: {\"message\":\"password=\\\"hunter22\\\" host=db\"}"}`, nil, "hunter22", `password=\\\"***\\\" host=db\"}"}`},
		{"JSON echo escaped twice", `{"message":"failed: {\"message\":\"config {\\\"password\\\":\\\"hunter22\\\"}\"}"}`, nil, "hunter22", `{\\\"password\\\":\\\"***\\\"}`},
		{"known secret with a quote and a backslash escaped twice", `{"message":"failed: {\"message\":\"auth with pa\\\"ss\\\\word failed\"}"}`, []string{`pa"ss\word`}, "word", `auth with *** failed`},
		{"known secret ending in a backslash, escaped once", `{"message":"auth with hunter\\ failed"}`, []string{`hunter\`}, "hunter", `{"message":"auth with *** failed"}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Text(tt.input, tt.secrets)
			if tt.absent != "" {
				assert.NotContains(t, got, tt.absent)
			}
			assert.Contains(t, got, tt.present)
		})
	}
}
