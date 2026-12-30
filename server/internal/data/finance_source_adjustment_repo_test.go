package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
	"server/internal/data/model/ent"
)

// Invoked by both the SQLite and real PostgreSQL source-chain tests.
func runPostedPurchaseSourceAdjustments(t *testing.T, ctx context.Context, data *Data, client *ent.Client, inv *biz.InventoryUsecase, uc *biz.OperationalFactUsecase, payable *biz.FinanceFact, receipt *biz.PurchaseReceipt, returnID, actorID int, suffix string) *biz.FinanceFact {
	t.Helper()
	// A settled cash payment must not block the warehouse return. Finance must
	// first undo the allocation; source adjustment never rewrites actual cash.
	repo := NewOperationalFactRepo(data, log.NewStdLogger(io.Discard))
	approver := client.AdminUser.Create().SetUsername("src-approver-" + suffix).SetPasswordHash("test-only").SaveX(ctx)
	payment, err := uc.CreateFinancePayment(ctx, &biz.FinancePaymentCreate{PaymentNo: "SRC-PAY-" + suffix, Direction: biz.FinancePaymentDirectionDisbursement, Kind: biz.FinancePaymentKindSettlement, CounterpartyType: biz.FinanceCounterpartySupplier, CounterpartyID: *payable.CounterpartyID, Currency: payable.Currency, Amount: payable.Amount, AccountRef: "模拟付款账户", EvidenceRef: "模拟付款回单", IdempotencyKey: "SRC-PAY-" + suffix}, actorID)
	if err != nil {
		t.Fatal(err)
	}
	approved := approveFinancePaymentForRepoTest(t, ctx, client, payment.ID, approver.ID)
	payment, err = repo.postFinancePayment(ctx, &biz.FinancePaymentPost{ID: payment.ID, ExpectedVersion: approved.Version, Allocations: []biz.FinancePaymentAllocationInput{{FinanceFactID: payable.ID, Amount: payable.Amount}}}, actorID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := inv.PostPurchaseReturn(ctx, returnID); err != nil {
		t.Fatalf("return after posted payable: %v", err)
	}
	rows, total, err := uc.ListFinanceSourceAdjustments(ctx, biz.FinanceSourceAdjustmentFilter{FinanceFactID: payable.ID, Limit: 20})
	if err != nil || total != 1 || len(rows) != 1 || rows[0].SourceID != returnID || rows[0].Amount.String() != "10" || rows[0].BalanceDirection != biz.FinanceAdjustmentDecrease {
		t.Fatalf("pending difference=%+v total=%d err=%v", rows, total, err)
	}
	in := &biz.FinanceSourceAdjustmentCreate{SourceType: biz.PurchaseReturnSourceType, SourceID: returnID, CreditNoteNo: "SRC-" + suffix, Reason: "采购退货差额", IdempotencyKey: "SRC-" + suffix}
	if _, err := uc.CreateFinanceSourceAdjustment(ctx, in, actorID); !errors.Is(err, biz.ErrFinanceAllocationDependency) {
		t.Fatalf("paid return must request unallocation: %v", err)
	}
	payment, err = uc.ReverseFinanceAllocation(ctx, &biz.FinanceAllocationReverse{PaymentID: payment.ID, AllocationID: payment.Allocations[0].ID, ExpectedVersion: payment.Version, Reason: "退货前撤销原核销"}, actorID)
	if err != nil {
		t.Fatal(err)
	}
	// 在原生分页完成、Ent 批读前，另一连接提交真实调整。读取必须保留提交前的余额。
	if data.sqlDialect == dialect.Postgres {
		committed := false
		readClient := ent.NewClient(ent.Driver(entsql.OpenDB(dialect.Postgres, data.sqldb)), ent.Debug(), ent.Log(func(args ...any) {
			if !committed && strings.Contains(fmt.Sprint(args...), "query=SELECT") && strings.Contains(fmt.Sprint(args...), "finance_facts") {
				committed = true
				if _, e := uc.CreateFinanceSourceAdjustment(ctx, in, actorID); e != nil {
					t.Fatal(e)
				}
			}
		}))
		reader := NewOperationalFactRepo(&Data{postgres: readClient, sqldb: data.sqldb, sqlDialect: dialect.Postgres}, log.NewStdLogger(io.Discard))
		before, count, e := reader.ListFinanceSourceAdjustments(ctx, biz.FinanceSourceAdjustmentFilter{FinanceFactID: payable.ID, Limit: 20})
		if e != nil || !committed || count != 1 || len(before) != 1 || before[0].OutstandingAmount.String() != "50" {
			t.Fatalf("snapshot committed=%v total=%d rows=%+v err=%v", committed, count, before, e)
		}
	}
	credit, err := uc.CreateFinanceSourceAdjustment(ctx, in, actorID)
	if err != nil || credit.FinanceFactOutstandingAmount.String() != "40" || credit.Currency != payable.Currency {
		t.Fatalf("return credit=%+v err=%v", credit, err)
	}
	replay, err := uc.CreateFinanceSourceAdjustment(ctx, in, actorID)
	if err != nil || replay.ID != credit.ID {
		t.Fatalf("return replay=%+v err=%v", replay, err)
	}
	other := *in
	other.CreditNoteNo += "-DUP"
	other.IdempotencyKey += "-DUP"
	if _, err := uc.CreateFinanceSourceAdjustment(ctx, &other, actorID); !errors.Is(err, biz.ErrIdempotencyConflict) {
		t.Fatalf("duplicate source error=%v", err)
	}
	if _, err := inv.CancelPostedPurchaseReturn(ctx, returnID); !errors.Is(err, biz.ErrPurchaseReceiptFinanceDependency) {
		t.Fatalf("cancel financially adjusted return error=%v", err)
	}
	_, total, err = uc.ListFinanceSourceAdjustments(ctx, biz.FinanceSourceAdjustmentFilter{FinanceFactID: payable.ID, Limit: 20})
	if err != nil || total != 0 {
		t.Fatalf("adjusted source remains pending total=%d err=%v", total, err)
	}
	reversed, err := uc.ReverseFinanceCreditNote(ctx, &biz.FinanceCreditNoteReverse{CreditNoteID: credit.ID, CreditNoteNo: "SRC-R-" + suffix, Reason: "撤销退货财务差额", IdempotencyKey: "SRC-R-" + suffix}, actorID)
	if err != nil || reversed.SourceID == nil || *reversed.SourceID != returnID || reversed.FinanceFactOutstandingAmount.String() != "50" {
		t.Fatalf("source credit reversal=%+v err=%v", reversed, err)
	}
	if _, err := inv.CancelPostedPurchaseReturn(ctx, returnID); err != nil {
		t.Fatalf("cancel return after reversing credit: %v", err)
	}
	payment, err = uc.GetFinancePayment(ctx, payment.ID)
	if err != nil || payment.Status != biz.FinancePaymentStatusPosted || !payment.AvailableAmount.Equal(payable.Amount) {
		t.Fatalf("source changes rewrote cash: %+v %v", payment, err)
	}
	// An increase can reopen a fully settled payable without changing its frozen amount.
	settling, err := uc.CreateFinanceCreditNote(ctx, &biz.FinanceCreditNoteCreate{FinanceFactID: payable.ID, CreditNoteNo: "ZERO-" + suffix, Amount: payable.Amount, Reason: "测试结清后数量差额", IdempotencyKey: "ZERO-" + suffix}, actorID)
	if err != nil {
		t.Fatal(err)
	}
	adjustment, err := inv.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &biz.PurchaseReceiptAdjustmentFromReceiptCreate{AdjustmentNo: "INC-" + suffix, PurchaseReceiptID: receipt.ID, AdjustedAt: time.Now().UTC(), IdempotencyKey: "INC-" + suffix, Items: []biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{{PurchaseReceiptItemID: receipt.Items[0].ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityIncrease, Quantity: decimal.NewFromInt(1)}}})
	if err != nil {
		t.Fatalf("create increase: %v", err)
	}
	if _, err := inv.PostPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatalf("post increase with settled payable: %v", err)
	}
	inc, err := uc.CreateFinanceSourceAdjustment(ctx, &biz.FinanceSourceAdjustmentCreate{SourceType: biz.PurchaseReceiptAdjustmentSourceType, SourceID: adjustment.ID, CreditNoteNo: "INC-CREDIT-" + suffix, Reason: "数量增加", IdempotencyKey: "INC-CREDIT-" + suffix}, actorID)
	if err != nil || inc.BalanceDirection != biz.FinanceAdjustmentIncrease || inc.FinanceFactOutstandingAmount.String() != "10" {
		t.Fatalf("increase=%+v err=%v", inc, err)
	}
	loaded, err := uc.GetFinanceFact(ctx, payable.ID)
	if err != nil || loaded.Status != biz.OperationalFactStatusPosted || !loaded.Amount.Equal(payable.Amount) {
		t.Fatalf("reopened payable=%+v err=%v", loaded, err)
	}
	consumed, err := uc.CreateFinanceCreditNote(ctx, &biz.FinanceCreditNoteCreate{FinanceFactID: payable.ID, CreditNoteNo: "CONSUMED-" + suffix, Amount: inc.Amount, Reason: "模拟调增余额被使用", IdempotencyKey: "CONSUMED-" + suffix}, actorID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := uc.ReverseFinanceCreditNote(ctx, &biz.FinanceCreditNoteReverse{CreditNoteID: inc.ID, CreditNoteNo: "INC-R-" + suffix, Reason: "撤销数量差额", IdempotencyKey: "INC-R-" + suffix}, actorID); !errors.Is(err, biz.ErrFinanceAllocationDependency) {
		t.Fatalf("consumed increase reversed: %v", err)
	}
	if _, err := uc.ReverseFinanceCreditNote(ctx, &biz.FinanceCreditNoteReverse{CreditNoteID: consumed.ID, CreditNoteNo: "CONSUMED-R-" + suffix, Reason: "恢复调增余额", IdempotencyKey: "CONSUMED-R-" + suffix}, actorID); err != nil {
		t.Fatal(err)
	}
	if _, err := uc.ReverseFinanceCreditNote(ctx, &biz.FinanceCreditNoteReverse{CreditNoteID: inc.ID, CreditNoteNo: "INC-R-" + suffix, Reason: "撤销数量差额", IdempotencyKey: "INC-R-" + suffix}, actorID); err != nil {
		t.Fatal(err)
	}
	if _, err := inv.CancelPostedPurchaseReceiptAdjustment(ctx, adjustment.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := uc.ReverseFinanceCreditNote(ctx, &biz.FinanceCreditNoteReverse{CreditNoteID: settling.ID, CreditNoteNo: "ZERO-R-" + suffix, Reason: "恢复原账款", IdempotencyKey: "ZERO-R-" + suffix}, actorID); err != nil {
		t.Fatal(err)
	}
	loaded, err = uc.GetFinanceFact(ctx, payable.ID)
	if err != nil || loaded.OutstandingAmount.String() != "50" {
		t.Fatalf("restored payable=%+v err=%v", loaded, err)
	}
	return loaded
}

func TestSourceAdjustmentsBatchSameReceiptAndMixedSources(t *testing.T) {
	ctx := t.Context()
	data, client, capture, f, suffix := openPerformanceReadTestData(t, "adjustment_page", false)
	logger := log.NewStdLogger(io.Discard)
	inv := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	repo := NewOperationalFactRepo(data, logger)
	now := time.Now().UTC().Truncate(time.Second)
	supplier := createPurchaseOrderTestSupplier(t, ctx, client, suffix, true)
	order := client.PurchaseOrder.Create().SetPurchaseOrderNo(suffix).SetSupplierID(supplier.ID).SetCurrency(biz.FinanceCurrencyCNY).SetPaymentTermDays(30).SetSupplierSnapshot(map[string]any{"name": supplier.Name}).SetPurchaseDate(now).SetLifecycleStatus(biz.PurchaseOrderStatusApproved).SaveX(ctx)
	price, amount := decimal.NewFromInt(5), decimal.NewFromInt(200)
	source := client.PurchaseOrderItem.Create().SetPurchaseOrderID(order.ID).SetLineNo(1).SetMaterialID(f.materialID).SetUnitID(f.unitID).SetPurchasedQuantity(decimal.NewFromInt(50)).SetUnitPrice(price).SetAmount(decimal.NewFromInt(250)).SetLineStatus(biz.PurchaseOrderItemStatusOpen).SaveX(ctx)
	receipt, err := inv.CreatePurchaseReceiptWithItems(ctx, &biz.PurchaseReceiptCreate{ReceiptNo: suffix, SupplierID: &supplier.ID, SupplierName: supplier.Name, ReceivedAt: now}, []*biz.PurchaseReceiptItemCreate{{MaterialID: f.materialID, WarehouseID: f.warehouseID, UnitID: f.unitID, PurchaseOrderItemID: &source.ID, LotNo: &suffix, Quantity: decimal.NewFromInt(40), UnitPrice: &price, Amount: &amount}})
	if err != nil {
		t.Fatal(err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, inv, receipt.ID)
	if receipt, err = inv.PostPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatal(err)
	}
	line := receipt.Items[0]
	uc := biz.NewOperationalFactUsecase(repo)
	actor := client.AdminUser.Create().SetUsername(suffix).SetPasswordHash("test-only").SaveX(ctx)
	fact, err := uc.CreatePayableFromPurchaseReceipt(ctx, &biz.FinanceFactFromPurchaseReceiptCreate{FactNo: suffix, PurchaseReceiptID: receipt.ID, IdempotencyKey: suffix})
	if err != nil {
		t.Fatal(err)
	}
	if fact, err = uc.PostFinanceFact(ctx, operationalFactStatusMutation(fact.ID, fact.Version, actor.ID, "")); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 20; i++ {
		no := fmt.Sprintf("R-%d", i)
		doc, err := inv.CreatePurchaseReturnFromReceipt(ctx, &biz.PurchaseReturnFromReceiptCreate{ReturnNo: no, ReturnedAt: now, PurchaseReceiptID: receipt.ID, IdempotencyKey: no, Items: []biz.PurchaseReturnFromReceiptItemCreate{{PurchaseReceiptItemID: line.ID, Quantity: decimal.NewFromInt(1)}}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = inv.PostPurchaseReturn(ctx, doc.ID); err != nil {
			t.Fatal(err)
		}
	}
	read := func(limit, total int) int {
		t.Helper()
		capture.reset()
		rows, count, err := repo.ListFinanceSourceAdjustments(ctx, biz.FinanceSourceAdjustmentFilter{FinanceFactID: fact.ID, Limit: limit})
		if err != nil || count != total || len(rows) != limit {
			t.Fatalf("page size=%d count=%d err=%v", len(rows), count, err)
		}
		for i, item := range rows {
			if item.CounterpartyName != supplier.Name || item.OutstandingAmount.String() != "200" || !item.OccurredAt.Equal(now) {
				t.Fatalf("source: %+v", item)
			}
			if total == 21 && i == 0 {
				if item.BalanceDirection != biz.FinanceAdjustmentIncrease || item.Amount.String() != "10" {
					t.Fatalf("increase: %+v", item)
				}
			} else if item.BalanceDirection != biz.FinanceAdjustmentDecrease || item.Amount.String() != "5" || item.SourceNo != fmt.Sprintf("R-%d", i-(total-20)) {
				t.Fatalf("return: %+v", item)
			}
		}
		queries := capture.selectCount()
		t.Logf("page=%d total=%d Ent selects=%d plus count and page", limit, total, queries)
		return queries
	}
	one, many := read(1, 20), read(20, 20)
	if one == 0 || many != one {
		t.Fatalf("Ent selects grew: %d -> %d", one, many)
	}
	adj, err := inv.CreatePurchaseReceiptAdjustmentFromReceipt(ctx, &biz.PurchaseReceiptAdjustmentFromReceiptCreate{AdjustmentNo: suffix, AdjustedAt: now, PurchaseReceiptID: receipt.ID, IdempotencyKey: suffix, Items: []biz.PurchaseReceiptAdjustmentFromReceiptItemCreate{{PurchaseReceiptItemID: line.ID, AdjustType: biz.PurchaseReceiptAdjustmentQuantityIncrease, Quantity: decimal.NewFromInt(2)}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = inv.PostPurchaseReceiptAdjustment(ctx, adj.ID); err != nil {
		t.Fatal(err)
	}
	if mixed := read(20, 21); mixed > many+1 {
		t.Fatalf("mixed selects=%d", mixed)
	}
}
