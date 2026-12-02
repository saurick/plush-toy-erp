// server/internal/service/jsonrpc.go
package service

import (
	"context"

	v1 "server/api/jsonrpc/v1"
	"server/internal/biz"
	"server/internal/conf"
	"server/internal/projectmanuals"
	pkglogger "server/pkg/logger"

	"github.com/go-kratos/kratos/v2/log"
)

// JsonrpcService 实现 v1.JsonrpcServer 接口。
type JsonrpcService struct {
	v1.UnimplementedJsonrpcServer

	dispatcher *jsonrpcDispatcher
	log        *log.Helper
}

func NewJsonrpcService(
	c *conf.Data,
	logger log.Logger,
	adminAuthUC *biz.AdminAuthUsecase,
	adminManageUC *biz.AdminManageUsecase,
	workflowUC *biz.WorkflowUsecase,
	processRuntimeUC *biz.ProcessRuntimeUsecase,
	debugUC *biz.DebugUsecase,
	masterDataUC *biz.MasterDataUsecase,
	salesOrderUC *biz.SalesOrderUsecase,
	purchaseOrderUC *biz.PurchaseOrderUsecase,
	productionOrderUC *biz.ProductionOrderUsecase,
	productionWIPUC *biz.ProductionWIPUsecase,
	outsourcingOrderUC *biz.OutsourcingOrderUsecase,
	inventoryUC *biz.InventoryUsecase,
	inventoryOperationUC *biz.InventoryOperationUsecase,
	bomUC *biz.BOMUsecase,
	operationalFactUC *biz.OperationalFactUsecase,
	attachmentUC *biz.BusinessAttachmentUsecase,
	customerConfigUC *biz.CustomerConfigUsecase,
	adminReader biz.AdminAccountReader,
	businessProgressUC *biz.BusinessProgressUsecase,
	businessStatisticsUC *biz.BusinessStatisticsUsecase,
	helpContentRepo biz.HelpContentRepo,
	partnerReadUC *biz.PartnerReadUsecase,
) *JsonrpcService {
	service := &JsonrpcService{
		dispatcher: newJSONRPCDispatcher(
			c,
			logger,
			adminAuthUC,
			adminManageUC,
			workflowUC,
			processRuntimeUC,
			debugUC,
			masterDataUC,
			salesOrderUC,
			purchaseOrderUC,
			productionOrderUC,
			productionWIPUC,
			outsourcingOrderUC,
			inventoryUC,
			inventoryOperationUC,
			bomUC,
			operationalFactUC,
			attachmentUC,
			customerConfigUC,
			adminReader,
		),
		log: log.NewHelper(log.With(logger, "module", "service.jsonrpc.transport")),
	}
	service.dispatcher.businessProgressUC = businessProgressUC
	service.dispatcher.partnerUC = partnerReadUC
	service.dispatcher.businessStatisticsUC = businessStatisticsUC
	service.dispatcher.helpContentUC = biz.NewHelpContentUsecase(helpContentRepo, projectmanuals.NewCatalog())
	return service
}

// PostJsonrpc 对应 POST /rpc/{url}
func (s *JsonrpcService) PostJsonrpc(ctx context.Context, req *v1.PostJsonrpcRequest) (*v1.PostJsonrpcReply, error) {
	if claims, ok := biz.GetClaimsFromContext(ctx); ok && claims != nil {
		pkglogger.SetRequestActor(ctx, claims.UserID)
	}
	s.log.WithContext(ctx).Debugf(
		"PostJsonrpc: url=%s jsonrpc=%s method=%s id=%s",
		req.GetUrl(), req.GetJsonrpc(), req.GetMethod(), req.GetId(),
	)

	id, result, bizErr := s.dispatcher.Handle(
		ctx,
		req.GetUrl(),
		req.GetJsonrpc(),
		req.GetMethod(),
		req.GetId(),
		req.GetParams(),
	)

	reply := &v1.PostJsonrpcReply{
		Jsonrpc: "2.0",
		Id:      id,
		Result:  result,
	}

	if bizErr != nil {
		reply.Error = bizErr.Error()
	}

	return reply, nil
}
