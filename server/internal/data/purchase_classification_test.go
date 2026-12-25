package data

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v2/log"
	"server/internal/biz"
)

func TestPurchasePurposeAndContractKind(t *testing.T) {
	f := openProductionWIPQualityTestFixture(t, "classification")
	ctx := context.Background()
	supplier := createPurchaseOrderTestSupplier(t, ctx, f.client, "SUP-KIND", true)
	uc := biz.NewPurchaseOrderUsecase(NewPurchaseOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	mutation := &biz.PurchaseOrderMutation{PurchaseOrderNo: "PO-PURPOSE", SupplierID: supplier.ID, PurchaseDate: time.Now(), Currency: "CNY", PurchasePurpose: stringPtr("stock")}
	order, err := uc.CreatePurchaseOrder(ctx, mutation)
	if err != nil {
		t.Fatal(err)
	}
	for _, purpose := range []string{"stock", "supplement", "unclassified"} {
		if purpose != "stock" {
			mutation.PurchasePurpose = stringPtr(purpose)
			if purpose == "unclassified" {
				mutation.PurchasePurpose = nil
			}
			mutation.ExpectedVersion = order.Version
			mutation.PaymentTermDays = order.PaymentTermDays
			order, err = uc.UpdatePurchaseOrder(ctx, order.ID, mutation)
			if err != nil {
				t.Fatal(err)
			}
		}
		filter := biz.PurchaseOrderFilter{Purpose: purpose}
		rows, total, err := uc.ListPurchaseOrders(ctx, filter)
		if err != nil || total != 1 || len(rows) != 1 || rows[0].ID != order.ID {
			t.Fatalf("purpose %v total %d err=%v", purpose, total, err)
		}
		if counts, err := uc.CountPurchaseOrdersByStatus(ctx, filter); err != nil || counts[biz.PurchaseOrderStatusDraft] != 1 {
			t.Fatalf("purpose counts %v %v", counts, err)
		}
	}
	if _, _, err := uc.ListPurchaseOrders(ctx, biz.PurchaseOrderFilter{Purpose: "unknown"}); !errors.Is(err, biz.ErrBadParam) {
		t.Fatal(err)
	}
	batch := f.createWaitingBatch(t, "STAGE", []string{biz.ProductionWIPQualityGateShell})
	for _, name := range []string{"stage", "ordinary"} {
		create := f.client.OutsourcingOrder.Create().SetSupplierID(supplier.ID).SetOutsourcingOrderNo(name).SetOrderDate(time.Now()).SetSupplierSnapshot(map[string]any{"name": supplier.Name}).SetContractPartySnapshot(map[string]any{})
		if name == "stage" {
			create.SetSourceWipBatchID(batch.batch.ID).SetSourceWipPreparedBy(f.actorID).SetSourceWipIntentHash("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
		}
		if _, err := create.Save(ctx); err != nil {
			t.Fatal(err)
		}
	}
	outsource := biz.NewOutsourcingOrderUsecase(NewOutsourcingOrderRepo(f.data, log.NewStdLogger(io.Discard)))
	for _, name := range []string{"stage", "ordinary"} {
		filter := biz.OutsourcingOrderFilter{ContractKind: name}
		rows, n, err := outsource.ListOutsourcingOrders(ctx, filter)
		if err != nil || n != 1 || rows[0].OutsourcingOrderNo != name {
			t.Fatalf("kind %s total %d err %v", name, n, err)
		}
	}
}
