package data

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"sort"
	"strconv"
	"strings"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	pc "server/internal/data/model/ent/productioncostreview"

	"entgo.io/ent/dialect/sql"
	"github.com/shopspring/decimal"
)

var _ biz.CostRepository = (*productionOrderRepo)(nil)

func costSnapshot(row *ent.ProductionCostReview) (biz.ProductionCost, error) {
	var out biz.ProductionCost
	raw, err := json.Marshal(row.Snapshot)
	if err != nil {
		return out, err
	}
	if err = json.Unmarshal(raw, &out); err != nil {
		return out, err
	}
	if out.OrderID != row.ProductionOrderID || out.Period != row.Period || out.Revision != row.Revision {
		return out, biz.ErrProductionOrderConflict
	}
	return out, nil
}

// 正式保存按生产单串行。读旧版只返回当时的快照，不用今天的数量、单价回算。
func (r *productionOrderRepo) ProductionCosts(ctx context.Context, q biz.CostQuery) ([]biz.ProductionCost, error) {
	if !q.Save {
		snap, err := beginClientReadSnapshot(ctx, r.data)
		if err != nil {
			return nil, err
		}
		defer snap.Rollback()
		rows, err := readCostRecords(ctx, snap.client, q)
		if err != nil {
			return nil, err
		}
		return rows, snap.Commit()
	}
	return r.saveProductionCost(ctx, q, time.Now())
}

func (r *productionOrderRepo) saveProductionCost(ctx context.Context, q biz.CostQuery, now time.Time) ([]biz.ProductionCost, error) {
	tx, err := r.beginProductionOrderCommandTx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.sqlTx.Rollback() }()
	if err = r.lockProductionOrderCommandSource(ctx, tx.sqlTx, q.OrderID); err != nil {
		return nil, err
	}
	c := tx.client
	hash := biz.CostDigest(q)
	old, err := c.ProductionCostReview.Query().Where(pc.CreatedBy(q.Actor), pc.IdempotencyKey(q.Key)).Only(ctx)
	if err == nil {
		if old.PayloadHash != hash {
			return nil, biz.ErrIdempotencyConflict
		}
		saved, err := costSnapshot(old)
		return []biz.ProductionCost{saved}, err
	}
	if !ent.IsNotFound(err) {
		return nil, err
	}
	// 已保存请求按原快照重放。新版本只能在业务月开始后形成结转依赖。
	from, _, err := biz.CostMonth(q.Period)
	if err != nil {
		return nil, err
	}
	if from.After(now) {
		return nil, biz.CostProblem("未来月份仅可试算，请到当月再保存")
	}
	later, err := c.ProductionCostReview.Query().Where(pc.ProductionOrderID(q.OrderID), pc.PeriodGT(q.Period)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if later {
		return nil, biz.CostProblem("已有后续月份引用，请在最新月份核对调整")
	}
	state, err := costBasis(ctx, c, q)
	if err != nil {
		return nil, err
	}
	if state.Revision != q.Revision || state.Basis != q.Basis {
		return nil, biz.ErrProductionOrderConflict
	}
	// 采购、出货不与工单共用锁。提交前再次读取，历史清单也会复核之后到达的来源变化。
	verify, err := costBasis(ctx, c, q)
	if err != nil {
		return nil, err
	}
	if verify.Basis != state.Basis {
		return nil, biz.ErrProductionOrderConflict
	}
	user, err := c.AdminUser.Get(ctx, q.Actor)
	if err != nil {
		return nil, err
	}
	state.Actor = user.Username
	if user.DisplayName != nil && *user.DisplayName != "" {
		state.Actor = *user.DisplayName
	}
	state.SavedAt = now.Unix()
	state.Revision++
	raw, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	var snapshot map[string]any
	if err = json.Unmarshal(raw, &snapshot); err != nil {
		return nil, err
	}
	_, err = c.ProductionCostReview.Create().SetProductionOrderID(q.OrderID).SetPeriod(q.Period).SetCreatedBy(q.Actor).SetCreatedAt(now).SetRevision(state.Revision).SetIdempotencyKey(q.Key).SetPayloadHash(hash).SetSnapshot(snapshot).Save(ctx)
	if ent.IsConstraintError(err) {
		return nil, biz.ErrProductionOrderConflict
	}
	if err != nil {
		return nil, err
	}
	if err = tx.sqlTx.Commit(); err != nil {
		return nil, err
	}
	return []biz.ProductionCost{*state}, nil
}

func readCostRecords(ctx context.Context, c *ent.Client, q biz.CostQuery) ([]biz.ProductionCost, error) {
	if q.OrderID > 0 && q.Input != nil {
		state, err := costBasis(ctx, c, q)
		if err != nil {
			return nil, err
		}
		return []biz.ProductionCost{*state}, nil
	}
	query := c.ProductionCostReview.Query().Where(pc.Period(q.Period))
	if q.OrderID > 0 {
		query.Where(pc.ProductionOrderID(q.OrderID))
	}
	if q.Revision > 0 {
		query.Where(pc.Revision(q.Revision))
	}
	if q.Before > 0 {
		query.Where(pc.IDLT(q.Before))
	}
	rows, err := query.Order(ent.Desc(pc.FieldID)).Limit(25).All(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]biz.ProductionCost, 0, len(rows))
	for _, row := range rows {
		record, err := costSnapshot(row)
		if err != nil {
			return nil, err
		}
		// 只有最后可改的一版需要与当前事实比对。冻结版本始终展示原始快照。
		later, e := c.ProductionCostReview.Query().Where(pc.ProductionOrderID(row.ProductionOrderID), pc.IDGT(row.ID)).Exist(ctx)
		if e != nil {
			return nil, e
		}
		if !later {
			live, e := costBasis(ctx, c, biz.CostQuery{OrderID: row.ProductionOrderID, Period: row.Period, Input: &biz.CostInput{}})
			var invalid *biz.CostValidation
			if e != nil && !errors.As(e, &invalid) && !errors.Is(e, biz.ErrProductionOrderInvalidState) {
				return nil, e
			}
			record.SourceChanged = e != nil || live.Basis != record.Basis
		}
		record.Cursor = row.ID
		result = append(result, record)
	}
	return result, nil
}

func costBasis(ctx context.Context, c *ent.Client, q biz.CostQuery) (*biz.ProductionCost, error) {
	from, to, err := biz.CostMonth(q.Period)
	if err != nil {
		return nil, err
	}
	a, err := loadProductionOrderAggregate(ctx, c, q.OrderID)
	if err != nil {
		return nil, err
	}
	if a.Order.ReleasedAt == nil || !a.Order.ReleasedAt.Before(to) || (a.Order.Status != biz.ProductionOrderStatusReleased && a.Order.Status != biz.ProductionOrderStatusClosed) {
		return nil, biz.ErrProductionOrderInvalidState
	}
	result := &biz.ProductionCost{OrderID: q.OrderID, OrderNo: a.Order.OrderNo, Period: q.Period, Problems: []string{}, Contracts: []string{}, Rows: []biz.CostMaterial{}, Products: []biz.CostProduct{}}
	if a.MaterialRequirementsState == biz.ProductionOrderMaterialRequirementsNeedsReview {
		result.Problems = append(result.Problems, "冻结用料不完整")
	}
	result.NoteLabels = map[string]string{}
	numbers := map[int]int{}
	for _, item := range a.Items {
		numbers[item.ID] = item.LineNo
	}
	for _, r := range a.MaterialRequirements {
		k := strconv.Itoa(r.ProductionOrderItemID) + ":" + strconv.Itoa(r.MaterialID) + ":" + strconv.Itoa(r.UnitID)
		result.NoteLabels[k] = "第 " + strconv.Itoa(numbers[r.ProductionOrderItemID]) + " 行 · " + r.MaterialNameSnapshot + " · " + r.MaterialCodeSnapshot + "（" + r.UnitNameSnapshot + "）"
	}
	// 同一工单的保存串行且只追加。每月只读最终一版，供前期差异和当期版本校验共用。
	history, err := c.ProductionCostReview.Query().Where(func(s *sql.Selector) {
		t := sql.Table(pc.Table)
		ids := sql.Select(sql.Max(t.C(pc.FieldID))).From(t).Where(sql.And(
			sql.EQ(t.C(pc.FieldProductionOrderID), q.OrderID), sql.LTE(t.C(pc.FieldPeriod), q.Period),
		)).GroupBy(t.C(pc.FieldPeriod))
		s.Where(sql.In(s.C(pc.FieldID), ids))
	}).Order(ent.Asc(pc.FieldPeriod)).All(ctx)
	if err != nil {
		return nil, err
	}
	var current, last biz.ProductionCost
	var frozen []biz.ProductionCost
	for _, row := range history {
		record, err := costSnapshot(row)
		if err != nil {
			return nil, err
		}
		if row.Period == q.Period {
			current = record

		} else {
			last = record
			frozen = append(frozen, record)
		}
	}
	if len(frozen) > 0 {
		if last.Period != from.AddDate(0, -1, 0).Format("2006-01") || last.Finished == nil || last.Estimated || len(last.Problems) > 0 {
			return nil, biz.CostProblem("请先完成上月核对、暂估转正和期末在制确认")
		}
		result.Opening, err = decimal.NewFromString(last.Input.Closing)
		if err != nil {
			return nil, err
		}
		result.PriorFinished = last.PriorFinished.Add(*last.Finished)
		result.PriorEstimate = last.Estimated
	} else if a.Order.ReleasedAt.Before(from) {
		if q.Save {
			return nil, biz.CostProblem("请先从发布月开始保存核对，不能跳月")
		}
		result.Problems = append(result.Problems, "缺少上月核对，请从工单发布月开始归集")
	}
	if err = loadCostMaterials(ctx, c, a, from, to, frozen, result); err != nil {
		return nil, err
	}
	sort.Slice(result.Rows, func(i, j int) bool { return result.Rows[i].Key < result.Rows[j].Key })
	sort.Strings(result.Contracts)
	sort.Strings(result.Problems)
	if err = loadCostProducts(ctx, c, a, to, result); err != nil {
		return nil, err
	}
	sort.Strings(result.Exceptions)
	costCoverage(a, frozen, result)
	// 依据只包含核算来源，不含本人次序、上一版手工价或新输入。
	result.Basis = biz.CostDigest(result)
	result.Revision = current.Revision
	previous := map[string]biz.CostMaterial{}
	for _, m := range current.Rows {
		previous[m.Key] = m
	}
	for i := range result.Rows {
		row := &result.Rows[i]
		if prev, ok := previous[row.Key]; ok && row.PriorPeriod == "" && (prev.Estimated || current.Input.Materials[row.Key].Price != "" && row.Price != nil) {
			row.OriginalPrice = prev.Price
		}
		delete(previous, row.Key)
	}
	result.Input = *q.Input
	result.Input.Notes = maps.Clone(q.Input.Notes)
	for k, v := range q.Input.Notes {
		if _, valid := result.NoteLabels[k]; valid {
			continue
		}
		old, exists := current.Input.Notes[k]
		if q.Save || !exists || old != v {
			return nil, biz.CostProblem("核对说明关联的材料已变更，请刷新工单")
		}
		delete(result.Input.Notes, k)
		label := current.NoteLabels[k]
		if label == "" {
			label = "原材料"
		}
		result.RemovedMaterials = append(result.RemovedMaterials, label+" · 核对说明")
	}
	// 只接管上次保存的原样手工价。不同输入仍由 Calculate 拒绝，重放也不能修改原请求。
	result.Input.Materials = maps.Clone(q.Input.Materials)
	// 已撤销的来源不再有可编辑行。仅在试算时移除原封带回的值，拒绝未知或新改的隐藏输入。
	if !q.Save {
		for key, row := range previous {
			old, saved := current.Input.Materials[key]
			if v, exists := result.Input.Materials[key]; exists && saved && v == old {
				delete(result.Input.Materials, key)
				result.RemovedMaterials = append(result.RemovedMaterials, row.Name+" · "+row.Lot)
			}
		}
	}
	for _, m := range result.Rows {
		v := result.Input.Materials[m.Key]
		old := current.Input.Materials[m.Key]
		if m.Price != nil && m.OriginalPrice != nil && v.Price != "" &&
			v.Price == old.Price && v.PriceSource == old.PriceSource && v.Estimate == old.Estimate {
			v.Price, v.PriceSource, v.Estimate = "", "", false
			result.Input.Materials[m.Key] = v
		}
	}
	result.Input.Exemptions = maps.Clone(q.Input.Exemptions)
	if err = result.Calculate(); err != nil {
		// 新来源可能让旧版期末在制或分摊超过新金额。带回时仍须能编辑，保存一律严格校验。
		var problem *biz.CostValidation
		if q.Save || current.Revision == 0 || !errors.As(err, &problem) {
			return nil, err
		}
		// 历史无说明可序列化为 null，页面带回时为 {}。仅试算比较内容，原键重放仍校验原始请求指纹。
		restored := current.Input
		if maps.Equal(restored.Notes, q.Input.Notes) {
			restored.Notes = q.Input.Notes
		}
		if biz.CostDigest(restored) != biz.CostDigest(*q.Input) {
			return nil, err
		}
		result.Problems = append(result.Problems, problem.Message)
	}
	for key, value := range result.Input.Exemptions {
		if len([]rune(value)) > 240 {
			return nil, biz.ErrBadParam
		}
		found := false
		for _, req := range result.Missing {
			if req.Key == key {
				found = true
				break
			}
		}
		if found {
			continue
		}
		old, ok := current.Input.Exemptions[key]
		if q.Save || !ok || old != value {
			return nil, biz.CostProblem("免耗依据与当前缺耗行不符，请清除后重新核对")
		}
		delete(result.Input.Exemptions, key)
		result.RemovedMaterials = append(result.RemovedMaterials, "已失效免耗依据")
	}
	sort.Strings(result.RemovedMaterials)
	return result, nil
}

// 同一部位的替料沿用需求 ID。按月取最后版本，包含已承接的冲减与补差。
func costCoverage(a *biz.ProductionOrderAggregate, frozen []biz.ProductionCost, result *biz.ProductionCost) {
	used := map[string]decimal.Decimal{}
	direct := map[int]decimal.Decimal{}
	for _, h := range frozen {
		for _, m := range h.Rows {
			key, _, _ := strings.Cut(strings.TrimPrefix(m.Key, m.PriorPeriod+"/"), ":")
			if m.Used != nil {
				used[key] = used[key].Add(*m.Used)
			}
			if m.Amount != nil {
				direct[m.Line] = direct[m.Line].Add(*m.Amount)
			}
		}
	}
	produced := map[int]bool{}
	for i := range result.Products {
		p := &result.Products[i]
		p.Direct = direct[p.Line]
		if p.Quantity.IsPositive() {
			produced[p.Line] = true
		}
	}
	lines := map[int]int{}
	for _, item := range a.Items {
		for i := range result.Products {
			p := &result.Products[i]
			if p.Line != item.LineNo {
				continue
			}
			p.ProductID = item.ProductID
			if item.ProductSKUID != nil {
				p.SKUID = *item.ProductSKUID
			}
			if item.SalesOrderItemID != nil {
				p.SalesLine = *item.SalesOrderItemID
			}
		}
		lines[item.ID] = item.LineNo
	}
	for _, r := range a.MaterialRequirements {
		line := lines[r.ProductionOrderItemID]
		if !produced[line] || !r.PlannedQuantity.IsPositive() {
			continue
		}
		k := strconv.Itoa(r.ID)
		result.Requirements = append(result.Requirements, biz.CostRequirement{Key: k, Label: "第 " + strconv.Itoa(line) + " 行 · " + r.MaterialNameSnapshot + " · " + r.MaterialCodeSnapshot + "（需求 " + k + "）", PriorUsed: used[k]})
	}
}
