package data

import (
	"context"
	"errors"
	"fmt"
	"io"
	"testing"

	"server/internal/biz"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/codes"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

func TestInventoryOperationTransferPostCancelAndReplay(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "inventory_operation_transfer")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	to := createTestWarehouse(t, ctx, client, "WH-INV-TO")
	lot := client.InventoryLot.Create().
		SetSubjectType(biz.InventorySubjectMaterial).
		SetSubjectID(fixtures.materialID).
		SetLotNo("LOT-INV-TRANSFER").
		SetStatus(biz.InventoryLotActive).
		SaveX(ctx)
	otherLot := client.InventoryLot.Create().
		SetSubjectType(biz.InventorySubjectMaterial).
		SetSubjectID(fixtures.materialID).
		SetLotNo("LOT-INV-TRANSFER-OTHER").
		SetStatus(biz.InventoryLotActive).
		SaveX(ctx)
	repo := NewInventoryRepo(data, log.NewStdLogger(io.Discard))
	uc := biz.NewInventoryUsecase(repo)
	operationUC := biz.NewInventoryOperationUsecase(repo)
	_, err := uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, WarehouseID: fixtures.warehouseID, LotID: &lot.ID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(10), UnitID: fixtures.unitID, SourceType: "TEST", IdempotencyKey: "inventory-operation-seed"})
	if err != nil {
		t.Fatal(err)
	}
	mismatched := &biz.InventoryOperationCreate{OperationNo: "TR-MISMATCH", OperationType: biz.InventoryOperationTransfer, Reason: "禁止调拨换批", IdempotencyKey: "tr-mismatch", CreatedBy: 1, Items: []biz.InventoryOperationItemCreate{{LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, FromWarehouseID: fixtures.warehouseID, FromLotID: &lot.ID, ToWarehouseID: &to.ID, ToLotID: &otherLot.ID, UnitID: fixtures.unitID, AdjustmentQuantity: decimal.NewFromInt(1)}}}
	if _, err := operationUC.CreateInventoryOperation(ctx, mismatched); !errors.Is(err, biz.ErrBadParam) {
		t.Fatalf("mismatched transfer lot err=%v", err)
	}
	in := &biz.InventoryOperationCreate{OperationNo: "TR-1", OperationType: biz.InventoryOperationTransfer, Reason: "移仓", IdempotencyKey: "tr-1", CreatedBy: 1, Items: []biz.InventoryOperationItemCreate{{LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, FromWarehouseID: fixtures.warehouseID, FromLotID: &lot.ID, ToWarehouseID: &to.ID, UnitID: fixtures.unitID, AdjustmentQuantity: decimal.NewFromInt(4)}}}
	created, err := operationUC.CreateInventoryOperation(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if created.Items[0].ToLotID == nil || *created.Items[0].ToLotID != lot.ID {
		t.Fatalf("transfer target lot = %#v, want source lot %d", created.Items[0].ToLotID, lot.ID)
	}
	replay, err := operationUC.CreateInventoryOperation(ctx, in)
	if err != nil || replay.ID != created.ID {
		t.Fatalf("replay=%#v err=%v", replay, err)
	}
	recorder := tracetest.NewSpanRecorder()
	tp := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
	previous := otel.GetTracerProvider()
	otel.SetTracerProvider(tp)
	defer func() { otel.SetTracerProvider(previous); _ = tp.Shutdown(t.Context()) }()
	ctx, parent := tp.Tracer("test").Start(ctx, "inventory.transfer")
	defer parent.End()
	posted, err := operationUC.PostInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 2})
	if err != nil || posted.Status != biz.InventoryOperationStatusPosted {
		t.Fatalf("posted=%#v err=%v", posted, err)
	}
	assertInventoryOperationLotBalance(t, ctx, uc, fixtures.materialID, fixtures.warehouseID, lot.ID, fixtures.unitID, "6")
	assertInventoryOperationLotBalance(t, ctx, uc, fixtures.materialID, to.ID, lot.ID, fixtures.unitID, "4")
	postReplay, err := operationUC.PostInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 2})
	if err != nil || postReplay.ID != posted.ID {
		t.Fatalf("post replay=%#v err=%v", postReplay, err)
	}
	if _, err := operationUC.PostInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 9}); !errors.Is(err, biz.ErrInventoryOperationVersionConflict) {
		t.Fatalf("different-actor post replay err=%v", err)
	}
	cancelled, err := operationUC.CancelInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: posted.Version, ActorID: 2, Reason: "调拨撤销"})
	if err != nil || cancelled.Status != biz.InventoryOperationStatusCancelled {
		t.Fatalf("cancel=%#v err=%v", cancelled, err)
	}
	assertInventoryOperationLotBalance(t, ctx, uc, fixtures.materialID, fixtures.warehouseID, lot.ID, fixtures.unitID, "10")
	assertInventoryOperationLotBalance(t, ctx, uc, fixtures.materialID, to.ID, lot.ID, fixtures.unitID, "0")
	if _, err := operationUC.CancelInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: posted.Version, ActorID: 2, Reason: "不同原因"}); !errors.Is(err, biz.ErrInventoryOperationVersionConflict) {
		t.Fatalf("different-intent cancel replay err=%v", err)
	}
	spans := recorder.Ended()
	if len(spans) != 5 {
		t.Fatalf("expected one business span per attempt, got %d", len(spans))
	}
	for i, want := range []codes.Code{codes.Ok, codes.Ok, codes.Error, codes.Ok, codes.Error} {
		name := "inventory.post_operation"
		if i >= 3 {
			name = "inventory.cancel_operation"
		}
		if spans[i].Name() != name || spans[i].Parent().SpanID() != parent.SpanContext().SpanID() || spans[i].Status().Code != want {
			t.Fatalf("bad transfer span at attempt %d", i)
		}
	}
}

func TestInventoryOperationCycleCountStaleAndManualAdjustmentGuard(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "inventory_operation_count")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	repo := NewInventoryRepo(data, log.NewStdLogger(io.Discard))
	uc := biz.NewInventoryUsecase(repo)
	operationUC := biz.NewInventoryOperationUsecase(repo)
	_, _ = uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, WarehouseID: fixtures.warehouseID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(10), UnitID: fixtures.unitID, SourceType: "TEST", IdempotencyKey: "count-seed"})
	expected, counted := decimal.NewFromInt(10), decimal.NewFromInt(8)
	count, err := operationUC.CreateInventoryOperation(ctx, &biz.InventoryOperationCreate{OperationNo: "CC-1", OperationType: biz.InventoryOperationCycleCount, Reason: "月盘", IdempotencyKey: "cc-1", CreatedBy: 1, Items: []biz.InventoryOperationItemCreate{{LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, FromWarehouseID: fixtures.warehouseID, UnitID: fixtures.unitID, ExpectedQuantity: &expected, CountedQuantity: &counted}}})
	if err != nil {
		t.Fatal(err)
	}
	_, _ = uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, WarehouseID: fixtures.warehouseID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: decimal.NewFromInt(1), UnitID: fixtures.unitID, SourceType: "TEST", IdempotencyKey: "count-race"})
	if _, err := operationUC.PostInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: count.ID, ExpectedVersion: count.Version, ActorID: 2}); !errors.Is(err, biz.ErrProcessRuntimeRequired) {
		t.Fatalf("count bypassed review: %v", err)
	}
	count = approveInventoryCountForTest(t, ctx, repo, count)
	if _, err := repo.postInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: count.ID, ExpectedVersion: count.Version, ActorID: 2}, nil, nil); !errors.Is(err, biz.ErrInventoryOperationStaleCount) {
		t.Fatalf("stale err=%v", err)
	}
	manual := &biz.InventoryOperationCreate{OperationNo: "MA-1", OperationType: biz.InventoryOperationManualAdjustment, Reason: "审批调整", IdempotencyKey: "ma-1", CreatedBy: 1, Items: []biz.InventoryOperationItemCreate{{LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID, FromWarehouseID: fixtures.warehouseID, UnitID: fixtures.unitID, AdjustmentQuantity: decimal.NewFromInt(-20)}}}
	created, err := operationUC.CreateInventoryOperation(ctx, manual)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := operationUC.PostInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 1}); !errors.Is(err, biz.ErrProcessRuntimeRequired) {
		t.Fatalf("manual adjustment direct post guard err=%v", err)
	}
	if _, err := repo.submitInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 9}, nil, nil); !errors.Is(err, biz.ErrInventoryOperationSubmitOwner) {
		t.Fatalf("non-owner submit err=%v", err)
	}
	submitted, err := repo.submitInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 1}, nil, nil)
	if err != nil || submitted.Status != biz.InventoryOperationStatusSubmitted {
		t.Fatalf("submitted=%#v err=%v", submitted, err)
	}
	if replay, err := repo.submitInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: created.Version, ActorID: 1}, nil, nil); err != nil || replay.ID != created.ID {
		t.Fatalf("submit replay=%#v err=%v", replay, err)
	}
	if _, err := repo.approveInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: submitted.Version, ActorID: 1}, nil, nil); !errors.Is(err, biz.ErrInventoryOperationSelfApproval) {
		t.Fatalf("self approval err=%v", err)
	}
	approved, err := repo.approveInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: submitted.Version, ActorID: 2}, nil, nil)
	if err != nil || approved.Status != biz.InventoryOperationStatusApproved {
		t.Fatalf("approved=%#v err=%v", approved, err)
	}
	if replay, err := repo.approveInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: submitted.Version, ActorID: 2}, nil, nil); err != nil || replay.ID != created.ID {
		t.Fatalf("approve replay=%#v err=%v", replay, err)
	}
	if _, err := repo.postInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: approved.Version, ActorID: 1}, nil, nil); !errors.Is(err, biz.ErrInventoryInsufficientStock) {
		t.Fatalf("negative guard err=%v", err)
	}
	current, err := operationUC.GetInventoryOperation(ctx, created.ID)
	if err != nil || current.Status != biz.InventoryOperationStatusApproved || current.Version != approved.Version {
		t.Fatalf("failed post changed source document current=%#v err=%v", current, err)
	}
}

func TestInventoryOperationDraftSaveUsesServerBalanceAndCAS(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "inventory_operation_draft_save")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	repo := NewInventoryRepo(data, log.NewStdLogger(io.Discard))
	uc := biz.NewInventoryUsecase(repo)
	operationUC := biz.NewInventoryOperationUsecase(repo)
	_, err := uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID,
		WarehouseID: fixtures.warehouseID, TxnType: biz.InventoryTxnIn, Direction: 1,
		Quantity: decimal.NewFromInt(10), UnitID: fixtures.unitID,
		SourceType: "TEST", IdempotencyKey: "inventory-operation-save-seed",
	})
	if err != nil {
		t.Fatal(err)
	}
	expected, counted := decimal.NewFromInt(10), decimal.NewFromInt(8)
	created, err := operationUC.CreateInventoryOperation(ctx, &biz.InventoryOperationCreate{
		OperationNo: "CC-SAVE-1", OperationType: biz.InventoryOperationCycleCount,
		Reason: "月盘", IdempotencyKey: "cc-save-1", CreatedBy: 1,
		Items: []biz.InventoryOperationItemCreate{{
			LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID,
			FromWarehouseID: fixtures.warehouseID, UnitID: fixtures.unitID,
			ExpectedQuantity: &expected, CountedQuantity: &counted,
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{
		SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID,
		WarehouseID: fixtures.warehouseID, TxnType: biz.InventoryTxnIn, Direction: 1,
		Quantity: decimal.NewFromInt(1), UnitID: fixtures.unitID,
		SourceType: "TEST", IdempotencyKey: "inventory-operation-save-race",
	})
	if err != nil {
		t.Fatal(err)
	}
	corrected := decimal.NewFromInt(9)
	note := "复盘修正"
	saved, err := operationUC.SaveInventoryOperationDraft(ctx, &biz.InventoryOperationDraftSave{
		ID: created.ID, ExpectedVersion: created.Version, OperationNo: "CC-SAVE-1A", Reason: "复盘",
		Items: []biz.InventoryOperationDraftItemSave{{ID: created.Items[0].ID, CountedQuantity: &corrected, Note: &note}},
	}, 1)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Version != created.Version+1 || saved.OperationNo != "CC-SAVE-1A" || len(saved.Items) != 1 || saved.Items[0].ExpectedQuantity == nil || saved.Items[0].ExpectedQuantity.String() != "11" || saved.Items[0].CountedQuantity == nil || saved.Items[0].CountedQuantity.String() != "9" || saved.Items[0].AdjustmentQuantity.String() != "-2" {
		t.Fatalf("saved=%#v item=%#v", saved, saved.Items)
	}
	if _, err := operationUC.SaveInventoryOperationDraft(ctx, &biz.InventoryOperationDraftSave{
		ID: saved.ID, ExpectedVersion: created.Version, OperationNo: saved.OperationNo, Reason: saved.Reason,
		Items: []biz.InventoryOperationDraftItemSave{{ID: saved.Items[0].ID, CountedQuantity: &corrected}},
	}, 1); !errors.Is(err, biz.ErrInventoryOperationVersionConflict) {
		t.Fatalf("stale save err=%v", err)
	}
	if _, err := operationUC.SaveInventoryOperationDraft(ctx, &biz.InventoryOperationDraftSave{
		ID: saved.ID, ExpectedVersion: saved.Version, OperationNo: saved.OperationNo, Reason: saved.Reason,
		Items: []biz.InventoryOperationDraftItemSave{{ID: saved.Items[0].ID, CountedQuantity: &corrected}},
	}, 2); !errors.Is(err, biz.ErrInventoryOperationSaveOwner) {
		t.Fatalf("non-owner save err=%v", err)
	}
}

func TestManualInventoryOperationDraftSaveStopsAfterProcessStart(t *testing.T) {
	ctx := context.Background()
	data, client := openInventoryRepoTestData(t, "inventory_operation_draft_process")
	fixtures := createInventoryTestFixtures(t, ctx, client)
	repo := NewInventoryRepo(data, log.NewStdLogger(io.Discard))
	uc := biz.NewInventoryOperationUsecase(repo)
	created, err := uc.CreateInventoryOperation(ctx, &biz.InventoryOperationCreate{
		OperationNo: "MA-SAVE-1", OperationType: biz.InventoryOperationManualAdjustment,
		Reason: "人工调整", IdempotencyKey: "ma-save-1", CreatedBy: 1,
		Items: []biz.InventoryOperationItemCreate{{
			LineNo: "1", SubjectType: biz.InventorySubjectMaterial, SubjectID: fixtures.materialID,
			FromWarehouseID: fixtures.warehouseID, UnitID: fixtures.unitID,
			AdjustmentQuantity: decimal.NewFromInt(2),
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = client.ProcessInstance.Create().
		SetProcessKey(biz.ProcessKeyInventoryAdjustmentApproval).
		SetProcessVersion("v1").
		SetConfigRevision("inventory-operation-save-test").
		SetDefinitionHash("sha256:inventory-operation-save-test").
		SetBusinessRefType("inventory_operation").
		SetBusinessRefID(created.ID).
		SetIdempotencyKey("inventory-operation-save-process").
		SetStatus(biz.ProcessStatusActive).
		SetCreatedBy(1).
		Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := uc.SaveInventoryOperationDraft(ctx, &biz.InventoryOperationDraftSave{
		ID: created.ID, ExpectedVersion: created.Version, OperationNo: created.OperationNo, Reason: "不得漂移",
		Items: []biz.InventoryOperationDraftItemSave{{ID: created.Items[0].ID, AdjustmentQuantity: decimal.NewFromInt(3)}},
	}, 1); !errors.Is(err, biz.ErrProcessSourceLifecycleDependency) {
		t.Fatalf("save after process start err=%v", err)
	}
}

func assertInventoryOperationLotBalance(t *testing.T, ctx context.Context, uc *biz.InventoryUsecase, materialID, warehouseID, lotID, unitID int, want string) {
	t.Helper()
	got, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: materialID, WarehouseID: warehouseID, LotID: &lotID, UnitID: unitID})
	if err != nil || got.Quantity.String() != want {
		t.Fatalf("balance warehouse=%d lot=%d got=%v err=%v want=%s", warehouseID, lotID, got, err, want)
	}
}

func approveInventoryCountForTest(t *testing.T, ctx context.Context, repo *inventoryRepo, operation *biz.InventoryOperation) *biz.InventoryOperation {
	t.Helper()
	submitted, err := repo.submitInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: operation.ID, ExpectedVersion: operation.Version, ActorID: operation.CreatedBy}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.approveInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: operation.ID, ExpectedVersion: submitted.Version, ActorID: operation.CreatedBy}, nil, nil); !errors.Is(err, biz.ErrInventoryOperationSelfApproval) {
		t.Fatalf("self approval: %v", err)
	}
	approved, err := repo.approveInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: operation.ID, ExpectedVersion: submitted.Version, ActorID: operation.CreatedBy + 1}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	return approved
}

func TestInventoryOperationCountZeroAndMixedLinesRetainAudit(t *testing.T) {
	for _, mixed := range []bool{false, true} {
		t.Run(fmt.Sprint(mixed), func(t *testing.T) {
			ctx := context.Background()
			data, client := openInventoryRepoTestData(t, "count-zero-"+fmt.Sprint(mixed))
			f := createInventoryTestFixtures(t, ctx, client)
			second := createTestWarehouse(t, ctx, client, "COUNT-SECOND")
			repo := NewInventoryRepo(data, log.NewStdLogger(io.Discard))
			uc := biz.NewInventoryUsecase(repo)
			operationUC := biz.NewInventoryOperationUsecase(repo)
			expected := decimal.NewFromInt(10)
			lines := []biz.InventoryOperationItemCreate{}
			for index, warehouse := range []int{f.warehouseID, second.ID} {
				_, err := uc.ApplyInventoryTxnAndUpdateBalance(ctx, &biz.InventoryTxnCreate{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: warehouse, UnitID: f.unitID, TxnType: biz.InventoryTxnIn, Direction: 1, Quantity: expected, SourceType: "TEST", IdempotencyKey: fmt.Sprintf("count-seed-%d", index)})
				if err != nil {
					t.Fatal(err)
				}
				counted := expected
				if mixed && index == 1 {
					counted = decimal.NewFromInt(8)
				}
				lines = append(lines, biz.InventoryOperationItemCreate{LineNo: fmt.Sprint(index + 1), SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, FromWarehouseID: warehouse, UnitID: f.unitID, ExpectedQuantity: &expected, CountedQuantity: &counted})
			}
			input := &biz.InventoryOperationCreate{OperationNo: "COUNT-ZERO", OperationType: biz.InventoryOperationCycleCount, Reason: "逐行实盘", IdempotencyKey: "count-zero", CreatedBy: 1, Items: lines}
			created, err := operationUC.CreateInventoryOperation(ctx, input)
			if err != nil {
				t.Fatal(err)
			}
			replay, err := operationUC.CreateInventoryOperation(ctx, input)
			if err != nil || replay.ID != created.ID {
				t.Fatalf("create replay: %v", err)
			}
			approved := approveInventoryCountForTest(t, ctx, repo, created)
			mutation := &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: approved.Version, ActorID: 1}
			posted, err := repo.postInventoryOperation(ctx, mutation, nil, nil)
			if err != nil || posted.Status != biz.InventoryOperationStatusPosted || len(posted.Items) != 2 {
				t.Fatalf("post: %#v %v", posted, err)
			}
			if _, err := repo.postInventoryOperation(ctx, mutation, nil, nil); err != nil {
				t.Fatal(err)
			}
			txns, total, err := repo.ListInventoryTxns(ctx, biz.InventoryTxnFilter{SourceType: biz.InventoryOperationSourceType, SourceID: created.ID, Limit: 50})
			want := 0
			if mixed {
				want = 1
			}
			if err != nil || total != want || len(txns) != want {
				t.Fatalf("zero line wrote txn: %d %v", total, err)
			}
			if mixed && (txns[0].SourceNo != "COUNT-ZERO" || txns[0].SourceDocumentID != created.ID) {
				t.Fatalf("trace lost: %#v", txns[0])
			}
			cancelled, err := operationUC.CancelInventoryOperation(ctx, &biz.InventoryOperationMutation{ID: created.ID, ExpectedVersion: posted.Version, ActorID: 1, Reason: "重新盘点"})
			if err != nil || cancelled.Status != biz.InventoryOperationStatusCancelled {
				t.Fatalf("cancel: %v", err)
			}
			for _, warehouse := range []int{f.warehouseID, second.ID} {
				balance, err := uc.GetInventoryBalance(ctx, biz.InventoryBalanceKey{SubjectType: biz.InventorySubjectMaterial, SubjectID: f.materialID, WarehouseID: warehouse, UnitID: f.unitID})
				if err != nil || !balance.Quantity.Equal(expected) {
					t.Fatalf("balance not restored: %#v %v", balance, err)
				}
			}
		})
	}
}
