import { RpcDomain, RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'

// 以登记命令正向核对分发。共同服务方法可能处理多个动作，不能由方法名反查一个“唯一接口”。
// target 是分发层直接调用的类型，允许领域目录使用 Go 组合后的公开接收者。
const commandRequests = new Map()
function bind(command, key, target = command) {
  if (commandRequests.has(command)) throw new Error(`重复的动作入口：${command}`)
  commandRequests.set(command, { key, target })
}
const fact = (command, method, receiver) => bind(
  `OperationalFactUsecase.${command}`,
  `operational_fact.${method}`,
  `${receiver}.${command}`
)
const finance = (command, method) => fact(command, method, 'FinanceFactUsecase')
const outsourced = (command, method) => fact(command, method, 'OutsourcingFactUsecase')
const production = (command, method) => fact(command, method, 'ProductionFactUsecase')
export const WIP_ACTION_RPC = `${RpcDomain.PRODUCTION_WIP}.${RpcMethod.production_wip.EXECUTE_PRODUCTION_WIP_ACTION}`
const wipHandler = 'ProductionWIPUsecase.ApplyProductionWIPAction'
const pass = 'quality.pass_quality_inspection'
const passHandler = 'InventoryUsecase.PassQualityInspection'
const start = 'ProcessRuntimeUsecase.StartProcessInstance'
const execute = 'ProcessRuntimeUsecase.ExecuteDomainCommandNode'
const approve = 'ProcessRuntimeUsecase.CompleteLinkedWorkflowTask'
const { operational_fact: facts } = RpcMethod

fact('CreateStockReservationFromSalesOrder', facts.CREATE_STOCK_RESERVATION_FROM_SALES_ORDER, 'StockReservationUsecase')
bind('SalesOrderUsecase.SaveSalesOrderEngineering (complete=true)', 'sales_order.save_sales_order_engineering', 'SalesOrderUsecase.SaveSalesOrderEngineering')
bind('boss_review_engineering_material_request', 'sales_order.boss_review_engineering_material_request', 'SalesOrderUsecase.ReviewEngineeringMaterialRequest')
bind('finance_review_engineering_material_request', 'sales_order.finance_review_engineering_material_request', 'SalesOrderUsecase.ReviewEngineeringMaterialRequest')
bind('InventoryUsecase.PassQualityInspection', pass)
bind('QualityInspectionUsecase.PassQualityInspection', pass, passHandler)
bind('QualityInspectionUsecase.CorrectQualityInspectionResult', 'quality.correct_quality_inspection_result', 'InventoryUsecase.CorrectQualityInspectionResult')
bind('InventoryUsecase.PostPurchaseReceipt', 'purchase.post_purchase_receipt', 'InventoryUsecase.PostPurchaseReceiptForAccess')
bind('InventoryUsecase.PostPurchaseRejectionDisposition', 'purchase.post_purchase_rejection_disposition')
bind('InventoryUsecase.PostPurchaseReturn', 'purchase.post_purchase_return')
bind('InventoryUsecase.CancelPostedPurchaseReturn', 'purchase.cancel_purchase_return')
bind('InventoryUsecase.PostPurchaseReceiptAdjustment', 'purchase.post_purchase_receipt_adjustment')
bind('InventoryUsecase.CancelPostedPurchaseReceiptAdjustment', 'purchase.cancel_purchase_receipt_adjustment')
bind('update_purchase_order_delivery', 'purchase_order.update_purchase_order_delivery', 'PurchaseOrderUsecase.CompletePurchaseOrderTerms')

bind('ProductionOrderUsecase.CreateDraft', 'production_order.create_production_order')
bind('ProductionOrderUsecase.Release', 'production_order.release_production_order')
bind('ProductionOrderUsecase.GetProductionOrderPreparation', 'production_order.get_production_order_preparation')
bind('ProductionOrderUsecase.AdjustProductionOrderPlan', 'production_order.adjust_production_order_plan')
bind('ProductionFactUsecase.CreateProductionMaterialIssueFromOrder', 'operational_fact.create_production_material_issue_from_order')
bind('ProductionFactUsecase.CreateProductionMaterialReturn', 'operational_fact.create_production_material_return')
bind('ProductionFactUsecase.PostProductionFact', 'operational_fact.post_production_fact')
bind('ProductionFactUsecase.CancelPostedProductionFact', 'operational_fact.cancel_production_fact')
bind('ProductionFactUsecase.ConfirmProductionReworkHandover', 'operational_fact.confirm_production_rework_handover')
production('CreateProductionCompletionFromOrder', facts.CREATE_PRODUCTION_COMPLETION_FROM_ORDER)
production('PostProductionFact', facts.POST_PRODUCTION_FACT)
production('CreateProductionReworkFromCompletion', facts.CREATE_PRODUCTION_REWORK_FROM_COMPLETION)
production('SubmitProductionException', facts.SUBMIT_PRODUCTION_EXCEPTION)

for (const action of ['StartProductionWIPOperation', 'CompleteProductionWIPOperation',
  'TransferProductionWIPToNextOperation', 'ReceiveProductionWIPOutsourcingReturn', 'ConfirmProductionWIPPackagingMaterial']) {
  bind(`ProductionWIPUsecase.${action}`, WIP_ACTION_RPC, wipHandler)
}
for (const action of ['ASSIGN_EXECUTION', 'RECEIVE_OUTSOURCING_RETURN', 'TRANSFER_TO_NEXT_OPERATION',
  'START_OPERATION', 'COMPLETE_OPERATION', 'CONFIRM_PACKAGING_MATERIAL']) {
  bind(`execute_production_wip_action:${action}`, WIP_ACTION_RPC, wipHandler)
}
bind('create_outsourcing_material_issue_from_order', 'operational_fact.create_outsourcing_material_issue_from_order', 'OutsourcingFactUsecase.CreateOutsourcingMaterialIssueFromOrder')
bind('OutsourcingOrderUsecase.SubmitOutsourcingOrderWithAction', 'outsourcing_order.submit_outsourcing_order')
bind('OutsourcingOrderUsecase.ConfirmOutsourcingOrderWithAction', 'outsourcing_order.confirm_outsourcing_order')
outsourced('CreateOutsourcingMaterialIssueFromOrder', facts.CREATE_OUTSOURCING_MATERIAL_ISSUE_FROM_ORDER)
outsourced('CreateOutsourcingReturnReceiptFromOrder', facts.CREATE_OUTSOURCING_RETURN_RECEIPT_FROM_ORDER)
outsourced('PostOutsourcingFact', facts.POST_OUTSOURCING_FACT)
bind('OutsourcingFactUsecase.CreateOutsourcingReturnDisposition', 'operational_fact.create_outsourcing_return_disposition')
bind('OutsourcingFactUsecase.PostOutsourcingReturnDisposition', 'operational_fact.post_outsourcing_return_disposition')
bind('InventoryUsecase.CreateQualityInspectionFromOutsourcingReturn', 'quality.create_quality_inspection_from_outsourcing_return')
bind('updateProductionWIPBatchQualityStatus', pass, passHandler)
bind('submit_quality_inspection', 'quality.submit_quality_inspection', 'InventoryUsecase.SubmitQualityInspection')
bind('pass_quality_inspection', pass, passHandler)
bind('reject_quality_inspection', 'quality.reject_quality_inspection', 'InventoryUsecase.RejectQualityInspection')
bind('InventoryOperationUsecase.PostInventoryOperation', 'inventory.post_inventory_operation')
bind('InventoryOperationUsecase.CancelInventoryOperation', 'inventory.cancel_inventory_operation')
fact('ShipShipmentWithActor', facts.SHIP_SHIPMENT, 'ShipmentUsecase')
fact('CancelShippedShipmentWithActor', facts.CANCEL_SHIPMENT, 'ShipmentUsecase')
finance('CreatePayableFromOutsourcingReturn', facts.CREATE_PAYABLE_FROM_OUTSOURCING_RETURN)
finance('CreatePayableFromOutsourcingOrder', facts.CREATE_PAYABLE_FROM_OUTSOURCING_ORDER)
finance('CreateReceivableFromShipment', facts.CREATE_RECEIVABLE_FROM_SHIPMENT)
finance('CreateInvoiceFromShipment', facts.CREATE_INVOICE_FROM_SHIPMENT)
finance('PostFinanceFact', facts.POST_FINANCE_FACT)
finance('AllocateFinancePayment', facts.ALLOCATE_FINANCE_PAYMENT)
finance('ReverseFinancePayment', facts.REVERSE_FINANCE_PAYMENT)
finance('ReverseFinanceAllocation', facts.REVERSE_FINANCE_ALLOCATION)
finance('CreateFinanceCreditNote', facts.CREATE_FINANCE_CREDIT_NOTE)
finance('ReverseFinanceCreditNote', facts.REVERSE_FINANCE_CREDIT_NOTE)
finance('CreateFinanceSourceAdjustment', facts.CREATE_FINANCE_SOURCE_ADJUSTMENT)
bind('FinanceFactUsecase.CreateFinancePayment', 'operational_fact.create_finance_payment')

// 启动、提交和显式执行分开。审批驱动的内部命令只引用流程节点，不能当成直接写接口。
bind('start_finance_payment_approval_process', 'customer_config.start_finance_payment_approval_process', start)
bind('submit_sales_order', 'customer_config.execute_sales_order_acceptance_submit', execute)
bind('submit_purchase_order', 'customer_config.execute_material_supply_purchase_order_submit', execute)
bind('submit_inventory_adjustment', 'customer_config.execute_inventory_adjustment_submit', execute)
bind('post_inventory_adjustment', 'customer_config.execute_inventory_adjustment_post', execute)
bind('post_finance_payment', 'customer_config.execute_finance_payment_post', execute)
bind('execute_production_exception', 'customer_config.execute_production_exception_process', execute)
bind('execute_warehouse_production_exception', 'customer_config.execute_production_exception_process', execute)
bind('complete_task_action', 'workflow.complete_task_action', approve)
bind('reject_task_action', 'workflow.reject_task_action', approve)
bind('cancel_production_exception', 'operational_fact.cancel_production_exception', 'ProductionFactUsecase.CancelProductionException')

export const commandRequest = (command) => commandRequests.get(command)

const sourceTargets = {
  receipt: 'InventoryUsecase.CreatePurchaseReceiptFromPurchaseOrder',
  payable: 'FinanceFactUsecase.CreatePayableFromPurchaseReceipt',
  rejectionDisposition: 'InventoryUsecase.CreatePurchaseRejectionDisposition',
  receiptReturn: 'InventoryUsecase.CreatePurchaseReturnFromReceipt',
  qualityReturn: 'InventoryUsecase.CreatePurchaseReturnFromQualityInspection',
  receiptAdjustment: 'InventoryUsecase.CreatePurchaseReceiptAdjustmentFromReceipt',
}

export function purchaseRequest(source) {
  const { domain, method, permission } = PurchaseSourceActions[source]
  return { key: `${domain}.${method}`, target: sourceTargets[source], permission }
}

const processStarts = {
  sales_order_acceptance: RpcMethod.customer_config.START_SALES_ORDER_ACCEPTANCE_PROCESS,
  finished_goods_delivery: RpcMethod.customer_config.START_FINISHED_GOODS_DELIVERY_PROCESS,
  material_supply: RpcMethod.customer_config.START_MATERIAL_SUPPLY_PURCHASE_ORDER_PROCESS,
  inventory_adjustment_approval: RpcMethod.customer_config.START_INVENTORY_ADJUSTMENT_APPROVAL_PROCESS,
  production_exception_approval: RpcMethod.customer_config.START_PRODUCTION_EXCEPTION_APPROVAL_PROCESS,
}

export function processStart(processKey) {
  const method = processStarts[processKey]
  return method && { key: `customer_config.${method}`, target: start }
}

// 核对分发注册表本身，包含尚未被目录动作直接引用的工序命令。
export function registeredCommandRequests() {
  return [
    ...commandRequests.values(),
    ...Object.keys(sourceTargets).map(purchaseRequest),
    ...Object.keys(processStarts).map(processStart),
  ]
}
