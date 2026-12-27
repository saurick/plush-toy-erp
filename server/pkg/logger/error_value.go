package logger

import (
	"reflect"
	"regexp"
	"strings"
	"time"
)

var diagnosticURLCredentials = regexp.MustCompile(`(?i)([a-z][a-z0-9+.-]*://)[^/\s@]+@`)
var diagnosticBearerToken = regexp.MustCompile(`(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+`)
var diagnosticSecretValue = regexp.MustCompile(`(?i)\b((?:[\w.-]+[_-])?(?:password|passwd|pwd|passphrase|(?:access|refresh|auth|id)?[_-]?token|api[_-]?key|access[_-]?key|secret(?:[_-]?key)?|dsn|session(?:[_-]?id)?|otp|verification[_-]?code|phone|email))["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s&,;]+)`)

var diagnosticHeader = regexp.MustCompile(`(?i)\b(authorization|(?:set-)?cookie)\s*[:=]\s*[^\r\n]*`)
var diagnosticField = regexp.MustCompile(`(?i)(?:password(?:hash)?|passwd|pwd|passphrase|token|authorization|cookie|apikey|accesskey|secret(?:key)?|privatekey|dsn|session(?:id)?|otp|verificationcode|payload|body|formdata|sqlparams|bindparams|phone|mobile|email|bankaccount|headers|credentials?|username|fullname)$`)
var normalizeLogKey = strings.NewReplacer(".", "", "-", "", "_", "")

// Structured fields can contain a credential without a "password=" prefix.
// Copy containers rather than changing request-owned maps or slices.
func diagnosticLogValue(key string, value any, depth int) any {
	if value == nil {
		return nil
	}
	if depth > 16 || diagnosticField.MatchString(normalizeLogKey.Replace(key)) {
		return "[redacted]"
	}
	v := reflect.ValueOf(value)
	switch v.Kind() {
	case reflect.Pointer, reflect.Map, reflect.Slice, reflect.Func, reflect.Chan, reflect.Interface:
		if v.IsNil() {
			return nil
		}
	}
	if _, ok := value.(time.Time); ok {
		return value
	}
	if err, ok := value.(error); ok {
		// Never serialize arbitrary private fields from an error.
		return redactDiagnosticText(err.Error())
	}
	switch v.Kind() {
	case reflect.String:
		return redactDiagnosticText(v.String())
	case reflect.Pointer:
		return diagnosticLogValue("", v.Elem().Interface(), depth+1)
	case reflect.Struct:
		fields := make(map[string]any)
		for i := 0; i < v.NumField(); i++ {
			field := v.Type().Field(i)
			name, options, _ := strings.Cut(field.Tag.Get("json"), ",")
			if !field.IsExported() || name == "-" || (strings.Contains(options, "omitempty") && v.Field(i).IsZero()) {
				continue
			}
			if name == "" {
				name = field.Name
			}
			if diagnosticField.MatchString(normalizeLogKey.Replace(field.Name)) {
				fields[name] = "[redacted]"
				continue
			}
			fields[name] = diagnosticLogValue(name, v.Field(i).Interface(), depth+1)
		}
		return fields
	case reflect.Map:
		if v.Type().Key().Kind() != reflect.String {
			return "[redacted]"
		}
		result := make(map[string]any, v.Len())
		for it := v.MapRange(); it.Next(); {
			name := it.Key().String()
			result[name] = diagnosticLogValue(name, it.Value().Interface(), depth+1)
		}
		return result
	case reflect.Slice, reflect.Array:
		if v.Type().Elem().Kind() == reflect.Uint8 {
			return "[redacted]"
		}
		result := make([]any, v.Len())
		for i := range result {
			result[i] = diagnosticLogValue("", v.Index(i).Interface(), depth+1)
		}
		return result
	default:
		return value
	}
}

func redactDiagnosticText(text string) string {
	text = diagnosticURLCredentials.ReplaceAllString(text, `${1}[redacted]@`)
	text = diagnosticBearerToken.ReplaceAllString(text, "Bearer [redacted]")
	text = diagnosticHeader.ReplaceAllString(text, `${1}=[redacted]`)
	return diagnosticSecretValue.ReplaceAllString(text, `${1}=[redacted]`)
}
