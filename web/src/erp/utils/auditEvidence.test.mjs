import assert from 'node:assert/strict'
import test from 'node:test'
import { businessStatusTone, statusTagColor } from './businessStatusTone.mjs'
import { auditComparison, auditEvidenceSummary, auditResultFields, auditRowKey, documentActionTone, isHistoryDocumentType, resultRunLength } from './auditEvidence.mjs'

test('control actions distinguish saved, activated, restored and absent versions', () => {
  const payload = { target: { type: 'customer_config_revision', key: 'demo/r2' }, after: { previous_active_revision: 'r4' } }
  assert.match(auditEvidenceSummary({ event_key: 'customer_config.publish', payload }), /保存版本：r2/u)
  assert.equal(auditComparison({ event_key: 'customer_config.rollback', payload }).right, '恢复版')
  assert.match(auditEvidenceSummary({ event_key: 'customer_config.rollback', payload }), /r4 → r2/u)
  assert.match(auditEvidenceSummary({ event_key: 'customer_config.activate', payload: { target: payload.target } }), /前一版：未记录，生效版：r2/u)
})

test('historical result and recorded transition stay distinct, including at identical record IDs', () => {
  const event = { id: 7, source: 'business', event_type: 'sales_order', event_key: 'reject', action_label: '审批退回', payload: { origin: 'result', reason: '资料不完整' } }
  assert.equal(auditComparison(event), null)
  assert.match(auditEvidenceSummary(event), /未记录.*资料不完整/u)
  const cancel = { ...event, event_key: 'cancel', payload: { origin: 'order', from_status: 'active', to_status: 'canceled' } }
  assert.match(auditEvidenceSummary(cancel), /已生效 → 已取消/u)
  assert.notEqual(auditRowKey(event), auditRowKey(cancel))
  assert.notEqual(auditRowKey(event), auditRowKey({ id: 7 }))
})

test('shipment release, finance approval, stock reversal and sensitive access retain their own results', () => {
  const released = { source: 'business', event_type: 'shipment', event_key: 'finance_release', payload: { from_status: 'PENDING', to_status: 'APPROVED' } }
  assert.match(auditEvidenceSummary(released), /财务放行状态：待审批 → 已放行/u)
  assert.doesNotMatch(auditEvidenceSummary(released), /已出货/u)
  const payment = { ...released, event_type: 'finance_payment', event_key: 'approve', payload: { from_status: 'DRAFT', to_status: 'APPROVED' } }
  assert.match(auditEvidenceSummary(payment), /已批准待入账/u)
  const stock = { ...released, event_type: 'inventory_operation', event_key: 'cancel', payload: { from_status: 'POSTED', to_status: 'CANCELLED', references: [{ label: '冲正流水', value: '对应原流水 8' }] } }
  assert.match(auditEvidenceSummary(stock), /已过账 → 已取消.*对应原流水 8/u)
  assert.doesNotMatch(auditEvidenceSummary(stock, { limit: 1 }), /冲正流水/u)
  assert.match(auditEvidenceSummary({ source: 'sensitive_access', event_key: 'sales_order.export', payload: { record_count: 0 } }), /记录数：0/u)
})

test('approval versions name rule changes and concession is distinct from a passing inspection', () => {
  assert.match(auditEvidenceSummary({
    event_key: 'customer_config.approval_settings.apply',
    payload: { approval_changes: [{ label: '采购订单审批', before: '停用', after: '全部审批' }] },
  }), /采购订单审批：停用 → 全部审批/u)
  const inspection = { source: 'business', event_key: 'concession', event_type: 'quality_inspection', payload: { from_status: 'SUBMITTED', to_status: 'PASSED' } }
  assert.match(auditEvidenceSummary(inspection), /已提交 → 让步接收/u)
  assert.doesNotMatch(auditEvidenceSummary(inspection), /合格/u)
})

test('单据详情支持按量返工等已登记单据并排除内部状态分组、通用业务事实和未登记来源', () => {
  for (const type of ['sales_order', 'purchase_order', 'outsourcing_order', 'production_order', 'production_rework', 'purchase_receipt', 'quality_inspection', 'shipment', 'inventory_operation', 'finance_payment', 'engineering_material_request', 'production_exception_decision']) {
    assert.equal(isHistoryDocumentType(type), true, type)
  }
  for (const type of ['execution', 'release', 'production_fact', 'constructor', 'role', 'bom_header', null]) {
    assert.equal(isHistoryDocumentType(type), false)
  }
})

test('动作、状态与审计风险各自取值，退回与拒绝按业务对象区分', () => {
  const actions = {
    info: 'submit generate request_date release adjust_plan replan_submit handover complete_terms update_delivery',
    success: 'activate approve replan_approve confirm confirm_date post receive_more ship finance_release pass execute boss_approve finance_approve',
    warning: 'reject replan_reject finance_reject boss_reject finance_reject_request concession correct short_close',
    danger: 'cancel reverse fail',
    closed: 'close end_date replan_withdraw',
    neutral: 'unknown constructor',
  }
  for (const [tone, keys] of Object.entries(actions)) {
    for (const key of keys.split(' ')) assert.equal(documentActionTone({ event_key: key, risk_level: 'high' }), tone, key)
  }
  const event = { source: 'business', event_type: 'sales_order', event_key: 'reject', payload: { from_status: 'submitted', to_status: 'canceled' } }
  assert.equal(documentActionTone(event), 'warning')
  assert.equal(auditComparison(event).afterTone, 'danger')
  assert.equal(documentActionTone({ ...event, event_type: 'production_exception_decision' }), 'danger')
  for (const domain of ['production_exception_decision', 'quality_inspection']) assert.equal(statusTagColor(domain, 'REJECTED'), 'red')
  for (const domain of ['finance_payment', 'inventory_operation', 'release', 'engineering_material_request']) assert.equal(statusTagColor(domain, 'REJECTED'), 'orange')
  for (const domain of ['sales_order', 'purchase_order', 'outsourcing_order']) assert.equal(statusTagColor(domain, 'closed'), 'purple')
  assert.equal(statusTagColor('production_order', 'CLOSED'), 'purple')
  for (const domain of ['purchase_receipt', 'inventory_operation', 'finance_payment']) assert.equal(statusTagColor(domain, 'POSTED'), 'green')
  assert.equal(businessStatusTone('constructor', 'name'), 'neutral')
  assert.equal(businessStatusTone('sales_order', 'constructor'), 'neutral')
})

test('仅合并本页相邻历史缺值，未知值与状态未变不显示虚构箭头', () => {
  const event = { source: 'business', event_type: 'sales_order', event_key: 'activate', payload: { origin: 'result' } }
  const normal = { ...event, payload: { origin: 'order', from_status: 'submitted', to_status: 'active' } }
  const events = [event, event, normal, event, normal, event, event, event]
  assert.deepEqual(events.map((_, i) => resultRunLength(events, i)), [0, 2, 0, 1, 0, 0, 0, 3])
  assert.deepEqual(auditResultFields(event, { groupResultOnly: true }), [])
  assert.match(auditEvidenceSummary(event), /^前后状态：未记录$/u)
  assert.match(auditEvidenceSummary({ ...event, event_key: 'reject' }), /单据已取消/u)
  for (const [from_status, to_status] of [['submitted', ''], ['future', 'active'], ['', 'active'], ['active', 'active']]) {
    const partial = { ...normal, payload: { from_status, to_status } }
    assert.equal(auditComparison(partial), null)
    assert.doesNotMatch(auditEvidenceSummary(partial), /→|future/u)
    assert.match(auditEvidenceSummary(partial), /未记录|仍为已生效|初始状态：已生效/u)
  }
})

test('列表登记与 PDF 生成按各自证据显示，均不声称已下载', () => {
  const summary = (event_key, after) => auditEvidenceSummary({ source: 'sensitive_access', event_key, payload: { after } })
  for (const action of ['business_list.export', 'business_list.export_operational']) {
    const text = summary(action, { export_key: 'history-records-export', scope: 'products', filename: '产品.xlsx', record_label: '产品历史记录', row_count: 8, column_count: 2 })
    assert.match(text, /已登记导出.*产品历史记录.*行数：8.*列数：2.*产品\.xlsx.*history-records-export.*products/u)
    assert.doesNotMatch(text, /已下载|已生成/u)
  }
  assert.match(summary('print_template.render_pdf', { template_key: 'processing-contract', pdf_bytes: 1024 }), /已生成 PDF.*processing-contract.*1024 字节/u)
})

test('主数据对照保留零天、停用、清空与同尾号变更，按对象解释名称和版本', () => {
  const payload = {
    target: { type: 'customer' },
    before: { name: '原名称', default_payment_term_days: 0, default_delivery_phone: '****1234', is_active: true },
    after: { name: '新名称', default_payment_term_days: null, default_delivery_phone: '****1234（已变更）', is_active: false, note: 'private' },
  }
  const summary = auditEvidenceSummary({ source: 'masterdata', payload })
  assert.match(summary, /名称：原名称 → 新名称/u)
  assert.match(summary, /付款周期（天）：0 → -/u)
  assert.match(summary, /启用状态：已启用 → 已停用/u)
  assert.match(summary, /收货电话（脱敏）.*已变更/u)
  assert.doesNotMatch(summary, /岗位名称|private/u)
  const bom = auditEvidenceSummary({ source: 'masterdata',
payload: {
    target: { type: 'bom' },
    before: { item_count: 1, status: 'DRAFT', item_changes: '物料 #5，用量 1' },
    after: { version: 'V2', item_count: 2, status: 'ACTIVE', item_changes: '物料 #5，用量 2', source_snapshot: { secret: 'private' } },
  } })
  assert.match(bom, /版本号：- → V2.*草稿 → 已启用.*用料行数：1 → 2.*用量 1 → 物料 #5，用量 2/u)
  assert.doesNotMatch(bom, /private|岗位信息版本/u)
  for (const [type, after, label] of [
    ['supplier', { default_invoice_required: false }, '默认需要发票：- → 否'],
    ['material', { stock_category: 'MAIN' }, '库存类别：- → 主料'],
    ['product', { unit_net_weight_g: '12.5' }, '单位净重（克）：- → 12.5'],
    ['product_sku', { size: 'S' }, '尺寸：- → S'],
  ]) {
    assert.equal(auditEvidenceSummary({ source: 'masterdata', payload: { target: { type }, after } }), label)
  }
})
