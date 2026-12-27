package conf

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeLayer(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestBootstrapLayers(t *testing.T) {
	dir := t.TempDir()
	base, local := filepath.Join(dir, "config.yaml"), filepath.Join(dir, "config.local.yaml")
	writeLayer(t, base, `{"log":{"debug":true},"trace":{"jaeger":{"ratio":1,"endpoint":"test:4318"}},"data":{"postgres":{"dsn":"postgres://localhost/base","maxOpenConns":8,"startupTimeout":"60s"}}}`)
	writeLayer(t, filepath.Join(dir, "config.local.example.yaml"), "invalid: [")
	writeLayer(t, filepath.Join(dir, "database-roles.local.json"), "{")
	writeLayer(t, local, `log: {debug: false}
trace: {jaeger: {ratio: 0, endpoint: ""}}
data: {postgres: {dsn: "", maxOpenConns: 12}}
`)
	for _, path := range []string{dir, base} {
		cfg, loaded, err := LoadBootstrap(path)
		if err != nil {
			t.Fatal(err)
		}
		pg := cfg.GetData().GetPostgres()
		if loaded != local || pg.GetDsn() != "postgres://localhost/base" || pg.GetMaxOpenConns() != 12 ||
			pg.GetStartupTimeout().AsDuration() != time.Minute || cfg.Log.Debug || cfg.Trace.Jaeger.Endpoint != "" || cfg.Trace.Jaeger.Ratio != 0 {
			t.Fatal("layer did not preserve omitted fields and apply explicit zero values")
		}
	}
}

func TestBootstrapInvalidLayerIsRejectedWithoutValues(t *testing.T) {
	dir := t.TempDir()
	base, local := filepath.Join(dir, "config.yaml"), filepath.Join(dir, "config.local.yaml")
	for _, tc := range []struct{ name, text, kind string }{
		{"syntax", "data: [private-marker", "single valid YAML"},
		{"extra document", "data: {}\n---\nprivate-marker: true", "single valid YAML"},
		{"duplicate", "data: {auth: {jwtSecret: private-marker, jwtSecret: other}}", "duplicate field"},
		{"typo", "data: {postgres: {maxOpenConn: private-marker}}", "unknown field"},
		{"unknown key", "private-marker: true", "unknown field"},
		{"retired", "data: {etcd: {hosts: [private-marker]}}", "unknown field"},
		{"type", "data: {postgres: {maxOpenConns: private-marker}}", "expected a value"},
		{"quoted number", "data: {postgres: {maxOpenConns: '8'}}", "expected a value"},
		{"out of range", "data: {postgres: {maxOpenConns: 2147483648}}", "invalid value"},
		{"timestamp", "data: {auth: {admin: {password: 2026-01-01}}}", "expected a value"},
		{"binary", "data: {auth: {jwtSecret: !!binary YWJj}}", "expected a value"},
		{"duration", "server: {http: {timeout: private-marker}}", "invalid value"},
		{"null", "data: {auth: {jwtSecret: null}}", "expected a value"},
		{"shape", "data: {auth: private-marker}", "expected a mapping"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, invalid := range []string{base, local} {
				for _, file := range []string{base, local} {
					content := "data: {postgres: {maxOpenConns: 6}}"
					if file == invalid {
						content = tc.text
					}
					writeLayer(t, file, content)
				}
				cfg, _, err := LoadBootstrap(base)
				if err == nil || cfg != nil || strings.Contains(err.Error(), "private-marker") ||
					!strings.Contains(err.Error(), invalid) || !strings.Contains(err.Error(), tc.kind) {
					t.Fatal("invalid layer must fail with source and safe diagnostics")
				}
			}
		})
	}
}

func TestBootstrapTextIsLiteral(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	writeLayer(t, path, "data: {auth: {admin: {password: '2026-01-01'}}}")
	cfg, _, err := LoadBootstrap(path)
	if err != nil || cfg.GetData().GetAuth().GetAdmin().GetPassword() != "2026-01-01" {
		t.Fatal("quoted text must remain unchanged")
	}
}
