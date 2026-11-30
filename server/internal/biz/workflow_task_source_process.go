package biz

import (
	"context"
	"time"
)

// WorkflowPurchaseMaterialApproval is the approval that produced this exact
// purchase order. It exposes milestones without the request or approval notes.
type WorkflowPurchaseMaterialApproval struct {
	PurchaseOrderNo   string
	SubmittedAt       time.Time
	BossReviewedAt    time.Time
	FinanceReviewedAt time.Time
}

type WorkflowPurchaseMaterialApprovalReader interface {
	GetWorkflowPurchaseMaterialApproval(context.Context, int) (*WorkflowPurchaseMaterialApproval, error)
}

func (uc *WorkflowUsecase) GetPurchaseMaterialApproval(ctx context.Context, task *WorkflowTask) (*WorkflowPurchaseMaterialApproval, error) {
	if uc == nil || !IsTrustedWorkflowFollowupTask(task) || task.SourceType != "purchase_order" {
		return nil, ErrBadParam
	}
	reader, ok := uc.repo.(WorkflowPurchaseMaterialApprovalReader)
	if !ok {
		return nil, ErrBadParam
	}
	approval, err := reader.GetWorkflowPurchaseMaterialApproval(ctx, task.SourceID)
	if err != nil || approval == nil {
		return approval, err
	}
	if approval.PurchaseOrderNo != *task.SourceNo {
		return nil, ErrWorkflowTaskNotFound
	}
	return approval, nil
}
