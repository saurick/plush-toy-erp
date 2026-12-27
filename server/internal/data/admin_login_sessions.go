package data

import (
	"context"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminsession"
	"server/internal/data/model/ent/predicate"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
)

func activeLogins(current *biz.AuthClaims, now time.Time) predicate.AdminSession {
	return adminsession.And(adminsession.AdminUserID(current.UserID), adminsession.AuthVersion(current.AuthVersion),
		adminsession.RevokedAtIsNil(), adminsession.ExpiresAtGT(now))
}

func (r *adminManageRepo) ListActiveAdminSessions(ctx context.Context, current *biz.AuthClaims) ([]biz.AdminLoginSession, error) {
	rows, err := r.data.postgres.AdminSession.Query().Where(activeLogins(current, time.Now())).
		Select(adminsession.FieldSessionKey, adminsession.FieldIssuedAt, adminsession.FieldClientLabel).
		Order(ent.Desc(adminsession.FieldIssuedAt), ent.Desc(adminsession.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]biz.AdminLoginSession, 1, len(rows)+1)
	for _, row := range rows {
		entry := biz.AdminLoginSession{ClientLabel: row.ClientLabel, IssuedAt: row.IssuedAt, Current: row.SessionKey == current.SessionKey}
		if entry.Current {
			result[0] = entry
		} else {
			result = append(result, entry)
		}
	}
	if !result[0].Current {
		return nil, biz.ErrSessionNotFound
	}
	return result, nil
}

func (r *adminManageRepo) RevokeOtherAdminSessionsWithAudit(ctx context.Context, current *biz.AuthClaims) (int, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { r.rollbackAdminManageTx(ctx, tx) }()
	// 与签发、改密保持相同锁序，再锁本次登录，防止已经退出的一端继续撤销其他登录。
	admin, err := r.loadOperatorForUpdate(ctx, tx, current.UserID)
	if err != nil {
		return 0, err
	}
	if admin.AuthVersion != current.AuthVersion {
		return 0, biz.ErrAuthVersionStale
	}
	query := tx.AdminSession.Query().Where(adminsession.AdminUserID(admin.ID), adminsession.AuthVersion(admin.AuthVersion), adminsession.SessionKeyEQ(current.SessionKey))
	if r.data.sqlDialect == dialect.Postgres {
		query = query.Where(func(q *entsql.Selector) { q.ForUpdate() })
	}
	row, err := query.Only(ctx)
	if ent.IsNotFound(err) {
		return 0, biz.ErrSessionNotFound
	}
	if err != nil {
		return 0, err
	}
	now := time.Now()
	if row.RevokedAt != nil {
		return 0, biz.ErrSessionRevoked
	}
	if !row.ExpiresAt.After(now) {
		return 0, biz.ErrSessionExpired
	}
	const reason = "logout_others"
	count, err := tx.AdminSession.Update().Where(activeLogins(current, now), adminsession.IDNEQ(row.ID)).
		SetRevokedAt(now).SetRevokeReason(reason).Save(ctx)
	if err != nil {
		return 0, err
	}
	if count > 0 {
		event, err := biz.BuildAdminControlAuditEvent(admin, biz.AuditRevokeOtherSessions, "admin_user", admin.ID, admin.Username,
			map[string]any{"revoked_session_count": 0}, map[string]any{"revoked_session_count": count, "session_revoke_reason": reason})
		if err != nil {
			return 0, err
		}
		if err := createRuntimeAuditEventInTx(ctx, tx, event); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	tx = nil
	return count, nil
}
