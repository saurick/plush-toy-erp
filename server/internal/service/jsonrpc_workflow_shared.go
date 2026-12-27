package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/errcode"
)

func unknownWorkflowResult(method string) *v1.JsonrpcResult {
	return &v1.JsonrpcResult{
		Code:    errcode.UnknownMethod.Code,
		Message: fmt.Sprintf("未知 workflow 接口 method=%s", method),
	}
}

func (d *jsonrpcDispatcher) mapWorkflowError(ctx context.Context, err error) *v1.JsonrpcResult {
	if result := canceledRequestResult(ctx, err); result != nil {
		return result
	}
	if result := unitQuantityErrorResult(err); result != nil {
		return result
	}
	l := d.log.WithContext(ctx)

	switch {
	case errors.Is(err, biz.ErrProductionWIPPreparedContractDependency):
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该生产单已有工序委外合同。未分配且未执行的合同可先取消。已分配或已投入时请标记受阻，处理后恢复并确认排产"}
	case errors.Is(err, biz.ErrProductionSchedulingCommitted):
		l.Warnf("[workflow] production scheduling rejection blocked classification=business_rule")
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该单已开工或已有领料、发料、入库记录，不能退回排产。请标记受阻，处理后恢复并确认排产"}
	case errors.Is(err, biz.ErrWorkflowTaskSourceGeneratedOnly):
		l.Warnf("[workflow] source-generated task create rejected err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "该任务由业务来源生成，请回到对应业务页面办理"}
	case errors.Is(err, biz.ErrBadParam):
		l.Warnf("[workflow] invalid param err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: errcode.InvalidParam.Message}
	case errors.Is(err, biz.ErrWorkflowTaskNotFound):
		l.Warnf("[workflow] task not found err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceNotFound.Code, Message: "任务不存在"}
	case errors.Is(err, biz.ErrWorkflowTaskExists):
		l.Warnf("[workflow] task exists err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceConflict.Code, Message: "任务编码已存在"}
	case errors.Is(err, biz.ErrWorkflowTaskSettled):
		l.Warnf("[workflow] task settled err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "任务已结束，不能再次变更状态"}
	case errors.Is(err, biz.ErrWorkflowTaskConflict):
		l.Warnf("[workflow] task version conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "任务已被其他人更新，请刷新后重试"}
	case errors.Is(err, biz.ErrWorkflowTaskAssignmentNoop):
		l.Warnf("[workflow] assignment unchanged err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.InvalidParam.Code, Message: "任务处理人没有变化，请重新选择"}
	case errors.Is(err, biz.ErrWorkflowAssigneeIneligible):
		l.Warnf("[workflow] assignee ineligible err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "所选接收人已不可用，请重新选择"}
	case errors.Is(err, biz.ErrIdempotencyConflict):
		l.Warnf("[workflow] idempotency intent conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.IdempotencyConflict.Code, Message: errcode.IdempotencyConflict.Message}
	case errors.Is(err, biz.ErrProcessTaskOwnerRoleNotFound):
		l.Warnf("[workflow] process task owner role not found err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "当前流程节点没有可办理岗位，请联系管理员指定责任岗位后重试"}
	case errors.Is(err, biz.ErrProcessTaskOwnerRoleAmbiguous):
		l.Warnf("[workflow] process task owner role ambiguous err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "当前流程节点匹配到多个办理岗位，请联系管理员明确唯一责任岗位后重试"}
	case errors.Is(err, biz.ErrProcessNodeInstanceConflict):
		return &v1.JsonrpcResult{Code: errcode.ResourceVersionConflict.Code, Message: "关联流程已被其他操作更新，请刷新后核对"}
	case errors.Is(err, biz.ErrProcessInstanceSettled),
		errors.Is(err, biz.ErrProcessNodeInstanceSettled),
		errors.Is(err, biz.ErrProcessNodeInstanceNotActive):
		l.Warnf("[workflow] linked process state conflict err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.BusinessRuleViolation.Code, Message: "关联流程已结束或当前步骤不可办理，请刷新后核对流程进度"}
	case errors.Is(err, biz.ErrWorkflowBusinessStateFound):
		l.Warnf("[workflow] business state exists err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.ResourceConflict.Code, Message: "业务状态快照已存在"}
	default:
		if result := d.processBusinessErrorResult(ctx, err); result != nil {
			return result
		}
		l.Errorf("[workflow] internal err=%v", err)
		return &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}
	}
}

func workflowStateOptionsToAny(items []biz.WorkflowStateOption) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, map[string]any{
			"key":     item.Key,
			"label":   item.Label,
			"summary": item.Summary,
		})
	}
	return out
}

func workflowTasksToAny(items []*biz.WorkflowTask) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, workflowTaskToMap(item))
	}
	return out
}

func workflowTaskToMap(task *biz.WorkflowTask) map[string]any {
	if task == nil {
		return nil
	}
	return map[string]any{
		"id":                       task.ID,
		"task_no":                  task.TaskNo,
		"task_code":                task.TaskCode,
		"task_group":               task.TaskGroup,
		"task_name":                task.TaskName,
		"source_type":              task.SourceType,
		"source_id":                task.SourceID,
		"source_no":                workflowStringValue(task.SourceNo),
		"business_status_key":      workflowStringValue(task.BusinessStatusKey),
		"task_status_key":          task.TaskStatusKey,
		"owner_role_key":           task.OwnerRoleKey,
		"owner_pool_key":           workflowStringValue(task.OwnerPoolKey),
		"required_capability_key":  workflowStringValue(task.RequiredCapabilityKey),
		"config_revision":          workflowStringValue(task.ConfigRevision),
		"process_instance_id":      workflowIntValue(task.ProcessInstanceID),
		"process_node_instance_id": workflowIntValue(task.ProcessNodeInstanceID),
		"assignee_id":              workflowIntValue(task.AssigneeID),
		"priority":                 int(task.Priority),
		"blocked_reason":           workflowStringValue(task.BlockedReason),
		"critical_path":            task.CriticalPath,
		"urge_count":               task.UrgeCount,
		"last_urged_at":            optionalTimeUnix(task.LastUrgedAt),
		"last_urged_by":            workflowIntValue(task.LastUrgedBy),
		"last_urged_by_role_key":   workflowStringValue(task.LastUrgedByRoleKey),
		"escalated_at":             optionalTimeUnix(task.EscalatedAt),
		"escalate_target_role_key": workflowStringValue(task.EscalateTargetRoleKey),
		"due_at":                   optionalTimeUnix(task.DueAt),
		"completed_at":             optionalTimeUnix(task.CompletedAt),
		"payload":                  workflowMapValue(task.Payload),
		"display_context":          workflowTaskDisplayContextToMap(task.DisplayContext),
		"discovery":                workflowTaskDiscoveryToMap(task.Discovery),
		"version":                  task.Version,
		"created_by":               workflowIntValue(task.CreatedBy),
		"updated_by":               workflowIntValue(task.UpdatedBy),
		"created_at":               task.CreatedAt.Unix(),
		"updated_at":               task.UpdatedAt.Unix(),
	}
}

func workflowTaskDisplayContextToMap(context *biz.WorkflowTaskDisplayContext) any {
	if context == nil {
		return nil
	}
	items := make([]any, 0, len(context.Items))
	for _, item := range context.Items {
		items = append(items, map[string]any{
			"kind": item.Kind, "name": item.Name, "code": item.Code,
			"style_no": item.StyleNo, "order_no": item.OrderNo,
			"supplier_item_no": item.SupplierItemNo,
			"product_id":       item.ProductID, "image_attachment_id": item.ImageAttachmentID, "has_product_images": item.HasProductImages,
		})
	}
	return map[string]any{
		"available":         context.Available,
		"source_no":         context.SourceNo,
		"source_line_count": workflowIntValue(context.SourceLineCount),
		"items":             items,
	}
}

func workflowTaskEventsToAny(items []*biz.WorkflowTaskEvent) []any {
	out := make([]any, 0, len(items))
	for _, event := range items {
		if event == nil {
			continue
		}
		out = append(out, map[string]any{
			"id": event.ID, "task_id": event.TaskID, "task_version": workflowIntValue(event.TaskVersion),
			"event_type": event.EventType, "from_status_key": workflowStringValue(event.FromStatusKey),
			"to_status_key": workflowStringValue(event.ToStatusKey), "actor_role_key": workflowStringValue(event.ActorRoleKey),
			"actor_username": event.ActorUsername, "actor_display_name": event.ActorDisplayName,
			"reason": workflowStringValue(event.Reason), "payload": workflowMapValue(event.Payload), "created_at": event.CreatedAt.Unix(),
		})
	}
	return out
}

func workflowProcessTaskContextToMap(processContext *biz.ProcessTaskContext) map[string]any {
	if processContext == nil || processContext.Task == nil || processContext.Instance == nil {
		return nil
	}
	result := map[string]any{
		"source": map[string]any{
			"type": processContext.Instance.BusinessRefType,
			"id":   processContext.Instance.BusinessRefID,
			"no":   workflowStringValue(processContext.Instance.BusinessRefNo),
		},
		"process_instance": workflowProcessInstanceSummaryToMap(processContext.Instance),
		"linked_node":      workflowProcessNodeToMap(processContext.LinkedNode),
		"nodes":            workflowProcessNodesToAny(processContext.Nodes),
		"current_nodes":    workflowProcessNodesToAny(processContext.CurrentNodes),
		"completed_nodes":  workflowProcessNodesToAny(processContext.CompletedNodes),
		"current_responsibilities": workflowProcessResponsibilitiesToAny(
			processContext.CurrentResponsibilities,
		),
	}
	if approvalForm := workflowProcessApprovalFormToMap(processContext.LinkedNode); approvalForm != nil {
		result["approval_form"] = approvalForm
	} else {
		// A typed nil map becomes {} when structpb serializes it. Keep the public
		// JSON-RPC contract explicit: tasks without a formal approval form return null.
		result["approval_form"] = nil
	}
	return result
}

func workflowProcessResponsibilitiesToAny(items []biz.ProcessTaskResponsibility) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, map[string]any{
			"node_instance_id": item.NodeInstanceID,
			"owner_role_key":   item.OwnerRoleKey,
		})
	}
	return out
}

func workflowProcessInstanceSummaryToMap(instance *biz.ProcessInstance) map[string]any {
	if instance == nil {
		return nil
	}
	return map[string]any{
		"id":                instance.ID,
		"process_key":       instance.ProcessKey,
		"process_version":   instance.ProcessVersion,
		"status":            instance.Status,
		"started_at":        instance.StartedAt.Unix(),
		"completed_at":      optionalTimeUnix(instance.CompletedAt),
		"resolution_kind":   workflowStringValue(instance.ResolutionKind),
		"resolution_reason": workflowStringValue(instance.ResolutionReason),
		"resolved_at":       optionalTimeUnix(instance.ResolvedAt),
	}
}

func workflowProcessNodesToAny(nodes []*biz.ProcessNodeInstance) []any {
	out := make([]any, 0, len(nodes))
	for _, node := range nodes {
		if node == nil {
			continue
		}
		out = append(out, workflowProcessNodeToMap(node))
	}
	return out
}

func workflowProcessNodeToMap(node *biz.ProcessNodeInstance) map[string]any {
	if node == nil {
		return nil
	}
	return map[string]any{
		"id":                      node.ID,
		"process_instance_id":     node.ProcessInstanceID,
		"node_key":                node.NodeKey,
		"node_type":               node.NodeType,
		"attempt":                 node.Attempt,
		"status":                  node.Status,
		"version":                 node.Version,
		"owner_pool_key":          workflowStringValue(node.OwnerPoolKey),
		"required_capability_key": workflowStringValue(node.RequiredCapabilityKey),
		"form_profile_key":        workflowStringValue(node.FormProfileKey),
		"action_set_key":          workflowStringValue(node.ActionSetKey),
		"started_at":              optionalTimeUnix(node.StartedAt),
		"completed_at":            optionalTimeUnix(node.CompletedAt),
		"outcome":                 workflowStringValue(node.Outcome),
	}
}

func workflowProcessApprovalFormToMap(node *biz.ProcessNodeInstance) map[string]any {
	if node == nil || node.NodeType != biz.ProcessNodeTypeApproval || node.FormProfileKey == nil {
		return nil
	}
	profileKey := strings.TrimSpace(*node.FormProfileKey)
	switch profileKey {
	case "finance_payment_approval", "inventory_adjustment_approval":
		return map[string]any{
			"profile_key":       profileKey,
			"reason_required":   true,
			"approved_quantity": nil,
		}
	case "production_exception_approval":
		return map[string]any{
			"profile_key":     profileKey,
			"reason_required": true,
			"approved_quantity": map[string]any{
				"required":  false,
				"precision": 20,
				"scale":     6,
			},
		}
	default:
		return nil
	}
}

func workflowBusinessStatesToAny(items []*biz.WorkflowBusinessState) []any {
	out := make([]any, 0, len(items))
	for _, item := range items {
		out = append(out, workflowBusinessStateToMap(item))
	}
	return out
}

func workflowBusinessStateToMap(state *biz.WorkflowBusinessState) map[string]any {
	if state == nil {
		return nil
	}
	return map[string]any{
		"id":                  state.ID,
		"source_type":         state.SourceType,
		"source_id":           state.SourceID,
		"source_no":           workflowStringValue(state.SourceNo),
		"order_id":            workflowIntValue(state.OrderID),
		"batch_id":            workflowIntValue(state.BatchID),
		"business_status_key": state.BusinessStatusKey,
		"owner_role_key":      workflowStringValue(state.OwnerRoleKey),
		"blocked_reason":      workflowStringValue(state.BlockedReason),
		"status_changed_at":   state.StatusChangedAt.Unix(),
		"payload":             workflowMapValue(state.Payload),
		"created_at":          state.CreatedAt.Unix(),
		"updated_at":          state.UpdatedAt.Unix(),
	}
}

func workflowStringValue(value *string) any {
	if value == nil {
		return nil
	}
	return *value
}

func workflowIntValue(value *int) any {
	if value == nil {
		return nil
	}
	return *value
}

func workflowMapValue(value map[string]any) map[string]any {
	if value == nil {
		return map[string]any{}
	}
	return value
}

func getWorkflowStringPtr(m map[string]any, key string) *string {
	if _, ok := m[key]; !ok {
		return nil
	}
	value := strings.TrimSpace(getString(m, key))
	if value == "" {
		return nil
	}
	return &value
}

func getWorkflowPositiveIntPtr(m map[string]any, key string) *int {
	if _, ok := m[key]; !ok {
		return nil
	}
	value := getInt(m, key, 0)
	if value <= 0 {
		return nil
	}
	return &value
}

func getWorkflowPayload(m map[string]any, key string) (map[string]any, bool) {
	raw, ok := m[key]
	if !ok || raw == nil {
		return map[string]any{}, true
	}
	payload, ok := raw.(map[string]any)
	if !ok {
		return nil, false
	}
	return payload, true
}

func getWorkflowPriority(m map[string]any) (int16, bool) {
	value := getInt(m, "priority", 0)
	if value < -32768 || value > 32767 {
		return 0, false
	}
	return int16(value), true
}

func getWorkflowTaskLimit(m map[string]any) int {
	limit := getInt(m, "limit", biz.BusinessListDefaultLimit)
	if limit <= 0 {
		return biz.BusinessListDefaultLimit
	}
	return min(limit, biz.BusinessListMaxLimit)
}

func getWorkflowLimit(m map[string]any) int {
	limit := getInt(m, "limit", 50)
	if limit <= 0 {
		return 50
	}
	if limit > 200 {
		return 200
	}
	return limit
}

func getWorkflowOffset(m map[string]any) int {
	offset := getInt(m, "offset", 0)
	if offset < 0 {
		return 0
	}
	return offset
}

func getWorkflowUnixTimePtr(m map[string]any, key string) (*time.Time, bool) {
	raw, ok := m[key]
	if !ok || raw == nil {
		return nil, true
	}
	const maxPostgresUnixSecond = float64(9224318015999)
	unixValue, ok := raw.(float64)
	if !ok || unixValue <= 0 || unixValue > maxPostgresUnixSecond || math.Trunc(unixValue) != unixValue {
		return nil, false
	}
	value := time.Unix(int64(unixValue), 0)
	return &value, true
}

func workflowTaskDiscoveryToMap(d *biz.WorkflowTaskDiscovery) any {
	if d == nil {
		return nil
	}
	return map[string]any{"stage_key": d.StageKey, "module_key": d.ModuleKey, "chain_key": d.ChainKey, "path": d.Path, "assignee_name": d.AssigneeName}
}
