package data

import (
	"context"
	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/engineeringmaterialrequest"
	"server/internal/data/model/ent/purchaseorder"
)

var _ biz.WorkflowPurchaseMaterialApprovalReader = (*workflowRepo)(nil)

func (r *workflowRepo) GetWorkflowPurchaseMaterialApproval(ctx context.Context, id int) (*biz.WorkflowPurchaseMaterialApproval, error) {
	order, err := r.data.postgres.PurchaseOrder.Query().Where(purchaseorder.ID(id)).
		Select(purchaseorder.FieldPurchaseOrderNo, purchaseorder.FieldEngineeringMaterialRequestID).
		WithEngineeringMaterialRequest(func(query *ent.EngineeringMaterialRequestQuery) {
			query.Select(engineeringmaterialrequest.FieldStatus, engineeringmaterialrequest.FieldSubmittedAt,
				engineeringmaterialrequest.FieldBossReviewedAt, engineeringmaterialrequest.FieldFinanceReviewedAt)
		}).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, biz.ErrWorkflowTaskNotFound
	}
	if err != nil {
		return nil, err
	}
	request := order.Edges.EngineeringMaterialRequest
	if request == nil {
		return nil, nil
	}
	if request.Status != biz.MaterialRequestApproved || request.SubmittedAt.IsZero() ||
		request.BossReviewedAt == nil || request.FinanceReviewedAt == nil {
		return nil, biz.ErrBadParam
	}
	return &biz.WorkflowPurchaseMaterialApproval{
		PurchaseOrderNo: order.PurchaseOrderNo,
		SubmittedAt:     request.SubmittedAt,
		BossReviewedAt:  *request.BossReviewedAt, FinanceReviewedAt: *request.FinanceReviewedAt,
	}, nil
}
