import assert from 'node:assert/strict'

import { readFileSync as readRawSource } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { operationalFactActionPresentation } from '../utils/businessFactActionPresentation.mjs'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./OperationalFactsPage.jsx', import.meta.url)),
  'utf8'
)

const productionActions = readFileSync(
  new URL(
    '../components/production-orders/useProductionFactActions.mjs',
    import.meta.url
  ),
  'utf8'
)
const reconciliationAction = readFileSync(
  new URL(
    '../components/finance/useFinanceReconciliationAction.mjs',
    import.meta.url
  ),
  'utf8'
)

const querySource = readFileSync(
  new URL(
    '../components/operational-facts/useOperationalFactQuery.mjs',
    import.meta.url
  ),
  'utf8'
)

const mutations = readFileSync(
  new URL(
    '../components/operational-facts/useOperationalFactMutations.mjs',
    import.meta.url
  ),
  'utf8'
)

test('production facts load the exact draft before opening the shared editor', () => {
  assert.match(source, /production-fact-edit-draft/u)
  assert.match(
    productionActions,
    /await readProductionFact\(record\.id\)/u
  )
  assert.match(productionActions, /fresh\.status !== 'DRAFT'/u)
  assert.match(
    productionActions,
    /buildOperationalFactDraftSavePayload\(\s*context\.action,\s*values,\s*context\.record/u
  )
  assert.match(productionActions, /findOperationalFactDraftSaveResult/u)
  assert.match(source, /mode="edit"/u)
})

test('finance cancellation requires a bounded business reason and sends it to the canonical action', () => {
  assert.equal(operationalFactActionPresentation('finance', { fact_type: 'PAYABLE', status: 'DRAFT' }, 'cancel').label, '作废应付账款草稿')
  assert.equal(operationalFactActionPresentation('finance', { fact_type: 'PAYABLE', status: 'POSTED' }, 'cancel').label, '取消应付账款')
  assert.match(source, /<label htmlFor="operational-fact-cancel-reason">业务原因<\/label>/u)
  assert.match(source, /id="operational-fact-cancel-reason"[\s\S]*?placeholder="填写业务原因"/u)
  assert.match(source, /maxLength=\{255\}/)
  assert.match(mutations, /\{ reason \}/)
  assert.match(source, /currentActiveKey === 'finance'/)
  assert.match(source, /\['production', 'outsourcing'\]\.includes/)
  assert.match(source, /canConfirmFinanceFact\(adminProfile/)
})

test('draft facts can exit without pretending an inventory reversal happened', () => {
  assert.match(
    source,
    /\['DRAFT', 'POSTED'\]\.includes\(activeSelectedRow\.status\)/u
  )
  assert.match(operationalFactActionPresentation('production', { fact_type: 'MATERIAL_ISSUE', status: 'DRAFT' }, 'cancel').description, /草稿尚未生效，作废不会改变库存/u)
  assert.match(operationalFactActionPresentation('finance', { fact_type: 'PAYABLE', status: 'DRAFT' }, 'cancel').description, /作废不会产生正式财务结果或库存变动/u)
  assert.match(source, /const cancelButtonLabel/u)
  assert.match(source, /cancelPresentation\?\.label/u)
  assert.match(source, /'取消'/u)
  assert.match(source, />\s*取消\{recordKind\}记录\s*</u)
  assert.match(source, /title=\{cancelButtonLabel\}[\s\S]*?okText=\{cancelButtonLabel\}/u)
})

test('production completion actions use warehouse inbound permission and business wording', () => {
  assert.match(source, /productionFactPostPermissions/u)
  assert.match(source, /productionFactCancelPermissions/u)
  assert.match(source, /const canPostSelected/u)
  assert.match(source, /const canCancelSelected/u)
  assert.match(source, /只有仓库岗位可以核对并确认成品入库/u)
  assert.match(operationalFactActionPresentation('production', { fact_type: 'FINISHED_GOODS_RECEIPT' }).title, /确认实收并增加成品库存/u)
  assert.equal(operationalFactActionPresentation('production', { fact_type: 'FINISHED_GOODS_RECEIPT', status: 'DRAFT' }, 'cancel').label, '作废完工报告')
  assert.equal(operationalFactActionPresentation('production', { fact_type: 'FINISHED_GOODS_RECEIPT', status: 'POSTED' }, 'cancel').label, '撤销成品入库')
})

test('finance draft actions fail closed when a historical row lacks a formal source', () => {
  assert.match(source, /hasValidFinanceTransitionSource/u)
  assert.match(
    source,
    /const financeDraftTransitionBlocked\s*=\s*[\s\S]*activeSelectedRow\?\.status === 'DRAFT'[\s\S]*!hasValidFinanceTransitionSource\(activeSelectedRow\)/u
  )
  assert.match(source, /该历史草稿缺少可核对来源，不能确认或作废/u)
  assert.ok(
    (source.match(/financeDraftTransitionBlocked \|\|/gu)?.length || 0) >= 4,
    'finance confirm and draft cancellation must share the same source guard in the tooltip and button'
  )
})

test('production and outsourcing historical drafts fail closed without source coordinates', () => {
  assert.match(source, /hasRequiredOperationalFactDraftSource/u)
  assert.match(
    source,
    /const sourceBoundDraftTransitionBlocked\s*=\s*[\s\S]*\['production', 'outsourcing'\]\.includes\(currentActiveKey\)[\s\S]*hasRequiredOperationalFactDraftSource/u
  )
  assert.match(source, /该历史草稿缺少可核对来源，不能确认或作废/u)
  assert.ok(
    (source.match(/sourceBoundDraftTransitionBlocked \|\|/gu)?.length || 0) >=
      4,
    'post and draft cancellation must share the same source guard in the tooltip and button'
  )
})

test('出货草稿和已发货撤销只由成品出货办理', () => {
  const shipments = readFileSync(new URL('./ShipmentsPage.jsx', import.meta.url), 'utf8')
  assert.match(shipments, /草稿作废不会扣减或恢复库存/u)
  assert.match(shipments, /确认撤销已出货并恢复相应库存/u)
  assert.match(shipments, /'shipment-cancel' : 'shipment-reverse'/u)
  assert.match(shipments, /data-business-action-key="shipment-ship"/u)
  assert.doesNotMatch(source, /currentActiveKey === 'shipments'/u)
})

test('finance page derives projection, permission and settlement from the filtered fact type', () => {
  assert.match(
    source,
    /const activeFinanceFactType = activeConfig\.listParams\?\.fact_type/u
  )
  assert.match(
    source,
    /const columnFactType = classification === 'fact_type' \? recordFilter : activeFinanceFactType/u
  )
  assert.match(source, /canConfirmFinanceFact\(adminProfile, activeFinanceFactType\)/u)
  assert.match(
    source,
    /buildOperationalFactColumns\(currentActiveKey, columnFactType\)/u
  )
  assert.match(source, /financeSettlementActionFor\(/u)
  assert.match(source, /financeSettlementAction\.confirmTitle/u)
  assert.match(source, /financeSettlementAction\.label/u)
  assert.match(
    source,
    /currentActiveKey === 'finance'[\s\S]*runRowAction\(activeConfig, activeSelectedRow, 'post', postButtonLabel\)/u
  )
  assert.doesNotMatch(source, /确认结清当前财务记录/u)
  assert.doesNotMatch(source, /activeConfig\.initialValues/u)
})

test('post-success refresh failure is not reported as a failed cancellation', () => {
  assert.match(mutations, /\$\{successText\}，请稍后刷新查看最新结果/)
  assert.match(mutations, /return false/)
  assert.match(mutations, /return true/)
})

test('only confirmed rework feedback explains the atomic exception handoff', () => {
  assert.match(mutations, /operationalFactActionPresentation\(currentActiveKey, row, actionKey\)\.success/u)
  const record = { fact_type: 'REWORK', status: 'DRAFT' }
  assert.match(operationalFactActionPresentation('production', record).success, /返工补制批次和生产异常任务已生成/u)
  assert.doesNotMatch(operationalFactActionPresentation('production', record, 'cancel').success, /生产异常任务已生成/u)
  assert.doesNotMatch(mutations, /发起生产异常/u)
})

test('production and outsourcing source links constrain the destination list', () => {
  assert.match(
    querySource,
    /\['production', 'outsourcing'\]\.includes\(key\)[\s\S]*source_type: routeSourceType,[\s\S]*source_id: routeSourceID/u
  )
})

test('unified fact page keeps outsourcing payable read-only without a quality projection', () => {
  assert.match(source, /finance\.payable\.read/u)
  assert.match(source, /finance\.reconciliation\.confirm/u)
  assert.match(source, /isOutsourcingReturnPayableSource\(activeSelectedRow\)/u)
  assert.match(source, /isSingleFactReconciliationSource\(activeSelectedRow\)/u)
  assert.match(source, />\s*查看应付\s*</u)
  assert.doesNotMatch(source, /createPayableFromOutsourcingReturn/u)
  assert.doesNotMatch(source, /OUTSOURCING_RETURN_PAYABLE/u)
  assert.doesNotMatch(source, />\s*生成应付\s*</u)
})

test('single reconciliation uses exact permission and retains unknown attempts', () => {
  assert.match(source, /finance\.reconciliation\.confirm/u)
  assert.match(source, /isSingleFactReconciliationSource\(activeSelectedRow\)/u)
  assert.match(reconciliationAction, /createReconciliationFromFinanceFact/u)
  assert.match(
    reconciliationAction,
    /financeSourceAttemptsRef\.current\.settle/u
  )
  assert.match(source, /单笔核对/u)
  assert.doesNotMatch(source, /SINGLE_FACT_RECONCILIATION[\s\S]{0,240}PAYMENT/u)
})

test('posted production completions expose an exact-permission rework action', () => {
  assert.match(
    source,
    /hasActionPermission\([\s\S]{0,100}'production\.rework\.create'/u
  )
  assert.match(
    source,
    /currentActiveKey === 'production'[\s\S]{0,160}canCreateProductionRework/u
  )
  assert.match(
    source,
    /isProductionReworkEligible\(activeSelectedRow\)/u
  )
  assert.match(source, />\s*发起返工\s*</u)
  assert.doesNotMatch(source, /canCreateProductionRework\s*=\s*canPostActive/u)
  assert.doesNotMatch(
    source,
    /canCreateProductionRework\s*=\s*canCancelActive/u
  )
})

test('production rework uses a source-bound retry-safe command and rereads unknown results', () => {
  assert.match(
    productionActions,
    /buildProductionReworkPayload\(values, source\)/u
  )
  assert.match(
    productionActions,
    /productionReworkAttemptsRef\.current\.prepare\(scope, payload\)/u
  )
  assert.match(
    productionActions,
    /createProductionReworkFromCompletion\(attempt\.params\)/u
  )
  assert.match(
    productionActions,
    /isSourceBusinessActionResultUnknown\(error\)/u
  )
  assert.match(
    productionActions,
    /source_type: 'PRODUCTION_FACT',[\s\S]{0,100}source_id: source\.id/u
  )
  assert.match(
    productionActions,
    /findProductionReworkResult\(currentFacts, attempt\.params\)/u
  )
  assert.match(productionActions, /已重新读取并确认返工草稿，请核对后确认返工/u)
  assert.match(productionActions, /setProductionReworkContext\(null\)/u)
  assert.match(source, /<ProductionReworkModal/u)
})

test('posted rework records open authoritative progress and link back to the production order', () => {
  assert.match(source, /ProductionReworkProgressModal/u)
  assert.match(source, /canViewProductionReworkProgress = canReadProductionProcess\(adminProfile\)/u)
  assert.match(source, /selectedCanViewProductionReworkProgress/u)
  assert.match(productionActions, /getProductionWip\(orderID\)/u)
  assert.match(productionActions, /origin_rework_fact_id/u)
  assert.match(productionActions, /focusReworkFactID:\s*source\.id/u)
  assert.match(source, />\s*查看返工进度\s*</u)
  assert.match(source, /BUSINESS_ROUTE_PATHS\.productionOrders/u)
  assert.match(source, /production_order_id:\s*orderID/u)
  assert.match(productionActions, /该返工记录尚未关联可核对的成品返工补制批次/u)
})

test('operational fact core actions stay stable and contextual views remain explicitly registered', () => {
  for (const actionKey of [
    'related-records',
    'operational-fact-details',
    'operational-fact-post',
    'production-rework-start',
    'production-rework-progress',
    'finance-fact-confirm',
    'finance-single-reconciliation',
    'finance-fact-cancel',
    'outsourcing-contract-print',
    'outsourcing-payable',
    'reservation-release',
    'finance-reconciliation-settle',
    'operational-fact-cancel',
  ]) {
    assert.match(
      source,
      new RegExp(`data-business-action-key="${actionKey}"`, 'u'),
      `${actionKey} must keep a stable action slot`
    )
  }

  assert.doesNotMatch(source, /canPostActive\s*&&\s*\(!activeSelectedRow/u)
  assert.doesNotMatch(
    source,
    /canCreateProductionRework\s*&&\s*\(!activeSelectedRow/u
  )
  assert.doesNotMatch(
    source,
    /canCreateSingleReconciliation\s*&&\s*\(!activeSelectedRow/u
  )
  assert.doesNotMatch(
    source,
    /canViewOutsourcingPayable\s*&&\s*\(!activeSelectedRow/u
  )
  assert.doesNotMatch(source, /selectedIsProductionReworkCandidate/u)
  assert.doesNotMatch(source, /selectedIsSingleReconciliationCandidate/u)
  assert.doesNotMatch(source, /selectedIsOutsourcingPayableCandidate/u)
})

test('按权限从应收应付定位收付款，选中操作栏不重复来源', () => {
  assert.match(source, /canOpenDocument\(BUSINESS_ROUTE_PATHS\.financePayments, 'finance\.payment\.read'\)/u)
  assert.match(source, /canOpenDocument\(BUSINESS_ROUTE_PATHS\.inventory, 'warehouse\.inventory\.read'\)/u)
  assert.match(source, /routeWithQuery\(BUSINESS_ROUTE_PATHS\.financePayments, \{ finance_fact_id: activeSelectedRow\.id \}\)/u)
  assert.doesNotMatch(source, /businessSourceRouteFor|'sales-order': relatedDocumentRoute/u)
  assert.match(
    source,
    /const hasRelatedCapability = relatedMenuItems\.length > 0/u
  )
  assert.match(source, /\{relatedActionAvailability\.visible \? \(/u)
  assert.match(source, /productionReworkProgressAvailability\.visible/u)
  assert.match(source, /outsourcingPayableViewAvailability\.visible/u)
})

test('生产订单筛选使用本域枚举，定位按页面类型命名，退仓回执只在获准点击时跳转', () => {
  const raw = readRawSource(new URL('./OperationalFactsPage.jsx', import.meta.url), 'utf8')
  const wip = readRawSource(new URL('../api/productionWipApi.mjs', import.meta.url), 'utf8')
  assert.match(wip, /status !== ProductionOrderStatus\.RELEASED/u)
  assert.match(raw, /selectedProcessOrderID\s*\? \[await getProductionWip\(selectedProcessOrderID, \{ signal \}\)\]\s*: await listReleasedProductionWip\(\{ signal \}\)/u)
  assert.doesNotMatch(raw, /listProductionOrders\(|lastPreferredProcessOrderID/u)
  assert.doesNotMatch(raw, /StockReservationStatus\.RELEASED/u)
  assert.match(raw, /已定位.*factTypeLabel\(activeFinanceFactType/u)
  assert.match(raw, /canOpenRelatedPath\(BUSINESS_ROUTE_PATHS\.productionProgress\) && \(\s*<Button onClick=.*returnReceipt\.id/u)
  const success = raw.slice(raw.indexOf('setReturnReceipt(fact)'), raw.indexOf('/>', raw.indexOf('setReturnReceipt(fact)')))
  assert.match(success, /loadRows\(\)/u)
  assert.doesNotMatch(success, /navigate\(/u)
})
