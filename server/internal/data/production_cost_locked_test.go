package data

import (
	"fmt"
	"io"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v2/log"
	"github.com/shopspring/decimal"
	"server/internal/biz"
)

// 使用显式成本月时钟跨月保存，不移动库存凭证或覆盖锁定快照。
func saveLockedCostMonth(t *testing.T, f productionOrderTestFixture, order int, month time.Time, key, closing string, materials map[string]biz.CostConfirmation) biz.ProductionCost {
	t.Helper()
	ctx := t.Context()
	q := biz.CostQuery{Actor: f.actorID, OrderID: order, Period: month.Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: closing, ClosingSource: "盘点单", Materials: materials}}
	reviews, err := f.uc.Costs(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	preview := reviews[0]
	if len(preview.Problems) != 0 || preview.Total == nil || preview.Total.String() != closing {
		t.Fatalf("%s unexpected costs: %+v", key, preview)
	}
	q.Save, q.Key, q.Basis, q.Revision = true, key, preview.Basis, preview.Revision
	repo := &productionOrderRepo{data: f.data}
	saved, err := repo.saveProductionCost(ctx, q, month)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := repo.saveProductionCost(ctx, q, month)
	if err != nil || biz.CostDigest(saved) != biz.CostDigest(replay) {
		t.Fatalf("repeat %v", err)
	}
	return saved[0]
}

func TestProductionCostLockedMonthRepricing(t *testing.T) {
	for _, balance := range []int{0, 2} {
		for _, newPrice := range []int64{4, 5, 6} {
			t.Run(fmt.Sprintf("balance=%d/price=%d", balance, newPrice), func(t *testing.T) {
				ctx := t.Context()
				f, wh, _, facts := openProductionMaterialIssueFixture(t, "repricing")
				logger := log.NewStdLogger(io.Discard)
				inv := biz.NewInventoryUsecase(NewInventoryRepo(f.data, logger))
				source := createApprovedPurchaseOrderItemForReceiptTest(t, ctx, f.client, inventoryTestFixtures{materialID: f.materialID, unitID: f.unitID}, "COST-REP", decimal.NewFromInt(10))
				po := f.client.PurchaseOrder.GetX(ctx, source.PurchaseOrderID)
				a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-REPRICE", "reprice")
				receipt, err := inv.CreatePurchaseReceiptFromPurchaseOrder(ctx, &biz.PurchaseReceiptFromPurchaseOrderCreate{
					PurchaseOrderID: po.ID, ReceiptNo: "PR-REP", ReceivedAt: *a.Order.ReleasedAt, IdempotencyKey: "rep-receive", Lines: []biz.PurchaseReceiptOrderLine{{PurchaseOrderItemID: source.ID, WarehouseID: wh, Quantity: decimal.NewFromInt(10), LotNo: stringPtr("REP-LOT")}}})
				if err != nil {
					t.Fatal(err)
				}
				passAllPurchaseReceiptQualityInspections(t, ctx, inv, receipt.ID)
				posted, err := inv.PostPurchaseReceipt(ctx, receipt.ID)
				if err != nil {
					t.Fatal(err)
				}
				lot := *posted.Items[0].LotID
				in := productionMaterialIssueInput("REP-ISSUE", "rep-issue", a.Order.ID, a.Items[0].ID, a.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(10))
				in.OccurredAt = *a.Order.ReleasedAt
				issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, in)
				if err != nil {
					t.Fatal(err)
				}
				if _, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, "")); err != nil {
					t.Fatal(err)
				}
				q := biz.CostQuery{OrderID: a.Order.ID, Actor: f.actorID, Period: in.OccurredAt.In(time.FixedZone("CST", 8*3600)).Format("2006-01"), Input: &biz.CostInput{Labor: "0", Overhead: "0", Closing: "50", ClosingSource: "盘点"}}
				rows, err := f.uc.Costs(ctx, q)
				if err != nil || len(rows[0].Rows) != 1 {
					t.Fatalf("preview %v %v", rows, err)
				}
				key := rows[0].Rows[0].Key

				first, next, _ := biz.CostMonth(q.Period)
				opening := fmt.Sprint((10 - balance) * 5)
				old := saveLockedCostMonth(t, f, q.OrderID, first, "manual", opening, map[string]biz.CostConfirmation{key: {Price: "5", PriceSource: "核价单", Remaining: fmt.Sprint(balance)}})
				carry := map[string]biz.CostConfirmation{}
				if balance > 0 {
					carry[key] = biz.CostConfirmation{Remaining: fmt.Sprint(balance)}
				}
				saveLockedCostMonth(t, f, q.OrderID, next, "lock", opening, carry)
				price := decimal.NewFromInt(newPrice)
				due := po.PurchaseDate.AddDate(0, 0, 10)
				_, err = biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, logger)).CompletePurchaseOrderTerms(ctx, &biz.PurchaseOrderTermsCompletion{ID: po.ID, ExpectedVersion: po.Version, ActorID: f.actorID, IdempotencyKey: "rep-terms", ExpectedArrivalDate: &due, Items: []biz.PurchaseOrderTermsItem{{ID: source.ID, UnitPrice: &price, ExpectedArrivalDate: &due}}})
				if err != nil {
					t.Fatal(err)
				}

				if balance > 0 {
					carry[key] = biz.CostConfirmation{Remaining: "0"}
				}
				review, err := biz.NewFinanceFactUsecase(&operationalFactRepo{data: f.data}).MonthReview(ctx, biz.MonthReviewQuery{Period: q.Period, Item: biz.MonthCost})
				if err != nil || len(review.Lines) == 0 || review.Lines[0].Kind != "info" {
					t.Fatalf("locked month must remain reviewable: %+v %v", review, err)
				}
				total := fmt.Sprint(newPrice * 10)
				for _, id := range []string{"adjust", "resave"} {
					result := saveLockedCostMonth(t, f, q.OrderID, next, id, total, carry)
					expected := 0
					if balance > 0 {
						expected++
					}
					if newPrice != 5 {
						expected++
					}
					if len(result.Rows) != expected {
						t.Fatalf("unexpected rows %+v", result.Rows)
					}
					for _, r := range result.Rows {
						if r.Price == nil || !r.Price.Equal(price) || r.PriceSource == "" {
							t.Fatalf("missing official price %+v", r)
						}
						if r.PriorPeriod != "" {
							if r.PriorPeriod != q.Period || !r.Used.IsZero() || r.OriginalPrice == nil || r.OriginalPrice.String() != "5" || r.Adjustment == nil || r.Adjustment.String() != fmt.Sprint(int64(10-balance)*(newPrice-5)) || !r.Amount.Equal(*r.Adjustment) {
								t.Fatalf("price change %+v", r)
							}
						} else if r.Used.String() != fmt.Sprint(balance) || r.Amount.String() != fmt.Sprint(int64(balance)*newPrice) {
							t.Fatalf("remaining %+v", r)
						}
					}
				}
				if v := saveLockedCostMonth(t, f, q.OrderID, next.AddDate(0, 1, 0), "later", total, nil); len(v.Rows) > 0 {
					t.Fatal("duplicated adjustment")
				}
				history, err := f.uc.Costs(ctx, biz.CostQuery{Actor: q.Actor, OrderID: q.OrderID, Period: q.Period})
				if err != nil || len(history) != 1 || history[0].Total.String() != opening || history[0].Basis != old.Basis || history[0].Rows[0].Price.String() != "5" {
					t.Fatalf("history %+v %v", history, err)
				}
			})
		}
	}
}

func TestProductionCostReturnAfterLockedMonth(t *testing.T) {
	for _, balance := range []int{0, 1, 2} {
		t.Run(fmt.Sprint(balance), func(t *testing.T) {
			ctx := t.Context()
			f, wh, lot, facts := openProductionMaterialIssueFixture(t, "cost-return")
			a := createAndReleaseProductionMaterialIssueOrder(t, ctx, f, "MO-RETURN", "return")
			item := a.Items[0]
			issueIn := productionMaterialIssueInput("RET-ISSUE", "ret-issue", a.Order.ID, item.ID, a.MaterialRequirements[0].ID, wh, lot, decimal.NewFromInt(10))
			issueIn.OccurredAt = *a.Order.ReleasedAt
			issue, err := facts.CreateProductionMaterialIssueFromOrder(ctx, issueIn)
			if err != nil {
				t.Fatal(err)
			}
			issue, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(issue.ID, issue.Version, f.actorID, ""))
			if err != nil {
				t.Fatal(err)
			}
			handworkID := prepareProductionHandworkBatchForFactTest(t, ctx, f.client, item.ID, f.actorID)
			f.client.ProductionWIPBatch.UpdateOneID(handworkID).SetCompletedAt(time.Now()).SetStatus(biz.ProductionWIPStatusWaitingQuality).SaveX(ctx)
			first, next, _ := biz.CostMonth(issueIn.OccurredAt.In(time.FixedZone("CST", 28800)).Format("2006-01"))
			key := fmt.Sprintf("%d:%d:本厂", a.MaterialRequirements[0].ID, lot)
			opening := fmt.Sprint((10 - balance) * 5)
			saveLockedCostMonth(t, f, a.Order.ID, first, "first", opening, map[string]biz.CostConfirmation{key: {Price: "5", PriceSource: "材料核价", Remaining: fmt.Sprint(balance)}})
			carry := map[string]biz.CostConfirmation{}
			if balance > 0 {
				carry[key] = biz.CostConfirmation{Remaining: fmt.Sprint(balance)}
			}
			saveLockedCostMonth(t, f, a.Order.ID, next, "lock", opening, carry)
			ret, err := facts.CreateProductionMaterialReturn(ctx, &biz.ProductionMaterialReturnCreate{FactNo: "CROSS-RETURN", SourceIssueID: issue.ID, Quantity: decimal.NewFromInt(2), Reason: "完工退还", IdempotencyKey: "late-return", OccurredAt: next, OccurredAtSpecified: true})
			if err != nil {
				t.Fatal(err)
			}
			ret, err = facts.PostProductionFact(ctx, operationalFactStatusMutation(ret.ID, ret.Version, f.actorID, ""))
			if err != nil {
				t.Fatal(err)
			}
			if balance > 0 {
				carry[key] = biz.CostConfirmation{Remaining: "0"}
			}
			revised := saveLockedCostMonth(t, f, a.Order.ID, next, "revised", "40", carry)
			returned := decimal.Zero
			for _, row := range revised.Rows {
				returned = returned.Add(row.Returned)
				if row.PriorPeriod != "" && (row.PriorPeriod != first.Format("2006-01") || row.Amount.String() != fmt.Sprint(-5*(2-balance))) {
					t.Fatalf("unexpected prior return %+v", row)
				}
				if row.PriorPeriod == "" && (!row.Used.IsZero() || row.Returned.String() != fmt.Sprint(balance)) {
					t.Fatalf("unexpected returned opening %+v", row)
				}
			}
			if returned.String() != "2" {
				t.Fatal("return quantity lost")
			}
			later := next.AddDate(0, 1, 0)
			if v := saveLockedCostMonth(t, f, a.Order.ID, later, "later", "40", nil); len(v.Rows) != 0 {
				t.Fatal("duplicated return")
			}
			if _, err = facts.CancelPostedProductionFact(ctx, operationalFactStatusMutation(ret.ID, ret.Version, f.actorID, "退仓冲正")); err != nil {
				t.Fatal(err)
			}
			saveLockedCostMonth(t, f, a.Order.ID, later, "cancel", "50", nil)
			if v := saveLockedCostMonth(t, f, a.Order.ID, later.AddDate(0, 1, 0), "last", "50", nil); len(v.Rows) != 0 {
				t.Fatal("duplicated reversal")
			}
		})
	}
}
