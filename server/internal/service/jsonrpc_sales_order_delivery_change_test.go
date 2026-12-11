package service

import (
	"context"
	"slices"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/errcode"
)

type salesDeliveryChangeRPCRepo struct {
	biz.SalesOrderRepo
	request *biz.SalesDeliveryChangeRequest
	review  *biz.SalesDeliveryChangeReview
}

func (r *salesDeliveryChangeRPCRepo) ListSalesOrderDeliveryChanges(_ context.Context, orderID, lineID, _, _ int) ([]*biz.SalesOrderDeliveryChange, *biz.SalesOrderItem, int, error) {
	return []*biz.SalesOrderDeliveryChange{}, &biz.SalesOrderItem{ID: lineID, SalesOrderID: orderID}, 0, nil
}

func (r *salesDeliveryChangeRPCRepo) RequestSalesOrderDeliveryChange(_ context.Context, in biz.SalesDeliveryChangeRequest, date time.Time) (*biz.SalesDeliveryChangeResult, error) {
	r.request = &in
	return &biz.SalesDeliveryChangeResult{
		Change: &biz.SalesOrderDeliveryChange{ID: 11, LineID: in.LineID, Status: biz.SalesDeliveryChangePending, NewDate: date, RequestedBy: in.ActorID},
		Line:   &biz.SalesOrderItem{ID: in.LineID, SalesOrderID: in.OrderID},
	}, nil
}

func (r *salesDeliveryChangeRPCRepo) ReviewSalesOrderDeliveryChange(_ context.Context, in biz.SalesDeliveryChangeReview) (*biz.SalesDeliveryChangeResult, error) {
	r.review = &in
	return &biz.SalesDeliveryChangeResult{
		Change: &biz.SalesOrderDeliveryChange{ID: in.ChangeID, LineID: in.LineID, Status: in.ExpectedOutcome},
		Line:   &biz.SalesOrderItem{ID: in.LineID, SalesOrderID: in.OrderID},
	}, nil
}

func TestSalesOrderDeliveryChangeRPCRequiresDistinctActionPermissions(t *testing.T) {
	const list, request, confirm = "list_delivery_changes", "request_delivery_change", "confirm_delivery_change"
	orderRead, linesRead := biz.PermissionSalesOrderRead, biz.PermissionSalesOrderItemRead
	apply, review := biz.PermissionSalesOrderUpdate, biz.PermissionSalesDeliveryChangeConfirm
	ctx := workflowJSONRPCAdminContext()

	for _, tc := range []struct {
		name        string
		method      string
		permissions []string
		want        int32
	}{
		{"history with both reads", list, []string{orderRead, linesRead}, errcode.OK.Code},
		{"history missing line read", list, []string{orderRead}, errcode.PermissionDenied.Code},
		{"sales applies", request, []string{orderRead, linesRead, apply}, errcode.OK.Code},
		{"confirmation permission does not apply", request, []string{orderRead, linesRead, review}, errcode.PermissionDenied.Code},
		{"sales cannot confirm", confirm, []string{orderRead, linesRead, apply}, errcode.PermissionDenied.Code},
		{"confirmed with exact permission", confirm, []string{orderRead, linesRead, review}, errcode.OK.Code},
		{"confirmation also requires line read", confirm, []string{orderRead, review}, errcode.PermissionDenied.Code},
	} {
		t.Run(tc.name, func(t *testing.T) {
			role := biz.SalesRoleKey
			if slices.Contains(tc.permissions, review) {
				role = biz.BossRoleKey
			}
			d := newSalesOrderJSONRPCTestData(t, &stubSalesOrderJSONRPCRepo{}, workflowJSONRPCAdmin([]string{role}, tc.permissions...))
			repo := &salesDeliveryChangeRPCRepo{}
			d.salesOrderUC = biz.NewSalesOrderUsecase(repo)
			params := map[string]any{"sales_order_id": float64(7), "sales_order_item_id": float64(27)}
			switch tc.method {
			case request:
				params["expected_remaining_quantity"] = "600"
				params["expected_current_date"] = "2026-12-15"
				params["new_delivery_date"] = "2026-12-25"
				params["reason"] = "客户要求余量延期"
				params["customer_evidence"] = "客户确认单 DC-001"
				params["request_key"] = "request-rpc-test"
			case confirm:
				params["expected_outcome"] = biz.SalesDeliveryChangeConfirmed
				params["expected_remaining_quantity"] = "550"
				params["change_id"] = float64(11)
			}
			_, res, err := d.handleSalesOrder(ctx, tc.method, "delivery-change", mustJSONRPCStruct(t, params))
			if err != nil || res == nil || res.Code != tc.want {
				t.Fatalf("result=%v error=%v, want code %d", res, err, tc.want)
			}
			if got := repo.request != nil; got != (tc.method == request && tc.want == errcode.OK.Code) {
				t.Fatalf("unexpected request write: %+v", repo.request)
			}
			if got := repo.review != nil; got != (tc.method == confirm && tc.want == errcode.OK.Code) {
				t.Fatalf("unexpected review write: %+v", repo.review)
			}
			if repo.request != nil && (repo.request.ActorID != 7 || repo.request.LineID != 27 || repo.request.ExpectedQuantity.String() != "600") {
				t.Fatalf("request intent=%+v", repo.request)
			}
			if repo.review != nil && (repo.review.ActorID != 7 || repo.review.ChangeID != 11 || repo.review.ExpectedQuantity.String() != "550") {
				t.Fatalf("review intent=%+v", repo.review)
			}
		})
	}
}
