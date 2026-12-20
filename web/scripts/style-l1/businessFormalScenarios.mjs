import { createBusinessFormPagesScenarios } from './businessFormPagesScenarios.mjs'
import { createSalesOrderSubmissionScenarios } from './salesOrderSubmissionScenarios.mjs'
import { createWarehouseClassificationScenarios } from './warehouseClassificationScenarios.mjs'
import { createWarehouseProductionWorkScenarios } from './warehouseProductionWorkScenarios.mjs'
import { createWarehouseDraftPageScenarios } from './warehouseDraftPageScenarios.mjs'
import { createOrderEngineeringScenarios } from './orderEngineeringScenarios.mjs'
import { createBOMTaskActionsScenarios } from './bomTaskActionsScenarios.mjs'
import { createBOMRevisionScenarios } from './bomRevisionScenarios.mjs'
import { createBOMMaterialGroupsScenarios } from './bomMaterialGroupsScenarios.mjs'
import { createLineItemStickyHeaderScenarios } from './lineItemStickyHeaderScenarios.mjs'

import { createOutsourcingSourceFactScenarios } from './outsourcingSourceFactScenarios.mjs'
import { createOutsourcingReturnProgressScenarios } from './outsourcingReturnProgressScenarios.mjs'
import { createProductionSourceInboundLotScenarios } from './productionSourceInboundLotScenarios.mjs'
import { createProductionReworkScenarios } from './productionReworkScenarios.mjs'
import { createProductImageSlotScenarios } from './productImageSlotScenarios.mjs'
import { createProductionWipScenarios } from './productionWipScenarios.mjs'
import { createQualitySourceActionScenarios } from './qualitySourceActionScenarios.mjs'

import { createSalesOrderSkuGrainScenarios } from './salesOrderSkuGrainScenarios.mjs'
import { createSalesOrderDemandEntryScenarios } from './salesOrderDemandEntryScenarios.mjs'
import { createWorkbookScenarios } from './workbookScenarios.mjs'
import { createSourceDocumentReadRecoveryScenarios } from './sourceDocumentReadRecoveryScenarios.mjs'
import {
  createShipmentWeightScenarios,
  createShipmentSourceCandidateScenarios,
} from './shipmentPresentationScenarios.mjs'
import {
  createMasterDataFieldScenarios,
  createSupplierProcessingScenarios,
} from './masterDataFieldScenarios.mjs'
import { createInventoryPresentationScenarios } from './inventoryPresentationScenarios.mjs'
import {
  createBusinessRecordNavigationScenarios,
  createBusinessHeaderScenarios,
} from './businessListPresentationScenarios.mjs'
import { createProductionRecordScenarios } from './productionRecordScenarios.mjs'
import { createShipmentApprovalScenarios } from './shipmentApprovalScenarios.mjs'
import { createSalesOrderAcceptanceScenarios } from './salesOrderAcceptanceScenarios.mjs'
import { createSalesOrderReservationScenarios } from './salesOrderReservationScenarios.mjs'
import { createProductionMaterialIssueScenarios } from './productionMaterialIssueScenarios.mjs'
import { createBusinessAttachmentRecoveryScenarios } from './businessAttachmentRecoveryScenarios.mjs'
import { createBusinessCorePagesScenarios } from './businessCorePagesScenarios.mjs'
import { createCompactPageScenarios } from './compactPageScenarios.mjs'
import { createPurchaseLineDetailsScenarios } from './purchaseLineDetailsScenarios.mjs'
import { createLineEditorsToolbarScenarios } from './lineEditorsToolbarScenarios.mjs'

export function createBusinessFormalScenarios(deps) {
  return [
    ...createCompactPageScenarios(deps),
    ...createSalesOrderDemandEntryScenarios(deps),
    ...createWorkbookScenarios(deps),
    ...createSalesOrderSkuGrainScenarios(deps),
    ...createSalesOrderSubmissionScenarios(deps),
    ...createBOMMaterialGroupsScenarios(deps),
    ...createLineItemStickyHeaderScenarios(deps),
    ...createBOMTaskActionsScenarios(deps),
    ...createBOMRevisionScenarios(deps),
    ...createBusinessFormPagesScenarios(deps),
    ...createPurchaseLineDetailsScenarios(deps),
    ...createLineEditorsToolbarScenarios(deps),
    ...createWarehouseClassificationScenarios(deps),
    ...createWarehouseProductionWorkScenarios(deps),
    ...createWarehouseDraftPageScenarios(deps),
    ...createOrderEngineeringScenarios(deps),
    ...createOutsourcingSourceFactScenarios(deps),
    ...createOutsourcingReturnProgressScenarios(deps),
    ...createProductionSourceInboundLotScenarios(deps),
    ...createProductionReworkScenarios(deps),
    ...createProductionWipScenarios(deps),
    ...createProductImageSlotScenarios(deps),
    ...createQualitySourceActionScenarios(deps),
    ...createSourceDocumentReadRecoveryScenarios(deps),
    ...createShipmentWeightScenarios(deps),
    ...createMasterDataFieldScenarios(deps),
    ...createInventoryPresentationScenarios(deps),
    ...createBusinessRecordNavigationScenarios(deps),
    ...createShipmentSourceCandidateScenarios(deps),
    ...createProductionRecordScenarios(deps),
    ...createSupplierProcessingScenarios(deps),
    ...createBusinessHeaderScenarios(deps),
    ...createBusinessCorePagesScenarios(deps),
    ...createShipmentApprovalScenarios(deps),
    ...createSalesOrderAcceptanceScenarios(deps),
    ...createSalesOrderReservationScenarios(deps),
    ...createProductionMaterialIssueScenarios(deps),
    ...createBusinessAttachmentRecoveryScenarios(deps),
  ]
}
