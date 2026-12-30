package biz

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"
)

type CostInput struct {
	VarianceReason   string                      `json:"variance_reason,omitempty"`
	Exemptions       map[string]string           `json:"exemptions,omitempty"`
	Labor            string                      `json:"labor"`
	LaborSource      string                      `json:"labor_source"`
	Overhead         string                      `json:"overhead"`
	OverheadSource   string                      `json:"overhead_source"`
	Closing          string                      `json:"closing"`
	ClosingSource    string                      `json:"closing_source"`
	Plan             string                      `json:"plan"`
	PlanSource       string                      `json:"plan_source"`
	Notes            map[string]string           `json:"notes"`
	Materials        map[string]CostConfirmation `json:"materials"`
	Allocation       map[string]string           `json:"allocation"`
	AllocationSource string                      `json:"allocation_source"`
}
type CostConfirmation struct {
	Remaining   string `json:"remaining"`
	Scrap       string `json:"scrap"`
	Rework      string `json:"rework"`
	Reason      string `json:"reason"`
	Price       string `json:"price"`
	PriceSource string `json:"price_source"`
	Estimate    bool   `json:"estimate"`
}
type CostMaterial struct {
	PriorPeriod   string           `json:"prior_period,omitempty"`
	Documents     []string         `json:"documents,omitempty"`
	Key           string           `json:"key"`
	Line          int              `json:"line"`
	Name          string           `json:"name"`
	Unit          string           `json:"unit"`
	Channel       string           `json:"channel"`
	Lot           string           `json:"lot"`
	Opening       decimal.Decimal  `json:"opening"`
	Issued        decimal.Decimal  `json:"issued"`
	Returned      decimal.Decimal  `json:"returned"`
	Price         *decimal.Decimal `json:"price"`
	PriceSource   string           `json:"price_source"`
	OriginalPrice *decimal.Decimal `json:"original_price"`
	Estimated     bool             `json:"estimated"`
	Used          *decimal.Decimal `json:"used"`
	Amount        *decimal.Decimal `json:"amount"`
	Adjustment    *decimal.Decimal `json:"adjustment"`
}
type CostRequirement struct {
	Key       string          `json:"key"`
	Label     string          `json:"label"`
	PriorUsed decimal.Decimal `json:"prior_used"`
}
type CostProduct struct {
	Planned   *decimal.Decimal `json:"planned_quantity,omitempty"`
	ProductID int              `json:"product_id"`
	SKUID     int              `json:"product_sku_id"`
	SalesLine int              `json:"sales_line_id"`

	MonthQuantity decimal.Decimal  `json:"month_quantity"`
	Shipments     []string         `json:"shipments,omitempty"`
	Pending       string           `json:"pending,omitempty"`
	ShippedCost   *decimal.Decimal `json:"shipped_cost"`
	Direct        decimal.Decimal  `json:"direct"`
	Line          int              `json:"line"`
	Product       string           `json:"product"`
	SKU           string           `json:"sku"`
	Sale          string           `json:"sale"`
	Quantity      decimal.Decimal  `json:"quantity"`
	Shipped       decimal.Decimal  `json:"shipped"`
	Revenue       *decimal.Decimal `json:"revenue"`
	Cost          *decimal.Decimal `json:"cost"`
	UnitCost      *decimal.Decimal `json:"unit_cost"`
	Margin        *decimal.Decimal `json:"margin"`
}
type ProductionCost struct {
	PriorOutsourcedAdjustment decimal.Decimal   `json:"prior_outsourced_adjustment"`
	Exceptions                []string          `json:"exceptions,omitempty"`
	NoteLabels                map[string]string `json:"note_labels,omitempty"`
	Requirements              []CostRequirement `json:"requirements,omitempty"`
	Missing                   []CostRequirement `json:"missing,omitempty"`
	SourceChanged             bool              `json:"-"`
	RemovedMaterials          []string          `json:"removed_materials,omitempty"`
	Cursor                    int               `json:"cursor"`
	OrderID                   int               `json:"production_order_id"`
	OrderNo                   string            `json:"order_no"`
	Period                    string            `json:"period"`
	Revision                  int               `json:"revision"`
	Actor                     string            `json:"actor"`
	SavedAt                   int64             `json:"saved_at"`
	Basis                     string            `json:"basis"`
	Input                     CostInput         `json:"input"`
	Rows                      []CostMaterial    `json:"rows"`
	Products                  []CostProduct     `json:"products"`
	Opening                   decimal.Decimal   `json:"opening"`
	PriorFinished             decimal.Decimal   `json:"prior_finished"`
	PriorEstimate             bool              `json:"prior_estimate"`
	Estimated                 bool              `json:"estimated"`
	Outsourced                decimal.Decimal   `json:"outsourced"`
	Contracts                 []string          `json:"contracts"`
	Material                  *decimal.Decimal  `json:"material"`
	Total                     *decimal.Decimal  `json:"total"`
	Finished                  *decimal.Decimal  `json:"finished"`
	Variance                  *decimal.Decimal  `json:"variance"`
	Problems                  []string          `json:"problems"`
}
type CostQuery struct {
	Before                   int
	OrderID, Actor, Revision int
	Period, Key, Basis       string
	Input                    *CostInput
	Save                     bool
}
type CostRepository interface {
	ProductionCosts(context.Context, CostQuery) ([]ProductionCost, error)
}
type CostValidation struct{ Message string }

func (e *CostValidation) Error() string { return e.Message }
func CostProblem(message string) error  { return &CostValidation{message} }
func CostMonth(period string) (time.Time, time.Time, error) {
	from, err := time.ParseInLocation("2006-01", period, financeBusinessLocation)
	if err != nil || from.Year() < 2000 || from.Year() > 9998 {
		return time.Time{}, time.Time{}, ErrBadParam
	}
	return from, from.AddDate(0, 1, 0), nil
}
func CostDigest(v any) string {
	data, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
func (uc *ProductionOrderUsecase) Costs(ctx context.Context, q CostQuery) ([]ProductionCost, error) {
	if uc == nil || q.OrderID < 0 || q.Actor <= 0 || q.Revision < 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(CostRepository)
	if !ok {
		return nil, ErrBadParam
	}
	if _, _, err := CostMonth(q.Period); err != nil {
		return nil, err
	}
	if q.OrderID == 0 && (q.Revision != 0 || q.Input != nil) || q.Save && (q.OrderID <= 0 || q.Input == nil || len(q.Basis) != 64 || len(q.Key) > 128 || strings.TrimSpace(q.Key) == "") {
		return nil, ErrBadParam
	}
	if q.Input != nil {
		b, err := json.Marshal(q.Input)
		if err != nil || len(b) > 512*1024 {
			return nil, ErrBadParam
		}
		for _, value := range q.Input.Notes {
			if len([]rune(value)) > 240 {
				return nil, ErrBadParam
			}
		}
	}
	return repo.ProductionCosts(ctx, q)
}

var costNumber = regexp.MustCompile(`^(0|[1-9][0-9]{0,13})([.][0-9]{1,6})?$`)

func costDecimal(s string, digits int32) (decimal.Decimal, error) {
	if !costNumber.MatchString(s) {
		return decimal.Zero, CostProblem("请填写非负数，数量和单价最多六位小数，金额最多两位小数")
	}
	d, err := decimal.NewFromString(s)
	if err != nil || d.Exponent() < -digits {
		return decimal.Zero, CostProblem("请核对金额或数量的小数位数")
	}
	return d, nil
}
func (c *ProductionCost) Calculate() error {
	in := c.Input
	if len([]rune(in.VarianceReason)) > 240 {
		return ErrBadParam
	}
	c.Estimated = c.PriorEstimate
	sum := decimal.Zero
	priorCredit := decimal.Min(decimal.Zero, c.PriorOutsourcedAdjustment).Neg()
	known := make(map[string]bool)
	used := map[string]decimal.Decimal{}
	direct := map[int]decimal.Decimal{}
	for i := range c.Rows {
		r := &c.Rows[i]
		known[r.Key] = true
		v := in.Materials[r.Key]
		if len([]rune(v.Reason)) > 240 || len([]rune(v.PriceSource)) > 240 {
			return ErrBadParam
		}
		if v.Price != "" {
			if r.Price != nil {
				return CostProblem("已有入库价的材料不能覆盖单价，请刷新核对")
			}
			price, err := costDecimal(v.Price, 6)
			if err != nil {
				return err
			}
			if strings.TrimSpace(v.PriceSource) == "" {
				return CostProblem("手工单价须填写取价期间、税价口径和依据")
			}
			r.Price = &price
			r.PriceSource = v.PriceSource
			r.Estimated = v.Estimate
		}
		// 前期差异只修正净领用，冻结月已盘点的余料不再扣减。
		if r.PriorPeriod != "" {
			if (v.Remaining != "" && v.Remaining != "0") || v.Scrap != "" || v.Rework != "" {
				return CostProblem("前期差异不能修改已核对的余料、报废或返工")
			}
			v.Remaining = "0"
		}
		if v.Remaining == "" {
			c.Problems = append(c.Problems, r.Name+"待核余料或单价")
			continue
		}
		rest, err := costDecimal(v.Remaining, 6)
		if err != nil {
			return err
		}
		waste, rework := decimal.Zero, decimal.Zero
		if v.Scrap != "" {
			waste, err = costDecimal(v.Scrap, 6)
			if err != nil {
				return err
			}
		}
		if v.Rework != "" {
			rework, err = costDecimal(v.Rework, 6)
			if err != nil {
				return err
			}
		}
		actual := r.Opening.Add(r.Issued).Sub(r.Returned).Sub(rest)
		if r.PriorPeriod == "" && (actual.IsNegative() || waste.Add(rework).GreaterThan(actual)) {
			return CostProblem("实耗不能为负，报废和返工合计不能超过实耗")
		}
		if (waste.IsPositive() || rework.IsPositive()) && strings.TrimSpace(v.Reason) == "" {
			return CostProblem("请填写异常原因、责任和凭证依据")
		}
		r.Used = &actual
		if r.Price == nil {
			c.Problems = append(c.Problems, r.Name+"缺少单价")
			continue
		}
		amount := actual.Mul(*r.Price).Round(2)
		if r.PriorPeriod != "" && r.Adjustment != nil {
			amount = amount.Add(*r.Adjustment)
		}
		id, _, _ := strings.Cut(strings.TrimPrefix(r.Key, r.PriorPeriod+"/"), ":")
		used[id] = used[id].Add(actual)
		direct[r.Line] = direct[r.Line].Add(amount)
		if r.PriorPeriod != "" && amount.IsNegative() {
			priorCredit = priorCredit.Sub(amount)
		}
		r.Amount = &amount
		sum = sum.Add(amount)
		if r.OriginalPrice != nil && r.PriorPeriod == "" {
			d := actual.Mul(*r.Price).Sub(actual.Mul(*r.OriginalPrice)).Round(2)
			r.Adjustment = &d
		}
		c.Estimated = c.Estimated || r.Estimated
	}
	// 已有产出的需求按原需求行检查全期累计实耗，不能由另一种同名料抵消。
	for _, req := range c.Requirements {
		if req.PriorUsed.Add(used[req.Key]).IsPositive() {
			continue
		}
		c.Missing = append(c.Missing, req)
		if strings.TrimSpace(in.Exemptions[req.Key]) == "" {
			c.Problems = append(c.Problems, req.Label+"未见实耗，请核对领退料或填写免耗依据")
		}
	}
	for i := range c.Products {
		p := &c.Products[i]
		p.Direct = p.Direct.Add(direct[p.Line])
	}
	for key := range in.Materials {
		if !known[key] {
			return CostProblem("材料来源已变动，请刷新后核对")
		}
	}
	if len(c.Problems) == 0 {
		c.Material = &sum
	}
	read := func(value, source, name string) decimal.Decimal {
		if value == "" {
			c.Problems = append(c.Problems, name+"未填")
			return decimal.Zero
		}
		d, err := costDecimal(value, 2)
		if err != nil || d.IsPositive() && strings.TrimSpace(source) == "" || len([]rune(source)) > 240 {
			c.Problems = append(c.Problems, name+"金额或依据不完整")
		}
		return d
	}
	labor := read(in.Labor, in.LaborSource, "直接人工")
	overhead := read(in.Overhead, in.OverheadSource, "制造费用")
	closing := read(in.Closing, in.ClosingSource, "期末在制")
	if len(c.Problems) > 0 {
		return nil
	}
	total := c.Opening.Add(sum).Add(c.Outsourced).Add(labor).Add(overhead)
	if total.Add(c.PriorFinished).IsNegative() {
		c.Problems = append(c.Problems, "前期冲减超过累计归集，请核对原凭证与在制余额")
		return nil
	}
	// 前期冲减可由已完工部分承担，不能以历史完工余额为由任意扩大在制。
	maxClosing := total.Add(decimal.Min(priorCredit, c.PriorFinished))
	if closing.GreaterThan(maxClosing) {
		return CostProblem("期末在制不能超过本月归集与可冲减的前期完工金额之和")
	}
	finished := total.Sub(closing)
	hasOutput := false
	for _, p := range c.Products {
		if p.Quantity.IsPositive() {
			hasOutput = true
		}
	}
	if !hasOutput && finished.IsPositive() {
		c.Problems = append(c.Problems, "无净入库产量，请核对期末在制与归集金额")
		return nil
	}
	c.Total = &total
	c.Finished = &finished
	if in.Plan != "" {
		plan := read(in.Plan, in.PlanSource, "计划成本")
		if len(c.Problems) > 0 {
			return CostProblem("请核对计划成本金额和依据")
		}
		diff := total.Sub(plan)
		c.Variance = &diff
	}
	if !hasOutput || closing.IsPositive() && len(c.Products) == 1 {
		return nil
	}
	return c.allocate(c.PriorFinished.Add(finished))
}

func (c *ProductionCost) allocate(cost decimal.Decimal) error {
	// 整单校验通过后才发布任何产品行金额。带回旧分配时仍可编辑，但没有过期毛利。
	multi := len(c.Products) > 1
	keys := make(map[string]bool, len(c.Products))
	for _, p := range c.Products {
		keys[strconv.Itoa(p.Line)] = true
	}
	for key := range c.Input.Allocation {
		if !multi || !keys[key] {
			return CostProblem("分配行与生产工单不符，请重新核对")
		}
	}
	if len([]rune(c.Input.AllocationSource)) > 240 {
		return ErrBadParam
	}
	amounts := make([]decimal.Decimal, len(c.Products))
	assigned, retained := decimal.Zero, decimal.Zero
	for i, p := range c.Products {
		amount := cost
		if multi {
			text := c.Input.Allocation[strconv.Itoa(p.Line)]
			if text == "" || strings.TrimSpace(c.Input.AllocationSource) == "" {
				c.Problems = append(c.Problems, "多行工单请按分配表填写累计成本及分配依据")
				return nil
			}
			parsed, err := costDecimal(text, 2)
			if err != nil {
				return err
			}
			amount = parsed
		}
		if !p.Quantity.IsPositive() && amount.IsPositive() {
			return CostProblem("没有净入库产量的产品行不能分配完工成本")
		}
		if multi && amount.LessThan(p.Direct) {
			retained = retained.Add(p.Direct.Sub(amount))
		}
		if multi && p.Direct.IsPositive() && p.Quantity.IsPositive() && amount.IsZero() {
			return CostProblem("累计分配不足以覆盖产品直接材料，请核对分配与在制")
		}
		amounts[i] = amount
		assigned = assigned.Add(amount)
	}
	// 未随完工行结转的直接材料只能留在在制，不能挪给其他产品行。
	if retained.GreaterThan(c.Total.Sub(*c.Finished)) {
		return CostProblem("未分配的直接材料超过期末在制，请按生产行核对")
	}
	if !assigned.Equal(cost) {
		return CostProblem("分配合计须等于累计完工成本")
	}
	for i := range c.Products {
		p := &c.Products[i]
		amount := amounts[i]
		p.Cost = &amount
		if !p.Quantity.IsPositive() {
			continue
		}
		unit := amount.DivRound(p.Quantity, 6)
		p.UnitCost = &unit
		if c.Estimated || p.Revenue == nil || p.Pending != "" || !p.Shipped.IsPositive() || p.Shipped.GreaterThan(p.Quantity) {
			continue
		}
		if p.Shipped.LessThan(p.Quantity) && len(p.Shipments) == 0 {
			continue
		}
		// 一次按累计实发比例取分，不使用已舍入的单位成本再次相乘。
		shippedCost := amount.Mul(p.Shipped).DivRound(p.Quantity, 2)
		revenue := p.Revenue.Round(2)
		p.Revenue = &revenue
		margin := revenue.Sub(shippedCost)
		p.ShippedCost = &shippedCost
		p.Margin = &margin
	}
	return nil
}
