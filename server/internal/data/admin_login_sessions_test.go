package data

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/conf"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/runtimeauditevent"

	"github.com/go-kratos/kratos/v2/log"
	"golang.org/x/crypto/bcrypt"
)

func TestAdminLoginSessionsKeepThisLoginOnly(t *testing.T) {
	fx := newAdminManageAtomicFixture(t)
	logger := log.NewStdLogger(io.Discard)
	config := &conf.Data{Auth: &conf.Data_Auth{JwtSecret: "login-session-isolated-test-secret", JwtExpireSeconds: 3600}}
	auth := biz.NewAdminAuthUsecase(NewAdminAuthRepo(fx.repo.data, logger), NewAdminTokenGenerator(config, logger), NewAdminTokenParser(config), nil, logger, nil)
	uc := biz.NewAdminManageUsecase(fx.repo, logger, nil)
	hash, err := bcrypt.GenerateFromPassword([]byte("demo-session-pass"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	login := func(a *ent.AdminUser, ua string) string {
		t.Helper()
		fx.client.AdminUser.UpdateOneID(a.ID).SetPasswordHash(string(hash)).ExecX(fx.ctx)
		token, _, _, err := auth.Login(biz.WithLoginClient(fx.ctx, ua), a.Username, "demo-session-pass")
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	thisLogin := login(fx.target, "iPhone Sensitive-UA/9 Safari/605.1")
	other := login(fx.target, "Macintosh Chrome/131 Safari/605.1")
	unrelated := login(fx.operator, "Android")
	claims, _, err := auth.Authenticate(fx.ctx, thisLogin)
	if err != nil {
		t.Fatal(err)
	}
	ctx := biz.NewContextWithClaims(fx.ctx, claims)
	for _, key := range []string{"old-version", "expired", "revoked", "historical"} {
		row := fx.client.AdminSession.Create().SetSessionKey(key).SetAdminUserID(fx.target.ID).SetAuthVersion(claims.AuthVersion).SetIssuedAt(time.Now().Add(-2 * time.Hour)).SetExpiresAt(time.Now().Add(time.Hour))
		switch key {
		case "old-version":
			row.SetAuthVersion(claims.AuthVersion + 1)
		case "expired":
			row.SetExpiresAt(time.Now().Add(-time.Hour))
		case "revoked":
			row.SetRevokedAt(time.Now()).SetRevokeReason("logout")
		}
		row.SaveX(ctx)
	}
	items, err := uc.ListMySessions(ctx)
	if err != nil || len(items) != 3 || !items[0].Current || items[0].ClientLabel != "iPhone · Safari" || items[1].ClientLabel != "Mac · Chrome" || items[2].ClientLabel != "" {
		t.Fatalf("wrong login projection: %+v, %v", items, err)
	}
	for _, want := range []int{2, 0} {
		if count, err := uc.RevokeOtherSessions(ctx); err != nil || count != want {
			t.Fatalf("revoked=%d want=%d err=%v", count, want, err)
		}
	}
	for _, token := range []string{thisLogin, unrelated} {
		if _, _, err := auth.Authenticate(ctx, token); err != nil {
			t.Fatal("current or unrelated login revoked", err)
		}
	}
	if _, _, err := auth.Authenticate(ctx, other); !errors.Is(err, biz.ErrSessionRevoked) {
		t.Fatal("other login is still usable", err)
	}
	items, err = uc.ListMySessions(ctx)
	if err != nil || len(items) != 1 || !items[0].Current {
		t.Fatal("readback failed", err)
	}
	event := fx.client.RuntimeAuditEvent.Query().Where(runtimeauditevent.EventKey(biz.AuditRevokeOtherSessions)).OnlyX(ctx)
	assertAdminAuditSessionRevocation(t, event, 2, "logout_others", []string{thisLogin, other, claims.SessionKey, "Sensitive-UA", "Safari"})
	for _, row := range fx.client.AdminSession.Query().AllX(ctx) {
		if (row.SessionKey == "old-version" || row.SessionKey == "expired") && row.RevokedAt != nil {
			t.Fatal("inactive row changed")
		}
		if row.SessionKey == "revoked" && (row.RevokeReason == nil || *row.RevokeReason != "logout") {
			t.Fatal("prior reason changed")
		}
	}
}

func TestRevokeOtherSessionsRejectsStaleAndRollsBack(t *testing.T) {
	for _, tc := range []string{"expired", "revoked", "foreign", "stale", "disabled", "audit"} {
		t.Run(tc, func(t *testing.T) {
			fx := newAdminManageAtomicFixture(t)
			claims := &biz.AuthClaims{Role: biz.RoleAdmin, UserID: fx.target.ID, AuthVersion: fx.target.AuthVersion, SessionKey: "caller"}
			create := func(key string) *ent.AdminSessionCreate {
				return fx.client.AdminSession.Create().SetSessionKey(key).SetAdminUserID(fx.target.ID).SetAuthVersion(fx.target.AuthVersion).SetIssuedAt(time.Now().Add(-time.Hour)).SetExpiresAt(time.Now().Add(time.Hour))
			}
			other := create("other").SaveX(fx.ctx)
			current := create("caller")
			want := errors.New("audit failure")
			switch tc {
			case "expired":
				current.SetExpiresAt(time.Now())
				want = biz.ErrSessionExpired
			case "revoked":
				current.SetRevokedAt(time.Now())
				want = biz.ErrSessionRevoked
			case "foreign":
				current.SetAdminUserID(fx.operator.ID)
				want = biz.ErrSessionNotFound
			case "stale":
				claims.AuthVersion++
				want = biz.ErrAuthVersionStale
			case "disabled":
				fx.client.AdminUser.UpdateOneID(fx.target.ID).SetDisabled(true).ExecX(fx.ctx)
				want = biz.ErrUserDisabled
			case "audit":
				fx.client.RuntimeAuditEvent.Use(func(next ent.Mutator) ent.Mutator {
					return ent.MutateFunc(func(context.Context, ent.Mutation) (ent.Value, error) { return nil, want })
				})
			}
			current.SaveX(fx.ctx)
			count, err := fx.repo.RevokeOtherAdminSessionsWithAudit(fx.ctx, claims)
			if count != 0 || !errors.Is(err, want) {
				t.Fatalf("count=%d err=%v want=%v", count, err, want)
			}
			if fx.client.AdminSession.GetX(fx.ctx, other.ID).RevokedAt != nil || fx.client.RuntimeAuditEvent.Query().CountX(fx.ctx) != 0 {
				t.Fatal("partial revocation or audit")
			}
		})
	}
}
