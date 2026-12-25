package data

import (
	"errors"
	"testing"

	"server/internal/biz"
)

func TestQualityWorklist(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "quality-worklist")
	process := f.createWaitingBatch(t, "PROCESS", []string{biz.ProductionWIPQualityGateShell})
	final := f.createWaitingBatch(t, "FINAL", []string{biz.ProductionWIPQualityGateFinishedGoods})
	if _, err := f.uc.SubmitQualityInspection(f.ctx, final.inspection.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.uc.PassQualityInspection(f.ctx, approximateQualityInspectionDecision(final.inspection.ID, biz.QualityInspectionResultPass)); err != nil {
		t.Fatal(err)
	}
	groups := []string{biz.QualityGroupProcess, biz.QualityGroupFinal}
	rows, total, statuses, pending, err := f.uc.ListQualityWorklist(f.ctx, biz.QualityInspectionFilter{Limit: 1}, groups, biz.QualityGroupAll, true)
	if err != nil || total != 2 || len(rows) != 1 || rows[0].ID != process.inspection.ID || statuses[biz.QualityInspectionStatusPassed] != 1 || pending["ALL"] != 1 || pending["PROCESS"] != 1 || pending["FINAL"] != 0 {
		t.Fatalf("ordered page %v %v %v %v %v", rows, total, statuses, pending, err)
	}
	rows, total, _, pending, err = f.uc.ListQualityWorklist(f.ctx, biz.QualityInspectionFilter{GateCode: biz.ProductionWIPQualityGateFinishedGoods}, groups, biz.QualityGroupFinal, true)
	if err != nil || total != 1 || len(rows) != 1 || rows[0].ID != final.inspection.ID || pending["ALL"] != 1 {
		t.Fatalf("filtered %v %v %v %v", rows, total, pending, err)
	}
	rows, total, _, pending, err = f.uc.ListQualityWorklist(f.ctx, biz.QualityInspectionFilter{}, groups[1:], biz.QualityGroupAll, true)
	if _, leaked := pending["PROCESS"]; err != nil || total != 1 || len(rows) != 1 || rows[0].ID != final.inspection.ID || leaked || pending["ALL"] != 0 {
		t.Fatalf("scope %v %v %v %v", rows, total, pending, err)
	}
	for _, filter := range []biz.QualityInspectionFilter{{GateCode: biz.ProductionWIPQualityGateShell}, {WarehouseID: 1}, {MaterialID: 1}} {
		if _, _, _, _, err := f.uc.ListQualityWorklist(f.ctx, filter, groups, biz.QualityGroupFinal, true); !errors.Is(err, biz.ErrBadParam) {
			t.Fatalf("cross group %+v: %v", filter, err)
		}
	}
	if _, _, _, _, err := f.uc.ListQualityWorklist(f.ctx, biz.QualityInspectionFilter{}, groups, biz.QualityInspectionTypeIncoming, true); !errors.Is(err, biz.ErrForbidden) {
		t.Fatal(err)
	}
}

func TestQualityWorklistWarehouseScope(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "worklist-scope")
	fixtures := createInventoryTestFixtures(t, f.ctx, f.client)
	receipt := createAndPostPurchaseReceipt(t, f.ctx, f.uc, "QI-WORK-REC", fixtures, stringPtr("QI-WORK-LOT"), mustDecimal(t, "10"))
	draft := createQualityInspectionDraftFromReceipt(t, f.ctx, f.uc, "QI-WORK-DRAFT", receipt, fixtures)

	process := f.createWaitingBatch(t, "OTHER", []string{biz.ProductionWIPQualityGateCutPiece})
	groups := []string{biz.QualityInspectionTypeIncoming, biz.QualityGroupProcess}
	for _, allowed := range []bool{true, false} {
		ids := []int{fixtures.warehouseID}
		if !allowed {
			ids = nil
		}
		ctx := biz.WithWarehouseDataScope(f.ctx, biz.WarehouseDataScope{Mode: biz.DataScopeModeAssigned, WarehouseIDs: ids})
		rows, total, statuses, pending, err := f.uc.ListQualityWorklist(ctx, biz.QualityInspectionFilter{}, groups, biz.QualityGroupAll, true)
		if err != nil {
			t.Fatal(err)
		}
		// Posting the receipt passes the original IQC. Only the extra draft is pending.
		incoming := 0
		if allowed {
			incoming = 1
		}
		want := 1 + 2*incoming
		if len(rows) != want || total != want || statuses[biz.QualityInspectionStatusPassed] != incoming ||
			statuses[biz.QualityInspectionStatusDraft] != 1+incoming || pending[biz.QualityGroupAll] != 1+incoming ||
			pending[biz.QualityInspectionTypeIncoming] != incoming {
			t.Fatalf("allowed=%v rows=%v, total=%d statuses=%v pending=%v", allowed, rows, total, statuses, pending)
		}
		for _, row := range rows {
			if row.ID != process.inspection.ID && (!allowed || row.PurchaseReceiptID != receipt.ID || (row.Status == biz.QualityInspectionStatusDraft && row.ID != draft.ID)) {
				t.Fatalf("unexpected record %v", row)
			}
		}
	}
}

func TestQualityWorklistInspector(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "worklist-inspector")
	fixtures := createInventoryTestFixtures(t, f.ctx, f.client)
	receipt := createAndPostPurchaseReceipt(t, f.ctx, f.uc, "QI-WORK-REC", fixtures, stringPtr("QI-WORK-LOT"), mustDecimal(t, "10"))
	draft := createQualityInspectionDraftFromReceipt(t, f.ctx, f.uc, "QI-WORK-DRAFT", receipt, fixtures)
	f.client.AdminUser.UpdateOneID(f.actorID).SetDisplayName("检验人员示例").SaveX(f.ctx)
	if _, err := f.uc.SubmitQualityInspection(f.ctx, draft.ID); err != nil {
		t.Fatal(err)
	}
	decision := approximateQualityInspectionDecision(draft.ID, biz.QualityInspectionResultPass)
	decision.InspectorID = &f.actorID
	if _, err := f.uc.PassQualityInspection(f.ctx, decision); err != nil {
		t.Fatal(err)
	}
	for _, keyword := range []string{"检验人员示例", "%"} {
		rows, total, _, _, err := f.uc.ListQualityWorklist(f.ctx, biz.QualityInspectionFilter{Keyword: keyword}, []string{biz.QualityInspectionTypeIncoming}, biz.QualityGroupAll, false)
		if err != nil || keyword == "%" && total != 0 || keyword != "%" && (total != 1 || rows[0].ID != draft.ID) {
			t.Fatalf("inspector %q: total=%d err=%v", keyword, total, err)
		}
	}
}
