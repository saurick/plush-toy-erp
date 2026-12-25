package biz

import (
	"github.com/shopspring/decimal"
	"testing"
)

func TestInvoiceComparisonSplitsAndDifferences(t *testing.T) {
	price := decimal.RequireFromString("0.123456")
	line := &InvoiceMatchLine{ReceiptItemID: 1, Ordered: decimal.NewFromInt(10), Received: decimal.NewFromInt(4), OrderPrice: &price, ReceiptPrice: &price}
	c := &PurchaseInvoiceComparison{Currency: "CNY", SupplierName: "甲", Lines: []*InvoiceMatchLine{line}, Invoice: &PurchaseInvoiceInput{SupplierName: "甲", Currency: "CNY", Items: []*InvoiceAllocation{
		{InvoiceNo: "甲-1", ReceiptItemID: 1, Quantity: decimal.NewFromInt(1), Amount: price, UnitPrice: price},
		{InvoiceNo: "甲-2", ReceiptItemID: 1, Quantity: decimal.NewFromInt(3), Amount: price.Mul(decimal.NewFromInt(3)), UnitPrice: price},
	}}}
	if err := ComparePurchaseInvoice(c); err != nil || len(c.Differences) != 0 || len(line.Differences) != 0 {
		t.Fatalf("split %v %v %v", err, c.Differences, line.Differences)
	}
	c.Invoice.SupplierName = "乙"
	c.Invoice.Currency = "USD"
	line.Received = decimal.NewFromInt(3)
	if err := ComparePurchaseInvoice(c); err != nil || len(c.Differences) != 2 || len(line.Differences) != 1 {
		t.Fatalf("different currency and net quantity: %v %v", c.Differences, line.Differences)
	}
	c.Invoice.Currency = "CNY"
	line.ReceiptPrice = nil
	if err := ComparePurchaseInvoice(c); err != nil || len(line.Differences) != 2 {
		t.Fatal(line.Differences)
	}
}
