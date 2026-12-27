// Package commandconfig reads configuration for repository maintenance commands.
// Target authorization stays with each command and devdbguard.
package commandconfig

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"

	"server/internal/conf"
)

// ResolvePostgresDSN uses the process override before opening any files.
func ResolvePostgresDSN(confPath string) (string, error) {
	return ResolvePostgresDSNWithEnv(confPath, os.Getenv)
}

// ResolvePostgresDSNWithEnv keeps command-specific environment and authorization separate.
func ResolvePostgresDSNWithEnv(confPath string, getenv func(string) string) (string, error) {
	if dsn := strings.TrimSpace(getenv("POSTGRES_DSN")); dsn != "" {
		return dsn, nil
	}
	cfg, _, err := conf.LoadBootstrap(confPath)
	if err != nil {
		return "", err
	}
	dsn := strings.TrimSpace(cfg.GetData().GetPostgres().GetDsn())
	if dsn == "" {
		return "", fmt.Errorf("postgres dsn is empty in %s", confPath)
	}
	return dsn, nil
}

// NormalizePostgresURL canonicalizes the scheme without changing target identity.
func NormalizePostgresURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", errors.New("invalid postgres URL")
	}
	if u.Scheme != "postgres" && u.Scheme != "postgresql" {
		return "", errors.New("unsupported postgres scheme")
	}
	if strings.TrimPrefix(u.Path, "/") == "" {
		return "", errors.New("postgres dsn missing db name")
	}
	q := u.Query()
	if q.Get("sslmode") == "" {
		q.Set("sslmode", "disable")
	}
	u.Scheme = "postgres"
	u.RawQuery = q.Encode()
	return u.String(), nil
}
