package service

import (
	"io"
	"testing"
	"time"

	"server/internal/biz"
	datarepo "server/internal/data"

	"github.com/go-kratos/kratos/v2/log"
)

func TestBusinessNumberRequiresCreateAndCountsInactive(t *testing.T) {
	ctx := workflowJSONRPCAdminContext()
	data, client := openInventoryRepoTestData(t, t.Name())
	prefix := "CUS-" + time.Now().In(time.FixedZone("Asia/Shanghai", 8*3600)).Format("20060102") + "-"
	client.Customer.Create().SetName("停用客户").SetCode(prefix + "999").SetIsActive(false).SaveX(ctx)
	logger := log.NewStdLogger(io.Discard)
	d := newMasterDataJSONRPCTestData(t, &stubMasterDataJSONRPCRepo{}, workflowJSONRPCAdmin([]string{biz.SalesRoleKey}, biz.PermissionCustomerCreate, biz.PermissionCustomerRead))
	d.masterDataUC = biz.NewMasterDataUsecase(datarepo.NewMasterDataRepo(data, logger))
	for _, kind := range []string{"customers", "suppliers", "unknown"} {
		_, res, err := d.handleMasterData(ctx, "suggest_business_number", "number", mustJSONRPCStruct(t, map[string]any{"kind": kind}))
		if err != nil || res == nil {
			t.Fatal(err)
		}
		if kind == "customers" {
			if res.Code != 0 || res.Data.AsMap()["suggested_no"] != prefix+"1000" {
				t.Fatalf("suggestion %v", res)
			}
		} else if res.Code == 0 {
			t.Fatalf("unauthorized %s", kind)
		}
	}
}
