package data

import (
	"context"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"
	"server/internal/data/model/ent/customer"
	"server/internal/data/model/ent/material"
	"server/internal/data/model/ent/outsourcingorder"
	"server/internal/data/model/ent/process"
	"server/internal/data/model/ent/product"
	"server/internal/data/model/ent/productionfact"
	"server/internal/data/model/ent/productsku"
	"server/internal/data/model/ent/purchaseorder"
	"server/internal/data/model/ent/qualityinspection"
	"server/internal/data/model/ent/supplier"
)

func datedNumberPrefix(code string, now time.Time) string {
	return code + "-" + now.In(time.FixedZone("Asia/Shanghai", 8*3600)).Format("20060102") + "-"
}

// 建议号不占号，所有生命周期均占用原编号。最终由保存的唯一约束裁决。
func (r *masterDataRepo) SuggestBusinessNumber(ctx context.Context, kind string) (string, error) {
	var prefix string
	var values []string
	var err error
	client := r.data.postgres
	switch kind {
	case "customers":
		prefix = datedNumberPrefix("CUS", time.Now())
		values, err = client.Customer.Query().Where(customer.CodeHasPrefix(prefix)).Select(customer.FieldCode).Strings(ctx)
	case "suppliers":
		prefix = datedNumberPrefix("SUP", time.Now())
		values, err = client.Supplier.Query().Where(supplier.CodeHasPrefix(prefix)).Select(supplier.FieldCode).Strings(ctx)
	case "materials":
		prefix = datedNumberPrefix("MAT", time.Now())
		values, err = client.Material.Query().Where(material.CodeHasPrefix(prefix)).Select(material.FieldCode).Strings(ctx)
	case "processes":
		prefix = datedNumberPrefix("PROC", time.Now())
		values, err = client.Process.Query().Where(process.CodeHasPrefix(prefix)).Select(process.FieldCode).Strings(ctx)
	case "products":
		prefix = datedNumberPrefix("PRD", time.Now())
		values, err = client.Product.Query().Where(product.CodeHasPrefix(prefix)).Select(product.FieldCode).Strings(ctx)
	case "product_skus":
		prefix = datedNumberPrefix("SKU", time.Now())
		values, err = client.ProductSKU.Query().Where(productsku.SkuCodeHasPrefix(prefix)).Select(productsku.FieldSkuCode).Strings(ctx)
	case "purchase_orders":
		prefix = datedNumberPrefix("PO", time.Now())
		values, err = client.PurchaseOrder.Query().Where(purchaseorder.PurchaseOrderNoHasPrefix(prefix)).Select(purchaseorder.FieldPurchaseOrderNo).Strings(ctx)
	case "outsourcing_orders":
		prefix = datedNumberPrefix("OUT", time.Now())
		values, err = client.OutsourcingOrder.Query().Where(outsourcingorder.OutsourcingOrderNoHasPrefix(prefix)).Select(outsourcingorder.FieldOutsourcingOrderNo).Strings(ctx)
	case "quality_inspections":
		prefix = datedNumberPrefix("QI", time.Now())
		values, err = client.QualityInspection.Query().Where(qualityinspection.InspectionNoHasPrefix(prefix)).Select(qualityinspection.FieldInspectionNo).Strings(ctx)
	default:
		return "", biz.ErrBadParam
	}
	if err != nil {
		return "", err
	}
	return nextBusinessNumber(prefix, values)
}

func nextReturnNumber(ctx context.Context, client *ent.Client) (string, error) {
	prefix := datedNumberPrefix("PRT", time.Now())
	values, err := client.ProductionFact.Query().Where(productionfact.FactNoHasPrefix(prefix)).Select(productionfact.FieldFactNo).Strings(ctx)
	if err != nil {
		return "", err
	}
	return nextBusinessNumber(prefix, values)
}
