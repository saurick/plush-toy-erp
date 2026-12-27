package main

import (
	"flag"
	"fmt"
	"net/url"
	"os"
	"strings"

	"server/internal/commandconfig"
	"server/internal/devdbguard"
)

func main() {
	confPath := flag.String("conf", "./configs/dev/config.yaml", "config yaml path")
	safeTarget := flag.Bool("safe-target", false, "print only the non-secret database target")
	flag.Parse()

	dsn, err := commandconfig.ResolvePostgresDSN(*confPath)
	if err != nil {
		fail("%v", err)
	}
	normalized, err := commandconfig.NormalizePostgresURL(dsn)
	if err != nil {
		fail("parse postgres dsn failed: %v", err)
	}
	if err := devdbguard.RequireLocalDevDSN(*confPath, normalized, os.Getenv); err != nil {
		fail("%v", err)
	}

	if *safeTarget {
		target, err := safePostgresTarget(normalized)
		if err != nil {
			fail("render safe postgres target failed: %v", err)
		}
		fmt.Print(target)
		return
	}

	fmt.Print(normalized)
}

func safePostgresTarget(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", fmt.Errorf("invalid postgres URL")
	}
	if u.Scheme != "postgres" && u.Scheme != "postgresql" {
		return "", fmt.Errorf("unsupported postgres scheme")
	}
	host := strings.TrimSpace(u.Hostname())
	database := strings.Trim(strings.TrimSpace(u.EscapedPath()), "/")
	if host == "" || database == "" {
		return "", fmt.Errorf("postgres target is incomplete")
	}
	port := strings.TrimSpace(u.Port())
	if port == "" {
		port = "5432"
	}
	sslMode := strings.TrimSpace(u.Query().Get("sslmode"))
	if sslMode == "" {
		sslMode = "disable"
	}
	switch sslMode {
	case "disable", "allow", "prefer", "require", "verify-ca", "verify-full":
	default:
		return "", fmt.Errorf("unsupported sslmode")
	}
	return fmt.Sprintf("host=%s port=%s database=%s sslmode=%s", host, port, database, sslMode), nil
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}
