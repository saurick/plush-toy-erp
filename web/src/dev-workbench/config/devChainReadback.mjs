import { describeFactBoundary } from './devChainEvidenceLabels.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { getWorkflowTaskEventStatusLabel } from '../../common/consts/workflowTaskStatusLabels.mjs'

// 履约案例的摘要只选择有明确含义的字段。精确取值、请求和其余字段保留在同批执行回执里。
export const fulfillmentFields = {
  salesOrderID: '销售订单',
  materialRequestID: '工程用料单',
  purchaseOrderID: '采购订单',
  productionOrderID: '生产单',
  receiptID: '收货记录',
  payableID: '应付单',
  completionID: '完工记录',
  finishedLotID: '成品批次',
  shipmentID: '出货单',
  receivableID: '应收单',
  outsourcingOrderID: '委外订单',
  materialIssueID: '发料单',
  exceptionID: '异常处置单',
  rejectedBatchID: '不合格批次',
  reworkBatchID: '返工批次',
  reinspectionID: '复检记录',
  inspectionID: '质检记录',
  dispositionID: '处置单',
  originalReceiptID: '原收货记录',
  replacementID: '补换记录',
  operationID: '库存操作',
  taskID: '任务',
  processID: '流程',
  factID: '业务记录',
  lotID: '库存批次',
  warehouseID: '仓库',
  adjustmentID: '调整单',
  reversalID: '冲正记录',
  creditID: '红冲单',
  handworkBatchID: '手工批次',
  materialLotID: '物料批次',
  issueID: '发料记录',
  originalIssueID: '原领料单',
  contractID: '委外合同',
  salesItemID: '销售明细',
  productionItemID: '生产明细',
  materialRequirementID: '物料需求',
  rejectedInspectionID: '不合格检验',
  countedOperationID: '实盘记录',
  exactOperationID: '账实相符记录',
  cancelledDraftID: '已取消草稿',
  orderID: '单据编号',
  itemID: '明细',
  returnID: '关联记录',
  receiptItemID: '收货明细',
  plannedQuantity: '计划数量',
  netQuantity: '净数量',
  quantity: '数量',
  version: '版本',
  amountCents: '金额（分）',
  outstandingCents: '未结金额（分）',
  originalCents: '原金额（分）',
  payableBeforeFinanceCents: '财务处理前应付（分）',
  stock: '库存',
  postedStock: '过账后库存',
  restoredStock: '恢复后库存',
  balance: '库存余额',
  balanceBefore: '原库存',
  balanceAfter: '现库存',
  planned_quantity: '计划数量',
  issued_quantity: '已领数量',
  shortage_quantity: '缺料数量',
}

const statusLabels = {
  DRAFT: '草稿',
  SUBMITTED: '已提交',
  APPROVED: '已批准',
  CANCELLED: '已取消',
  REJECTED: '已拒绝',
  POSTED: '已过账',
  SHIPPED: '已出货',
}
const factLabels = { receivable: '应收', material_payable: '材料应付', processing_payable: '加工应付' }
const isNumber = (value) => typeof value === 'number'
  ? Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))
  : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/u.test(value)

function fieldValue(label, value) {
  if (value == null) return `${label}未记录`
  if (isNumber(value)) return `${label} ${value}`
  if (Object.hasOwn(value, 'quantity') && value.quantity == null) return `${label}未记录`
  if (isNumber(value.quantity)) return `${label} ${value.quantity}`
  if (Array.isArray(value) && value.length && value.every(isNumber)) return `${label} ${value.join(' / ')}`
  return `${label}待核对`
}

export function describeFulfillmentReadback(values) {
  const parts = []
  for (const [key, value] of Object.entries(values)) {
    if (Object.hasOwn(fulfillmentFields, key)) {
      parts.push(fieldValue(fulfillmentFields[key], value))
    } else if (['status', 'shipmentStatus', 'receiptStatus', 'dispositionStatus', 'retainedSourceStatus'].includes(key)) {
      const subject = { receiptStatus: '收货记录', dispositionStatus: '处置单', retainedSourceStatus: '原记录' }[key] || ''
      parts.push(subject + (Object.hasOwn(statusLabels, value) ? statusLabels[value] : '状态待核对'))
    } else if (['txns', 'transactions'].includes(key) && Array.isArray(value)) {
      parts.push(`库存流水 ${value.length} 笔`)
    } else if (key === 'before' || key === 'after') {
      parts.push(fieldValue(key === 'before' ? '操作前' : '操作后', value))
    } else if (key === 'material' && value) {
      for (const metric of ['planned_quantity', 'issued_quantity', 'shortage_quantity']) {
        if (Object.hasOwn(value, metric)) parts.push(fieldValue(fulfillmentFields[metric], value[metric]))
      }
    } else if (key === 'review' && value) {
      parts.push(fieldValue('原数量', value.old_quantity), fieldValue('申请数量', value.target_quantity))
      const decisions = { approve: '已批准', reject: '已驳回', '': '尚无审批结论' }
      parts.push(Object.hasOwn(decisions, value.decision) ? decisions[value.decision] : '审批结果待核对')
    } else if (key === 'facts' && Array.isArray(value)) {
      for (const fact of value) {
        const name = Object.hasOwn(factLabels, fact?.key) ? factLabels[fact.key] : '账款'
        parts.push(fieldValue(name, fact?.factID), fieldValue('未结金额（分）', fact?.outstandingCents))
      }
    }
  }
  return parts.filter(Boolean).join('，') || '请查阅本批原始读回'
}

export function describeFulfillmentCase(label, requests, readback) {
  return describeCase(label, requests, describeFulfillmentReadback(readback))
}

function describeCase(label, requests, details) {
  return `${label} · ${details}（关联 ${requests} 条请求日志）`
}

// 已归档的履约报告把读回对象写进了说明。只转译该格式，不能从文字确定状态、覆盖或权限。
function archivedReadback(json) {
  try {
    return describeFulfillmentReadback(JSON.parse(json))
  } catch {
    return '无法识别历史读数，请核对原始回执'
  }
}

function archivedObservation(observed) {
  return observed.split(/；(?=[^；：\n]{1,100}：\d+ 条请求关联日志；)/u).map((part) => {
    const match = /^([^；：\n]{1,100})：(\d+) 条请求关联日志；(\{.*)$/u.exec(part)
    return match ? describeCase(match[1], match[2], archivedReadback(match[3])) : part
  }).join('\n')
}

// 早期采购回执在岗位说明后附整张单据。保留读数，供应商、合同等快照不进入摘要。
function archivedPurchaseObservation(observed, stateLabel) {
  const match = /^([a-z_]+) 岗位完成；(\d+) 条浏览器请求已关联服务端日志。读回：(\{.*)$/u.exec(observed)
  if (!match) return observed
  let value
  try {
    value = JSON.parse(match[3])
  } catch {
    return '无法识别历史读数，请核对原始回执'
  }
  const order = value.order || value
  const parts = [getRoleDisplayName(match[1], '经办岗位')]
  if (order.lifecycle_status) {
    parts.push(fieldValue('采购单', order.id), stateLabel(`source.purchase_order：${order.lifecycle_status}`))
  }
  if (value.taskID) parts.push(fieldValue('任务', value.taskID), getWorkflowTaskEventStatusLabel(value.status) || '任务状态待核对')
  if (value.receiptID) parts.push(fieldValue('收货记录', value.receiptID))
  if (value.inspectionID) {
    parts.push(fieldValue('质检记录', value.inspectionID), stateLabel(`fact.quality_inspection：${value.status}`))
  }
  if (value.stock) parts.push(fieldValue('库存', value.stock), fieldValue('流水笔数', value.stock.transactions))
  if (value.payable) {
    const { id, amount, currency, status } = value.payable
    parts.push(
      fieldValue('应付单', id),
      fieldValue('金额', amount) + (/^[A-Z]{3}$/u.test(currency) ? ` ${currency}` : ''),
      Object.hasOwn(statusLabels, status) ? statusLabels[status] : '状态待核对'
    )
  }
  return `${parts.join('，')}（关联 ${match[2]} 条请求日志）`
}

const pageNames = { order: '销售订单', production: '生产单', shipment: '出货单', settled: '应收结清', rework: '返工' }

export function presentChainReport(report, stateLabel) {
  const fulfillment = report.evidence.some(({ path }) => path === 'execution.json')
  const purchase = report.evidence.some(({ path }) => path === 'browser-report.json')
  const observation = ({ observed, status }) => {
    if (status !== 'passed') return observed
    if (fulfillment && observed.includes('条请求关联日志；{')) return archivedObservation(observed)
    return purchase ? archivedPurchaseObservation(observed, stateLabel) : observed
  }
  return {
    ...report,
    chains: report.chains.map((chain) => ({
      ...chain,
      steps: chain.steps.map((step) => ({
        ...step,
        responsibleRole: getRoleDisplayName(step.responsibleRole, step.responsibleRole),
        preconditions: step.preconditions.map(stateLabel),
        results: step.results.map(stateLabel),
        facts: step.facts.map(describeFactBoundary),
        observed: observation(step),
      })),
    })),
    pages: fulfillment ? report.pages.map((page) => ({
      ...page,
      title: page.title.replace(/ (order|production|shipment|settled|rework)$/u, (_, key) => ` · ${pageNames[key]}`),
    })) : report.pages,
    lineage: fulfillment ? report.lineage.map((row) => ({
      ...row,
      proof: row.proof.replace(/^来源 (\{.*\})；订单 /u, (_, json) => `${archivedReadback(json)}。订单 `),
    })) : report.lineage,
  }
}
