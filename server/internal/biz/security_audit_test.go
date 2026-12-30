package biz

import (
	"context"
	"errors"
	"io"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
)

func TestSecurityAuditSlidingWindowConcurrent(t *testing.T) {
	var w securityAuditWindow
	start := time.Unix(1000, 0)
	clock := func() time.Time { return start }
	var admitted atomic.Int32
	var group sync.WaitGroup
	for range 100 {
		group.Go(func() {
			if _, ok := w.admit(clock); ok {
				admitted.Add(1)
			}
		})
	}
	group.Wait()
	if got := int(admitted.Load()); got != len(w.admitted) {
		t.Fatalf("admitted %d concurrent requests", got)
	}
	start = start.Add(time.Minute - time.Nanosecond)
	if _, ok := w.admit(clock); ok {
		t.Fatal("window reopened early")
	}
	start = start.Add(time.Nanosecond)
	if n, ok := w.admit(clock); !ok || n != 101-len(w.admitted) {
		t.Fatalf("recovery suppressed=%d allowed=%t", n, ok)
	}
	start = start.Add(30 * time.Second)
	for range len(w.admitted) - 1 {
		if n, ok := w.admit(clock); !ok || n != 0 {
			t.Fatalf("repeated suppression count: %d %t", n, ok)
		}
	}
	start = start.Add(30 * time.Second)
	if _, ok := w.admit(clock); !ok {
		t.Fatal("oldest slot did not expire")
	}
	if _, ok := w.admit(clock); ok {
		t.Fatal("later admissions must still occupy their slots")
	}
}

type securityAuditRepo struct {
	*stubAdminManageRepo
	t    *testing.T
	fail bool
}

func (r *securityAuditRepo) RecordRuntimeAuditEvent(ctx context.Context, event *RuntimeAuditEventCreate) error {
	deadline, ok := ctx.Deadline()
	if !ok || time.Until(deadline) > time.Second || ctx.Err() != nil || pkglogger.RequestIDFromContext(ctx) != "server-request" {
		r.t.Fatal("expected a live, bounded audit context correlated to the request")
	}
	if _, ok := GetClaimsFromContext(ctx); ok {
		r.t.Fatal("credentials crossed into the audit context")
	}
	if r.fail {
		return errors.New("test write unavailable")
	}
	return r.stubAdminManageRepo.RecordRuntimeAuditEvent(ctx, event)
}

func TestSecurityAuditRecoveryAndDetachedWrite(t *testing.T) {
	repo := &securityAuditRepo{stubAdminManageRepo: newStubAdminManageRepo(), t: t}
	uc := NewAdminManageUsecase(repo, log.NewStdLogger(io.Discard), nil)
	ctx, cancel := context.WithCancel(pkglogger.WithRequestID(t.Context(), "server-request"))
	ctx = NewContextWithClaims(ctx, &AuthClaims{UserID: 5, SessionKey: "private"})
	cancel()
	for _, window := range []*securityAuditWindow{&uc.securityLimits.password, &uc.securityLimits.denied} {
		record := func() {
			if window == &uc.securityLimits.password {
				uc.RecordLoginAudit(ctx, "admin_login", "a\n\x00bc", 0, 1)
			} else {
				uc.RecordPermissionDenied(ctx, "admin", "audit_logs", 1)
			}
		}
		before := len(repo.auditEvents)
		for range len(window.admitted) + 3 {
			record()
		}
		if len(repo.auditEvents)-before != len(window.admitted) {
			t.Fatal("burst was not capped")
		}
		window.admitted = [len(window.admitted)]time.Time{}
		repo.fail = true
		record()
		repo.fail = false
		record()
		record()
		events := repo.auditEvents[before+len(window.admitted):]
		if len(events) != 2 || events[0].Payload["after"].(map[string]any)["suppressed_count"] != 3 ||
			events[1].Payload["after"].(map[string]any)["suppressed_count"] != nil {
			t.Fatal("suppression count must survive failed persistence and be reported once")
		}
	}
}
