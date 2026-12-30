package data

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorytxn"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/salesorderitem"
	"server/internal/data/model/ent/shipment"
	"server/internal/data/model/ent/shipmentitem"

	"github.com/shopspring/decimal"
)

func loadCostProducts(ctx context.Context, c *ent.Client, a *biz.ProductionOrderAggregate, to time.Time, result *biz.ProductionCost) error {
	saleIDs, itemIDs := []int{}, []int{}
	for _, line := range a.Items {
		itemIDs = append(itemIDs, line.ID)
		if line.SalesOrderItemID != nil {
			saleIDs = append(saleIDs, *line.SalesOrderItemID)
		}
	}
	output, err := productionOutputBefore(ctx, c, itemIDs, to)
	if err != nil {
		return err
	}
	prior, err := productionOutputBefore(ctx, c, itemIDs, to.AddDate(0, -1, 0))
	if err != nil {
		return err
	}
	sales := map[int]*ent.SalesOrderItem{}
	shipments := map[int][]*ent.ShipmentItem{}
	var owners map[int]int
	if len(saleIDs) > 0 {
		lines, err := c.SalesOrderItem.Query().Where(salesorderitem.IDIn(saleIDs...)).WithSalesOrder().All(ctx)
		if err != nil {
			return err
		}
		for _, line := range lines {
			sales[line.ID] = line
		}
		rows, err := c.ShipmentItem.Query().Where(shipmentitem.SalesOrderItemIDIn(saleIDs...),
			shipmentitem.HasShipmentWith(shipment.Status(biz.ShipmentStatusShipped), shipment.ShippedAtLT(to))).
			WithShipment().WithInventoryLot().Order(ent.Asc(shipmentitem.FieldID)).All(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			id := *row.SalesOrderItemID
			shipments[id] = append(shipments[id], row)
		}
		owners, err = costShipmentOwners(ctx, c, rows, to)
		if err != nil {
			return err
		}
	}
	for _, line := range a.Items {
		p := biz.CostProduct{Planned: &line.PlannedQuantity, Line: line.LineNo, Quantity: output[line.ID], MonthQuantity: output[line.ID].Sub(prior[line.ID]), Shipments: []string{}}
		if line.ProductNameSnapshot != nil {
			p.Product = *line.ProductNameSnapshot
		}
		if line.SKUCodeSnapshot != nil {
			p.SKU = *line.SKUCodeSnapshot
		}
		id := optionalIntValue(line.SalesOrderItemID)
		source := sales[id]
		if source == nil || source.Edges.SalesOrder == nil {
			p.Pending = "未关联销售明细"
		} else {
			p.Sale = source.Edges.SalesOrder.OrderNo
			costShipmentAmounts(&p, line, source, shipments[id], owners, to.Location())
		}
		result.Products = append(result.Products, p)
	}
	return nil
}

// 数量、收入分开核对。来源不明的出货只展示销售凭据，不向多张工单重复分配。
func costShipmentAmounts(p *biz.CostProduct, line *biz.ProductionOrderItem, source *ent.SalesOrderItem, rows []*ent.ShipmentItem, owners map[int]int, loc *time.Location) {
	// 以同一销售行的累计货款折算人民币分。部分发货取前后累计之差，跨工单也只计一次尾差。
	rows = slices.Clone(rows)
	slices.SortFunc(rows, func(a, b *ent.ShipmentItem) int {
		instant := func(r *ent.ShipmentItem) time.Time {
			if r.Edges.Shipment != nil && r.Edges.Shipment.ShippedAt != nil {
				return *r.Edges.Shipment.ShippedAt
			}
			return time.Time{}
		}
		if n := instant(a).Compare(instant(b)); n != 0 {
			return n
		}
		return cmp.Compare(a.ID, b.ID)
	})
	total, amount, frozen := decimal.Zero, decimal.Zero, decimal.Zero
	for _, r := range rows {
		total = total.Add(r.Quantity)
		share := decimal.Zero
		valid := r.AmountSnapshot != nil && !r.AmountSnapshot.IsNegative() && r.CurrencySnapshot == biz.FinanceCurrencyCNY && source.Edges.SalesOrder.Currency == r.CurrencySnapshot
		if valid {
			previous := frozen.Round(2)
			frozen = frozen.Add(*r.AmountSnapshot)
			share = frozen.Round(2).Sub(previous)
		}
		owner := owners[r.ID]
		if owner != 0 && owner != line.ID {
			continue
		}
		parent := r.Edges.Shipment
		if parent == nil || parent.ShippedAt == nil {
			p.Pending = "出货记录不完整"
			continue
		}
		lot, money := "未分批", "货款待核"
		if r.Edges.InventoryLot != nil {
			lot = r.Edges.InventoryLot.LotNo
		}
		if r.AmountSnapshot != nil {
			money = r.CurrencySnapshot + " " + r.AmountSnapshot.String()
		}
		evidence := fmt.Sprintf("%s · 出货行 %d · %s · 批次 %s · 实发 %s · %s", parent.ShipmentNo, r.ID, parent.ShippedAt.In(loc).Format("2006-01-02 15:04:05.000000"), lot, r.Quantity, money)
		if owner == 0 || optionalIntValue(parent.SalesOrderID) != source.SalesOrderID ||
			source.ProductID != r.ProductID || source.UnitID != r.UnitID || !sameOptionalInt(source.ProductSkuID, r.ProductSkuID) ||
			line.ProductID != r.ProductID || line.UnitID != r.UnitID || !sameOptionalInt(line.ProductSKUID, r.ProductSkuID) {
			p.Pending = "待核出货批次、仓库与入库先后"
			p.Shipments = append(p.Shipments, evidence+" · 归属待核")
			continue
		}
		p.Shipments = append(p.Shipments, evidence)
		p.Shipped = p.Shipped.Add(r.Quantity)
		if !valid {
			p.Pending = "实发货款缺失或非人民币"
			continue
		}
		amount = amount.Add(share)
	}
	if total.GreaterThan(source.OrderedQuantity) || p.Shipped.GreaterThan(p.Quantity) {
		p.Pending = "实发超出订购量或本行净入库量"
	}
	if p.Pending == "" {
		if p.Shipped.IsPositive() {
			p.Revenue = &amount
		} else {
			p.Pending = "本行尚无可归属的实发记录"
		}
	}
}

// 同批号可反复使用。只在出库当时，按同仓同批库存流水回溯尚未耗尽的来源。
// 未知入库、转入、混入另一工单时无法证明实际拣货归属，直至库存清零后再判断。
func costShipmentOwners(ctx context.Context, c *ent.Client, rows []*ent.ShipmentItem, to time.Time) (map[int]int, error) {
	items := map[int]*ent.ShipmentItem{}
	var lots []int
	seen := map[int]bool{}
	for _, r := range rows {
		if r.LotID != nil && r.Edges.InventoryLot != nil {
			if !seen[*r.LotID] {
				lots = append(lots, *r.LotID)
				seen[*r.LotID] = true
			}
			items[r.ID] = r
		}
	}
	if len(lots) == 0 {
		return nil, nil
	}
	facts, err := c.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactFinishedGoodsReceipt),
		productionfact.Status(biz.OperationalFactStatusPosted), productionfact.SourceType(biz.ProductionOrderSourceType),
		productionfact.LotIDIn(lots...), productionfact.OccurredAtLT(to)).
		WithProductionWipBatch(func(q *ent.ProductionWIPBatchQuery) { q.WithProductionOrderItem() }).All(ctx)
	if err != nil {
		return nil, err
	}
	receipts := map[int]*ent.ProductionFact{}
	for _, f := range facts {
		receipts[f.ID] = f
	}
	txns, err := c.InventoryTxn.Query().Where(inventorytxn.LotIDIn(lots...), inventorytxn.SubjectType(biz.InventorySubjectProduct)).Order(ent.Asc(inventorytxn.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	type stockKey struct{ lot, warehouse, product, sku, unit int }
	type stock struct {
		qty       decimal.Decimal
		line      *ent.ProductionOrderItem
		available time.Time
	}
	balances := map[stockKey]stock{}
	owners := map[int]int{}
	for _, m := range txns {
		key := stockKey{*m.LotID, m.WarehouseID, m.SubjectID, optionalIntValue(m.ProductSkuID), m.UnitID}
		balance := balances[key]
		if m.Direction == 1 {
			line, available := costReceiptLine(m, receipts[optionalIntValue(m.SourceID)])
			if balance.qty.IsZero() {
				balance.line = line
				balance.available = available
			} else if balance.line == nil || line == nil || balance.line.ID != line.ID {
				balance.line = nil
			} else if available.After(balance.available) {
				balance.available = available
			}
			balance.qty = balance.qty.Add(m.Quantity)
		} else {
			r := items[optionalIntValue(m.SourceLineID)]
			if r != nil && balance.line != nil && m.SourceType == biz.ShipmentSourceType && m.TxnType == biz.InventoryTxnOut && m.ReversalOfTxnID == nil &&
				optionalIntValue(m.SourceID) == r.ShipmentID && m.IdempotencyKey == biz.OperationalFactInventoryIdempotencyKey(biz.ShipmentSourceType, r.ShipmentID, r.ID, "POST") &&
				key == (stockKey{*r.LotID, r.WarehouseID, r.ProductID, optionalIntValue(r.ProductSkuID), r.UnitID}) &&
				r.Edges.Shipment != nil && r.Edges.Shipment.ShippedAt != nil && !balance.available.After(*r.Edges.Shipment.ShippedAt) &&
				!m.OccurredAt.After(*r.Edges.Shipment.ShippedAt) && !balance.available.After(m.OccurredAt) && balance.qty.GreaterThanOrEqual(r.Quantity) &&
				r.Quantity.Equal(m.Quantity) && sameOptionalInt(balance.line.SalesOrderItemID, r.SalesOrderItemID) {
				owners[r.ID] = balance.line.ID
			}
			balance.qty = balance.qty.Sub(m.Quantity)
			if balance.qty.IsNegative() {
				balance.line = nil
			}
		}
		balances[key] = balance
	}
	return owners, nil
}

func costReceiptLine(m *ent.InventoryTxn, f *ent.ProductionFact) (*ent.ProductionOrderItem, time.Time) {
	if f == nil || f.PostedAt == nil || m.SourceType != biz.ProductionFactSourceType || m.TxnType != biz.InventoryTxnIn || m.ReversalOfTxnID != nil ||
		optionalIntValue(m.SourceLineID) != f.ID || m.IdempotencyKey != biz.OperationalFactInventoryIdempotencyKey(biz.ProductionFactSourceType, f.ID, f.ID, "POST") ||
		f.SubjectType != m.SubjectType || f.SubjectID != m.SubjectID || f.UnitID != m.UnitID || f.WarehouseID != m.WarehouseID ||
		!sameOptionalInt(f.ProductSkuID, m.ProductSkuID) || !sameOptionalInt(f.LotID, m.LotID) || !f.Quantity.Equal(m.Quantity) {
		return nil, time.Time{}
	}
	b := f.Edges.ProductionWipBatch
	if b == nil || b.Edges.ProductionOrderItem == nil || b.ProductionOrderID != optionalIntValue(f.SourceID) || b.ProductionOrderItemID != optionalIntValue(f.SourceLineID) {
		return nil, time.Time{}
	}
	at := f.OccurredAt
	if f.PostedAt.After(at) {
		at = *f.PostedAt
	}
	if m.OccurredAt.After(at) {
		at = m.OccurredAt
	}
	return b.Edges.ProductionOrderItem, at
}
