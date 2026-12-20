package data

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/financeallocation"
	"server/internal/data/model/ent/inventorylot"
	"server/internal/data/model/ent/inventorylotstatusevent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/productionexceptiondecision"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/qualityinspection"
	"server/internal/data/model/ent/salesorderdeliverychange"
	"server/internal/data/model/ent/sourceorderlifecycleevent"
)

func auditReference(e *biz.RuntimeAuditEvent, label, value string) {
	refs, _ := e.Payload["references"].([]any)
	e.Payload["references"] = append(refs, map[string]any{"label": label, "value": value})
}

func auditDocumentID(e *biz.RuntimeAuditEvent) int {
	return int(e.Payload["target"].(map[string]any)["id"].(int64))
}

// Fetch only references for this page. Do not serialize the domain receipt,
// commercial snapshots, customer evidence or accounting credentials.
func loadAuditReferences(ctx context.Context, client *ent.Client, events []biz.RuntimeAuditEvent, access biz.DocumentAuditAccess) error {
	groups := map[string]map[int][]*biz.RuntimeAuditEvent{}
	for i := range events {
		e := &events[i]
		if e.Source != biz.BusinessAuditSource {
			continue
		}
		key, id := e.EventType, auditDocumentID(e)
		switch {
		case e.Payload["origin"] == "delivery":
			key = "delivery"
			id = e.ID
		case e.EventKey == biz.PurchaseOrderActionCompleteTerms || e.EventKey == biz.PurchaseOrderActionUpdateDelivery:
			key = "terms"
			id = e.ID
		}
		if groups[key] == nil {
			groups[key] = map[int][]*biz.RuntimeAuditEvent{}
		}
		groups[key][id] = append(groups[key][id], e)
	}
	for key, group := range groups {
		ids := make([]int, 0, len(group))
		for id := range group {
			ids = append(ids, id)
		}
		switch key {
		case "delivery":
			changes, err := client.SalesOrderDeliveryChange.Query().Where(salesorderdeliverychange.IDIn(ids...)).WithSalesOrderItem(func(q *ent.SalesOrderItemQuery) { q.WithUnit() }).All(ctx)
			if err != nil {
				return err
			}
			for _, c := range changes {
				line := c.Edges.SalesOrderItem
				if line == nil || line.Edges.Unit == nil {
					return biz.ErrBadParam
				}
				before := "未约定或待核对"
				if c.PreviousDeliveryDate != nil {
					before = biz.SalesDeliveryDate(c.PreviousDeliveryDate)
				}
				for _, e := range group[c.ID] {
					quantity := c.RequestedRemainingQuantity
					if e.EventKey != "request_date" && c.ReviewedRemainingQuantity != nil {
						quantity = *c.ReviewedRemainingQuantity
					}
					auditReference(e, fmt.Sprintf("明细第 %d 行待交", line.LineNo), quantity.String()+" "+line.Edges.Unit.Name)
					auditReference(e, "申请前承诺交期", before)
					auditReference(e, "申请新交期", biz.SalesDeliveryDate(&c.NewDeliveryDate))
				}
			}
		case "terms":
			receipts, err := client.SourceOrderLifecycleEvent.Query().Where(sourceorderlifecycleevent.IDIn(ids...)).All(ctx)
			if err != nil {
				return err
			}
			for _, receipt := range receipts {
				lines, _ := receipt.MutationResult["lines"].([]any)
				for i, raw := range lines {
					line, _ := raw.(map[string]any)
					label := "明细"
					if n, ok := line["line_no"].(float64); ok {
						label = fmt.Sprintf("第 %d 行", int(n))
					}
					for _, e := range group[receipt.ID] {
						if i == 0 {
							auditTermField(e, line, "order_expected_arrival_date", "整单预计到货", "")
							auditTermField(e, line, "supplier_confirmed_arrival_date", "供应商确认到货", "")
						}
						auditTermField(e, line, "expected_arrival_date", label+"预计到货", "")
						if access.Prices && e.EventKey == biz.PurchaseOrderActionCompleteTerms {
							currency, _ := line["currency"].(string)
							auditTermField(e, line, "unit_price", label+"单价", currency)
						}
					}
				}
			}
		case "quality_inspection":
			if access.Inventory {
				if err := loadAuditLotChanges(ctx, client, ids, group, access.Warehouses); err != nil {
					return err
				}
			}
		case "production_exception_decision":
			rows, err := client.ProductionExceptionDecision.Query().Where(productionexceptiondecision.IDIn(ids...)).All(ctx)
			if err != nil {
				return err
			}
			for _, row := range rows {
				for _, e := range group[row.ID] {
					auditReference(e, "申请数量", row.RequestedQuantity.String())
					if e.EventKey != "submit" && row.ApprovedQuantity != nil {
						auditReference(e, "批准数量", row.ApprovedQuantity.String())
					}
				}
			}
		case "engineering_material_request":
			if !access.PurchaseOrders {
				continue
			}
			orders, err := client.PurchaseOrder.Query().Where(purchaseorder.EngineeringMaterialRequestIDIn(ids...)).Order(ent.Asc(purchaseorder.FieldID)).All(ctx)
			if err != nil {
				return err
			}
			for _, order := range orders {
				for _, e := range group[*order.EngineeringMaterialRequestID] {
					if e.EventKey == "finance_approve" {
						auditReference(e, "生成采购订单", order.PurchaseOrderNo)
					}
				}
			}
		case "finance_payment":
			if access.Finance.Empty() {
				continue
			}
			allocations, err := client.FinanceAllocation.Query().Where(financeallocation.PaymentIDIn(ids...)).WithFinanceFact().Order(ent.Asc(financeallocation.FieldID)).All(ctx)
			if err != nil {
				return err
			}
			for _, row := range allocations {
				fact := row.Edges.FinanceFact
				if fact == nil || !access.Finance.AllowsType(fact.FactType) {
					continue
				}
				for _, e := range group[row.PaymentID] {
					if e.EventKey != "post" && e.EventKey != "reverse" {
						continue
					}
					lines, _ := e.Payload["line_ids"].([]int)
					if e.EventKey == "post" && row.ReversalOfAllocationID != nil {
						continue
					}
					if e.EventKey == "reverse" && row.ReversalOfAllocationID == nil {
						continue
					}
					link := row.ID
					if row.ReversalOfAllocationID != nil {
						link = *row.ReversalOfAllocationID
					}
					if e.Payload["origin"] == "transition" && !slices.Contains(lines, link) {
						continue
					}
					label := "关联核销"
					if row.ReversalOfAllocationID != nil {
						label = "关联冲正"
					}
					if e.Payload["origin"] == "result" {
						label = "整单" + label + "（含后续）"
					}
					auditReference(e, label, fact.FactNo+" · "+row.Amount.String()+" "+row.Currency)
				}
			}
		case "shipment", "purchase_receipt", "inventory_operation":
			if !access.Inventory {
				continue
			}
			source := map[string]string{"shipment": biz.ShipmentSourceType, "purchase_receipt": biz.PurchaseReceiptSourceType, "inventory_operation": biz.InventoryOperationSourceType}[key]
			query := client.InventoryTxn.Query().Where(inventorytxn.SourceType(source), inventorytxn.SourceIDIn(ids...))
			if !access.Warehouses.IsAll() {
				query = query.Where(inventorytxn.WarehouseIDIn(access.Warehouses.WarehouseIDs...))
			}
			txns, err := query.WithUnit().Order(ent.Asc(inventorytxn.FieldID)).All(ctx)
			if err != nil {
				return err
			}
			for _, txn := range txns {
				if txn.Edges.Unit == nil {
					return biz.ErrBadParam
				}
				for _, e := range group[*txn.SourceID] {
					switch e.EventKey {
					case "ship", "post", "receive_more", "cancel":
					default:
						continue
					}
					if txn.ReversalOfTxnID != nil && e.EventKey != "cancel" {
						continue
					}
					if key == "purchase_receipt" && e.EventKey != "cancel" && e.Payload["origin"] == "transition" {
						lines, _ := e.Payload["line_ids"].([]int)
						if txn.SourceLineID == nil || !slices.Contains(lines, *txn.SourceLineID) {
							continue
						}
					}
					sign, label := "+", "原库存流水"
					if txn.Direction < 0 {
						sign = "−"
					}
					if txn.ReversalOfTxnID != nil {
						label = "冲正流水"
					}
					if e.Payload["origin"] == "result" && key == "purchase_receipt" {
						label = "整单入库流水（含后续）"
					}
					value := fmt.Sprintf("流水 %d · %s%s %s", txn.ID, sign, txn.Quantity.String(), txn.Edges.Unit.Name)
					if txn.ReversalOfTxnID != nil {
						value += fmt.Sprintf(" · 对应原流水 %d", *txn.ReversalOfTxnID)
					}
					auditReference(e, label, value)
				}
			}
		}
	}
	return nil
}

// A correction holds the lot against the original inspection. Later decisions
// refer to the new inspection. Never substitute the current lot status.
func loadAuditLotChanges(ctx context.Context, client *ent.Client, ids []int, group map[int][]*biz.RuntimeAuditEvent, scope biz.WarehouseDataScope) error {
	query := client.QualityInspection.Query().Where(qualityinspection.IDIn(ids...)).WithInventoryLot(func(q *ent.InventoryLotQuery) {
		scopeInventoryLots(q, scope).Select(inventorylot.FieldID, inventorylot.FieldLotNo)
	})
	query.Select(qualityinspection.FieldID, qualityinspection.FieldInventoryLotID, qualityinspection.FieldCorrectionOfInspectionID)
	inspections, err := query.All(ctx)
	if err != nil {
		return err
	}
	type link struct {
		inspection, lot int
		action          string
	}
	actions := map[string]string{
		"submit": biz.InventoryLotActionHold, "correct": biz.InventoryLotActionHoldQualityCorrection,
		"pass": biz.InventoryLotActionReleaseReinspect, "concession": biz.InventoryLotActionApproveConcession,
		"fail": biz.InventoryLotActionRejectFromQuality, "cancel": biz.InventoryLotActionRestoreQualityCancel,
	}
	targets := map[link][]*biz.RuntimeAuditEvent{}
	numbers := map[int]string{}
	for _, row := range inspections {
		for _, e := range group[row.ID] {
			if row.InventoryLotID == nil {
				auditReference(e, "库存批次变化", "不适用")
				continue
			}
			lot := row.Edges.InventoryLot
			if lot == nil {
				auditReference(e, "库存批次变化", "无权查看")
				continue
			}
			inspection := row.ID
			if e.EventKey == "correct" && row.CorrectionOfInspectionID != nil {
				inspection = *row.CorrectionOfInspectionID
			}
			k := link{inspection, lot.ID, actions[e.EventKey]}
			targets[k] = append(targets[k], e)
			numbers[lot.ID] = lot.LotNo
		}
	}
	if len(targets) == 0 {
		return nil
	}
	var inspectionsWithAccess, lots []int
	for k := range targets {
		inspectionsWithAccess = append(inspectionsWithAccess, k.inspection)
	}
	for id := range numbers {
		lots = append(lots, id)
	}
	changes, err := client.InventoryLotStatusEvent.Query().Where(
		inventorylotstatusevent.QualityInspectionIDIn(inspectionsWithAccess...),
		inventorylotstatusevent.InventoryLotIDIn(lots...),
	).Order(ent.Asc(inventorylotstatusevent.FieldID)).All(ctx)
	if err != nil {
		return err
	}
	labels := map[string]string{biz.InventoryLotActive: "可用", biz.InventoryLotHold: "冻结", biz.InventoryLotRejected: "不合格", biz.InventoryLotDisabled: "停用"}
	for _, change := range changes {
		k := link{*change.QualityInspectionID, change.InventoryLotID, change.ActionKey}
		for _, e := range targets[k] {
			auditReference(e, "库存批次变化", numbers[k.lot]+" · "+labels[change.FromStatus]+" → "+labels[change.ToStatus])
		}
	}
	for _, events := range targets {
		for _, e := range events {
			if e.Payload["references"] == nil {
				auditReference(e, "库存批次变化", "未记录")
			}
		}
	}
	return nil
}

func auditTermField(e *biz.RuntimeAuditEvent, line map[string]any, key, label, unit string) {
	value, present := line[key]
	if !present {
		return
	}
	old, known := line["previous_"+key]
	if known && fmt.Sprint(value) == fmt.Sprint(old) {
		return
	}
	format := func(v any) string {
		if v == nil {
			return "未填写"
		}
		if strings.HasSuffix(key, "_date") {
			return strings.SplitN(fmt.Sprint(v), "T", 2)[0]
		}
		return strings.TrimSpace(fmt.Sprint(v) + " " + unit)
	}
	from := "未记录"
	if known {
		from = format(old)
	}
	auditReference(e, label, from+" → "+format(value))
}
