package service

import (
	"context"
	"errors"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
)

// A source process describes the document behind a visible follow-up. It
// never supplies a current node, action context, or another task's receipt.
func (d *jsonrpcDispatcher) workflowTaskSourceProcess(ctx context.Context, task *biz.WorkflowTask) *v1.JsonrpcResult {
	if !biz.IsTrustedWorkflowFollowupTask(task) || (task.SourceType != "sales_order" && task.SourceType != "purchase_order") {
		return okData(map[string]any{"source_process": nil})
	}
	spec, _ := biz.WorkflowFollowupSourceSpecFor(task.SourceType)
	if res := d.RequireAdminAnyPermission(ctx, spec.ReadPermissions...); res != nil {
		return res
	}
	if res := d.requireCustomerConfigModulesReadable(ctx, spec.ModuleKey, workflowModuleKeyTasks); res != nil {
		return res
	}
	result := map[string]any{"source": map[string]any{"type": task.SourceType, "id": task.SourceID, "no": *task.SourceNo}}
	if task.SourceType == "purchase_order" {
		approval, err := d.workflowUC.GetPurchaseMaterialApproval(ctx, task)
		if err != nil {
			return d.mapWorkflowError(ctx, err)
		}
		if approval == nil {
			return okData(map[string]any{"source_process": nil})
		}
		result["material_review"] = map[string]any{
			"status": biz.MaterialRequestApproved, "submitted_at": approval.SubmittedAt.Unix(),
			"boss_reviewed_at": approval.BossReviewedAt.Unix(), "finance_reviewed_at": approval.FinanceReviewedAt.Unix(),
		}
		return okData(map[string]any{"source_process": result})
	}

	no, err := d.salesOrderProcessReadbackRefNo(ctx, task.SourceID)
	if err != nil {
		return d.mapCustomerConfigError(ctx, err)
	}
	if *no != *task.SourceNo {
		return d.mapWorkflowError(ctx, biz.ErrWorkflowTaskNotFound)
	}
	key, err := runtimeCustomerKey("")
	if err != nil {
		return d.mapCustomerConfigError(ctx, err)
	}
	instance, nodes, err := d.readSalesOrderAcceptanceProcess(ctx, task.SourceID, *no, key)
	if errors.Is(err, biz.ErrProcessInstanceNotFound) {
		return okData(map[string]any{"source_process": nil})
	}
	if err != nil {
		return d.mapCustomerConfigError(ctx, err)
	}
	result["process_instance"] = map[string]any{
		"id": instance.ID, "process_key": instance.ProcessKey,
		"status": instance.Status, "resolution_kind": workflowStringValue(instance.ResolutionKind),
	}
	steps := make([]any, 0, len(nodes))
	for _, node := range nodes {
		steps = append(steps, map[string]any{
			"id": node.ID, "process_instance_id": node.ProcessInstanceID, "node_key": node.NodeKey,
			"node_type": node.NodeType, "status": node.Status, "attempt": node.Attempt,
			"started_at": optionalTimeUnix(node.StartedAt), "completed_at": optionalTimeUnix(node.CompletedAt),
			"outcome": workflowStringValue(node.Outcome),
		})
	}
	result["nodes"] = steps
	return okData(map[string]any{"source_process": result})
}
