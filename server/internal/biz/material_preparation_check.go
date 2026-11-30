package biz

import (
	"context"

	"github.com/shopspring/decimal"
)

type MaterialPreparationQuery struct {
	RequestID, Limit, Offset int
	WarehouseScope           WarehouseDataScope
	ReadReceipts             bool
	ReadInspections          bool
	ReadInventory            bool
}

type MaterialPreparationCheck struct {
	RequestID          int                        `json:"request_id"`
	SalesOrderID       int                        `json:"sales_order_id"`
	OrderNo            string                     `json:"order_no"`
	Total              int                        `json:"total"`
	Limit              int                        `json:"limit"`
	Offset             int                        `json:"offset"`
	ReceiptsReadable   bool                       `json:"receipts_readable"`
	InspectionReadable bool                       `json:"inspection_readable"`
	InventoryScope     string                     `json:"inventory_scope"`
	Items              []*MaterialPreparationItem `json:"items"`
}

type MaterialPreparationItem struct {
	ID                        int                                `json:"id"`
	MaterialID                int                                `json:"material_id"`
	MaterialCode              string                             `json:"material_code"`
	MaterialName              string                             `json:"material_name"`
	UnitID                    int                                `json:"unit_id"`
	UnitName                  string                             `json:"unit_name"`
	RequiredQuantity          decimal.Decimal                    `json:"required_quantity"`
	OrderedQuantity           decimal.Decimal                    `json:"ordered_quantity"`
	InboundQuantity           *decimal.Decimal                   `json:"inbound_quantity"`
	PendingInspectionQuantity *decimal.Decimal                   `json:"pending_inspection_quantity"`
	NotReceivedQuantity       *decimal.Decimal                   `json:"not_received_quantity"`
	IssuableQuantity          *decimal.Decimal                   `json:"issuable_quantity"`
	NextExpectedArrivalDate   *string                            `json:"next_expected_arrival_date"`
	PurchaseOrders            []EngineeringMaterialPurchaseOrder `json:"purchase_orders"`
}

type MaterialPreparationCheckRepo interface {
	GetMaterialPreparationCheck(context.Context, MaterialPreparationQuery) (*MaterialPreparationCheck, error)
}

func (uc *PurchaseOrderUsecase) GetMaterialPreparationCheck(ctx context.Context, q MaterialPreparationQuery) (*MaterialPreparationCheck, error) {
	if q.RequestID <= 0 || q.Limit < 1 || q.Limit > 100 || q.Offset < 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(MaterialPreparationCheckRepo)
	if !ok {
		return nil, ErrBadParam
	}
	q.WarehouseScope = NormalizeWarehouseDataScope(q.WarehouseScope)
	q.ReadReceipts = q.ReadReceipts && q.WarehouseScope.Mode == DataScopeModeAll
	q.ReadInspections = q.ReadInspections && q.ReadReceipts
	q.ReadInventory = q.ReadInventory && q.WarehouseScope.Mode != DataScopeModeNone
	return repo.GetMaterialPreparationCheck(ctx, q)
}
