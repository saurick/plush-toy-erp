package data

import (
	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/sql"
	"server/internal/data/model/ent/predicate"
	"server/internal/data/model/ent/runtimeauditevent"
	"strings"
	"time"
)

func runtimeAuditPayloadText(b *sql.Builder, column string, path []string) {
	if b.Dialect() == dialect.Postgres {
		b.WriteString("(CAST(").Ident(column).WriteString(" AS JSONB) #>> ").Arg("{" + strings.Join(path, ",") + "}").WriteString(")")
	} else {
		b.WriteString("CAST(json_extract(").Ident(column).WriteString(", ").Arg("$." + strings.Join(path, ".")).WriteString(") AS TEXT)")
	}
}

func runtimeAuditPayloadFieldEquals(value string, paths ...[]string) predicate.RuntimeAuditEvent {
	return func(s *sql.Selector) {
		matches := make([]*sql.Predicate, 0, len(paths))
		for _, path := range paths {
			matches = append(matches, sql.P(func(b *sql.Builder) {
				b.WriteString("LOWER(")
				runtimeAuditPayloadText(b, s.C(runtimeauditevent.FieldPayload), path)
				b.WriteString(") = ").Arg(strings.ToLower(value))
			}))
		}
		s.Where(sql.Or(matches...))
	}
}

// Older control-plane events recorded only the immutable actor ID. Resolve
// account searches through that ID without rewriting the original audit.
func runtimeAuditActorMatch(keyword string, exact bool) predicate.RuntimeAuditEvent {
	pattern := strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(strings.ToLower(keyword))
	if !exact {
		pattern = "%" + pattern + "%"
	}
	return func(s *sql.Selector) {
		s.Where(sql.P(func(b *sql.Builder) {
			runtimeAuditPayloadText(b, s.C(runtimeauditevent.FieldPayload), []string{"actor", "id"})
			b.WriteString(" IN (SELECT CAST(id AS TEXT) FROM admin_users WHERE LOWER(username) LIKE ").Arg(pattern).WriteString(" ESCAPE '\\'")
			b.WriteString(" OR LOWER(display_name) LIKE ").Arg(pattern).WriteString(" ESCAPE '\\'").WriteString(")")
		}))
	}
}

func auditTimestamp(driver, expr string) string {
	if driver == dialect.SQLite {
		return "julianday(" + expr + ")"
	}
	return expr
}

func auditTimeBound(value time.Time, lower bool) predicate.RuntimeAuditEvent {
	return func(s *sql.Selector) {
		if s.Dialect() != dialect.SQLite {
			if lower {
				runtimeauditevent.CreatedAtGTE(value)(s)
			} else {
				runtimeauditevent.CreatedAtLTE(value)(s)
			}
			return
		}
		s.Where(sql.P(func(b *sql.Builder) {
			b.WriteString("julianday(").Ident(s.C(runtimeauditevent.FieldCreatedAt)).WriteString(")")
			if lower {
				b.WriteString(">=")
			} else {
				b.WriteString("<=")
			}
			b.WriteString("julianday(").Arg(value).WriteString(")")
		}))
	}
}

// Exclude server correlation fields before keyword matching, including counts.
func auditBusinessPayloadContains(keyword string) predicate.RuntimeAuditEvent {
	pattern := strings.NewReplacer("\\", "\\\\", "%", "\\%", "_", "\\_").Replace(strings.ToLower(keyword))
	return func(s *sql.Selector) {
		col := s.C(runtimeauditevent.FieldPayload)
		s.Where(sql.P(func(b *sql.Builder) {
			b.WriteString("LOWER(")
			if b.Dialect() == dialect.Postgres {
				b.WriteString("CAST(CAST(").Ident(col).WriteString(" AS jsonb) - 'request_id' - 'trace_id' AS text)")
			} else {
				b.WriteString("CASE WHEN json_valid(").Ident(col).WriteString(") THEN json_remove(").Ident(col).WriteString(", '$.request_id', '$.trace_id') END")
			}
			b.WriteString(") LIKE ").Arg("%" + pattern + "%").WriteString(" ESCAPE '\\'")
		}))
	}
}
