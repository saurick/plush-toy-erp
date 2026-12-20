package service

import (
	"context"
	"server/internal/biz"
	"server/internal/errcode"
	"testing"
	"time"
)

type handlingChainJSONRPCRepo struct {
	stubWorkflowJSONRPCRepo
	calls  int
	taskID int
	scope  *biz.WorkflowTaskVisibilityScope
	view   biz.WorkflowHandlingChainView
	source string
	ended  *time.Time
}

func (r *handlingChainJSONRPCRepo) GetWorkflowHandlingChain(ctx context.Context, taskID int, view biz.WorkflowHandlingChainView, scope *biz.WorkflowTaskVisibilityScope) (*biz.WorkflowHandlingChain, error) {
	return r.GetWorkflowHandlingChainPage(ctx, taskID, view, scope, 0, "")
}

func (r *handlingChainJSONRPCRepo) GetWorkflowHandlingChainPage(_ context.Context, taskID int, view biz.WorkflowHandlingChainView, scope *biz.WorkflowTaskVisibilityScope, _ int, source string) (*biz.WorkflowHandlingChain, error) {
	r.calls++
	r.taskID = taskID
	r.scope = scope
	r.view = view
	r.source = source
	chain := &biz.WorkflowHandlingChain{Items: []biz.WorkflowHandlingChainItem{{ID: taskID, Name: "检查裁片", Status: "ready", OwnerRoleKey: biz.SalesRoleKey, ExceptionID: 9, ExceptionNo: "EX-9", ExceptionOperationCode: biz.ProductionWIPOperationFabricProcessing}}}
	if r.ended != nil {
		chain.Items[0].Status = "done"
		chain.Items[0].CompletedAt = r.ended
	}
	if view == biz.WorkflowHandlingChainOrderView {
		chain.Sources = []biz.WorkflowHandlingChainSource{{Key: "orders:7", Kind: "sales_order", No: "SO-007"}}
		chain.SourceKey = "orders:7"
	}
	return chain, nil
}

func TestWorkflowHandlingChainEnforcesReadPermissionAndStrictIdentity(t *testing.T) {
	for _, hasRead := range []bool{false, true} {
		admin := workflowJSONRPCAdmin([]string{biz.SalesRoleKey})
		if hasRead {
			admin = workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionWorkflowTaskRead)
		}
		d, _ := workflowWorkbenchTestDispatcher(admin, nil)
		repo := &handlingChainJSONRPCRepo{}
		d.workflowUC = biz.NewWorkflowUsecase(repo)
		for _, params := range []map[string]any{{}, {"task_id": 0}, {"task_id": 1.5}, {"task_id": "1"}, {"task_id": true}, {"task_id": 1, "owner_role_key": "boss"}, {"task_id": 1, "view": "all"}, {"task_id": 1, "view": ""}, {"task_id": 1, "view": true}, {"task_id": 1, "view": nil}, {"task_id": 1, "source_key": "orders:7"}, {"task_id": 1, "view": "order", "source_key": 7}} {
			_, res, err := d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_handling_chain", "chain", mustJSONRPCStruct(t, params))
			want := errcode.PermissionDenied.Code
			if hasRead {
				want = errcode.InvalidParam.Code
			}
			if err != nil || res == nil || res.Code != want {
				t.Fatalf("read=%v params=%v result=%v err=%v", hasRead, params, res, err)
			}
		}
		if repo.calls != 0 {
			t.Fatal("invalid request reached chain reader")
		}
		_, res, err := d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_handling_chain", "chain", mustJSONRPCStruct(t, map[string]any{"task_id": 41}))
		if !hasRead {
			if err != nil || res.Code != errcode.PermissionDenied.Code || repo.calls != 0 {
				t.Fatalf("missing permission=%v %v", res, err)
			}
			continue
		}
		if err != nil || res.Code != errcode.OK.Code || repo.calls != 1 || repo.taskID != 41 || repo.scope == nil || repo.scope.StandaloneAllowAllOwnerRoles || repo.view != biz.WorkflowHandlingChainTaskView {
			t.Fatalf("success=%v err=%v repo=%+v", res, err, repo)
		}
		items := res.Data.AsMap()["items"].([]any)
		if items[0].(map[string]any)["exception_no"] != "EX-9" {
			t.Fatal("exception branch identity lost")
		}
		if end, ok := items[0].(map[string]any)["completed_at"]; !ok || end != nil {
			t.Fatalf("missing completion must be null, got %v", items[0])
		}
		_, res, err = d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_handling_chain", "chain", mustJSONRPCStruct(t, map[string]any{"task_id": 41, "view": "order", "source_key": "orders:7"}))
		if err != nil || res.Code != errcode.OK.Code || repo.view != biz.WorkflowHandlingChainOrderView || repo.scope.StandaloneAllowAllOwnerRoles || repo.source != "orders:7" {
			t.Fatalf("order overview must retain task visibility: %v %v", res, err)
		}
		data := res.Data.AsMap()
		if data["source_key"] != "orders:7" || data["sources"].([]any)[0].(map[string]any)["no"] != "SO-007" {
			t.Fatalf("order source identity lost: %v", data)
		}
		end := time.Unix(1795838400, 0)
		repo.ended = &end
		_, res, err = d.handleWorkflow(workflowJSONRPCAdminContext(), "get_task_handling_chain", "chain", mustJSONRPCStruct(t, map[string]any{"task_id": 41}))
		if err != nil || res.Code != errcode.OK.Code || res.Data.AsMap()["items"].([]any)[0].(map[string]any)["completed_at"] != float64(end.Unix()) {
			t.Fatalf("expected completion in Unix seconds: %v %v", res, err)
		}
	}
}
