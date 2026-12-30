package biz

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	corestatus "server/internal/core/status"
	"server/internal/core/value"

	"github.com/shopspring/decimal"
)

// PurchaseReceiptUsecaseRepo keeps receipt rules independent of BOM and quality
// mutation capabilities; ledger effects remain in the repository transaction.
type PurchaseReceiptUsecaseRepo interface {
	PurchaseReceiptRepo
	InventoryReferenceRepo
}

type PurchaseReceiptUsecase struct {
	repo PurchaseReceiptUsecaseRepo
}

func NewPurchaseReceiptUsecase(repo PurchaseReceiptUsecaseRepo) *PurchaseReceiptUsecase {
	return &PurchaseReceiptUsecase{repo: repo}
}

type PurchaseReceipt struct {
	ID                  int
	ReceiptNo           string
	PurchaseOrderID     *int
	PurchaseOrderNo     *string
	SupplierID          *int
	SupplierName        string
	Status              string
	ReceivedAt          time.Time
	PostedAt            *time.Time
	Note                *string
	CreatedAt           time.Time
	UpdatedAt           time.Time
	Items               []*PurchaseReceiptItem
	PostedLines         int
	PendingInboundLines int
	CanPost             bool
	// QualityInspections is populated by the receipt preparation command so the
	// process runtime can record every generated line inspection as a linked ref.
	QualityInspections []*QualityInspection
}

type PurchaseReceiptItem struct {
	Posted              bool
	RejectionDisposed   bool
	PriceConfirmedLater bool
	ID                  int
	ReceiptID           int
	MaterialID          int
	WarehouseID         int
	UnitID              int
	LotID               *int
	PurchaseOrderItemID *int
	LotNo               *string
	Quantity            decimal.Decimal
	DeclaredQuantity    *decimal.Decimal
	UnitPrice           *decimal.Decimal
	Amount              *decimal.Decimal
	SourceLineNo        *string
	Note                *string
	CreatedAt           time.Time
	UpdatedAt           time.Time
}

type PurchaseReceiptCreate struct {
	ReceiptNo    string
	SupplierID   *int
	SupplierName string
	ReceivedAt   time.Time
	Note         *string
}

type PurchaseReceiptOrderLine struct {
	PurchaseOrderItemID int              `json:"purchase_order_item_id"`
	WarehouseID         int              `json:"warehouse_id"`
	Quantity            decimal.Decimal  `json:"quantity"`
	DeclaredQuantity    *decimal.Decimal `json:"declared_quantity,omitempty"`
	LotNo               *string          `json:"lot_no,omitempty"`
	Note                *string          `json:"note,omitempty"`
}

type PurchaseReceiptFromPurchaseOrderCreate struct {
	WarehouseScope         *WarehouseDataScope `json:"-"`
	Lines                  []PurchaseReceiptOrderLine
	AllRemaining           bool
	ItemWarehouses         map[int]int
	PurchaseOrderID        int
	ReceiptNo              string
	WarehouseID            int
	ReceivedAt             time.Time
	Note                   *string
	IdempotencyKey         string
	IdempotencyPayloadHash string
}

type PurchaseReceiptItemCreate struct {
	WarehouseScope         *WarehouseDataScope `json:"-"`
	ReceiptID              int
	MaterialID             int
	WarehouseID            int
	UnitID                 int
	LotID                  *int
	PurchaseOrderItemID    *int
	LotNo                  *string
	Quantity               decimal.Decimal
	DeclaredQuantity       *decimal.Decimal
	UnitPrice              *decimal.Decimal
	Amount                 *decimal.Decimal
	SourceLineNo           *string
	Note                   *string
	IdempotencyKey         string
	IdempotencyPayloadHash string
}

type PurchaseReceiptFilter struct {
	IDs                 []int
	WarehouseScope      *WarehouseDataScope `json:"-"`
	Status              string
	Keyword             string
	SupplierID          int
	SupplierName        string
	DateFrom            *time.Time
	DateTo              *time.Time
	MaterialID          int
	WarehouseID         int
	LotID               int
	PurchaseOrderID     int
	PurchaseOrderItemID int
	Limit               int
	Offset              int
}

func (uc *PurchaseReceiptUsecase) CreatePurchaseReceiptDraft(ctx context.Context, in *PurchaseReceiptCreate) (*PurchaseReceipt, error) {
	if uc == nil || uc.repo == nil || in == nil {
		return nil, ErrBadParam
	}
	normalized, err := normalizePurchaseReceiptCreate(*in)
	if err != nil {
		return nil, err
	}
	if err := uc.validatePurchaseReceiptSupplierIdentity(ctx, &normalized); err != nil {
		return nil, err
	}
	return uc.repo.CreatePurchaseReceiptDraft(ctx, &normalized)
}

func (uc *PurchaseReceiptUsecase) CreatePurchaseReceiptWithItems(ctx context.Context, in *PurchaseReceiptCreate, items []*PurchaseReceiptItemCreate) (*PurchaseReceipt, error) {
	if uc == nil || uc.repo == nil || in == nil || len(items) == 0 {
		return nil, ErrBadParam
	}
	normalized, err := normalizePurchaseReceiptCreate(*in)
	if err != nil {
		return nil, err
	}
	if err := uc.validatePurchaseReceiptSupplierIdentity(ctx, &normalized); err != nil {
		return nil, err
	}
	normalizedItems := make([]*PurchaseReceiptItemCreate, 0, len(items))
	for _, item := range items {
		if item == nil {
			return nil, ErrBadParam
		}
		normalizedItem, err := normalizePurchaseReceiptItemCreateForReceipt(*item, false)
		if err != nil {
			return nil, err
		}
		if err := uc.validatePurchaseReceiptItemActiveReferences(ctx, &normalizedItem); err != nil {
			return nil, err
		}
		normalizedItems = append(normalizedItems, &normalizedItem)
	}
	return uc.repo.CreatePurchaseReceiptWithItems(ctx, &normalized, normalizedItems)
}

func (uc *PurchaseReceiptUsecase) CreatePurchaseReceiptFromPurchaseOrder(ctx context.Context, in *PurchaseReceiptFromPurchaseOrderCreate) (*PurchaseReceipt, error) {
	if uc == nil || uc.repo == nil || in == nil {
		return nil, ErrBadParam
	}
	normalized, err := normalizePurchaseReceiptFromPurchaseOrderCreate(*in)
	if err != nil {
		return nil, err
	}
	if normalized.IdempotencyKey != "" {
		replayed, found, err := uc.repo.ResolvePurchaseReceiptFromPurchaseOrderReplay(ctx, &normalized)
		if err != nil {
			return nil, err
		}
		if found {
			return replayed, nil
		}
	}
	if err := uc.validatePurchaseReceiptWarehouseReferences(ctx, &normalized); err != nil {
		return nil, err
	}
	return uc.repo.CreatePurchaseReceiptFromPurchaseOrder(ctx, &normalized)
}

func (uc *PurchaseReceiptUsecase) AddPurchaseReceiptItem(ctx context.Context, in *PurchaseReceiptItemCreate) (*PurchaseReceiptItem, error) {
	if uc == nil || uc.repo == nil || in == nil {
		return nil, ErrBadParam
	}
	normalized, err := normalizePurchaseReceiptItemCreate(*in)
	if err != nil {
		return nil, err
	}
	replayed, found, err := uc.repo.ResolvePurchaseReceiptItemReplay(ctx, &normalized)
	if err != nil {
		return nil, err
	}
	if found {
		return replayed, nil
	}
	if err := uc.validatePurchaseReceiptItemActiveReferences(ctx, &normalized); err != nil {
		return nil, err
	}
	return uc.repo.AddPurchaseReceiptItem(ctx, &normalized)
}

func (uc *PurchaseReceiptUsecase) PostPurchaseReceipt(ctx context.Context, receiptID int) (_ *PurchaseReceipt, err error) {
	ctx, span := startBusinessTrace(ctx, "inventory.post_purchase_receipt")
	defer endBusinessTrace(span, &err)
	if uc == nil || uc.repo == nil || receiptID <= 0 {
		return nil, ErrBadParam
	}
	return uc.repo.PostPurchaseReceipt(ctx, receiptID)
}

func (uc *PurchaseReceiptUsecase) CancelPostedPurchaseReceipt(ctx context.Context, receiptID int) (_ *PurchaseReceipt, err error) {
	ctx, span := startBusinessTrace(ctx, "inventory.cancel_purchase_receipt")
	defer endBusinessTrace(span, &err)
	if uc == nil || uc.repo == nil || receiptID <= 0 {
		return nil, ErrBadParam
	}
	return uc.repo.CancelPostedPurchaseReceipt(ctx, receiptID)
}

func (uc *PurchaseReceiptUsecase) CancelPostedPurchaseReceiptWithActor(ctx context.Context, receiptID int, actorID int) (_ *PurchaseReceipt, err error) {
	ctx, span := startBusinessTrace(ctx, "inventory.cancel_purchase_receipt")
	defer endBusinessTrace(span, &err)
	if uc == nil || uc.repo == nil || receiptID <= 0 || actorID <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(PurchaseReceiptCancellationActorRepo)
	if !ok {
		return nil, ErrActorAwareCancellationUnavailable
	}
	return repo.CancelPostedPurchaseReceiptWithActor(ctx, receiptID, actorID)
}

// CancelPurchaseReceiptDraft cannot reverse inventory, even if posting races it.
func (uc *PurchaseReceiptUsecase) CancelPurchaseReceiptDraft(ctx context.Context, receiptID, actorID int, scope WarehouseDataScope) (*PurchaseReceipt, error) {
	if uc == nil || uc.repo == nil || receiptID <= 0 || actorID <= 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(interface {
		CancelPurchaseReceiptDraft(context.Context, int, int, WarehouseDataScope) (*PurchaseReceipt, error)
	})
	if !ok {
		return nil, ErrActorAwareCancellationUnavailable
	}
	return repo.CancelPurchaseReceiptDraft(ctx, receiptID, actorID, NormalizeWarehouseDataScope(scope))
}

func (uc *PurchaseReceiptUsecase) GetPurchaseReceipt(ctx context.Context, id int) (*PurchaseReceipt, error) {
	if uc == nil || uc.repo == nil || id <= 0 {
		return nil, ErrBadParam
	}
	return uc.repo.GetPurchaseReceipt(ctx, id)
}

func (uc *PurchaseReceiptUsecase) ListPurchaseReceipts(ctx context.Context, filter PurchaseReceiptFilter) ([]*PurchaseReceipt, int, error) {
	if uc == nil || uc.repo == nil {
		return nil, 0, ErrBadParam
	}
	normalized, err := normalizePurchaseReceiptFilter(filter)
	if err != nil {
		return nil, 0, err
	}
	return uc.repo.ListPurchaseReceipts(ctx, normalized)
}

func IsValidPurchaseReceiptStatus(value string) bool {
	return corestatus.IsPurchaseReceiptStatus(value)
}

func PurchaseReceiptInboundIdempotencyKey(receiptID, itemID int) string {
	return fmt.Sprintf("%s:%d:%d:IN", PurchaseReceiptSourceType, receiptID, itemID)
}

func PurchaseReceiptReversalIdempotencyKey(receiptID, itemID int) string {
	return fmt.Sprintf("%s:%d:%d:REVERSAL", PurchaseReceiptSourceType, receiptID, itemID)
}

func normalizePurchaseReceiptCreate(in PurchaseReceiptCreate) (PurchaseReceiptCreate, error) {
	in.ReceiptNo = strings.TrimSpace(in.ReceiptNo)
	in.SupplierName = strings.TrimSpace(in.SupplierName)
	in.Note = normalizeOptionalString(in.Note)
	if in.SupplierID != nil && *in.SupplierID <= 0 {
		return PurchaseReceiptCreate{}, ErrBadParam
	}
	if in.ReceivedAt.IsZero() {
		in.ReceivedAt = time.Now()
	}
	if in.ReceiptNo == "" || in.SupplierName == "" {
		return PurchaseReceiptCreate{}, ErrBadParam
	}
	return in, nil
}

func normalizePurchaseReceiptFromPurchaseOrderCreate(in PurchaseReceiptFromPurchaseOrderCreate) (PurchaseReceiptFromPurchaseOrderCreate, error) {
	in.ReceiptNo = strings.TrimSpace(in.ReceiptNo)
	in.Note = normalizeOptionalString(in.Note)
	in.IdempotencyKey = strings.TrimSpace(in.IdempotencyKey)
	in.IdempotencyPayloadHash = ""
	if (len(in.Lines) == 0) == !in.AllRemaining || len(in.Lines) > 200 || (len(in.Lines) > 0 && (len(in.ItemWarehouses) > 0 || in.WarehouseID != 0)) {
		return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
	}
	for i := range in.Lines {
		line := &in.Lines[i]
		if line.PurchaseOrderItemID <= 0 || line.WarehouseID <= 0 {
			return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
		}
		if _, err := value.NewPositiveQuantity(line.Quantity); err != nil {
			return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
		}
		if !validArrivalQuantity(line.Quantity, false) || (line.DeclaredQuantity != nil && !validArrivalQuantity(*line.DeclaredQuantity, true)) {
			return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
		}
		line.LotNo = normalizeOptionalString(line.LotNo)
		line.Note = normalizeOptionalString(line.Note)
		if (line.LotNo != nil && utf8.RuneCountInString(*line.LotNo) > 64) || (line.Note != nil && utf8.RuneCountInString(*line.Note) > value.BusinessNoteMaxCharacters) {
			return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
		}
	}
	for itemID, warehouseID := range in.ItemWarehouses {
		if itemID <= 0 || warehouseID <= 0 {
			return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
		}
	}
	if len(in.IdempotencyKey) > 128 {
		return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
	}
	if in.IdempotencyKey != "" {
		in.IdempotencyPayloadHash = purchaseReceiptFromPurchaseOrderPayloadHash(in)
	}
	if in.ReceivedAt.IsZero() {
		in.ReceivedAt = time.Now()
	}
	if in.PurchaseOrderID <= 0 || in.WarehouseID < 0 || (in.WarehouseID == 0 && len(in.ItemWarehouses) == 0 && len(in.Lines) == 0) || in.ReceiptNo == "" {
		return PurchaseReceiptFromPurchaseOrderCreate{}, ErrBadParam
	}
	return in, nil
}

func purchaseReceiptFromPurchaseOrderPayloadHash(in PurchaseReceiptFromPurchaseOrderCreate) string {
	receivedAt := ""
	if !in.ReceivedAt.IsZero() {
		receivedAt = in.ReceivedAt.UTC().Format(time.RFC3339Nano)
	}
	payload := struct {
		Lines           []PurchaseReceiptOrderLine `json:"items,omitempty"`
		AllRemaining    bool                       `json:"all_remaining"`
		ItemWarehouses  map[int]int                `json:"item_warehouses,omitempty"`
		PurchaseOrderID int                        `json:"purchase_order_id"`
		ReceiptNo       string                     `json:"receipt_no"`
		WarehouseID     int                        `json:"warehouse_id"`
		ReceivedAt      string                     `json:"received_at"`
		Note            *string                    `json:"note"`
	}{
		Lines:           in.Lines,
		AllRemaining:    in.AllRemaining,
		ItemWarehouses:  in.ItemWarehouses,
		PurchaseOrderID: in.PurchaseOrderID,
		ReceiptNo:       in.ReceiptNo,
		WarehouseID:     in.WarehouseID,
		ReceivedAt:      receivedAt,
		Note:            in.Note,
	}
	encoded, _ := json.Marshal(payload)
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:])
}

func normalizePurchaseReceiptItemCreate(in PurchaseReceiptItemCreate) (PurchaseReceiptItemCreate, error) {
	normalized, err := normalizePurchaseReceiptItemCreateForReceipt(in, true)
	if err != nil {
		return PurchaseReceiptItemCreate{}, err
	}
	normalized.IdempotencyKey = strings.TrimSpace(normalized.IdempotencyKey)
	normalized.IdempotencyPayloadHash = ""
	if normalized.IdempotencyKey == "" || len(normalized.IdempotencyKey) > 128 {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	// The linked purchase-order line owns source_line_no. Ignore a stale or
	// forged client snapshot when binding the append intent.
	if normalized.PurchaseOrderItemID != nil {
		normalized.SourceLineNo = nil
	}
	normalized.IdempotencyPayloadHash = purchaseReceiptItemPayloadHash(normalized)
	return normalized, nil
}

func purchaseReceiptItemPayloadHash(in PurchaseReceiptItemCreate) string {
	payload := struct {
		ReceiptID           int     `json:"receipt_id"`
		MaterialID          int     `json:"material_id"`
		WarehouseID         int     `json:"warehouse_id"`
		UnitID              int     `json:"unit_id"`
		LotID               *int    `json:"lot_id"`
		PurchaseOrderItemID *int    `json:"purchase_order_item_id"`
		LotNo               *string `json:"lot_no"`
		Quantity            string  `json:"quantity"`
		DeclaredQuantity    *string `json:"declared_quantity,omitempty"`
		UnitPrice           *string `json:"unit_price"`
		Amount              *string `json:"amount"`
		SourceLineNo        *string `json:"source_line_no"`
		Note                *string `json:"note"`
	}{
		ReceiptID:           in.ReceiptID,
		MaterialID:          in.MaterialID,
		WarehouseID:         in.WarehouseID,
		UnitID:              in.UnitID,
		LotID:               in.LotID,
		PurchaseOrderItemID: in.PurchaseOrderItemID,
		LotNo:               in.LotNo,
		Quantity:            in.Quantity.String(),
		DeclaredQuantity:    canonicalOptionalDecimal(in.DeclaredQuantity),
		UnitPrice:           canonicalOptionalDecimal(in.UnitPrice),
		Amount:              canonicalOptionalDecimal(in.Amount),
		SourceLineNo:        in.SourceLineNo,
		Note:                in.Note,
	}
	encoded, _ := json.Marshal(payload)
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:])
}

func canonicalOptionalDecimal(value *decimal.Decimal) *string {
	if value == nil {
		return nil
	}
	text := value.String()
	return &text
}

func normalizePurchaseReceiptItemCreateForReceipt(in PurchaseReceiptItemCreate, requireReceiptID bool) (PurchaseReceiptItemCreate, error) {
	in.LotNo = normalizeOptionalString(in.LotNo)
	in.SourceLineNo = normalizeOptionalString(in.SourceLineNo)
	in.Note = normalizeOptionalString(in.Note)
	if in.LotID != nil && *in.LotID <= 0 {
		in.LotID = nil
	}
	if in.PurchaseOrderItemID != nil && *in.PurchaseOrderItemID <= 0 {
		in.PurchaseOrderItemID = nil
	}
	if err := value.ValidateOptionalNonNegativeMoney(in.UnitPrice); err != nil {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	if err := value.ValidateOptionalNonNegativeMoney(in.Amount); err != nil {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	if (requireReceiptID && in.ReceiptID <= 0) ||
		in.MaterialID <= 0 ||
		in.WarehouseID <= 0 ||
		in.UnitID <= 0 {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	if _, err := value.NewPositiveQuantity(in.Quantity); err != nil {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	if !validArrivalQuantity(in.Quantity, false) || (in.DeclaredQuantity != nil && !validArrivalQuantity(*in.DeclaredQuantity, true)) {
		return PurchaseReceiptItemCreate{}, ErrBadParam
	}
	return in, nil
}

func normalizePurchaseReceiptFilter(in PurchaseReceiptFilter) (PurchaseReceiptFilter, error) {
	if err := ValidateReferenceIDs(in.IDs); err != nil {
		return PurchaseReceiptFilter{}, err
	}
	in.Status = strings.ToUpper(strings.TrimSpace(in.Status))
	in.Keyword = strings.TrimSpace(in.Keyword)
	in.SupplierName = strings.TrimSpace(in.SupplierName)
	if in.Status != "" && !IsValidPurchaseReceiptStatus(in.Status) {
		return PurchaseReceiptFilter{}, ErrBadParam
	}
	if in.SupplierID < 0 {
		return PurchaseReceiptFilter{}, ErrBadParam
	}
	if in.DateFrom != nil && in.DateTo != nil && in.DateFrom.After(*in.DateTo) {
		return PurchaseReceiptFilter{}, ErrBadParam
	}
	in.Limit = NormalizeBusinessListLimit(in.Limit)
	if in.Offset < 0 {
		in.Offset = 0
	}
	return in, nil
}

func (uc *PurchaseReceiptUsecase) validatePurchaseReceiptItemActiveReferences(ctx context.Context, item *PurchaseReceiptItemCreate) error {
	if item == nil {
		return ErrBadParam
	}
	if item.PurchaseOrderItemID == nil {
		if err := requireActiveReference(ctx, item.MaterialID, uc.repo.MaterialIsActive, ErrMaterialInactive); err != nil {
			return err
		}
		if err := requireActiveReference(ctx, item.UnitID, uc.repo.UnitIsActive, ErrUnitInactive); err != nil {
			return err
		}
	}
	return requireActiveReference(ctx, item.WarehouseID, uc.repo.WarehouseIsActive, ErrWarehouseInactive)
}

func (uc *PurchaseReceiptUsecase) validatePurchaseReceiptSupplierIdentity(ctx context.Context, in *PurchaseReceiptCreate) error {
	if uc == nil || uc.repo == nil || in == nil {
		return ErrBadParam
	}
	if in.SupplierID == nil {
		return nil
	}
	supplier, err := uc.repo.GetSupplier(ctx, *in.SupplierID)
	if err != nil {
		return err
	}
	if supplier == nil || !supplier.IsActive {
		return ErrSupplierInactive
	}
	if strings.TrimSpace(supplier.Name) != in.SupplierName {
		return ErrBadParam
	}
	return nil
}

func (uc *PurchaseReceiptUsecase) validatePurchaseReceiptWarehouseReferences(ctx context.Context, in *PurchaseReceiptFromPurchaseOrderCreate) error {
	ids := map[int]bool{}
	if in.WarehouseID > 0 {
		ids[in.WarehouseID] = true
	}
	for _, line := range in.Lines {
		ids[line.WarehouseID] = true
	}
	for _, id := range in.ItemWarehouses {
		ids[id] = true
	}
	for id := range ids {
		if err := requireActiveReference(ctx, id, uc.repo.WarehouseIsActive, ErrWarehouseInactive); err != nil {
			return err
		}
	}
	return nil
}

func validArrivalQuantity(q decimal.Decimal, allowZero bool) bool {
	return (q.IsPositive() || (allowZero && q.IsZero())) && q.Equal(q.Truncate(6)) && q.LessThan(decimal.New(1, 14))
}
