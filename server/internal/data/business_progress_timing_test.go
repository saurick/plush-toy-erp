package data

import (
	"testing"
	"time"

	"server/internal/biz"
)

func TestBusinessProgressBatchTimingSurvivesLaterUpdates(t *testing.T) {
	ctx := t.Context()
	f := openProductionOrderRepoTest(t, "progress_batch_time")
	createProductionWIPRouteProcesses(t, ctx, f.client)
	flow := releaseProductionWIPRoute(t, ctx, f, "MO-BATCH-TIME", 10, false)
	id := flow.Batches[0].ID
	uc := biz.NewBusinessProgressUsecase(NewBusinessProgressRepo(f.data))
	read := func() biz.BusinessProgressRecord {
		t.Helper()
		detail, err := uc.Detail(ctx, biz.BusinessProgressQuery{
			View: "production", ID: flow.ProductionOrderID, Access: biz.BusinessProgressAccess{Production: true, WIP: true},
		})
		if err != nil {
			t.Fatal(err)
		}
		for _, batch := range detail.Sections.Batches {
			if batch.ID == id {
				return batch
			}
		}
		t.Fatal("missing batch")
		return biz.BusinessProgressRecord{}
	}
	start := time.Date(2026, 9, 18, 17, 30, 3, 123000000, time.UTC)
	end := start.Add(45 * time.Hour)
	f.client.ProductionWIPBatch.UpdateOneID(id).SetStatus(biz.ProductionWIPStatusInProgress).SetStartedAt(start).SaveX(ctx)
	if b := read(); b.StartedAt == nil || !b.StartedAt.Equal(start) || b.CompletedAt != nil || b.StartDate != "2026-09-19" {
		t.Fatalf("active batch: %+v", b)
	}
	f.client.ProductionWIPBatch.UpdateOneID(id).SetStatus(biz.ProductionWIPStatusWaitingQuality).SetCompletedAt(end).SaveX(ctx)
	f.client.ProductionWIPBatch.UpdateOneID(id).AddVersion(1).SetUpdatedAt(end.Add(72 * time.Hour)).SaveX(ctx)
	if b := read(); b.CompletedAt == nil || !b.CompletedAt.Equal(end) || b.Date != "2026-09-23" {
		t.Fatalf("completion and activity must stay independent: %+v", b)
	}
}
