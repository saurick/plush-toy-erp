package biz

import (
	"fmt"
	"strings"
)

// Compare immutable configuration inputs, never today's effective assignees.
func ApprovalAuditFields(snapshot map[string]any, members []WorkPoolMembershipInput, roles map[string]string) (map[string]string, error) {
	configured := approvalSettingsEnabledMap(snapshot)
	conditions, err := approvalConditionsFromSnapshot(snapshot)
	if err != nil {
		return nil, err
	}
	fields := map[string]string{}
	for _, item := range approvalSettingCatalog {
		if !item.Configurable {
			continue
		}
		enabled, ok := configured[item.Key]
		if !ok {
			continue
		}
		if !enabled {
			fields[item.Label] = "停用"
			continue
		}
		rule := conditions[item.Key]
		parts := []string{"全部审批"}
		if rule.Mode == ApprovalConditionAmount {
			parts[0] = "金额 ≥ " + rule.Amount + " " + rule.Currency
		}
		for _, m := range members {
			if !m.Enabled || m.PoolKey != item.PoolKey {
				continue
			}
			role := roles[m.RoleKey]
			if role == "" {
				role = "岗位名称未记录"
			}
			if m.UserID > 0 {
				role += fmt.Sprintf("（账号 #%d）", m.UserID)
			}
			strategy := map[string]string{ApprovalMemberStrategyPrimary: "主办", ApprovalMemberStrategyBackup: "备用", ApprovalMemberStrategyEscalation: "升级"}[m.Strategy]
			parts = append(parts, strategy+" "+role)
		}
		fields[item.Label] = strings.Join(parts, " · ")
	}
	return fields, nil
}
