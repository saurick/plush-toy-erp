import { getRoleDisplayName } from './roleKeys.mjs'

const WORKFLOW_TASK_GROUP_LABELS = Object.freeze({
  engineering_material_boss_review: '用料老板审核',
  engineering_material_finance_review: '用料财务审核',
  engineering_material_revision: '用料退回修改',
  cycle_count: '库存盘点',
  finished_goods_inbound: '成品入库',
  finished_goods_qc: '成品质检',
  finished_goods_rework: '成品返工',
  invoice_registration: '开票登记',
  order_approval: '销售订单受理',
  outsource_payable_registration: '委外应付登记',
  outsource_reconciliation: '委外对账',
  outsource_return_qc: '委外回货质检',
  outsource_return_tracking: '委外回货跟进',
  outsource_rework: '委外返工',
  outsource_warehouse_inbound: '委外回货入库',
  payable_registration: '应付登记',
  purchase_iqc: '来料检验（IQC）',
  purchase_payable_registration: '采购应付登记',
  purchase_quality_exception: '采购质量异常',
  purchase_reconciliation: '采购对账',
  receivable_registration: '应收登记',
  production_exception: '生产异常',
  production_scheduling: '排产确认',
  shipment_finance_approval: '出货财务审批',
  trial_boss_work: '老板协同',
  trial_engineering_work: '工程跟进',
  trial_finance_work: '财务跟进',
  trial_pmc_work: '计划跟进',
  trial_production_work: '生产跟进',
  trial_purchase_work: '采购跟进',
  trial_quality_work: '品质跟进',
  trial_sales_work: '业务跟进',
  trial_warehouse_work: '仓库跟进',
  warehouse_inbound: '采购入库',
})

export function getWorkflowTaskGroupLabel(taskGroupKey, fallback = '业务任务') {
  const normalized = String(taskGroupKey || '').trim()
  return WORKFLOW_TASK_GROUP_LABELS[normalized] || fallback
}

export function getWorkflowResponsibilityParts({ roleKey, assigneeName = '', pending = false, approval = false } = {}) {
  const role = getRoleDisplayName(roleKey, '待确认')
  const name = String(assigneeName || '').trim()
  const parts = [`岗位：${role}`]
  if (name) parts.push(`处理人：${name}`)
  if (pending && (role !== '待确认' || name)) parts.push(approval ? '待审批' : '待处理')
  return parts
}

export function formatWorkflowResponsibility(options) {
  return getWorkflowResponsibilityParts(options).join(' · ')
}
