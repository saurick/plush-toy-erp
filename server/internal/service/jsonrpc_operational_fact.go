package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/errcode"

	"google.golang.org/protobuf/types/known/structpb"
)

func (d *jsonrpcDispatcher) handleOperationalFact(
	ctx context.Context,
	method, id string,
	params *structpb.Struct,
) (string, *v1.JsonrpcResult, error) {
	pm := map[string]any{}
	if params != nil {
		pm = params.AsMap()
	}
	claims, res := d.requireAdmin(ctx)
	if res != nil {
		return id, res, nil
	}

	switch method {
	case "create_production_completion_from_order",
		"create_production_material_issue_from_order",
		"create_production_material_return",
		"create_production_rework_from_completion",
		"save_production_material_issue_draft",
		"save_production_completion_draft",
		"save_production_rework_from_completion_draft",
		"submit_production_exception",
		"cancel_production_exception",
		"reverse_production_exception",
		"get_production_exception",
		"get_production_exception_context",
		"list_production_exceptions",
		"confirm_production_rework_handover",
		"post_production_fact",
		"cancel_production_fact",
		"list_production_facts",
		"list_production_order_material_requirements":
		if d.productionFactUC == nil {
			break
		}
		return d.handleOperationalFactProduction(ctx, method, id, pm, claims.UserID)
	case "create_outsourcing_material_issue_from_order",
		"create_outsourcing_return_receipt_from_order",
		"save_outsourcing_material_issue_draft",
		"save_outsourcing_return_receipt_draft",
		"create_outsourcing_return_disposition",
		"post_outsourcing_return_disposition",
		"cancel_outsourcing_return_disposition",
		"get_outsourcing_return_disposition",
		"list_outsourcing_return_dispositions",
		"post_outsourcing_fact",
		"cancel_outsourcing_fact",
		"list_outsourcing_facts":
		if d.outsourcingFactUC == nil {
			break
		}
		return d.handleOperationalFactOutsourcing(ctx, method, id, pm, claims.UserID)
	case "create_shipment_with_items",
		"save_shipment_draft",
		"get_shipment",
		"list_shipment_source_candidates",
		"ship_shipment",
		"cancel_shipment",
		"list_shipments":
		if d.shipmentUC == nil {
			break
		}
		return d.handleOperationalFactShipment(ctx, method, id, pm, claims.UserID)
	case "create_stock_reservation_from_sales_order",
		"release_stock_reservation",
		"list_stock_reservations":
		if d.stockReservationUC == nil {
			break
		}
		return d.handleOperationalFactReservation(ctx, method, id, pm)
	case "create_receivable_from_shipment",
		"create_invoice_from_shipment",
		"create_payable_from_purchase_receipt",
		"create_payable_from_outsourcing_return",
		"create_payable_from_outsourcing_order",
		"create_reconciliation_from_finance_fact",
		"post_finance_fact",
		"settle_finance_fact",
		"cancel_finance_fact",
		"list_finance_facts", "get_finance_fact",
		"get_finance_month_review", "save_finance_month_review",
		"get_finance_statement", "list_finance_source_adjustments", "create_finance_source_adjustment", "list_finance_payment_allocation_candidates", "allocate_finance_payment", "reverse_finance_allocation", "create_finance_payment", "cancel_finance_payment", "reverse_finance_payment", "get_finance_payment", "list_finance_payments", "get_finance_credit_note", "list_finance_credit_notes", "create_finance_credit_note", "reverse_finance_credit_note":
		if d.financeFactUC == nil {
			break
		}
		return d.handleOperationalFactFinance(ctx, method, id, pm, claims.UserID)
	default:
		return id, unknownOperationalFactResult(method), nil
	}
	return id, &v1.JsonrpcResult{Code: errcode.Internal.Code, Message: errcode.Internal.Message}, nil
}
