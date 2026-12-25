package service

import (
	"context"
	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
)

func (d *jsonrpcDispatcher) purchaseInvoiceAccess(ctx context.Context, method string) *v1.JsonrpcResult {
	if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceInvoiceRead); res != nil {
		return res
	}
	if res := d.requireSourceActionReadPermissions(ctx, "purchase", method); res != nil {
		return res
	}
	if method == "save_purchase_invoice_check" {
		if res := d.RequireAdminPermission(ctx, biz.PermissionFinanceInvoiceConfirm); res != nil {
			return res
		}
		return d.requireCustomerConfigModulesEnabled(ctx, "", "finance", "purchase_receipts", "purchase_orders")
	}
	return d.requireCustomerConfigModulesReadable(ctx, "finance", "purchase_receipts", "purchase_orders")
}

func purchaseInvoiceAllocationFromParams(pm map[string]any, _ int) (*biz.InvoiceAllocation, bool) {
	if !jsonRPCParamsAllowed(pm, "receipt_item_id", "invoice_no", "quantity", "unit_price", "amount") {
		return nil, false
	}
	item, ok := getRequiredJSONRPCPositiveInt(pm, "receipt_item_id")
	if !ok {
		return nil, false
	}
	qty, ok := getRequiredJSONRPCNumeric20Scale6(pm, "quantity")
	if !ok {
		return nil, false
	}
	price, ok := getRequiredJSONRPCNumeric20Scale6(pm, "unit_price")
	if !ok {
		return nil, false
	}
	amount, ok := getRequiredJSONRPCNumeric20Scale6(pm, "amount")
	if !ok {
		return nil, false
	}
	no, ok := getOptionalJSONRPCString(pm, "invoice_no")
	if !ok || no == nil {
		return nil, false
	}
	return &biz.InvoiceAllocation{ReceiptItemID: item, InvoiceNo: *no, Quantity: qty, UnitPrice: price, Amount: amount}, true
}

func invoiceCheckResult(check *biz.PurchaseInvoiceCheck) *v1.JsonrpcResult {
	c := check.Comparison
	lines := make([]any, 0, len(c.Lines))
	for _, line := range c.Lines {
		lines = append(lines, map[string]any{"receipt_item_id": line.ReceiptItemID, "order_no": line.OrderNo, "line_no": line.LineNo, "material": line.Material, "unit": line.Unit, "ordered": line.Ordered.String(), "received": line.Received.String(), "order_price": optionalDecimalString(line.OrderPrice), "receipt_price": optionalDecimalString(line.ReceiptPrice), "invoiced": line.Invoiced.String(), "invoice_amount": line.InvoiceAmount.String(), "differences": invoiceCheckMessages(line.Differences)})
	}
	entries := []any{}
	supplier, currency := "", ""
	if c.Invoice != nil {
		supplier, currency = c.Invoice.SupplierName, c.Invoice.Currency
		for _, part := range c.Invoice.Items {
			entries = append(entries, map[string]any{"receipt_item_id": part.ReceiptItemID, "invoice_no": part.InvoiceNo, "quantity": part.Quantity.String(), "unit_price": part.UnitPrice.String(), "amount": part.Amount.String()})
		}
	}
	return okData(map[string]any{"revision": check.Revision, "created_at": check.CreatedAt, "created_by": check.CreatedBy, "receipt_no": c.ReceiptNo, "supplier_name": c.SupplierName, "currency": c.Currency, "invoice_supplier": supplier, "invoice_currency": currency, "items": entries, "lines": lines, "differences": invoiceCheckMessages(c.Differences)})
}
func invoiceCheckMessages(messages []string) []any {
	out := make([]any, 0, len(messages))
	for _, m := range messages {
		out = append(out, m)
	}
	return out
}
