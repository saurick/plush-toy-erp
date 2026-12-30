package biz

import "context"

type BusinessNumberReader interface {
	SuggestBusinessNumber(context.Context, string) (string, error)
}

func BusinessNumberAccess(kind string) (permission, module string) {
	switch kind {
	case "customers":
		return PermissionCustomerCreate, "customers"
	case "suppliers":
		return PermissionSupplierCreate, "suppliers"
	case "materials":
		return PermissionMaterialCreate, "materials"
	case "processes":
		return PermissionProcessCreate, "processes"
	case "products":
		return PermissionProductCreate, "products"
	case "product_skus":
		return PermissionProductSKUCreate, "products"
	case "purchase_orders":
		return PermissionPurchaseOrderCreate, "purchase_orders"
	case "outsourcing_orders":
		return PermissionOutsourcingOrderCreate, "outsourcing_orders"
	case "quality_inspections":
		return PermissionQualityInspectionCreate, "quality_inspections"
	}
	return "", ""
}

func (uc *MasterDataUsecase) SuggestBusinessNumber(ctx context.Context, kind string) (string, error) {
	if uc == nil {
		return "", ErrBadParam
	}
	permission, _ := BusinessNumberAccess(kind)
	repo, ok := uc.repo.(BusinessNumberReader)
	if !ok || permission == "" {
		return "", ErrBadParam
	}
	return repo.SuggestBusinessNumber(ctx, kind)
}
