package service

import (
	"context"
	"io"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"

	"github.com/go-kratos/kratos/v2/log"
	"google.golang.org/protobuf/types/known/structpb"
)

func (r *memAdminManageRepoForData) ListActiveAdminSessions(_ context.Context, c *biz.AuthClaims) ([]biz.AdminLoginSession, error) {
	if c.UserID != 1 || c.SessionKey != "current" {
		return nil, biz.ErrSessionNotFound
	}
	return r.loginSessions, nil
}

func (r *memAdminManageRepoForData) RevokeOtherAdminSessionsWithAudit(ctx context.Context, c *biz.AuthClaims) (int, error) {
	sessions, err := r.ListActiveAdminSessions(ctx, c)
	if err != nil {
		return 0, err
	}
	if len(sessions) == 0 {
		return 0, biz.ErrSessionNotFound
	}
	r.loginSessions = sessions[:1]
	return len(sessions) - 1, nil
}

func TestAdminLoginSessionContracts(t *testing.T) {
	repo := newMemAdminManageRepoForData()
	repo.admins[1] = &biz.AdminUser{ID: 1, Username: "employee", AuthVersion: 2}
	repo.loginSessions = []biz.AdminLoginSession{{ClientLabel: "iPhone · Safari", Current: true, IssuedAt: time.Unix(1798248000, 0)}, {IssuedAt: time.Unix(1798244400, 0)}}
	logger := log.NewStdLogger(io.Discard)
	d := &jsonrpcDispatcher{log: log.NewHelper(logger), adminReader: repo, adminManageUC: biz.NewAdminManageUsecase(repo, logger, nil)}
	ctx := func(role biz.Role, session string, version int64) context.Context {
		return biz.NewContextWithClaims(context.Background(), &biz.AuthClaims{UserID: 1, Role: role, SessionKey: session, AuthVersion: version})
	}
	call := func(c context.Context, method string, params map[string]any, want int32) map[string]any {
		t.Helper()
		p, err := structpb.NewStruct(params)
		if err != nil {
			t.Fatal(err)
		}
		_, res, err := d.handleAdmin(c, method, "session-test", p)
		if err != nil || res == nil || res.Code != want {
			t.Fatalf("%s: result=%v error=%v want=%d", method, res, err, want)
		}
		if res.Data == nil {
			return nil
		}
		return res.Data.AsMap()
	}
	current := ctx(biz.RoleAdmin, "current", 2)
	for _, method := range []string{"list_my_sessions", "revoke_other_sessions"} {
		call(context.Background(), method, nil, errcode.AuthRequired.Code)
		call(ctx(biz.RolePartner, "current", 2), method, nil, errcode.AdminRequired.Code)
		call(ctx(biz.RoleAdmin, "current", 1), method, nil, errcode.AuthCredentialsChanged.Code)
		call(ctx(biz.RoleAdmin, "", 2), method, nil, errcode.AuthInvalid.Code)
		call(ctx(biz.RoleAdmin, "invalid", 2), method, nil, errcode.AuthInvalid.Code)
		for _, key := range []string{"id", "admin_user_id", "session_key", "auth_version"} {
			call(current, method, map[string]any{key: 1}, errcode.InvalidParam.Code)
		}
	}
	list := call(current, "list_my_sessions", nil, errcode.OK.Code)
	items := list["sessions"].([]any)
	if len(list) != 1 || len(items) != 2 {
		t.Fatal("unexpected list shape or a rejected call modified sessions")
	}
	first, other := items[0].(map[string]any), items[1].(map[string]any)
	if len(first) != 3 || first["current"] != true || first["issued_at"] != float64(1798248000) || first["client_label"] != "iPhone · Safari" || len(other) != 3 || other["current"] != false || other["client_label"] != "" {
		t.Fatal("invalid public projection")
	}
	for _, want := range []float64{1, 0} {
		result := call(current, "revoke_other_sessions", nil, errcode.OK.Code)
		if len(result) != 1 || result["revoked_session_count"] != want {
			t.Fatal("unexpected revoked count")
		}
	}
	if len(call(current, "list_my_sessions", nil, errcode.OK.Code)["sessions"].([]any)) != 1 {
		t.Fatal("current login not retained")
	}
}
