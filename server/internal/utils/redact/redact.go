package redact

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"
)

// Mask replaces a credential value.
const Mask = "***"

// minSecretLength is the shortest secret value that is also removed from free text. Shorter
// values (for example "x" or "abc") would match unrelated text and make the output unreadable.
const minSecretLength = 4

// secretKeyPattern matches config keys whose value is a credential, such as password,
// jdbc_password, s3_secret_key, aws_session_token, credential, private_key, s3_access_key,
// access_key_id, azure_storage_account_key, azure_connection_string, sasl_jaas_config and
// gcp_service_account_json. Keys such as rest_auth_type or catalog_type do not match.
var secretKeyPattern = regexp.MustCompile(`(?i)(password|passwd|passphrase|secret|token|credential|private|access_key|connection_string|jaas|service_account|(^|_)key$)`)

// textPatterns remove credentials that can appear in free text even when they are not in the
// config, for example a password inside a connection string that a connector echoes back.
var textPatterns = []struct {
	re   *regexp.Regexp
	repl string
}{
	// PEM blocks: private keys and certificates.
	{regexp.MustCompile(`-{5}BEGIN [A-Z0-9 ]+-{5}[\s\S]*?-{5}END [A-Z0-9 ]+-{5}`), Mask},
	// Credentials in URLs: scheme://user:password@host.
	{regexp.MustCompile(`(://[^/\s:@]+):[^@\s/]+@`), "${1}:" + Mask + "@"},
	// Authorization header values.
	{regexp.MustCompile(`(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}`), "${1} " + Mask},
	// AWS access key IDs.
	{regexp.MustCompile(`\b(AKIA|ASIA)[A-Z0-9]{16}\b`), Mask},
	// key=value and key: value pairs whose key names a credential, including the AccountKey and
	// SharedAccessSignature parts of an Azure connection string. A quote can be escaped any number of
	// times, as in a JSON log line, and the value ends at the escaped closing quote.
	{
		regexp.MustCompile(`(?i)\b([a-z0-9_.-]*(?:password|passwd|secret|token|credential|accountkey|sharedaccesssignature)[a-z0-9_.-]*)(\\*["']?\s*[=:]\s*\\*["']?)((?:[^\s"'&,;}\\]|\\+[^\s"'\\])+)`),
		"${1}${2}" + Mask,
	},
	// The signature of an Azure SAS URL.
	{regexp.MustCompile(`([?&]sig=)[^&\s"']+`), "${1}" + Mask},
}

// Config masks every credential in a connector config (a JSON document) and returns the masked
// config together with the credential values it removed. Use those values with Text to remove
// them from errors and logs, where a connector may echo them back.
func Config(config string) (masked any, secrets []string, err error) {
	var parsed any
	if err := json.Unmarshal([]byte(config), &parsed); err != nil {
		return nil, nil, err
	}

	collected := map[string]struct{}{}
	masked = maskValue(parsed, collected)

	for secret := range collected {
		secrets = append(secrets, secret)
	}
	// Longest first, so a secret that contains another one is removed whole.
	sort.Slice(secrets, func(i, j int) bool { return len(secrets[i]) > len(secrets[j]) })

	// Strings that are not under a credential key can still hold one, for example a JDBC URI.
	return scrubStrings(masked, secrets), secrets, nil
}

// jsonEscapeLevels is how many times a secret can be JSON-escaped in the text Text masks.
const jsonEscapeLevels = 3

// Text removes the given credential values, also JSON-escaped up to jsonEscapeLevels times, and any
// credential that matches a known pattern.
func Text(text string, secrets []string) string {
	for _, secret := range secrets {
		// A JSON log line writes a quote as \" and a backslash as \\, and a log that holds another log's
		// JSON lines, such as worker.log, escapes them again. The most escaped form goes first, since a
		// less escaped one can be part of it, as x\ is part of x\\.
		forms := []string{secret}
		for range jsonEscapeLevels {
			escaped := jsonEscaped(forms[len(forms)-1])
			if escaped == forms[len(forms)-1] {
				break
			}
			forms = append(forms, escaped)
		}
		for i := len(forms) - 1; i >= 0; i-- {
			text = strings.ReplaceAll(text, forms[i], Mask)
		}
	}
	for _, pattern := range textPatterns {
		text = pattern.re.ReplaceAllString(text, pattern.repl)
	}
	return text
}

// jsonEscaped is text as it appears inside a JSON string, without the quotes.
func jsonEscaped(text string) string {
	var buf strings.Builder
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	// A string always encodes.
	_ = encoder.Encode(text)
	encoded := strings.TrimSuffix(buf.String(), "\n")
	return encoded[1 : len(encoded)-1]
}

func maskValue(value any, secrets map[string]struct{}) any {
	switch typed := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(typed))
		for key, child := range typed {
			if secretKeyPattern.MatchString(key) {
				collectSecrets(child, secrets)
				out[key] = maskedValue(child)
				continue
			}
			out[key] = maskValue(child, secrets)
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, child := range typed {
			out[i] = maskValue(child, secrets)
		}
		return out
	default:
		return value
	}
}

// maskedValue keeps empty and unset values visible, because "the user left the password empty"
// is useful when diagnosing a failed connection. Booleans stay as they are, since they are flags
// such as hive_sasl_enabled, not credentials.
func maskedValue(value any) any {
	switch typed := value.(type) {
	case nil, bool:
		return typed
	case string:
		if typed == "" {
			return ""
		}
	}
	return Mask
}

// collectSecrets records every string under a credential key, including strings nested in an
// object such as a service account JSON.
func collectSecrets(value any, secrets map[string]struct{}) {
	switch typed := value.(type) {
	case string:
		if len(typed) >= minSecretLength {
			secrets[typed] = struct{}{}
		}
	case map[string]any:
		for _, child := range typed {
			collectSecrets(child, secrets)
		}
	case []any:
		for _, child := range typed {
			collectSecrets(child, secrets)
		}
	}
}

func scrubStrings(value any, secrets []string) any {
	switch typed := value.(type) {
	case string:
		return Text(typed, secrets)
	case map[string]any:
		for key, child := range typed {
			typed[key] = scrubStrings(child, secrets)
		}
		return typed
	case []any:
		for i, child := range typed {
			typed[i] = scrubStrings(child, secrets)
		}
		return typed
	default:
		return value
	}
}
