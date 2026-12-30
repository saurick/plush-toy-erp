package service

import (
	"context"
	"errors"
	"slices"
	"strings"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

type documentReader struct {
	customer    string
	admin       *biz.AdminUser
	permissions []string
	warehouses  biz.WarehouseDataScope
}

func (d *jsonrpcDispatcher) currentDocumentReader(ctx context.Context) (documentReader, *v1.JsonrpcResult) {
	var reader documentReader
	permissions, res := d.CurrentAdminPermissions(ctx)
	if res != nil {
		return reader, res
	}
	admin, res := d.CurrentAdmin(ctx)
	if res != nil {
		return reader, res
	}
	scope, res := d.currentWarehouseDataScope(ctx)
	if res != nil {
		return reader, res
	}
	customer, err := runtimeCustomerKey("")
	if err != nil {
		return reader, d.mapCustomerConfigError(ctx, err)
	}
	return documentReader{customer, admin, permissions, scope}, nil
}

func (d *jsonrpcDispatcher) auditDocumentAccess(ctx context.Context) (biz.DocumentAuditAccess, *v1.JsonrpcResult) {
	if d.customerConfigUC == nil {
		return biz.DocumentAuditAccess{}, nil
	}
	r, res := d.currentDocumentReader(ctx)
	if res != nil {
		return biz.DocumentAuditAccess{}, res
	}
	access, err := d.customerConfigUC.DocumentAuditScope(ctx, r.customer, r.admin, r.permissions, r.warehouses)
	if err != nil {
		return biz.DocumentAuditAccess{}, d.mapCustomerConfigError(ctx, err)
	}
	return access, nil
}

func (d *jsonrpcDispatcher) documentHistoryFilter(ctx context.Context, kind string, id, offset int) (biz.RuntimeAuditEventListFilter, *v1.JsonrpcResult) {
	if d.customerConfigUC == nil {
		return biz.RuntimeAuditEventListFilter{}, &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	}
	r, res := d.currentDocumentReader(ctx)
	if res != nil {
		return biz.RuntimeAuditEventListFilter{}, res
	}
	filter, err := d.customerConfigUC.DocumentHistoryFilter(ctx, r.customer, r.admin, r.permissions, r.warehouses, kind, id, offset)
	if err != nil {
		return biz.RuntimeAuditEventListFilter{}, d.mapCustomerConfigError(ctx, err)
	}
	return filter, nil
}

// Document readers get only the evidence for the selected object. System
// event IDs, directory IDs and the control-plane payload stay in audit.
func documentHistoryEventsToAny(items []biz.RuntimeAuditEvent) []any {
	rows := make([]any, 0, len(items))
	for _, e := range items {
		actor, _ := e.Payload["actor"].(map[string]any)
		name, current := "", false
		for _, key := range []string{"display_name", "username", "account_name", "account_username"} {
			if v, ok := actor[key].(string); ok && strings.TrimSpace(v) != "" {
				name, current = v, strings.HasPrefix(key, "account_")
				break
			}
		}
		rows = append(rows, map[string]any{
			"event_key": e.EventKey, "action_label": e.ActionLabel, "created_at": e.CreatedAt.Unix(),
			"actor_name": name, "actor_current": current, "origin": e.Payload["origin"],
			"from_status": e.Payload["from_status"], "to_status": e.Payload["to_status"],
			"reason": e.Payload["reason"], "references": e.Payload["references"],
		})
	}
	return rows
}

func checkAuditFilter(pm map[string]any, filter *biz.RuntimeAuditEventListFilter) *v1.JsonrpcResult {
	for _, key := range []string{"focus", "source", "target_type", "target_key", "actor_key", "event_key", "event_type", "risk_level", "keyword"} {
		if raw, ok := pm[key]; ok {
			if v, valid := raw.(string); !valid || len([]rune(v)) > 256 {
				return invalidParamResult()
			}
		}
	}
	filter.Focus = strings.TrimSpace(filter.Focus)
	if !biz.IsAuditFocus(filter.Focus) || !slices.Contains([]string{"", "normal", "warning", "high"}, filter.RiskLevel) || (!filter.CreatedTo.IsZero() && filter.CreatedFrom.After(filter.CreatedTo)) {
		return invalidParamResult()
	}
	if _, exists := pm["document_id"]; exists {
		id, ok := getRequiredJSONRPCPositiveInt(pm, "document_id")
		if !ok || filter.Source != biz.BusinessAuditSource || filter.TargetType == "" {
			return invalidParamResult()
		}
		filter.DocumentID = id
	}
	if filter.Source == biz.BusinessAuditSource {
		if len(filter.Access.Types) == 0 || filter.TargetType != "" && !slices.Contains(filter.Access.Types, filter.TargetType) {
			return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
		}
		if filter.EventType != "" || filter.EventKey != "" && !slices.ContainsFunc(filter.Access.Types, func(kind string) bool {
			return (filter.TargetType == "" || filter.TargetType == kind) && biz.DocumentAuditActionAllowed(kind, filter.EventKey)
		}) {
			return invalidParamResult()
		}
	}
	return nil
}

func (d *jsonrpcDispatcher) auditSensitiveRead(ctx context.Context, action string, id, count int) *v1.JsonrpcResult {
	admin, res := d.CurrentAdmin(ctx)
	if res != nil {
		return res
	}
	if err := d.adminManageUC.RecordSensitiveRead(ctx, admin, biz.SensitiveRead{Action: action, ID: id, Count: count}); err != nil {
		d.log.WithContext(ctx).Errorf("[audit] cannot record authorized read action=%s", action)
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
	return nil
}

// Only expose presentation fields. Stored markers, request context and the
// complete policy/command payload are not part of an audit-list response.
func auditViewPayload(event biz.RuntimeAuditEvent) map[string]any {
	out := map[string]any{}
	allowed := map[string][]string{
		"actor":  {"id", "username", "display_name", "role_key", "account_name", "account_username"},
		"target": {"type", "id", "key", "name", "display_name", "username", "no", "order_no", "document_no", "code"},
		"before": auditSnapshotFields, "after": auditSnapshotFields,
	}
	if event.Source == biz.MasterAuditSource {
		fields := biz.MasterAuditFields(event.EventType)
		allowed = map[string][]string{"actor": {"id"}, "target": {"type", "id", "key", "name"}, "before": fields, "after": fields}
	} else if event.Source == "admin_manage" && strings.HasPrefix(event.EventKey, "payment_method.") {
		fields := []string{"method", "is_active", "has_been_used", "version"}
		allowed["before"], allowed["after"] = fields, fields
	}
	if event.Source == "sensitive_access" {
		switch event.EventKey {
		case biz.AuditListExport, biz.AuditOperationalListExport:
			allowed = map[string][]string{"actor": {"id"}, "target": {"type", "name"}, "after": {"export_key", "record_label", "row_count", "column_count", "filename", "scope"}}
		case biz.AuditTemplatePDF:
			allowed = map[string][]string{"actor": {"id"}, "target": {"type", "name"}, "after": {"template_key", "pdf_bytes"}}
		}
	}
	if event.Source == biz.SecurityAuditSource {
		// Directory enrichment can contain a phone number as a username.
		allowed = map[string][]string{
			"actor": {"id"}, "target": {"type", "key"}, "after": securityAuditSnapshotFields,
		}
	}
	for key, fields := range allowed {
		value, ok := event.Payload[key].(map[string]any)
		if !ok {
			continue
		}
		dst := map[string]any{}
		for _, field := range fields {
			if v, exists := value[field]; exists {
				if event.Source == biz.MasterAuditSource && (key == "before" || key == "after") {
					v = biz.MasterAuditValue(field, v)
				}
				dst[field] = v
			}
		}
		if slices.Contains(fields, "primary_menu_paths") && (key == "before" || key == "after") {
			for _, list := range []string{"primary_menu_paths", "secondary_menu_paths"} {
				if paths, ok := value[list].([]any); ok {
					names := []any{}
					for _, path := range paths {
						label := "未登记页面"
						for _, menu := range biz.BuiltinAdminMenus() {
							if menu.Path == path {
								label = menu.Label
								break
							}
						}
						names = append(names, label)
					}
					dst[list] = names
				}
			}
		}
		out[key] = dst
	}
	if action, ok := event.Payload["action"].(string); ok {
		out["action"] = action
	}
	if event.Source == "customer_config" {
		if changes, ok := event.Payload["approval_changes"]; ok {
			out["approval_changes"] = changes
		}
	}
	if event.Source == biz.BusinessAuditSource {
		for _, key := range []string{"document_label", "origin", "from_status", "to_status", "reason", "references"} {
			if v, ok := event.Payload[key]; ok {
				out[key] = v
			}
		}
	}
	if event.Source == "sensitive_access" {
		out["record_count"] = event.Payload["record_count"]
	}
	return out
}

var securityAuditSnapshotFields = []string{"login_method", "account_hint", "rpc_method", "result_code", "suppressed_count"}

var auditSnapshotFields = []string{"account_status", "disabled", "is_super_admin", "name", "display_name", "phone", "role_type", "role_keys", "permission_keys", "data_scopes", "warehouse_names", "primary_menu_paths", "secondary_menu_paths", "navigation_mode", "password_reset", "password_changed", "reset_to_default", "reset_to_temporary", "revoked_session_count", "status_reason", "previous_active_revision", "rollback_target_revision", "status", "version"}

func (d *jsonrpcDispatcher) recordListExport(ctx context.Context, pm map[string]any) *v1.JsonrpcResult {
	if res := rejectUnknownAdminParams(pm, "export_key", "scope", "filename", "row_count", "column_count"); res != nil {
		return res
	}
	key, validKey := pm["export_key"].(string)
	filename, validName := pm["filename"].(string)
	rows, validRows := getRequiredJSONRPCPositiveInt(pm, "row_count")
	columns, validColumns := getRequiredJSONRPCPositiveInt(pm, "column_count")
	scope, validScope := pm["scope"].(string)
	if !validKey || !validName || !validRows || !validColumns || (pm["scope"] != nil && !validScope) {
		return invalidParamResult()
	}
	var permissions []string
	var res *v1.JsonrpcResult
	if key == "audit-logs-export" {
		permissions, res = d.CurrentAdminPermissions(ctx)
	} else {
		permissions, res = d.CurrentEffectiveAdminPermissions(ctx)
	}
	if res != nil {
		return res
	}
	read, err := biz.ListExportRead(key, scope, filename, rows, columns, permissions)
	if errors.Is(err, biz.ErrForbidden) {
		return &v1.JsonrpcResult{Code: errcode.PermissionDenied.Code, Message: errcode.PermissionDenied.Message}
	}
	if err != nil {
		return invalidParamResult()
	}
	admin, res := d.CurrentAdmin(ctx)
	if res != nil {
		return res
	}
	if err := d.adminManageUC.RecordSensitiveRead(ctx, admin, read); err != nil {
		d.log.WithContext(ctx).Errorf("[audit] cannot record list export action=%s", read.Action)
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
	return okData(map[string]any{"recorded": true})
}
