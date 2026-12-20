package data

import (
	"context"
	"fmt"
	"strconv"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/adminuser"
	"server/internal/data/model/ent/warehouse"
)

// Preserve recorded identities. Old ID-only records can identify the account,
// but the directory name is not a snapshot of its name at the event time.
func resolveAuditIdentities(ctx context.Context, client *ent.Client, events []biz.RuntimeAuditEvent) error {
	accounts := map[int][]map[string]any{}
	warehouses := map[int]string{}
	for _, e := range events {
		actor, _ := e.Payload["actor"].(map[string]any)
		if actor["username"] == nil && actor["display_name"] == nil {
			if id, err := strconv.Atoi(fmt.Sprint(actor["id"])); err == nil && id > 0 {
				accounts[id] = append(accounts[id], actor)
			}
		}
		if e.Source != "admin_manage" {
			continue
		}
		for _, side := range []string{"before", "after"} {
			snapshot, _ := e.Payload[side].(map[string]any)
			for _, id := range auditWarehouseIDs(snapshot) {
				warehouses[id] = ""
			}
		}
	}
	if len(accounts) > 0 {
		ids := make([]int, 0, len(accounts))
		for id := range accounts {
			ids = append(ids, id)
		}
		rows, err := client.AdminUser.Query().Where(adminuser.IDIn(ids...)).Select(adminuser.FieldID, adminuser.FieldUsername, adminuser.FieldDisplayName).All(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			for _, actor := range accounts[row.ID] {
				actor["account_username"] = row.Username
				actor["account_name"] = stringValue(row.DisplayName)
			}
		}
	}
	if len(warehouses) > 0 {
		ids := make([]int, 0, len(warehouses))
		for id := range warehouses {
			ids = append(ids, id)
		}
		rows, err := client.Warehouse.Query().Where(warehouse.IDIn(ids...)).Select(warehouse.FieldID, warehouse.FieldName).All(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			warehouses[row.ID] = row.Name
		}
		for _, e := range events {
			for _, side := range []string{"before", "after"} {
				snapshot, _ := e.Payload[side].(map[string]any)
				names := []any{}
				for _, id := range auditWarehouseIDs(snapshot) {
					name := warehouses[id]
					if name == "" {
						name = "仓库名称未记录"
					}
					names = append(names, name)
				}
				if len(names) > 0 {
					snapshot["warehouse_names"] = names
				}
			}
		}
	}
	return nil
}

func auditWarehouseIDs(snapshot map[string]any) []int {
	var ids []int
	scopes, _ := snapshot["data_scopes"].([]any)
	for _, raw := range scopes {
		scope, _ := raw.(map[string]any)
		if scope["resource_type"] != biz.DataScopeResourceWarehouse {
			continue
		}
		values, _ := scope["resource_ids"].([]any)
		for _, v := range values {
			if id, ok := v.(float64); ok && id > 0 {
				ids = append(ids, int(id))
			}
		}
	}
	return ids
}
