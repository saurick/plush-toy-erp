package data

import (
	"context"
	"slices"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/customerconfigrevision"
	"server/internal/data/model/ent/roleprofile"
	"server/internal/data/model/ent/workpoolmembership"
)

func loadAuditApprovalChanges(ctx context.Context, client *ent.Client, events []biz.RuntimeAuditEvent, customer string) error {
	if customer == "" {
		return nil
	}
	versions := map[int][2]string{}
	ids := []string{}
	for i, e := range events {
		if e.Source != "customer_config" || (e.EventKey != biz.ApprovalSettingsApplyAuditAction && e.EventKey != "customer_config.activate" && e.EventKey != "customer_config.rollback") {
			continue
		}
		target, _ := e.Payload["target"].(map[string]any)
		key, _ := target["key"].(string)
		owner, current, ok := strings.Cut(key, "/")
		after, _ := e.Payload["after"].(map[string]any)
		previous, _ := after["previous_active_revision"].(string)
		if !ok || owner != customer || current == "" || previous == "" {
			continue
		}
		versions[i] = [2]string{previous, current}
		ids = append(ids, previous, current)
	}
	if len(ids) == 0 {
		return nil
	}
	slices.Sort(ids)
	ids = slices.Compact(ids)
	revisions, err := client.CustomerConfigRevision.Query().Where(customerconfigrevision.CustomerKey(customer), customerconfigrevision.RevisionIn(ids...)).Select(customerconfigrevision.FieldRevision, customerconfigrevision.FieldCompiledSnapshot).All(ctx)
	if err != nil {
		return err
	}
	profiles, err := client.RoleProfile.Query().Where(roleprofile.CustomerKey(customer), roleprofile.ConfigRevisionIn(ids...)).Select(roleprofile.FieldConfigRevision, roleprofile.FieldRoleKey, roleprofile.FieldDisplayName).All(ctx)
	if err != nil {
		return err
	}
	roles := map[string]map[string]string{}
	for _, p := range profiles {
		if roles[p.ConfigRevision] == nil {
			roles[p.ConfigRevision] = map[string]string{}
		}
		roles[p.ConfigRevision][p.RoleKey] = p.DisplayName
	}
	memberships, err := client.WorkPoolMembership.Query().Where(workpoolmembership.CustomerKey(customer), workpoolmembership.ConfigRevisionIn(ids...)).Order(ent.Asc(workpoolmembership.FieldPriority, workpoolmembership.FieldRoleKey, workpoolmembership.FieldUserID)).All(ctx)
	if err != nil {
		return err
	}
	members := map[string][]biz.WorkPoolMembershipInput{}
	for _, m := range memberships {
		members[m.ConfigRevision] = append(members[m.ConfigRevision], biz.WorkPoolMembershipInput{PoolKey: m.PoolKey, RoleKey: m.RoleKey, UserID: m.UserID, Enabled: m.Enabled, Strategy: m.Strategy})
	}
	fields := map[string]map[string]string{}
	for _, rev := range revisions {
		details, err := biz.ApprovalAuditFields(rev.CompiledSnapshot, members[rev.Revision], roles[rev.Revision])
		if err != nil {
			return err
		}
		fields[rev.Revision] = details
	}
	for i, pair := range versions {
		before, after := fields[pair[0]], fields[pair[1]]
		if before == nil || after == nil {
			continue
		}
		labels := []string{}
		for key := range before {
			labels = append(labels, key)
		}
		for key := range after {
			labels = append(labels, key)
		}
		slices.Sort(labels)
		if len(labels) == 0 {
			continue
		}
		changes := []any{}
		for _, label := range slices.Compact(labels) {
			left, right := before[label], after[label]
			if left == right {
				continue
			}
			if left == "" {
				left = "未配置"
			}
			if right == "" {
				right = "未配置"
			}
			changes = append(changes, map[string]any{"label": label, "before": left, "after": right})
		}
		events[i].Payload["approval_changes"] = changes
	}
	return nil
}
