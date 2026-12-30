package data

import (
	"context"
	"fmt"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"
)

func bomAuditKey(h *ent.BOMHeader) string {
	return fmt.Sprintf("产品 #%d · %s", h.ProductID, h.Version)
}

func bomSnapshot(h *ent.BOMHeader, count int) masterSnapshot {
	return masterSnapshot{"product_id": h.ProductID, "version": h.Version, "status": h.Status, "quantity_text": h.QuantityText, "item_count": count}
}

func bomAuditLine(item *ent.BOMItem) string {
	if item == nil {
		return "—"
	}
	return fmt.Sprintf("物料 #%d，单位 #%d，用量 %.32s，损耗率 %.32s", item.MaterialID, item.UnitID, item.Quantity.String(), item.LossRate.String())
}

// Both queries order by persistent line ID. Merge without serializing source
// snapshots or attributing multiple uses of one material to the same line.
func bomLineChanges(old, next []*ent.BOMItem) (string, string) {
	const maxLines = 8
	var before, after []string
	total := 0
	for len(old) > 0 || len(next) > 0 {
		var a, b *ent.BOMItem
		switch {
		case len(old) == 0 || len(next) > 0 && next[0].ID < old[0].ID:
			b, next = next[0], next[1:]
		case len(next) == 0 || old[0].ID < next[0].ID:
			a, old = old[0], old[1:]
		default:
			a, old = old[0], old[1:]
			b, next = next[0], next[1:]
			if a.MaterialID == b.MaterialID && a.UnitID == b.UnitID && a.Quantity.Equal(b.Quantity) && a.LossRate.Equal(b.LossRate) {
				continue
			}
		}
		total++
		if total > maxLines {
			continue
		}
		prefix := fmt.Sprintf("%d. ", total)
		before = append(before, prefix+bomAuditLine(a))
		after = append(after, prefix+bomAuditLine(b))
	}
	if total > maxLines {
		omitted := fmt.Sprintf("另有 %d 行变更", total-maxLines)
		before = append(before, omitted)
		after = append(after, omitted)
	}
	return strings.Join(before, "\n"), strings.Join(after, "\n")
}

func auditBOMSave(ctx context.Context, c *ent.Client, old, h *ent.BOMHeader, previous, items []*ent.BOMItem) error {
	var before masterSnapshot
	after := bomSnapshot(h, len(items))
	left, right := bomLineChanges(previous, items)
	if old != nil {
		before = bomSnapshot(old, len(previous))
		before["item_changes"] = left
	}
	after["item_changes"] = right
	return appendMasterChange(ctx, c, "bom", h.ID, bomAuditKey(h), "", before, after)
}

func auditBOMStatus(ctx context.Context, c *ent.Client, h *ent.BOMHeader, status string) error {
	action := "archived"
	if status == biz.BOMStatusActive {
		action = "activated"
	}
	return appendMasterChange(ctx, c, "bom", h.ID, bomAuditKey(h), action, masterSnapshot{"status": h.Status}, masterSnapshot{"status": status})
}
