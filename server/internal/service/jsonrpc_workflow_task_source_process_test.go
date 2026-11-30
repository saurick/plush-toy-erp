package service

import (
	"context"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"
)

type purchaseMaterialProcessTestRepo struct {
	stubWorkflowJSONRPCRepo
	calls int
}

func (r *purchaseMaterialProcessTestRepo) GetWorkflowPurchaseMaterialApproval(_ context.Context, id int) (*biz.WorkflowPurchaseMaterialApproval, error) {
	r.calls++
	if id != 71 {
		return nil, biz.ErrWorkflowTaskNotFound
	}
	return &biz.WorkflowPurchaseMaterialApproval{
		PurchaseOrderNo: "PO-071", SubmittedAt: time.Unix(1800000000, 0),
		BossReviewedAt: time.Unix(1800002000, 0), FinanceReviewedAt: time.Unix(1800003000, 0),
	}, nil
}

func TestWorkflowTaskSourceProcessChecksTaskAndPurchaseSourceVisibility(t *testing.T) {
	t.Setenv("ERP_CUSTOMER_KEY", "")
	const permission = biz.PermissionWorkflowTaskRead
	config := workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled")
	d, _ := workflowWorkbenchTestDispatcher(workflowJSONRPCAdmin([]string{biz.PurchaseRoleKey}, permission, biz.PermissionPurchaseOrderRead), config)
	creator, sourceNo := 9, "PO-071"
	task := &biz.WorkflowTask{ID: 42, TaskCode: "FOLLOWUP-0123456789abcdef0123456789abcdef01234567", TaskGroup: biz.WorkflowFollowupTaskGroup,
		SourceType: "purchase_order", SourceID: 71, SourceNo: &sourceNo, CreatedBy: &creator, OwnerRoleKey: biz.PurchaseRoleKey}
	repo := &purchaseMaterialProcessTestRepo{stubWorkflowJSONRPCRepo: stubWorkflowJSONRPCRepo{currentTask: task}}
	d.workflowUC = biz.NewWorkflowUsecase(repo)
	params := mustJSONRPCStruct(t, map[string]any{"task_id": 42, "scope": "source"})
	_, result, err := d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "source-process", params)
	if err != nil || result.Code != errcode.OK.Code || repo.calls != 1 {
		t.Fatalf("wanted visible purchase process, got %v %v", result, err)
	}
	actual := result.Data.AsMap()["source_process"].(map[string]any)
	source, review := actual["source"].(map[string]any), actual["material_review"].(map[string]any)
	if len(actual) != 2 || source["id"] != float64(71) || source["no"] != sourceNo || len(review) != 4 || review["finance_reviewed_at"] != float64(1800003000) {
		t.Fatalf("unexpected purchase process projection: %v", actual)
	}
	for _, admin := range []*biz.AdminUser{
		workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, permission, biz.PermissionPurchaseOrderRead),
		workflowJSONRPCAdmin([]string{biz.PurchaseRoleKey}, permission),
	} {
		d.adminReader = stubAdminAccountReader{admin: admin}
		_, denied, err := d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_process_context", "source-denied", params)
		if err != nil || denied.Code != errcode.PermissionDenied.Code || repo.calls != 1 {
			t.Fatalf("source process read crossed an authorization boundary: %v %v", denied, err)
		}
	}
}

func TestWorkflowTaskSalesOrderSourceReadsClosedHistoryAndReportsNodeOutcomes(t *testing.T) {
	t.Setenv("ERP_CUSTOMER_KEY", "demo")
	ctx := workflowJSONRPCAdminContext()
	creator, sourceNo := 9, "SO-071"
	d, _ := workflowWorkbenchTestDispatcher(workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead, biz.PermissionSalesOrderRead), workflowCustomerConfigUCWithWorkflowTasksState(t, "enabled"))
	task := &biz.WorkflowTask{ID: 42, TaskCode: "FOLLOWUP-0123456789abcdef0123456789abcdef01234567", TaskGroup: biz.WorkflowFollowupTaskGroup,
		SourceType: "sales_order", SourceID: 71, SourceNo: &sourceNo, CreatedBy: &creator, OwnerRoleKey: biz.SalesRoleKey}
	d.workflowUC = biz.NewWorkflowUsecase(&stubWorkflowJSONRPCRepo{currentTask: task})
	repo := newServiceProcessRuntimeRepo()
	repo.processes[19] = &biz.ProcessInstance{
		ID: 19, ProcessKey: biz.ProcessKeySalesOrderAcceptance, BusinessRefType: "sales_order", BusinessRefID: 71, BusinessRefNo: &sourceNo,
		ModuleContractSnapshot: map[string]any{"customer_key": "demo"}, Status: biz.ProcessStatusCompleted,
	}
	skipped, rejected := biz.SalesOrderOutcomeApprovalExempted, "rejected"
	repo.nodes[33] = &biz.ProcessNodeInstance{ID: 33, ProcessInstanceID: 19, NodeKey: "resolve_order_acceptance_policy", Status: biz.ProcessNodeStatusCompleted, Outcome: &skipped}
	repo.nodes[34] = &biz.ProcessNodeInstance{ID: 34, ProcessInstanceID: 19, NodeKey: "order_approval", Status: biz.ProcessNodeStatusCompleted, Outcome: &rejected}
	repo.nodesByProcess[19] = []int{33, 34}
	d.processRuntimeUC = biz.NewProcessRuntimeUsecase(repo, nil)
	params := mustJSONRPCStruct(t, map[string]any{"task_id": 42, "scope": "source"})
	for _, state := range []string{biz.SalesOrderStatusClosed, biz.SalesOrderStatusCanceled} {
		t.Run(state, func(t *testing.T) {
			order := &biz.SalesOrder{ID: 71, OrderNo: sourceNo, LifecycleStatus: state}
			d.salesOrderUC = biz.NewSalesOrderUsecase(&customerConfigSalesOrderSourceRepoStub{order: order})
			_, result, err := d.handleWorkflow(ctx, "get_task_process_context", "sales-history", params)
			if err != nil || result.Code != errcode.OK.Code {
				t.Fatalf("wanted sales order history, got %v %v", result, err)
			}
			actual := result.Data.AsMap()["source_process"].(map[string]any)
			nodes := actual["nodes"].([]any)
			if nodes[0].(map[string]any)["outcome"] != skipped || nodes[1].(map[string]any)["outcome"] != rejected {
				t.Fatalf("sales order node outcomes get lost: %v", nodes)
			}
			if _, err := d.salesOrderProcessSourceRefNo(ctx, 71); err != biz.ErrSourceOrderStateInvalid {
				t.Fatalf("ended order passed the start gate: %v", err)
			}
			order.OrderNo = "SO-UNRELATED"
			_, mismatched, err := d.handleWorkflow(ctx, "get_task_process_context", "sales-mismatched", params)
			if err != nil || mismatched.Code != errcode.ResourceNotFound.Code {
				t.Fatalf("sales source code mismatch was not rejected: %v %v", mismatched, err)
			}
		})
	}
}
