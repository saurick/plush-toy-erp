package data

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/inventorylot"
	"server/internal/data/model/ent/outsourcingfact"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productionwipbatch"
	"server/internal/data/model/ent/productionwipoutsourcingallocation"
	"server/internal/data/model/ent/purchasereceiptitem"

	"github.com/shopspring/decimal"
)

func loadCostMaterials(ctx context.Context, c *ent.Client, a *biz.ProductionOrderAggregate, from, to time.Time, frozen []biz.ProductionCost, result *biz.ProductionCost) error {
	byKey := map[string]*biz.CostMaterial{}
	byReq := map[int]*biz.ProductionOrderMaterialRequirement{}
	lines := map[int]int{}
	for _, i := range a.Items {
		lines[i.ID] = i.LineNo
	}
	for _, r := range a.MaterialRequirements {
		byReq[r.ID] = r
	}
	lots := map[string]int{}
	// 按原月、需求行、批次与渠道对减历史已归集量（含已承接的调整）。
	// 当前月重算永远不减当月旧版，下一月只扣每个前月的最终版。
	past := map[string]*biz.CostMaterial{}
	type frozenAmount struct{ used, amount decimal.Decimal }
	booked := map[string]frozenAmount{}
	// 跨月退仓只可先冲减退仓月该批次的期初余料，其余冲回原领用月。
	// 重读已结转月份时用同一份期初，不按今天的库存或新领料拆分。
	opening := map[string]decimal.Decimal{}
	var prior biz.ProductionCost
	priorFees := decimal.Zero
	for _, h := range frozen {
		prior = h
		priorFees = priorFees.Sub(h.Outsourced)
		for _, row := range h.Rows {
			key := row.Key
			if row.PriorPeriod == "" {
				key = h.Period + "/" + key
				opening[key] = row.Opening
			}
			if past[key] == nil {
				period := cmp.Or(row.PriorPeriod, h.Period)
				past[key] = &biz.CostMaterial{Key: key, PriorPeriod: period, Line: row.Line, Name: row.Name, Unit: row.Unit, Lot: row.Lot, Channel: row.Channel, Price: row.Price, PriceSource: row.PriceSource}
			}
			if row.Used == nil || row.Amount == nil || row.Price == nil {
				return biz.ErrProductionOrderConflict
			}
			totals := booked[key]
			booked[key] = frozenAmount{totals.used.Add(*row.Used), totals.amount.Add(*row.Amount)}
			delta := past[key]
			delta.Price, delta.PriceSource = row.Price, row.PriceSource
			delta.Documents = append(delta.Documents, row.Documents...)
			delta.Issued = delta.Issued.Sub(row.Issued)
			delta.Returned = delta.Returned.Sub(row.Returned)
		}
	}
	for _, prev := range prior.Rows {
		if prev.PriorPeriod != "" {
			continue
		}
		v := prior.Input.Materials[prev.Key]
		balance, err := decimal.NewFromString(v.Remaining)
		if err != nil {
			return biz.ErrProductionOrderConflict
		}
		if balance.IsPositive() {
			opening[from.Format("2006-01")+"/"+prev.Key] = balance
			byKey[prev.Key] = &biz.CostMaterial{Key: prev.Key, Line: prev.Line, Channel: prev.Channel, Name: prev.Name, Unit: prev.Unit, Lot: prev.Lot, Opening: balance, Price: prev.Price, PriceSource: prev.PriceSource, Estimated: prev.Estimated}
		}
	}
	materialKey := func(reqID int, lot *int, channel string) string {
		lotID := 0
		if lot != nil {
			lotID = *lot
		}
		return fmt.Sprintf("%d:%d:%s", reqID, lotID, channel)
	}
	add := func(reqID, mat, unit int, lot *int, channel string, amount decimal.Decimal, back bool, at time.Time, voucher string) error {
		r := byReq[reqID]
		if r == nil || r.MaterialID != mat || r.UnitID != unit {
			return biz.ErrProductionOrderMaterialRequirementInvalid
		}
		key := materialKey(reqID, lot, channel)
		target := byKey
		period := ""
		if at.Before(from) {
			if len(frozen) == 0 {
				result.Problems = append(result.Problems, voucher+" 业务日期早于首个核算月，请核实原凭证并更正")
				return nil
			}
			period = at.In(from.Location()).Format("2006-01")
			key = period + "/" + key
			target = past
		}
		row := target[key]
		if row == nil {
			row = &biz.CostMaterial{Key: key, Line: lines[r.ProductionOrderItemID], Name: r.MaterialNameSnapshot + " · " + r.MaterialCodeSnapshot, Unit: r.UnitNameSnapshot, Channel: channel, Lot: "未分批"}
			row.PriorPeriod = period
			target[key] = row
		}
		row.Documents = append(row.Documents, voucher)
		if back {
			row.Returned = row.Returned.Add(amount)
		} else {
			row.Issued = row.Issued.Add(amount)
		}
		return nil
	}
	local, err := c.ProductionFact.Query().Where(productionfact.SourceType(biz.ProductionOrderSourceType), productionfact.SourceID(a.Order.ID), productionfact.FactType(biz.ProductionFactMaterialIssue), productionfact.Status(biz.OperationalFactStatusPosted), productionfact.OccurredAtLT(to)).All(ctx)
	if err != nil {
		return err
	}
	issueIDs := []int{}
	issues := map[int]*ent.ProductionFact{}
	for _, issue := range local {
		if issue.SourceLineID == nil {
			return biz.ErrProductionOrderMaterialRequirementInvalid
		}
		issues[issue.ID] = issue
		issueIDs = append(issueIDs, issue.ID)
		if err = add(*issue.SourceLineID, issue.SubjectID, issue.UnitID, issue.LotID, "本厂", issue.Quantity, false, issue.OccurredAt, issue.FactNo); err != nil {
			return err
		}
	}
	if len(issueIDs) > 0 {
		returns, err := c.ProductionFact.Query().Where(productionfact.FactType(biz.ProductionFactMaterialReturn), productionfact.SourceType(biz.ProductionFactSourceType), productionfact.SourceIDIn(issueIDs...), productionfact.Status(biz.OperationalFactStatusPosted), productionfact.OccurredAtLT(to)).Order(ent.Asc(productionfact.FieldOccurredAt), ent.Asc(productionfact.FieldID)).All(ctx)
		if err != nil {
			return err
		}
		for _, ret := range returns {
			issue := issues[*ret.SourceID]
			if issue == nil || !matchesProductionMaterialReturnIssue(ret, issue) || ret.SourceLineID == nil || *ret.SourceLineID != *issue.SourceLineID {
				return biz.ErrProductionMaterialReturnSource
			}
			current := ret.Quantity
			period := ret.OccurredAt.In(from.Location()).Format("2006-01")
			if issue.OccurredAt.In(from.Location()).Format("2006-01") < period {
				key := period + "/" + materialKey(*ret.SourceLineID, ret.LotID, "本厂")
				current = decimal.Min(opening[key], ret.Quantity)
				opening[key] = opening[key].Sub(current)
				if excess := ret.Quantity.Sub(current); excess.IsPositive() {
					if err = add(*ret.SourceLineID, ret.SubjectID, ret.UnitID, ret.LotID, "本厂", excess, true, issue.OccurredAt, ret.FactNo); err != nil {
						return err
					}
				}
			}
			if current.IsPositive() {
				if err = add(*ret.SourceLineID, ret.SubjectID, ret.UnitID, ret.LotID, "本厂", current, true, ret.OccurredAt, ret.FactNo); err != nil {
					return err
				}
			}
		}
	}
	concessions, err := costExceptionEvidence(ctx, c, a, from, to, result)
	if err != nil {
		return err
	}
	allocs, err := c.ProductionWIPOutsourcingAllocation.Query().
		Where(productionwipoutsourcingallocation.HasProductionWipBatchWith(productionwipbatch.ProductionOrderID(a.Order.ID))).
		WithProductionWipBatch(func(q *ent.ProductionWIPBatchQuery) { q.WithProductionOrderOperation().WithQualityInspections() }).
		WithOutsourcingOrderItem(func(q *ent.OutsourcingOrderItemQuery) { q.WithOutsourcingOrder() }).All(ctx)
	if err != nil {
		return err
	}
	byLine := map[int]*ent.ProductionWIPOutsourcingAllocation{}
	lineIDs := []int{}
	fees := map[int][]*ent.OutsourcingOrderItem{}
	acceptance := map[int]costAcceptance{}
	seenBatches := map[int]bool{}
	for _, alloc := range allocs {
		batch, item := alloc.Edges.ProductionWipBatch, alloc.Edges.OutsourcingOrderItem
		if batch == nil || item == nil || item.Edges.OutsourcingOrder == nil {
			return biz.ErrOutsourcingOrderFactSourceInvalid
		}
		if item.LineStatus == biz.OutsourcingOrderItemStatusCanceled {
			continue
		}
		if alloc.SubjectType == biz.OutsourcingOrderSubjectMaterial {
			byLine[item.ID] = alloc
			lineIDs = append(lineIDs, item.ID)
		}
		if !seenBatches[batch.ID] {
			seenBatches[batch.ID] = true
			for _, inspection := range batch.Edges.QualityInspections {
				if inspection.Status == biz.QualityInspectionStatusRejected && inspection.SupersededAt == nil && inspection.InspectedAt != nil && !inspection.InspectedAt.Before(from) && inspection.InspectedAt.Before(to) {
					result.Exceptions = append(result.Exceptions, fmt.Sprintf("%s · 委外检验不合格 · %s · 批次 %s", inspection.InspectedAt.In(from.Location()).Format("2006-01-02"), item.Edges.OutsourcingOrder.OutsourcingOrderNo, batch.BatchNo))
				}
			}
		}
		if batch.Status != biz.ProductionWIPStatusAccepted || batch.CompletedAt != nil && !batch.CompletedAt.Before(to) {
			continue
		}
		evidence, ok := costBatchAcceptance(batch, concessions)
		if !ok {
			result.Problems = append(result.Problems, item.Edges.OutsourcingOrder.OutsourcingOrderNo+" · "+batch.BatchNo+" 待核委外验收时间及依据")
			continue
		}
		if (len(frozen) > 0 || !evidence.at.Before(from)) && evidence.at.Before(to) {
			acceptance[item.ID] = evidence
			fees[item.OutsourcingOrderID] = append(fees[item.OutsourcingOrderID], item)
		}
	}
	if len(lineIDs) > 0 {
		sent, err := c.OutsourcingFact.Query().Where(outsourcingfact.SourceType(biz.OutsourcingOrderSourceType), outsourcingfact.FactType(biz.OutsourcingFactMaterialIssue), outsourcingfact.Status(biz.OperationalFactStatusPosted), outsourcingfact.SourceLineIDIn(lineIDs...), outsourcingfact.OccurredAtLT(to)).All(ctx)
		if err != nil {
			return err
		}
		for _, f := range sent {
			alloc := byLine[*f.SourceLineID]
			if alloc == nil || f.SourceID == nil || alloc.Edges.OutsourcingOrderItem.OutsourcingOrderID != *f.SourceID || alloc.ProductionOrderMaterialRequirementID == nil {
				return biz.ErrProductionWIPOutsourcingAllocationInvalid
			}
			channel := "委外"
			if alloc.Edges.ProductionWipBatch.FlowType == biz.ProductionWIPFlowRemake {
				channel = "委外补制"
			}
			if err = add(*alloc.ProductionOrderMaterialRequirementID, f.SubjectID, f.UnitID, f.LotID, channel, f.Quantity, false, f.OccurredAt, f.FactNo); err != nil {
				return err
			}
		}
	}
	for id, items := range fees {
		settled, err := outsourcingOrderSettledQuantities(ctx, c, id, items)
		if err != nil {
			return err
		}
		for _, item := range items {
			order := item.Edges.OutsourcingOrder
			if order.Currency != "CNY" || (order.LifecycleStatus != biz.OutsourcingOrderStatusConfirmed && order.LifecycleStatus != biz.OutsourcingOrderStatusClosed) || item.Amount == nil || !settled[item.ID].Equal(item.OutsourcingQuantity) || biz.ValidateOutsourcingContractPrices(entOutsourcingOrderItemsToBiz([]*ent.OutsourcingOrderItem{item})) != nil {
				result.Problems = append(result.Problems, order.OutsourcingOrderNo+" 待核委外单价、币种或验收量")
				continue
			}
			evidence := acceptance[item.ID]
			if evidence.at.Before(from) {
				priorFees = priorFees.Add(*item.Amount)
				continue
			}
			result.Outsourced = result.Outsourced.Add(*item.Amount)
			result.Contracts = append(result.Contracts, fmt.Sprintf("%s 第%d行 · %s · %s · %s 元", order.OutsourcingOrderNo, item.LineNo, evidence.source, evidence.at.In(from.Location()).Format("2006-01-02"), item.Amount.String()))
		}
	}
	sort.Strings(result.Exceptions)
	if !priorFees.Round(2).IsZero() {
		result.Contracts = append(result.Contracts, "前期委外差异 "+priorFees.Round(2).String()+" 元")
	}
	result.PriorOutsourcedAdjustment = priorFees.Round(2)
	result.Outsourced = result.Outsourced.Add(priorFees).Round(2)
	// 领退数量未变、只剩月初余料的批次也必须核对正式补价。
	for key, row := range past {
		byKey[key] = row
	}
	for key, row := range byKey {
		var reqID, lotID int
		if _, err := fmt.Sscanf(strings.TrimPrefix(key, row.PriorPeriod+"/"), "%d:%d:", &reqID, &lotID); err != nil {
			return biz.ErrProductionOrderConflict
		}
		if lotID > 0 {
			lots[key] = lotID
		}
	}
	if len(lots) > 0 {
		if err := priceCostLots(ctx, c, lots, byKey, byReq, to); err != nil {
			return err
		}
	}
	for _, row := range byKey {
		if row.PriorPeriod != "" {
			// 由原月及已承接各版还原累计金额，整批重算后减已计金额。
			// 普通数量差额由 Calculate 计价，此处仅列补价和分位尾差。
			if old, ok := booked[row.Key]; ok && row.Price != nil {
				delta := row.Issued.Sub(row.Returned)
				change := old.used.Add(delta).Mul(*row.Price).Round(2).Sub(old.amount)
				diff := change.Sub(delta.Mul(*row.Price).Round(2))
				if !diff.IsZero() {
					row.Adjustment = &diff
				}
			}
			if row.Issued.IsZero() && row.Returned.IsZero() && row.Adjustment == nil {
				continue
			}
		}
		sort.Strings(row.Documents)
		row.Documents = slices.Compact(row.Documents)
		result.Rows = append(result.Rows, *row)
	}
	return nil
}

func priceCostLots(ctx context.Context, c *ent.Client, lots map[string]int, rows map[string]*biz.CostMaterial, requirements map[int]*biz.ProductionOrderMaterialRequirement, to time.Time) error {
	ids := make([]int, 0, len(lots))
	for _, id := range lots {
		ids = append(ids, id)
	}
	lotRows, err := c.InventoryLot.Query().Where(inventorylot.IDIn(ids...)).All(ctx)
	if err != nil {
		return err
	}
	labels := map[int]string{}
	for _, l := range lotRows {
		labels[l.ID] = l.LotNo
	}
	items, err := c.PurchaseReceiptItem.Query().Where(purchasereceiptitem.LotIDIn(ids...), purchaseReceiptItemPostedPredicate()).WithReceipt().WithPurchaseOrderItem(func(q *ent.PurchaseOrderItemQuery) { q.WithPurchaseOrder() }).All(ctx)
	if err != nil {
		return err
	}
	prices, err := purchaseReceiptConfirmedPrices(ctx, c, items)
	if err != nil {
		return err
	}
	candidates := map[int][]*ent.PurchaseReceiptItem{}
	for _, item := range items {
		if item.LotID != nil && item.Edges.Receipt != nil && item.Edges.Receipt.Status == biz.PurchaseReceiptStatusPosted && item.Edges.Receipt.PostedAt != nil && item.Edges.Receipt.PostedAt.Before(to) {
			candidates[*item.LotID] = append(candidates[*item.LotID], item)
		}
	}
	for key, lotID := range lots {
		row := rows[key]
		row.Lot = labels[lotID]
		if len(candidates[lotID]) != 1 {
			if row.PriorPeriod == "" && row.Issued.IsPositive() {
				row.Price, row.PriceSource = nil, ""
			}
			continue
		}
		var reqID int
		sourceKey := strings.TrimPrefix(key, row.PriorPeriod+"/")
		if _, err := fmt.Sscanf(sourceKey, "%d:", &reqID); err != nil {
			return err
		}
		req := requirements[reqID]
		it := candidates[lotID][0]
		source := it.Edges.PurchaseOrderItem
		if req == nil || req.MaterialID != it.MaterialID || req.UnitID != it.UnitID || source == nil || source.Edges.PurchaseOrder == nil || source.Edges.PurchaseOrder.Currency != "CNY" {
			continue
		}
		_, price, err := confirmedPurchaseReceiptItemMoney(it, prices)
		if err != nil {
			continue
		}
		if row.Price != nil && !row.Price.Equal(price) {
			row.OriginalPrice = row.Price
		}
		row.Price = &price
		sourceLabel := "入库原价"
		if it.UnitPrice == nil && it.Amount == nil {
			sourceLabel = "采购正式补价"
		}
		row.PriceSource = it.Edges.Receipt.ReceiptNo + " · " + it.Edges.Receipt.PostedAt.In(to.Location()).Format("2006-01-02") + " · CNY " + sourceLabel
	}
	return nil
}
