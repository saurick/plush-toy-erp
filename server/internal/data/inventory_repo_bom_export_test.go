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

func TestBOMUsageExportQueries(t *testing.T) {
	ctx := t.Context()
	capture := &sourceDocumentListQueryCapture{}
	data, client := openInventoryRepoTestData(t, "bom_usage_export", ent.Debug(), ent.Log(capture.log))
	f := createInventoryTestFixtures(t, ctx, client)
	uc := biz.NewBOMUsecase(NewInventoryRepo(data, log.NewStdLogger(io.Discard)))
	at := time.Unix(1700000000, 0)
	newVersion := func(i int, status string) int {
		h := client.BOMHeader.Create().SetProductID(f.productID).SetVersion(fmt.Sprintf("V%d", i)).SetUpdatedAt(at).SetStatus(status).SaveX(ctx)
		client.BOMItem.Create().SetBomHeaderID(h.ID).SetMaterialID(f.materialID).SetUnitID(f.unitID).SetQuantity(decimal.RequireFromString("2.5")).SetLossRate(decimal.Zero).SetNote("备注").SetTotalUsageSnapshot("10.00").SaveX(ctx)
		return h.ID
	}
	first := newVersion(1, biz.BOMStatusDraft)
	check := func(n, last int) {
		t.Helper()
		capture.reset()
		started := time.Now()
		result, err := uc.ExportBOMUsage(ctx, biz.BOMHeaderFilter{ProductID: f.productID, LifecycleScope: biz.LifecycleScopeCurrent, Limit: 1, Offset: 10})
		elapsed := time.Since(started)
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Headers) != n || len(result.Items) != n || result.Headers[0].ID != last || result.Headers[n-1].ID != first || *result.Headers[0].ItemCount != 1 || result.Headers[0].EditVersion != at.UnixMicro() {
			t.Fatal("incomplete snapshot or unstable order")
		}
		if len(result.Products) != 1 || len(result.Materials) != 1 || len(result.Units) != 1 || *result.Items[0].Note != "备注" || *result.Items[0].TotalUsageSnapshot != "10.00" || result.Items[0].Quantity.String() != "2.5" {
			t.Fatal("missing projections")
		}
		q := capture.selectCount()
		t.Logf("versions=%d SELECTs=%d snapshot=%s", n, q, elapsed)
		if q != 5 || strings.Contains(strings.Join(capture.logs, " "), "source_snapshot") {
			t.Fatal("unexpected queries")
		}
	}
	check(1, first)
	last := first
	for i := 2; i <= 301; i++ {
		last = newVersion(i, biz.BOMStatusDraft)
	}
	old := newVersion(302, biz.BOMStatusArchived)
	client.Material.UpdateOneID(f.materialID).SetIsActive(false).ExecX(ctx)
	check(301, last)
	all, err := uc.ExportBOMUsage(ctx, biz.BOMHeaderFilter{LifecycleScope: biz.LifecycleScopeAll})
	if err != nil || len(all.Headers) != 302 {
		t.Fatalf("all versions: %v", err)
	}
	result, err := uc.ExportBOMUsage(ctx, biz.BOMHeaderFilter{LifecycleScope: "history", Status: biz.BOMStatusArchived})
	if err != nil || len(result.Headers) != 1 || result.Headers[0].ID != old {
		t.Fatalf("history: %v", err)
	}
	result, err = uc.ExportBOMUsage(ctx, biz.BOMHeaderFilter{ProductID: f.productID + 999})
	if err != nil || len(result.Headers) != 0 {
		t.Fatalf("empty filter result: %v", err)
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err = uc.ExportBOMUsage(canceled, biz.BOMHeaderFilter{}); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel: %v", err)
	}
}
