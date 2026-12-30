package biz

import (
	"context"
	"strings"
	"time"
)

const AuditRevokeOtherSessions = "admin_user.sessions.revoke_others"

type loginClientKey struct{}

// WithLoginClient 只保留可读的粗分类。客户端标识可伪造，不参与身份判定、权限或去重。
func WithLoginClient(ctx context.Context, agent string) context.Context {
	var platform, browser string
	switch {
	case strings.Contains(agent, "iPhone"):
		platform = "iPhone"
	case strings.Contains(agent, "iPad"):
		platform = "iPad"
	case strings.Contains(agent, "Android"):
		platform = "Android"
	case strings.Contains(agent, "Windows"):
		platform = "Windows"
	case strings.Contains(agent, "Macintosh"):
		platform = "Mac"
	case strings.Contains(agent, "Linux"):
		platform = "Linux"
	}
	switch {
	case strings.Contains(agent, "MicroMessenger/"):
		browser = "微信"
	case strings.Contains(agent, "SamsungBrowser/"):
		browser = "三星浏览器"
	case strings.Contains(agent, "OPR/"):
		browser = "Opera"
	case strings.Contains(agent, "Edg/"), strings.Contains(agent, "EdgiOS/"), strings.Contains(agent, "EdgA/"):
		browser = "Edge"
	case strings.Contains(agent, "Firefox/"), strings.Contains(agent, "FxiOS/"):
		browser = "Firefox"
	case strings.Contains(agent, "Chrome/"), strings.Contains(agent, "CriOS/"):
		browser = "Chrome"
	case strings.Contains(agent, "Safari/"):
		browser = "Safari"
	}
	if platform != "" && browser != "" {
		platform += " · "
	}
	return context.WithValue(ctx, loginClientKey{}, platform+browser)
}

// AdminLoginSession 是一次登录的展示投影。会话键和凭据版本不进入接口响应。
type AdminLoginSession struct {
	ClientLabel string
	IssuedAt    time.Time
	Current     bool
}

func (uc *AdminManageUsecase) activeSessionClaims(ctx context.Context) (*AuthClaims, error) {
	admin, err := uc.requireActiveAdmin(ctx)
	if err != nil {
		return nil, err
	}
	claims, _ := GetClaimsFromContext(ctx)
	if claims.AuthVersion <= 0 || claims.AuthVersion != admin.AuthVersion {
		return nil, ErrAuthVersionStale
	}
	if strings.TrimSpace(claims.SessionKey) == "" || admin.ID != claims.UserID {
		return nil, ErrSessionNotFound
	}
	return claims, nil
}

func (uc *AdminManageUsecase) ListMySessions(ctx context.Context) (_ []AdminLoginSession, err error) {
	ctx, span := uc.Tracer().Start(ctx, "admin_manage.list_my_sessions")
	defer endBusinessTrace(span, &err)
	claims, err := uc.activeSessionClaims(ctx)
	if err != nil {
		return nil, err
	}
	return uc.repo.ListActiveAdminSessions(ctx, claims)
}

func (uc *AdminManageUsecase) RevokeOtherSessions(ctx context.Context) (_ int, err error) {
	ctx, span := uc.Tracer().Start(ctx, "admin_manage.revoke_other_sessions")
	defer endBusinessTrace(span, &err)
	claims, err := uc.activeSessionClaims(ctx)
	if err != nil {
		return 0, err
	}
	return uc.repo.RevokeOtherAdminSessionsWithAudit(ctx, claims)
}
