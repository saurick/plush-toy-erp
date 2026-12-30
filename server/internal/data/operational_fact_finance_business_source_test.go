package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"server/internal/biz"
	"server/internal/data/model/ent"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
)

func TestFinanceBusinessSourcesSQLite(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "finance_business_sources")
	runPurchaseReceiptPayableAndReconciliation(t, ctx, data, client, "SQLITE")
	runOutsourcingReturnPayable(t, ctx, data, client, "SQLITE")
}

func TestFinanceBusinessSourcesPostgres(t *testing.T) {
	ctx := context.Background()
	data, client := openPurchaseReceiptPostgresTestData(t)
	suffix := "PG-" + postgresTestSuffix()
	runPurchaseReceiptPayableAndReconciliation(t, ctx, data, client, suffix)
	runOutsourcingReturnPayable(t, ctx, data, client, suffix)
}

func TestPurchaseReceiptItemMoneyRejectsAmountMismatch(t *testing.T) {
	quantity := decimal.NewFromInt(5)
	unitPrice := decimal.NewFromInt(10)
	mismatchedAmount := decimal.NewFromInt(49)
	if _, _, err := purchaseReceiptItemMoney(&ent.PurchaseReceiptItem{
		Quantity:  quantity,
		UnitPrice: &unitPrice,
		Amount:    &mismatchedAmount,
	}); !errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid) {
		t.Fatalf("mismatched receipt amount error=%v want ErrFinanceFactSourceAmountInvalid", err)
	}

	matchingAmount := decimal.NewFromInt(50)
	amount, price, err := purchaseReceiptItemMoney(&ent.PurchaseReceiptItem{
		Quantity:  quantity,
		UnitPrice: &unitPrice,
		Amount:    &matchingAmount,
	})
	if err != nil || !amount.Equal(matchingAmount) || !price.Equal(unitPrice) {
		t.Fatalf("matching receipt money amount=%s price=%s err=%v", amount, price, err)
	}
}

func runPurchaseReceiptPayableAndReconciliation(t *testing.T, ctx context.Context, data *Data, client *ent.Client, suffix string) {
	t.Helper()
	logger := log.NewStdLogger(io.Discard)
	fixtures := createFinanceBusinessSourceFixtures(t, ctx, client, "PR-"+suffix)
	supplier := createPurchaseOrderTestSupplier(t, ctx, client, "FIN-SUP-"+suffix, true)
	supplier = client.Supplier.UpdateOneID(supplier.ID).SetDefaultPaymentTermDays(30).SaveX(ctx)
	orderTermDays := 30
	order := client.PurchaseOrder.Create().
		SetPurchaseOrderNo("FIN-PO-" + suffix).
		SetSupplierID(supplier.ID).
		SetCurrency(biz.FinanceCurrencyUSD).
		SetPaymentTermDays(orderTermDays).
		SetSupplierSnapshot(map[string]any{"name": supplier.Name}).
		SetPurchaseDate(time.Now().UTC()).
		SetLifecycleStatus(biz.PurchaseOrderStatusApproved).
		SaveX(ctx)
	inventoryUC := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	operationalRepo := NewOperationalFactRepo(data, logger)
	operationalUC := biz.NewOperationalFactUsecase(operationalRepo)
	actor := client.AdminUser.Create().
		SetUsername("finance-source-actor-" + suffix).
		SetPasswordHash("test-password-hash").
		SaveX(ctx)
	unitPrice := decimal.NewFromInt(10)
	amount := decimal.NewFromInt(50)
	orderItem := client.PurchaseOrderItem.Create().
		SetPurchaseOrderID(order.ID).
		SetLineNo(1).
		SetMaterialID(fixtures.materialID).
		SetUnitID(fixtures.unitID).
		SetPurchasedQuantity(decimal.NewFromInt(6)).
		SetUnitPrice(unitPrice).
		SetAmount(decimal.NewFromInt(60)).
		SetLineStatus(biz.PurchaseOrderItemStatusOpen).
		SaveX(ctx)
	lotNo := "FIN-LOT-" + suffix
	receivedAt := time.Now().UTC().Truncate(time.Microsecond)
	receipt, err := inventoryUC.CreatePurchaseReceiptWithItems(ctx, &biz.PurchaseReceiptCreate{
		ReceiptNo:    "FIN-RECEIPT-" + suffix,
		SupplierID:   &supplier.ID,
		SupplierName: supplier.Name,
		ReceivedAt:   receivedAt,
	}, []*biz.PurchaseReceiptItemCreate{{
		MaterialID:          fixtures.materialID,
		WarehouseID:         fixtures.warehouseID,
		UnitID:              fixtures.unitID,
		PurchaseOrderItemID: &orderItem.ID,
		LotNo:               &lotNo,
		Quantity:            decimal.NewFromInt(5),
		UnitPrice:           &unitPrice,
		Amount:              &amount,
	}})
	if err != nil {
		t.Fatalf("create purchase receipt payable source: %v", err)
	}
	passAllPurchaseReceiptQualityInspections(t, ctx, inventoryUC, receipt.ID)
	receipt, err = inventoryUC.PostPurchaseReceipt(ctx, receipt.ID)
	if err != nil {
		t.Fatalf("post purchase receipt payable source: %v", err)
	}
	initialTask := assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "ready", biz.FinanceRoleKey)
	terms := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(data, logger))
	if _, err := terms.CompletePurchaseOrderTerms(ctx, &biz.PurchaseOrderTermsCompletion{ID: order.ID, ExpectedVersion: order.Version, ActorID: actor.ID, IdempotencyKey: "terms-" + suffix, Items: []biz.PurchaseOrderTermsItem{{ID: orderItem.ID, UnitPrice: &unitPrice}}}); err != nil {
		t.Fatalf("confirm existing source price: %v", err)
	}
	if afterTerms := assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "ready", biz.FinanceRoleKey); afterTerms.Version != initialTask.Version {
		t.Fatal("unchanged terms duplicated the payable handoff event")
	}

	vendors := NewMasterDataRepo(data, logger)
	if _, err := vendors.SetSupplierActive(ctx, supplier.ID, false); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "blocked", biz.FinanceRoleKey)
	if _, err := vendors.SetSupplierActive(ctx, supplier.ID, true); err != nil {
		t.Fatal(err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "ready", biz.FinanceRoleKey)
	client.Supplier.UpdateOneID(supplier.ID).SetDefaultPaymentTermDays(60).SaveX(ctx)
	payableInput := &biz.FinanceFactFromPurchaseReceiptCreate{
		FactNo: "AP-RECEIPT-" + suffix, PurchaseReceiptID: receipt.ID, IdempotencyKey: "AP-RECEIPT-" + suffix,
	}
	var concurrentResult chan error
	if data.sqlDialect == "postgres" {
		concurrentResult = make(chan error, 1)
		sameIntent := *payableInput
		go func() {
			_, err := operationalUC.CreatePayableFromPurchaseReceipt(ctx, &sameIntent)
			concurrentResult <- err
		}()
	}
	payable, err := operationalUC.CreatePayableFromPurchaseReceipt(ctx, payableInput)
	if concurrentResult != nil {
		if err := <-concurrentResult; err != nil {
			t.Fatalf("concurrent replay: %v", err)
		}
	}
	if err != nil {
		t.Fatalf("create payable from purchase receipt: %v", err)
	}
	draftTask := assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "ready", biz.FinanceRoleKey)
	if draftTask.ID != initialTask.ID || draftTask.TaskName == initialTask.TaskName || draftTask.Payload["entry_path"] != fmt.Sprintf("/erp/finance/payables?source_type=PURCHASE_RECEIPT&source_id=%d&fact_id=%d", receipt.ID, payable.ID) {
		t.Fatalf("draft handoff=%+v", draftTask)
	}
	if _, err := operationalUC.CancelPostedFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, "核对后重建")); err != nil {
		t.Fatal(err)
	}
	reopened := assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "ready", biz.FinanceRoleKey)
	if reopened.ID != initialTask.ID || reopened.TaskName != initialTask.TaskName || reopened.Payload["entry_path"] != initialTask.Payload["entry_path"] {
		t.Fatalf("draft cancellation did not restore receipt: %+v", reopened)
	}
	payableInput.FactNo += "-NEW"
	payableInput.IdempotencyKey += "-NEW"
	payable, err = operationalUC.CreatePayableFromPurchaseReceipt(ctx, payableInput)
	if err != nil {
		t.Fatal(err)
	}
	wantDueAt := mustFinanceFactDueAt(t, receipt.ReceivedAt, orderTermDays)
	if payable.FactType != biz.FinanceFactPayable || payable.CounterpartyID == nil || *payable.CounterpartyID != supplier.ID ||
		payable.SourceType == nil || *payable.SourceType != biz.PurchaseReceiptSourceType || payable.SourceID == nil || *payable.SourceID != receipt.ID ||
		!payable.Amount.Equal(amount) || payable.Currency != biz.FinanceCurrencyUSD ||
		payable.PaymentTerm == nil || *payable.PaymentTerm != biz.FinancePaymentTermEOMDays ||
		payable.PaymentTermDays == nil || *payable.PaymentTermDays != 30 || payable.DueAt == nil ||
		!payable.OccurredAt.Equal(receipt.ReceivedAt) || !payable.DueAt.Equal(wantDueAt) {
		t.Fatalf("derived purchase payable = %#v", payable)
	}
	replayed, err := operationalUC.CreatePayableFromPurchaseReceipt(ctx, payableInput)
	if err != nil || replayed.ID != payable.ID {
		t.Fatalf("purchase payable replay=%#v err=%v", replayed, err)
	}
	if _, err := operationalUC.CreatePayableFromPurchaseReceipt(ctx, &biz.FinanceFactFromPurchaseReceiptCreate{
		FactNo: "AP-RECEIPT-DUP-" + suffix, PurchaseReceiptID: receipt.ID, IdempotencyKey: "AP-RECEIPT-DUP-" + suffix,
	}); !errors.Is(err, biz.ErrFinanceFactSourceConflict) {
		t.Fatalf("duplicate purchase payable error=%v", err)
	}

	returnDraft, err := inventoryUC.CreatePurchaseReturnFromReceipt(ctx, &biz.PurchaseReturnFromReceiptCreate{
		ReturnNo: "FIN-RETURN-" + suffix, PurchaseReceiptID: receipt.ID, ReturnedAt: time.Now().UTC(),
		IdempotencyKey: "FIN-RETURN-" + suffix,
		Items:          []biz.PurchaseReturnFromReceiptItemCreate{{PurchaseReceiptItemID: receipt.Items[0].ID, Quantity: decimal.NewFromInt(1)}},
	})
	if err != nil {
		t.Fatalf("create return after payable: %v", err)
	}
	if _, err := inventoryUC.PostPurchaseReturn(ctx, returnDraft.ID); !errors.Is(err, biz.ErrPurchaseReceiptFinanceDependency) {
		t.Fatalf("post return with active payable error=%v", err)
	}
	if _, err := inventoryUC.CancelPostedPurchaseReceipt(ctx, receipt.ID); !errors.Is(err, biz.ErrPurchaseReceiptFinanceDependency) {
		t.Fatalf("cancel receipt with active payable error=%v", err)
	}

	payable, err = operationalUC.PostFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("post payable: %v", err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "done", biz.FinanceRoleKey)
	reconciliation, err := operationalUC.CreateReconciliationFromFinanceFact(ctx, &biz.FinanceReconciliationFromFactCreate{
		FactNo: "REC-AP-" + suffix, FinanceFactID: payable.ID, IdempotencyKey: "REC-AP-" + suffix,
	})
	if err != nil {
		t.Fatalf("create single-record reconciliation: %v", err)
	}
	if reconciliation.FactType != biz.FinanceFactReconciliation || reconciliation.SourceType == nil || *reconciliation.SourceType != biz.FinanceFactSourceType ||
		reconciliation.SourceID == nil || *reconciliation.SourceID != payable.ID || !reconciliation.Amount.Equal(payable.Amount) ||
		reconciliation.CounterpartyID == nil || *reconciliation.CounterpartyID != supplier.ID {
		t.Fatalf("derived reconciliation = %#v", reconciliation)
	}
	if _, err := operationalUC.CancelPostedFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, "来源更正")); !errors.Is(err, biz.ErrFinanceReconciliationDependency) {
		t.Fatalf("cancel payable with active reconciliation error=%v", err)
	}
	reconciliation, err = operationalUC.PostFinanceFact(ctx, operationalFactStatusMutation(reconciliation.ID, reconciliation.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("post reconciliation: %v", err)
	}
	reconciliation, err = operationalUC.SettleFinanceFact(ctx, operationalFactStatusMutation(reconciliation.ID, reconciliation.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("complete reconciliation: %v", err)
	}
	cancelIntent := operationalFactStatusMutation(reconciliation.ID, reconciliation.Version, actor.ID, "核对撤销")
	cancelled, err := operationalUC.CancelPostedFinanceFact(ctx, cancelIntent)
	if err != nil || cancelled.Status != biz.OperationalFactStatusCancelled || cancelled.SettledAt == nil || !cancelled.SettledAt.Equal(*reconciliation.SettledAt) || cancelled.SettledBy == nil || *cancelled.SettledBy != actor.ID || cancelled.PostedAt == nil {
		t.Fatalf("cancel completed reconciliation preserves audit: %#v err=%v", cancelled, err)
	}
	if replay, err := operationalUC.CancelPostedFinanceFact(ctx, cancelIntent); err != nil || replay.Version != cancelled.Version {
		t.Fatalf("cancel completed reconciliation replay: %#v err=%v", replay, err)
	}
	payable = runPostedPurchaseSourceAdjustments(t, ctx, data, client, inventoryUC, operationalUC, payable, receipt, returnDraft.ID, actor.ID, suffix)
	if _, err := operationalUC.CancelPostedFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, "来源更正")); err != nil {
		t.Fatalf("cancel payable after reconciliation cancellation: %v", err)
	}
	if _, err := inventoryUC.CancelPostedPurchaseReturn(ctx, returnDraft.ID); err != nil {
		t.Fatalf("cancel return before receipt cancellation: %v", err)
	}
	if _, err := inventoryUC.CancelPostedPurchaseReceipt(ctx, receipt.ID); err != nil {
		t.Fatalf("cancel receipt after finance and return cancellation: %v", err)
	}
	assertFulfillmentTask(t, ctx, client, "receipt_payable", receipt.ID, "withdrawn", biz.FinanceRoleKey)
}

func runOutsourcingReturnPayable(t *testing.T, ctx context.Context, data *Data, client *ent.Client, suffix string) {
	t.Helper()
	logger := log.NewStdLogger(io.Discard)
	fixtures := createFinanceBusinessSourceFixtures(t, ctx, client, "OUT-"+suffix)
	productSKU := createInventoryTestSKU(t, ctx, client, fixtures.productID, fixtures.unitID, "FIN-OUT-SKU-"+suffix)
	source := createOutsourcingFactSourceFixtureWithSKU(t, ctx, client, fixtures, "FIN-"+suffix, decimal.NewFromInt(8), &productSKU.ID)
	orderTermDays := 10
	source.order = client.OutsourcingOrder.UpdateOneID(source.order.ID).
		SetCurrency(biz.FinanceCurrencyHKD).
		SetPaymentTermDays(orderTermDays).
		SaveX(ctx)
	client.Supplier.UpdateOneID(source.order.SupplierID).SetDefaultPaymentTermDays(60).SaveX(ctx)
	unitPrice := decimal.NewFromInt(12)
	if _, err := client.OutsourcingOrderItem.UpdateOneID(source.productLine.ID).SetUnitPrice(unitPrice).Save(ctx); err != nil {
		t.Fatalf("freeze outsourcing price: %v", err)
	}
	operationalRepo := NewOperationalFactRepo(data, logger)
	operationalUC := biz.NewOperationalFactUsecase(operationalRepo)
	inventoryUC := biz.NewInventoryUsecase(NewInventoryRepo(data, logger))
	actor := client.AdminUser.Create().
		SetUsername("outsourcing-finance-actor-" + suffix).
		SetPasswordHash("test-password-hash").
		SaveX(ctx)
	returnLotNo := "FIN-OUT-RETURN-LOT-" + suffix
	returnFact, err := operationalUC.CreateOutsourcingReturnReceiptFromOrder(ctx, &biz.OutsourcingFactFromOrderCreate{
		FactNo:                 "OUT-FIN-RETURN-" + suffix,
		OutsourcingOrderID:     source.order.ID,
		OutsourcingOrderItemID: source.productLine.ID,
		WarehouseID:            fixtures.productWarehouseID,
		NewLotNo:               &returnLotNo,
		Quantity:               decimal.NewFromInt(2),
		IdempotencyKey:         "OUT-FIN-RETURN-" + suffix,
	})
	if err != nil {
		t.Fatalf("create outsourcing return payable source: %v", err)
	}
	returnFact, err = operationalUC.PostOutsourcingFact(ctx, operationalFactStatusMutation(returnFact.ID, returnFact.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("post outsourcing return payable source: %v", err)
	}
	payableInput := &biz.FinanceFactFromOutsourcingReturnCreate{
		FactNo: "AP-OUT-" + suffix, OutsourcingFactID: returnFact.ID, IdempotencyKey: "AP-OUT-" + suffix,
	}
	if _, err := operationalUC.CreatePayableFromOutsourcingReturn(ctx, payableInput); !errors.Is(err, biz.ErrOutsourcingReturnQualityPending) {
		t.Fatalf("create payable before outsourcing quality acceptance error=%v", err)
	}
	inspection, err := inventoryUC.CreateQualityInspectionFromOutsourcingReturn(ctx, &biz.QualityInspectionFromOutsourcingReturnCreate{
		InspectionNo: "QI-AP-OUT-" + suffix, OutsourcingFactID: returnFact.ID,
	})
	if err != nil {
		t.Fatalf("create outsourcing return quality before payable: %v", err)
	}
	if _, err := inventoryUC.SubmitQualityInspection(ctx, inspection.ID); err != nil {
		t.Fatalf("submit outsourcing return quality before payable: %v", err)
	}
	if _, err := operationalUC.CreatePayableFromOutsourcingReturn(ctx, payableInput); !errors.Is(err, biz.ErrOutsourcingReturnQualityPending) {
		t.Fatalf("create payable while outsourcing quality submitted error=%v", err)
	}
	if _, err := inventoryUC.PassQualityInspection(ctx, approximateQualityInspectionDecision(inspection.ID, biz.QualityInspectionResultConcession)); err != nil {
		t.Fatalf("accept outsourcing return quality by concession before payable: %v", err)
	}
	// Corrupt the persisted source anchor directly to prove the read-side
	// consistency guard. Normal Ent mutations intentionally reject changes to
	// protected posted-fact fields.
	if _, err := data.sqldb.ExecContext(ctx, `UPDATE outsourcing_facts SET product_sku_id = NULL WHERE id = $1`, returnFact.ID); err != nil {
		t.Fatalf("clear outsourcing return SKU for consistency guard: %v", err)
	}
	if _, err := operationalUC.CreatePayableFromOutsourcingReturn(ctx, payableInput); !errors.Is(err, biz.ErrOutsourcingOrderFactSourceInvalid) {
		t.Fatalf("create payable from SKU-mismatched outsourcing return error=%v", err)
	}
	if _, err := data.sqldb.ExecContext(ctx, `UPDATE outsourcing_facts SET product_sku_id = $1 WHERE id = $2`, productSKU.ID, returnFact.ID); err != nil {
		t.Fatalf("restore outsourcing return SKU: %v", err)
	}

	replacement, err := inventoryUC.CorrectQualityInspectionResult(ctx, &biz.QualityInspectionCorrectionCreate{InspectionID: inspection.ID, CorrectionInspectionNo: "QI-AP-CORRECTED-" + suffix, Reason: "复核更正"}, actor.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := inventoryUC.PassQualityInspection(ctx, approximateQualityInspectionDecision(replacement.ID, biz.QualityInspectionResultPass)); err != nil {
		t.Fatal(err)
	}
	payable, err := operationalUC.CreatePayableFromOutsourcingReturn(ctx, payableInput)
	if err != nil {
		t.Fatalf("create payable from outsourcing return: %v", err)
	}
	wantOccurredAt := returnFact.OccurredAt.UTC().Truncate(time.Microsecond)
	wantDueAt := mustFinanceFactDueAt(t, wantOccurredAt, orderTermDays)
	if payable.CounterpartyID == nil || *payable.CounterpartyID != source.order.SupplierID || !payable.Amount.Equal(decimal.NewFromInt(24)) || payable.Currency != biz.FinanceCurrencyHKD ||
		payable.SourceType == nil || *payable.SourceType != biz.OutsourcingFactSourceType || payable.SourceID == nil || *payable.SourceID != returnFact.ID ||
		payable.PaymentTerm == nil || *payable.PaymentTerm != biz.FinancePaymentTermEOMDays ||
		payable.PaymentTermDays == nil || *payable.PaymentTermDays != 10 || payable.DueAt == nil ||
		!payable.OccurredAt.Equal(wantOccurredAt) || !payable.DueAt.Equal(wantDueAt) {
		t.Fatalf("derived outsourcing payable = %#v", payable)
	}
	if _, err := operationalUC.CancelPostedOutsourcingFact(ctx, operationalFactStatusMutation(returnFact.ID, returnFact.Version, actor.ID, "委外回货已形成品质处置")); !errors.Is(err, biz.ErrOutsourcingReturnQualityDependency) {
		t.Fatalf("cancel accepted outsourcing return with active quality error=%v", err)
	}
	payable, err = operationalUC.PostFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("post outsourcing payable: %v", err)
	}
	if _, err := operationalUC.CancelPostedFinanceFact(ctx, operationalFactStatusMutation(payable.ID, payable.Version, actor.ID, "委外来源更正")); err != nil {
		t.Fatalf("cancel outsourcing payable: %v", err)
	}
	if _, err := operationalUC.CancelPostedOutsourcingFact(ctx, operationalFactStatusMutation(returnFact.ID, returnFact.Version, actor.ID, "委外回货已形成品质处置")); !errors.Is(err, biz.ErrOutsourcingReturnQualityDependency) {
		t.Fatalf("cancel accepted outsourcing return after payable cancellation error=%v", err)
	}

	rejectedLotNo := "FIN-OUT-REJECTED-LOT-" + suffix
	rejectedReturn, err := operationalUC.CreateOutsourcingReturnReceiptFromOrder(ctx, &biz.OutsourcingFactFromOrderCreate{
		FactNo:                 "OUT-FIN-REJECTED-" + suffix,
		OutsourcingOrderID:     source.order.ID,
		OutsourcingOrderItemID: source.productLine.ID,
		WarehouseID:            fixtures.productWarehouseID,
		NewLotNo:               &rejectedLotNo,
		Quantity:               decimal.NewFromInt(1),
		IdempotencyKey:         "OUT-FIN-REJECTED-" + suffix,
	})
	if err != nil {
		t.Fatalf("create rejected outsourcing return payable source: %v", err)
	}
	rejectedReturn, err = operationalUC.PostOutsourcingFact(ctx, operationalFactStatusMutation(rejectedReturn.ID, rejectedReturn.Version, actor.ID, ""))
	if err != nil {
		t.Fatalf("post rejected outsourcing return payable source: %v", err)
	}
	rejectedInspection, err := inventoryUC.CreateQualityInspectionFromOutsourcingReturn(ctx, &biz.QualityInspectionFromOutsourcingReturnCreate{
		InspectionNo: "QI-AP-OUT-REJECTED-" + suffix, OutsourcingFactID: rejectedReturn.ID,
	})
	if err != nil {
		t.Fatalf("create rejected outsourcing return quality: %v", err)
	}
	if _, err := inventoryUC.SubmitQualityInspection(ctx, rejectedInspection.ID); err != nil {
		t.Fatalf("submit rejected outsourcing return quality: %v", err)
	}
	if _, err := inventoryUC.RejectQualityInspection(ctx, approximateQualityInspectionDecision(rejectedInspection.ID, biz.QualityInspectionResultReject)); err != nil {
		t.Fatalf("reject outsourcing return quality: %v", err)
	}
	if _, err := operationalUC.CreatePayableFromOutsourcingReturn(ctx, &biz.FinanceFactFromOutsourcingReturnCreate{
		FactNo: "AP-OUT-REJECTED-" + suffix, OutsourcingFactID: rejectedReturn.ID, IdempotencyKey: "AP-OUT-REJECTED-" + suffix,
	}); !errors.Is(err, biz.ErrOutsourcingReturnQualityRejected) {
		t.Fatalf("create payable from rejected outsourcing return error=%v", err)
	}
	review, err := biz.NewFinanceFactUsecase(&operationalFactRepo{data: data}).MonthReview(ctx, biz.MonthReviewQuery{Period: time.Now().In(time.FixedZone("CST", 28800)).Format("2006-01"), Item: biz.MonthSupply})
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range review.Lines {
		if strings.Contains(line.Title, rejectedReturn.FactNo) {
			if !strings.Contains(line.Title, "拒收待处置") {
				t.Fatalf("unexpected payable for rejected return: %+v", line)
			}
			return
		}
	}
	t.Fatal("missing rejected outsourcing return")

}

func TestPurchaseReceiptPayableRejectsMissingOrMixedOrderSnapshot(t *testing.T) {
	tests := []struct {
		name           string
		key            string
		secondCurrency string
		secondTermDays int
		missingSource  bool
	}{
		{name: "missing source", key: "MISSING", missingSource: true},
		{name: "mixed currency", key: "CURRENCY", secondCurrency: biz.FinanceCurrencyHKD, secondTermDays: 30},
		{name: "mixed payment term", key: "TERM", secondCurrency: biz.FinanceCurrencyUSD, secondTermDays: 60},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx := context.Background()
			data, client := openInventoryRepoTestData(t, "purchase_payable_source_"+tt.key)
			fixtures := createFinanceBusinessSourceFixtures(t, ctx, client, "MIXED-"+tt.key)
			supplier := createPurchaseOrderTestSupplier(t, ctx, client, "FIN-MIXED-"+tt.key, true)
			receivedAt := time.Now().UTC().Truncate(time.Microsecond)
			receipt := client.PurchaseReceipt.Create().
				SetReceiptNo("FIN-MIXED-RECEIPT-" + tt.key).
				SetSupplierID(supplier.ID).
				SetSupplierName(supplier.Name).
				SetStatus(biz.PurchaseReceiptStatusPosted).
				SetReceivedAt(receivedAt).
				SetPostedAt(receivedAt).
				SaveX(ctx)
			amount := decimal.NewFromInt(10)
			createReceiptItem := func(sourceItemID *int) {
				builder := client.PurchaseReceiptItem.Create().
					SetReceiptID(receipt.ID).
					SetMaterialID(fixtures.materialID).
					SetWarehouseID(fixtures.warehouseID).
					SetUnitID(fixtures.unitID).
					SetQuantity(decimal.NewFromInt(1)).
					SetUnitPrice(amount).
					SetAmount(amount).
					SetNillablePurchaseOrderItemID(sourceItemID)
				item := builder.SaveX(ctx)
				client.InventoryTxn.Create().SetSubjectType(biz.InventorySubjectMaterial).SetSubjectID(item.MaterialID).SetWarehouseID(item.WarehouseID).SetUnitID(item.UnitID).SetTxnType(biz.InventoryTxnIn).SetDirection(1).SetQuantity(item.Quantity).SetSourceType(biz.PurchaseReceiptSourceType).SetSourceID(receipt.ID).SetSourceLineID(item.ID).SetIdempotencyKey(biz.PurchaseReceiptInboundIdempotencyKey(receipt.ID, item.ID)).SetOccurredAt(receivedAt).SaveX(ctx)
			}
			if tt.missingSource {
				createReceiptItem(nil)
			} else {
				createSourceItem := func(lineNo int, currency string, termDays int) int {
					order := client.PurchaseOrder.Create().
						SetPurchaseOrderNo("FIN-MIXED-PO-" + tt.key + string(rune('A'+lineNo))).
						SetSupplierID(supplier.ID).
						SetCurrency(currency).
						SetPaymentTermDays(termDays).
						SetPurchaseDate(receivedAt).
						SetLifecycleStatus(biz.PurchaseOrderStatusApproved).
						SaveX(ctx)
					item := client.PurchaseOrderItem.Create().
						SetPurchaseOrderID(order.ID).
						SetLineNo(1).
						SetMaterialID(fixtures.materialID).
						SetUnitID(fixtures.unitID).
						SetPurchasedQuantity(decimal.NewFromInt(1)).
						SetLineStatus(biz.PurchaseOrderItemStatusOpen).
						SaveX(ctx)
					return item.ID
				}
				firstID := createSourceItem(1, biz.FinanceCurrencyUSD, 30)
				secondID := createSourceItem(2, tt.secondCurrency, tt.secondTermDays)
				createReceiptItem(&firstID)
				createReceiptItem(&secondID)
			}
			repo := NewOperationalFactRepo(data, log.NewStdLogger(io.Discard))
			if _, err := repo.CreatePayableFromPurchaseReceipt(ctx, &biz.FinanceFactFromPurchaseReceiptCreate{
				FactNo: "AP-MIXED-" + tt.key, PurchaseReceiptID: receipt.ID, IdempotencyKey: "AP-MIXED-" + tt.key,
			}); !errors.Is(err, biz.ErrFinanceFactSourceInvalid) {
				t.Fatalf("payable source error=%v want ErrFinanceFactSourceInvalid", err)
			}
		})
	}
}

func createFinanceBusinessSourceFixtures(t *testing.T, ctx context.Context, client *ent.Client, suffix string) inventoryTestFixtures {
	t.Helper()
	unit := createTestUnit(t, ctx, client, "FIN-U-"+suffix)
	material := createTestMaterial(t, ctx, client, unit.ID, "FIN-M-"+suffix)
	product := createTestProduct(t, ctx, client, unit.ID, "FIN-P-"+suffix)
	warehouse := createTestWarehouse(t, ctx, client, "FIN-W-"+suffix)
	finished := createTestProductWarehouse(t, ctx, client, "FIN-FG-"+suffix)
	return inventoryTestFixtures{productWarehouseID: finished.ID, unitID: unit.ID, materialID: material.ID, productID: product.ID, warehouseID: warehouse.ID}
}

func TestOutsourcingReturnPayableAmountUsesStoredPrecision(t *testing.T) {
	price := decimal.RequireFromString("1.234567")
	amount, err := outsourcingReturnPayableAmount(&ent.OutsourcingOrderItem{UnitPrice: &price, OutsourcingQuantity: decimal.NewFromInt(10)}, decimal.RequireFromString("0.1234"))
	if err != nil || !amount.Equal(decimal.RequireFromString("0.152346")) {
		t.Fatalf("amount=%s err=%v", amount, err)
	}
	tiny := decimal.RequireFromString("0.000001")
	if _, err := outsourcingReturnPayableAmount(&ent.OutsourcingOrderItem{UnitPrice: &tiny, OutsourcingQuantity: decimal.NewFromInt(10)}, decimal.RequireFromString("0.0001")); !errors.Is(err, biz.ErrFinanceFactSourceAmountInvalid) {
		t.Fatalf("rounded zero accepted: %v", err)
	}
}
