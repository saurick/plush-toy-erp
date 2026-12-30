package biz

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/shopspring/decimal"
)

// An allocation is the part of an invoice attributable to one receipt line.
// A consolidated invoice can be split between receipts without copying its total.
type InvoiceAllocation struct {
	ReceiptItemID int             `json:"receipt_item_id"`
	InvoiceNo     string          `json:"invoice_no"`
	Quantity      decimal.Decimal `json:"quantity"`
	UnitPrice     decimal.Decimal `json:"unit_price"`
	Amount        decimal.Decimal `json:"amount"`
}

type PurchaseInvoiceInput struct {
	SupplierName   string               `json:"supplier_name"`
	Currency       string               `json:"currency"`
	Items          []*InvoiceAllocation `json:"items"`
	IdempotencyKey string               `json:"-"`
}

type InvoiceMatchLine struct {
	ReceiptItemID int              `json:"receipt_item_id"`
	OrderNo       string           `json:"order_no"`
	LineNo        int              `json:"line_no"`
	Material      string           `json:"material"`
	Unit          string           `json:"unit"`
	Ordered       decimal.Decimal  `json:"ordered"`
	Received      decimal.Decimal  `json:"received"`
	OrderPrice    *decimal.Decimal `json:"order_price"`
	ReceiptPrice  *decimal.Decimal `json:"receipt_price"`
	Invoiced      decimal.Decimal  `json:"invoiced"`
	InvoiceAmount decimal.Decimal  `json:"invoice_amount"`
	Differences   []string         `json:"differences"`
}

type PurchaseInvoiceComparison struct {
	ReceiptNo    string                `json:"receipt_no"`
	SupplierName string                `json:"supplier_name"`
	Currency     string                `json:"currency"`
	Invoice      *PurchaseInvoiceInput `json:"invoice"`
	Lines        []*InvoiceMatchLine   `json:"lines"`
	Differences  []string              `json:"differences"`
}

type PurchaseInvoiceCheck struct {
	ReceiptID  int                        `json:"receipt_id"`
	Revision   int                        `json:"revision"`
	CreatedBy  int                        `json:"created_by"`
	CreatedAt  int64                      `json:"created_at"`
	Comparison *PurchaseInvoiceComparison `json:"comparison"`
}

type PurchaseInvoiceCheckRepo interface {
	PurchaseInvoiceCheck(context.Context, int, WarehouseDataScope, int, int, *PurchaseInvoiceInput, string) (*PurchaseInvoiceCheck, error)
}

func (uc *PurchaseReceiptUsecase) CheckPurchaseInvoice(ctx context.Context, receiptID int, scope WarehouseDataScope, actor, revision int, in *PurchaseInvoiceInput) (*PurchaseInvoiceCheck, error) {
	if uc == nil || receiptID <= 0 || actor <= 0 || revision < 0 {
		return nil, ErrBadParam
	}
	repo, ok := uc.repo.(PurchaseInvoiceCheckRepo)
	if !ok {
		return nil, ErrBadParam
	}
	hash := ""
	if in != nil {
		in.SupplierName = strings.TrimSpace(in.SupplierName)
		in.IdempotencyKey = strings.TrimSpace(in.IdempotencyKey)
		currency, valid := NormalizeFinanceCurrency(in.Currency)
		if !valid || currency != in.Currency || in.SupplierName == "" || utf8.RuneCountInString(in.SupplierName) > 255 || in.IdempotencyKey == "" || len(in.IdempotencyKey) > 128 || len(in.Items) == 0 {
			return nil, ErrBadParam
		}
		seen := map[struct {
			id int
			no string
		}]bool{}
		for _, line := range in.Items {
			if line == nil || line.ReceiptItemID <= 0 || !line.Quantity.IsPositive() || line.Amount.IsNegative() || line.UnitPrice.IsNegative() {
				return nil, ErrBadParam
			}
			line.InvoiceNo = strings.TrimSpace(line.InvoiceNo)
			k := struct {
				id int
				no string
			}{line.ReceiptItemID, line.InvoiceNo}
			if line.InvoiceNo == "" || utf8.RuneCountInString(line.InvoiceNo) > 80 || seen[k] {
				return nil, ErrBadParam
			}
			seen[k] = true
		}
		raw, err := json.Marshal([]any{receiptID, revision, in})
		if err != nil {
			return nil, err
		}
		hash = fmt.Sprintf("%x", sha256.Sum256(raw))
	}
	return repo.PurchaseInvoiceCheck(ctx, receiptID, scope, actor, revision, in, hash)
}

// Compare invoice allocations with the net posted amount of this delivery.
// A partial delivery need not equal the entire purchase order.
func ComparePurchaseInvoice(c *PurchaseInvoiceComparison) error {
	c.Differences = []string{}
	byID := map[int]*InvoiceMatchLine{}
	for _, line := range c.Lines {
		byID[line.ReceiptItemID] = line
		line.Differences = []string{}
		line.Invoiced, line.InvoiceAmount = decimal.Zero, decimal.Zero
		if line.Received.GreaterThan(line.Ordered) {
			line.Differences = append(line.Differences, "本次净入库超过订购数量")
		}
		if line.OrderPrice == nil || line.ReceiptPrice == nil {
			line.Differences = append(line.Differences, "采购或入库价格待确认")
		} else if !line.OrderPrice.Equal(*line.ReceiptPrice) {
			line.Differences = append(line.Differences, "采购与入库单价不符")
		}
	}
	if c.Invoice == nil {
		c.Differences = append(c.Differences, "尚未登记发票")
		return nil
	}
	if c.SupplierName != c.Invoice.SupplierName {
		c.Differences = append(c.Differences, "销方名称与供应商不符")
	}
	if c.Currency != c.Invoice.Currency {
		c.Differences = append(c.Differences, "发票与采购币种不符")
	}
	for _, part := range c.Invoice.Items {
		line := byID[part.ReceiptItemID]
		if line == nil {
			return ErrBadParam
		}
		line.Invoiced = line.Invoiced.Add(part.Quantity)
		line.InvoiceAmount = line.InvoiceAmount.Add(part.Amount)
		if !part.Quantity.Mul(part.UnitPrice).Round(6).Equal(part.Amount) {
			line.Differences = append(line.Differences, part.InvoiceNo+" 票面数量、单价与金额不符")
		}
		if c.Currency == c.Invoice.Currency && line.ReceiptPrice != nil && !part.UnitPrice.Equal(*line.ReceiptPrice) {
			line.Differences = append(line.Differences, part.InvoiceNo+" 发票与入库单价不符")
		}
	}
	for _, line := range c.Lines {
		if !line.Invoiced.Equal(line.Received) {
			line.Differences = append(line.Differences, "开票量与净入库量相差 "+line.Invoiced.Sub(line.Received).Abs().String())
		}
		if c.Currency == c.Invoice.Currency && line.ReceiptPrice != nil && !line.Received.Mul(*line.ReceiptPrice).Round(6).Equal(line.InvoiceAmount) {
			line.Differences = append(line.Differences, "分摊金额与净入库金额相差 "+line.InvoiceAmount.Sub(line.Received.Mul(*line.ReceiptPrice).Round(6)).Abs().String()+" "+c.Currency)
		}
	}
	return nil
}
