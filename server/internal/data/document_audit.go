package data

import (
	"context"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
)

// Only mutations without a domain transition receipt use this evidence. The
// caller owns the transaction and has already checked replay and row counts.
// Amounts, stock movements and settlement facts stay in their own ledgers.
func recordDocumentTransition(ctx context.Context, client *ent.Client, kind string, id int, action, before, after string, actorID int, reason string, lineIDs ...int) error {
	if id <= 0 || (before == after && action != "receive_more") || after == "" || !biz.DocumentAuditActionAllowed(kind, action) {
		return biz.ErrBadParam
	}
	actor := map[string]any{}
	if admin, ok := biz.GetCurrentAdminFromContext(ctx); ok && (actorID == 0 || actorID == admin.ID) {
		actorID = admin.ID
		actor["username"] = admin.Username
		actor["display_name"] = admin.DisplayName
	} else if claims, ok := biz.GetClaimsFromContext(ctx); ok && claims.IsAdmin() && actorID == 0 {
		actorID = claims.UserID
	}
	if actorID > 0 {
		actor["id"] = actorID
	}
	payload := map[string]any{"actor": actor, "target": map[string]any{"type": kind, "id": id}, "from_status": before, "to_status": after}
	if len(lineIDs) > 0 {
		payload["line_ids"] = lineIDs
	}
	if reason = strings.TrimSpace(reason); reason != "" {
		payload["reason"] = reason
	}
	return appendRuntimeAudit(ctx, client, &biz.RuntimeAuditEventCreate{
		Source: biz.BusinessAuditSource, EventType: kind, EventKey: action, Payload: payload,
	})
}
