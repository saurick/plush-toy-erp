package biz

import "github.com/google/wire"

// ProviderSet is biz providers.
var ProviderSet = wire.NewSet(
	NewPartnerReadUsecase,
	NewAdminAuthUsecase,
	NewAdminManageUsecaseForWire,
	NewWorkflowUsecase,
	wire.Bind(new(ProcessRuntimeOwnerRoleResolver), new(*CustomerConfigUsecase)),
	NewProcessRuntimeUsecaseForWire,
	NewDebugUsecase,
	NewMasterDataUsecase,
	NewSalesOrderUsecase,
	NewBusinessProgressUsecase,
	NewBusinessStatisticsUsecase,
	NewPurchaseOrderUsecase,
	NewProductionOrderUsecase,
	NewProductionWIPUsecase,
	NewOutsourcingOrderUsecase,
	NewInventoryUsecase,
	NewInventoryOperationUsecase,
	NewBOMUsecase,
	NewOperationalFactUsecase,
	NewBusinessAttachmentUsecase,
	NewCustomerConfigUsecaseForWire,
)

func NewProcessRuntimeUsecaseForWire(repo ProcessRuntimeRepo, workflowRepo WorkflowRepo, ownerResolver ProcessRuntimeOwnerRoleResolver) *ProcessRuntimeUsecase {
	return NewProcessRuntimeUsecase(repo, workflowRepo, ownerResolver)
}
