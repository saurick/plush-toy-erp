package data

import (
	"context"
	"fmt"
	"strings"

	"server/internal/biz"
	"server/internal/data/model/ent"

	"github.com/shopspring/decimal"
)

// Single-statement writes need the same atomic boundary as aggregate writes.
func masterWrite[T any](ctx context.Context, r *masterDataRepo, write func(*ent.Client) (*T, error)) (*T, error) {
	tx, err := r.data.postgres.Tx(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { rollbackEntTx(ctx, tx, r.log) }()
	out, err := write(tx.Client())
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	tx = nil
	return out, nil
}

type masterSnapshot map[string]any

func customerSnapshot(v *ent.Customer) masterSnapshot {
	return masterSnapshot{"code": v.Code, "name": v.Name, "short_name": v.ShortName, "is_active": v.IsActive,
		"default_payment_method": v.DefaultPaymentMethod, "default_payment_term_days": v.DefaultPaymentTermDays, "tax_no": v.TaxNo, "country_region": v.CountryRegion,
		"default_delivery_recipient": v.DefaultDeliveryRecipient, "default_delivery_phone": v.DefaultDeliveryPhone, "default_delivery_address": v.DefaultDeliveryAddress}
}

func supplierSnapshot(v *ent.Supplier) masterSnapshot {
	return masterSnapshot{"code": v.Code, "name": v.Name, "short_name": v.ShortName, "is_active": v.IsActive,
		"supplier_type": v.SupplierType, "tax_no": v.TaxNo, "address": v.Address, "default_payment_term_days": v.DefaultPaymentTermDays, "default_payment_method": v.DefaultPaymentMethod,
		"default_invoice_required": v.DefaultInvoiceRequired, "default_invoice_category": v.DefaultInvoiceCategory}
}

func materialSnapshot(v *ent.Material) masterSnapshot {
	return masterSnapshot{"code": v.Code, "name": v.Name, "is_active": v.IsActive, "supplier_id": v.SupplierID, "supplier_item_no": v.SupplierItemNo, "category": v.Category,
		"stock_category": v.StockCategory, "default_warehouse_id": v.DefaultWarehouseID, "spec": v.Spec, "color": v.Color, "default_unit_id": v.DefaultUnitID}
}

func productSnapshot(v *ent.Product) masterSnapshot {
	return masterSnapshot{"code": v.Code, "name": v.Name, "is_active": v.IsActive, "style_no": v.StyleNo, "customer_style_no": v.CustomerStyleNo, "english_name": v.EnglishName,
		"hs_code": v.HsCode, "default_unit_id": v.DefaultUnitID, "unit_net_weight_g": v.UnitNetWeightG}
}

func skuSnapshot(v *ent.ProductSKU) masterSnapshot {
	return masterSnapshot{"sku_code": v.SkuCode, "sku_name": v.SkuName, "is_active": v.IsActive, "product_id": v.ProductID, "customer_sku": v.CustomerSku, "barcode": v.Barcode,
		"color": v.Color, "color_no": v.ColorNo, "size": v.Size, "packaging_version": v.PackagingVersion, "default_unit_id": v.DefaultUnitID, "unit_net_weight_g": v.UnitNetWeightG}
}

func masterScalar(value any) any {
	switch v := value.(type) {
	case *int:
		if v != nil {
			return *v
		}
	case *bool:
		if v != nil {
			return *v
		}
	case *decimal.Decimal:
		if v != nil {
			return v.String()
		}
	case *string:
		if v != nil {
			return masterScalar(*v)
		}
	case string:
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	case int, bool:
		return v
	}
	return nil
}

// Compare before masking so two phone numbers with the same suffix still
// produce evidence. Only changed fields cross into the persisted payload.
func appendMasterChange(ctx context.Context, c *ent.Client, kind string, id int, key, action string, old, next masterSnapshot) error {
	before, after := map[string]any{}, map[string]any{}
	fields := biz.MasterAuditFields(kind)
	if len(fields) == 0 || id <= 0 {
		return biz.ErrBadParam
	}
	for _, field := range fields {
		a, b := masterScalar(old[field]), masterScalar(next[field])
		if a == b {
			continue
		}
		x, y := biz.MasterAuditValue(field, a), biz.MasterAuditValue(field, b)
		if x == y {
			y = fmt.Sprint(y) + biz.MasterAuditChanged
		}
		if old != nil {
			before[field] = x
		}
		after[field] = y
	}
	if len(after) == 0 {
		return nil
	}
	if action == "" {
		action = "updated"
		if old == nil {
			action = "created"
		} else if _, ok := after["is_active"]; ok {
			action = "status_changed"
		} else {
			for _, field := range []string{"default_payment_method", "default_payment_term_days", "tax_no", "default_invoice_required", "default_invoice_category"} {
				if _, changed := after[field]; changed {
					action = "terms_changed"
					break
				}
			}
		}
	}
	actor := map[string]any{}
	if admin, ok := biz.GetCurrentAdminFromContext(ctx); ok {
		actor["id"] = admin.ID
	} else if claims, ok := biz.GetClaimsFromContext(ctx); ok && claims.IsAdmin() {
		actor["id"] = claims.UserID
	}
	key = biz.MasterAuditText(key)
	target := map[string]any{"type": kind, "id": id, "key": key, "name": key}
	return appendRuntimeAudit(ctx, c, &biz.RuntimeAuditEventCreate{Source: biz.MasterAuditSource, EventType: kind, EventKey: kind + "." + action, Payload: map[string]any{
		"actor": actor, "target": target, "before": before, "after": after,
	}})
}
