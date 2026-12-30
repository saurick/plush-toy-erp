package biz

import (
	"github.com/shopspring/decimal"
	"testing"
)

func costExample() ProductionCost {
	revenue := decimal.NewFromInt(200)
	return ProductionCost{
		Input:   CostInput{Labor: "20", LaborSource: "工时表", Overhead: "10", OverheadSource: "费用表", Closing: "0", Plan: "100", PlanSource: "预算", Materials: map[string]CostConfirmation{"cloth": {Remaining: "2", Scrap: "1", Rework: "1", Reason: "裁床余料及补片", Price: "10", PriceSource: "入库单"}}},
		Opening: decimal.NewFromInt(5), Outsourced: decimal.NewFromInt(15),
		Rows:     []CostMaterial{{Key: "cloth", Opening: decimal.NewFromInt(1), Issued: decimal.NewFromInt(10), Returned: decimal.NewFromInt(2)}},
		Products: []CostProduct{{Line: 1, Quantity: decimal.NewFromInt(10), Shipped: decimal.NewFromInt(10), Revenue: &revenue}},
	}
}
func TestProductionCostAmounts(t *testing.T) {
	c := costExample()
	if err := c.Calculate(); err != nil {
		t.Fatal(err)
	}
	p := c.Products[0]
	if c.Rows[0].Used.String() != "7" || c.Material.String() != "70" || c.Total.String() != "120" || c.Variance.String() != "20" || p.UnitCost.String() != "12" || p.Margin.String() != "80" {
		t.Fatalf("amounts=%+v", c)
	}
	for _, mutate := range []func(*ProductionCost){
		func(v *ProductionCost) { v.Products[0].Shipped = decimal.NewFromInt(5) },
		func(v *ProductionCost) { v.Products[0].Revenue = nil },
		func(v *ProductionCost) { v.Input.Closing = "30"; v.Input.ClosingSource = "盘点" },
		func(v *ProductionCost) {
			m := v.Input.Materials["cloth"]
			m.Estimate = true
			v.Input.Materials["cloth"] = m
		},
		func(v *ProductionCost) { v.Input.Labor = "" },
	} {
		v := costExample()
		mutate(&v)
		if err := v.Calculate(); err != nil || v.Products[0].Margin != nil {
			t.Fatalf("unverified margin %v %+v", err, v)
		}
	}
}
func TestProductionCostConditions(t *testing.T) {
	for _, v := range []CostConfirmation{{Remaining: "10", Price: "1", PriceSource: "依据"}, {Remaining: "2", Scrap: "8", Reason: "超量"}, {Remaining: "2", Rework: "1"}, {Remaining: "0", Price: "1"}, {Remaining: "-1"}} {
		c := costExample()
		c.Input.Materials["cloth"] = v
		if v.Price == "" {
			d := decimal.NewFromInt(10)
			c.Rows[0].Price = &d
		}
		if c.Calculate() == nil {
			t.Errorf("allowed invalid %v", v)
		}
	}
	a := costExample()
	a.Input.Materials = nil
	if err := a.Calculate(); err != nil || a.Total != nil || len(a.Problems) == 0 {
		t.Fatal("missing price must stay pending")
	}
	b := costExample()
	b.Products = append(b.Products, CostProduct{Line: 2})
	if b.Calculate() != nil || len(b.Problems) == 0 {
		t.Fatal("allocation required")
	}
	b = costExample()
	b.Products = append(b.Products, CostProduct{Line: 2})
	b.Input.Allocation = map[string]string{"1": "90", "2": "30"}
	b.Input.AllocationSource = "分配表"
	if b.Calculate() == nil {
		t.Fatal("allocated to zero output")
	}
	b = costExample()
	b.Products = append(b.Products, CostProduct{Line: 2, Quantity: decimal.NewFromInt(2)})
	b.Input.Allocation = map[string]string{"1": "90", "2": "30"}
	b.Input.AllocationSource = "分配表"
	if err := b.Calculate(); err != nil || b.Products[0].Margin.String() != "110" {
		t.Fatal(err)
	}
}

func TestProductionCostEstimateAndAdjustment(t *testing.T) {
	c := costExample()
	old := decimal.NewFromInt(8)
	c.Rows[0].OriginalPrice = &old
	if err := c.Calculate(); err != nil || c.Rows[0].Adjustment.String() != "14" {
		t.Fatalf("price impact %v %v", c.Rows, err)
	}
	v := costExample()
	v.Products[0].Quantity = decimal.Zero
	if err := v.Calculate(); err != nil || v.Finished != nil || len(v.Problems) == 0 {
		t.Fatal("no output cannot receive completed cost")
	}
}

func TestProductionCostAllocationIsAtomicAndPartial(t *testing.T) {
	for _, allocation := range []map[string]string{{"1": "70", "2": "30"}, {"1": "0", "2": "120"}, {"1": "90", "2": "30", "3": "0"}} {
		c := costExample()
		c.Rows[0].Line = 1
		c.Products = append(c.Products, CostProduct{Line: 2, Quantity: decimal.NewFromInt(2)})
		c.Input.AllocationSource = "工时和材料分配表"
		c.Input.Allocation = allocation
		if c.Calculate() == nil {
			t.Fatal("invalid allocation accepted")
		}
		for _, p := range c.Products {
			if p.Margin != nil || p.Cost != nil || p.UnitCost != nil || p.ShippedCost != nil {
				t.Fatal("stale amount")
			}
		}
	}
	c := costExample()
	c.Input.Closing = "20"
	c.Input.ClosingSource = "二行在制盘点"
	c.Products = append(c.Products, CostProduct{Line: 2})
	c.Input.AllocationSource = "成品结转表"
	c.Input.Allocation = map[string]string{"1": "100", "2": "0"}
	c.Products[0].Shipped = decimal.NewFromInt(4)
	c.Products[0].Shipments = []string{"一批实发四件"}
	if err := c.Calculate(); err != nil || c.Products[0].ShippedCost.String() != "40" || c.Products[0].Margin.String() != "160" {
		t.Fatalf("partial %v %v", err, c)
	}
}
func TestProductionCostConsumptionCoverage(t *testing.T) {
	for _, exempt := range []bool{false, true} {
		c := costExample()
		c.Requirements = []CostRequirement{{Key: "cloth"}, {Key: "fill", Label: "填充棉"}}
		if exempt {
			c.Input.Exemptions = map[string]string{"fill": "客户自带填充成品，领料复核单"}
		}
		if err := c.Calculate(); err != nil || len(c.Missing) != 1 || c.Missing[0].Key != "fill" || (c.Products[0].Margin != nil) != exempt {
			t.Fatalf("exempt=%t %v %+v", exempt, err, c)
		}
	}
}
func TestProductionCostPriorCredit(t *testing.T) {
	c := costExample()
	c.PriorFinished = decimal.NewFromInt(100)
	c.Input = CostInput{Labor: "0", Overhead: "0", Closing: "0"}
	price := decimal.NewFromInt(10)
	c.Rows = []CostMaterial{{PriorPeriod: "2026-03", Key: "2026-03/7:1:本厂", Returned: decimal.NewFromInt(3), Price: &price}}
	c.Outsourced = decimal.Zero
	c.Opening = decimal.Zero
	if err := c.Calculate(); err != nil || c.Finished.String() != "-30" || c.Products[0].Cost.String() != "70" {
		t.Fatalf("credit %v %v", err, c)
	}
}

func TestProductionCostDirectMaterialsStayOnLine(t *testing.T) {
	for _, tc := range []struct {
		a, b string
		ok   bool
	}{{"1", "108", false}, {"99", "10", true}} {
		c := costExample()
		c.Opening = decimal.Zero
		c.Outsourced = decimal.Zero
		c.Rows = nil
		c.PriorFinished = decimal.NewFromInt(100)
		c.Input = CostInput{Labor: "10", LaborSource: "工时", Overhead: "0", Closing: "1", ClosingSource: "盘点", Allocation: map[string]string{"1": tc.a, "2": tc.b}, AllocationSource: "凭证"}
		c.Products[0].Direct = decimal.NewFromInt(100)
		c.Products = append(c.Products, CostProduct{Line: 2, Quantity: decimal.NewFromInt(10), Direct: decimal.NewFromInt(10)})
		err := c.Calculate()
		if (err == nil) != tc.ok || (c.Products[0].Margin != nil) != tc.ok {
			t.Fatalf("retained %+v %v", tc, err)
		}
	}
}

func TestProductionCostNegativeCorrectionWithWIP(t *testing.T) {
	for _, source := range []string{"price", "return", "contract"} {
		for _, closing := range []string{"20", "21"} {
			c := ProductionCost{PriorFinished: decimal.NewFromInt(50), Input: CostInput{Labor: "0", Overhead: "0", Closing: closing, ClosingSource: "B 盘点", Allocation: map[string]string{"1": "40", "2": "0"}, AllocationSource: "完工分配表", Materials: map[string]CostConfirmation{"B": {Remaining: "0"}}},
				Products: []CostProduct{{Line: 1, Quantity: decimal.NewFromInt(10), Direct: decimal.NewFromInt(50)}, {Line: 2}}}
			ten := decimal.NewFromInt(10)
			c.Rows = []CostMaterial{{Key: "B", Line: 2, Issued: decimal.NewFromInt(2), Price: &ten}}
			credit := ten.Neg()
			correction := CostMaterial{Line: 1, PriorPeriod: "2026-10", Key: "2026-10/A", Price: &ten}
			switch source {
			case "contract":
				c.Outsourced = credit
				c.PriorOutsourcedAdjustment = credit
				c.Products[0].Direct = decimal.NewFromInt(40)
			case "price":
				correction.Adjustment = &credit
			case "return":
				correction.Returned = decimal.NewFromInt(1)
			}
			if source != "contract" {
				c.Rows = append(c.Rows, correction)
			}
			err := c.Calculate()
			if closing == "21" {
				if err == nil || c.Total != nil {
					t.Fatalf("inflated closing %s %v", source, err)
				}
			} else if err != nil || c.Total.String() != "10" || c.Finished.String() != "-10" || c.Products[0].Cost.String() != "40" || !c.Products[1].Cost.IsZero() {
				t.Fatalf("correction %s %v %+v", source, err, c)
			}
		}
	}
}
func TestProductionCostHalfCentMargins(t *testing.T) {
	for _, tc := range []struct{ revenue, margin string }{{"10.005", "0"}, {"10.004", "-0.01"}, {"10.015", "0.01"}} {
		v := decimal.RequireFromString(tc.revenue)
		c := ProductionCost{Input: CostInput{Labor: "20.02", LaborSource: "工时表", Closing: "0", Overhead: "0"}, Products: []CostProduct{{Line: 1, Quantity: decimal.NewFromInt(2), Shipped: decimal.NewFromInt(1), Shipments: []string{"发货凭据"}, Revenue: &v}}}
		if err := c.Calculate(); err != nil {
			t.Fatal(err)
		}
		p := c.Products[0]
		if p.Margin.String() != tc.margin || !p.Revenue.Sub(*p.ShippedCost).Equal(*p.Margin) {
			t.Fatalf("margin %+v", p)
		}
	}
}
