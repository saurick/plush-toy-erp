package data

import (
	"testing"

	"github.com/shopspring/decimal"
	"server/internal/data/model/ent"
)

func TestProductionCostBOMOrderImpact(t *testing.T) {
	pos := "身体"
	item := func(header int, usage string) *ent.BOMItem {
		return &ent.BOMItem{BomHeaderID: header, MaterialID: 5, UnitID: 2, Position: &pos, Quantity: decimal.RequireFromString(usage),
			Edges: ent.BOMItemEdges{Material: &ent.Material{Name: "短毛绒", Code: "ML"}, Unit: &ent.Unit{Name: "米", Precision: 2}}}
	}
	for n, want := range map[int64]string{100: "+100", 300: "+300"} {
		changes, err := bomQuantityChanges([]*ent.BOMItem{item(1, "1"), item(2, "2")}, 1, decimal.NewFromInt(n))
		if err != nil || len(changes) != 1 || changes[0] != "短毛绒 · ML 身体（米）"+want {
			t.Fatalf("%d: %+v %v", n, changes, err)
		}
	}
	changes, err := bomQuantityChanges([]*ent.BOMItem{item(1, "1"), item(2, "1")}, 1, decimal.NewFromInt(3))
	if err != nil || len(changes) != 0 {
		t.Fatalf("unchanged %v %v", changes, err)
	}
}
