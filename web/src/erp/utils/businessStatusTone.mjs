import {
  FinancePaymentStatus, InventoryOperationStatus, MaterialRequestStatus, OutsourcingOrderStatus,
  ProductionExceptionExecutionStatus, ProductionExceptionStatus, ProductionOrderStatus, PurchaseOrderStatus,
  PurchaseReceiptStatus, QualityInspectionStatus, SalesOrderStatus, ShipmentFinanceReleaseStatus,
  ShipmentStatus, WorkflowTaskStatus,
} from '../../common/consts/statuses.generated.mjs'

// Compare codes only inside their domain. REJECTED can be a return, a refusal or a failed inspection.
const tones = {
  sales_order: {
    [SalesOrderStatus.DRAFT]: 'neutral',
    [SalesOrderStatus.SUBMITTED]: 'info',
    [SalesOrderStatus.ACTIVE]: 'success',
    [SalesOrderStatus.CLOSED]: 'closed',
    [SalesOrderStatus.CANCELED]: 'danger',
  },
  purchase_order: {
    [PurchaseOrderStatus.DRAFT]: 'neutral',
    [PurchaseOrderStatus.SUBMITTED]: 'info',
    [PurchaseOrderStatus.APPROVED]: 'success',
    [PurchaseOrderStatus.CLOSED]: 'closed',
    [PurchaseOrderStatus.CANCELED]: 'danger',
  },
  outsourcing_order: {
    [OutsourcingOrderStatus.DRAFT]: 'neutral',
    [OutsourcingOrderStatus.SUBMITTED]: 'info',
    [OutsourcingOrderStatus.CONFIRMED]: 'success',
    [OutsourcingOrderStatus.CLOSED]: 'closed',
    [OutsourcingOrderStatus.CANCELED]: 'danger',
  },
  production_order: {
    [ProductionOrderStatus.DRAFT]: 'neutral',
    [ProductionOrderStatus.RELEASED]: 'info',
    [ProductionOrderStatus.CLOSED]: 'closed',
    [ProductionOrderStatus.CANCELLED]: 'danger',
  },
  purchase_receipt: {
    [PurchaseReceiptStatus.DRAFT]: 'neutral', [PurchaseReceiptStatus.POSTED]: 'success', [PurchaseReceiptStatus.CANCELLED]: 'danger',
  },
  shipment: {
    [ShipmentStatus.DRAFT]: 'neutral', [ShipmentStatus.SHIPPED]: 'success', [ShipmentStatus.CANCELLED]: 'danger',
  },
  release: {
    [ShipmentFinanceReleaseStatus.PENDING]: 'warning', [ShipmentFinanceReleaseStatus.APPROVED]: 'success', [ShipmentFinanceReleaseStatus.REJECTED]: 'warning',
  },
  finance_payment: {
    [FinancePaymentStatus.DRAFT]: 'neutral',
    [FinancePaymentStatus.APPROVED]: 'success',
    [FinancePaymentStatus.REJECTED]: 'warning',
    [FinancePaymentStatus.CANCELLED]: 'danger',
    [FinancePaymentStatus.POSTED]: 'success',
    [FinancePaymentStatus.REVERSED]: 'danger',
  },
  inventory_operation: {
    [InventoryOperationStatus.DRAFT]: 'neutral',
    [InventoryOperationStatus.SUBMITTED]: 'info',
    [InventoryOperationStatus.APPROVED]: 'success',
    [InventoryOperationStatus.POSTED]: 'success',
    [InventoryOperationStatus.REJECTED]: 'warning',
    [InventoryOperationStatus.CANCELLED]: 'danger',
  },
  quality_inspection: {
    [QualityInspectionStatus.DRAFT]: 'neutral',
    [QualityInspectionStatus.SUBMITTED]: 'info',
    [QualityInspectionStatus.PASSED]: 'success',
    [QualityInspectionStatus.REJECTED]: 'danger',
    [QualityInspectionStatus.CANCELLED]: 'danger',
  },
  quality_result: { PASS: 'success', CONCESSION: 'warning', REJECT: 'danger' },
  production_exception_decision: {
    [ProductionExceptionStatus.SUBMITTED]: 'info',
    [ProductionExceptionStatus.APPROVED]: 'success',
    [ProductionExceptionStatus.REJECTED]: 'danger',
    [ProductionExceptionStatus.CANCELLED]: 'danger',
  },
  execution: {
    [ProductionExceptionExecutionStatus.PENDING]: 'warning', [ProductionExceptionExecutionStatus.APPLIED]: 'success', [ProductionExceptionExecutionStatus.REVERSED]: 'danger',
  },
  engineering_material_request: {
    [MaterialRequestStatus.SUBMITTED]: 'info',
    [MaterialRequestStatus.BOSS_APPROVED]: 'success',
    [MaterialRequestStatus.APPROVED]: 'success',
    [MaterialRequestStatus.REJECTED]: 'warning',
  },
  task: {
    [WorkflowTaskStatus.READY]: 'info',
    [WorkflowTaskStatus.BLOCKED]: 'warning',
    [WorkflowTaskStatus.REJECTED]: 'warning',
    [WorkflowTaskStatus.WITHDRAWN]: 'neutral',
    [WorkflowTaskStatus.DONE]: 'success',
  },
}

const colors = { info: 'blue', success: 'green', warning: 'orange', danger: 'red', closed: 'purple', neutral: 'default' }

const tagTones = new Map(Object.entries(colors).map(([tone, color]) => [color, tone]))

export function businessTagTone(color) {
  return tagTones.get(color) || 'neutral'
}

export function businessStatusTone(domain, value) {
  return Object.hasOwn(tones, domain) && Object.hasOwn(tones[domain], value) ? tones[domain][value] : 'neutral'
}

export function businessTagColor(tone) {
  return Object.hasOwn(colors, tone) ? colors[tone] : 'default'
}

export function statusTagColor(domain, value) {
  return businessTagColor(businessStatusTone(domain, value))
}

export function statusTagColors(domain) {
  return Object.freeze(Object.fromEntries(Object.keys(tones[domain]).map((key) => [key, statusTagColor(domain, key)])))
}
