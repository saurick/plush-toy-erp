package data

import (
	"context"
	"github.com/shopspring/decimal"
	"sort"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/bomitem"
	"server/internal/data/model/ent/productionorderitem"
)

func (r *productionOrderRepo) ProductionBOMImpact(ctx context.Context, item, from, to int) (*biz.BOMImpact, error) {
	tx, err := beginClientReadSnapshot(ctx, r.data)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	c := tx.client
	selected, err := c.ProductionOrderItem.Get(ctx, item)
	if err != nil {
		return nil, err
	}
	left, err := c.BOMHeader.Get(ctx, from)
	if err != nil {
		return nil, err
	}
	right, err := c.BOMHeader.Get(ctx, to)
	if err != nil {
		return nil, err
	}
	if selected.BomHeaderID == nil || *selected.BomHeaderID != from || left.ProductID != selected.ProductID || right.ProductID != selected.ProductID {
		return nil, biz.ErrProductionOrderReferenceInvalid
	}
	out := &biz.BOMImpact{From: left.Version, To: right.Version}
	text := func(v *string) string {
		if v == nil {
			return ""
		}
		return strings.TrimSpace(*v)
	}
	out.Reason = text(right.Note)
	out.Planned = selected.PlannedQuantity
	out.OriginalReason = text(left.Note)
	out.FromHair, out.ToHair = text(left.HairDirection), text(right.HairDirection)

	parts, err := c.BOMItem.Query().Where(bomitem.BomHeaderIDIn(from, to)).WithMaterial().WithUnit().Order(ent.Asc(bomitem.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, part := range parts {
		m, u := part.Edges.Material, part.Edges.Unit
		if m == nil || u == nil {
			return nil, biz.ErrProductionOrderReferenceInvalid
		}
		required, err := biz.RoundRequiredUnitQuantity(biz.MaterialPartUsage(selected.PlannedQuantity, part.Quantity, part.LossRate), u.Precision)
		if err != nil {
			return nil, err
		}
		hair := out.FromHair
		if part.BomHeaderID == to {
			hair = out.ToHair
		}
		out.Lines = append(out.Lines, biz.BOMImpactLine{Hair: hair, Pieces: text(part.PieceCount), Note: text(part.Note), HeaderID: part.BomHeaderID, MaterialID: m.ID, UnitID: u.ID, Material: m.Name + " · " + m.Code, Unit: u.Name, Position: text(part.Position), Operation: strings.TrimSpace(text(part.ProcessBase) + " " + text(part.ProcessMethod)), Usage: part.Quantity.String(), Loss: part.LossRate.String(), Required: required})
	}
	orders, err := c.ProductionOrderItem.Query().Where(productionorderitem.BomHeaderIDIn(from, to)).WithProductionOrder().Order(ent.Asc(productionorderitem.FieldID)).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, line := range orders {
		if order := line.Edges.ProductionOrder; order != nil && order.Status == biz.ProductionOrderStatusReleased {
			var changes []string
			if *line.BomHeaderID != to {
				changes, err = bomQuantityChanges(parts, from, line.PlannedQuantity)
				if err != nil {
					return nil, err
				}
			}
			out.Orders = append(out.Orders, biz.BOMImpactOrder{Changes: changes, Number: order.OrderNo, Line: line.LineNo, HeaderID: *line.BomHeaderID, Quantity: line.PlannedQuantity})
		}
	}
	return out, tx.Commit()
}

// 每条用料先按原单位精度取整，之后只合并同一材料、单位和部位。
func bomQuantityChanges(parts []*ent.BOMItem, from int, quantity decimal.Decimal) ([]string, error) {
	type key struct {
		material, unit int
		position       string
	}
	totals := map[key]decimal.Decimal{}
	labels := map[key]string{}
	for _, p := range parts {
		pos := ""
		if p.Position != nil {
			pos = strings.TrimSpace(*p.Position)
		}
		k := key{p.MaterialID, p.UnitID, pos}
		n, err := biz.RoundRequiredUnitQuantity(biz.MaterialPartUsage(quantity, p.Quantity, p.LossRate), p.Edges.Unit.Precision)
		if err != nil {
			return nil, err
		}
		if p.BomHeaderID == from {
			n = n.Neg()
		}
		totals[k] = totals[k].Add(n)
		labels[k] = strings.TrimSpace(p.Edges.Material.Name+" · "+p.Edges.Material.Code+" "+pos) + "（" + p.Edges.Unit.Name + "）"
	}
	var out []string
	for k, v := range totals {
		if v.IsZero() {
			continue
		}
		sign := ""
		if v.IsPositive() {
			sign = "+"
		}
		out = append(out, labels[k]+sign+v.String())
	}
	sort.Strings(out)
	return out, nil
}
