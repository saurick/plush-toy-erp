import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopRouteRedirect } from './desktopRouteRedirect.mjs'

function resolve(url, profile, paths) {
  const location = new URL(url, 'https://erp.invalid')
  return desktopRouteRedirect(location, profile, paths)?.to
}

test('交付进度独立直达，仅旧经营统计书签转到业务汇总并保留定位', () => {
  assert.equal(resolve('/erp/business-dashboard'), undefined)
  assert.equal(resolve('/erp/business-dashboard?view=production'), undefined)
  assert.equal(resolve('/erp/business-dashboard?view=statistics&year=2026#sales'),
    '/erp/dashboard?year=2026&summary=statistics#sales')
  assert.equal(resolve('/erp/dashboard?summary=statistics'), undefined)
})

test('排产、异常和仓储书签只转一次，保留业务定位与锚点', () => {
  for (const [url, expected] of [
    ['/erp/production/scheduling', '/erp/task-board'],
    ['/erp/production/scheduling?task_id=12#detail', '/erp/task-board?task_id=12#detail'],
    ['/erp/production/exceptions?production_exception_id=8&display=list#record',
      '/erp/production/progress?production_exception_id=8&display=exceptions#record'],
    ['/erp/warehouse/outbound?warehouse_view=shipment&shipment_id=2',
      '/erp/warehouse/shipments?shipment_id=2'],
    ['/erp/warehouse/inbound?warehouse_view=process-return&production_order_id=3',
      '/erp/production/progress?production_order_id=3&display=process-return'],
  ]) {
    assert.equal(resolve(url), expected)
    assert.equal(resolve(expected), undefined)
  }
  for (const url of ['/erp/warehouse/outbound?warehouse_view=material-issue',
    '/erp/warehouse/inbound?warehouse_view=purchase', '/erp/warehouse/inbound?warehouse_view=shipment']) {
    assert.equal(resolve(url), undefined)
  }
})

test('单笔核对优先应收，按有效页面回落，明确供应来源只指向应付', () => {
  const old = '/erp/finance/reconciliation'
  const ar = '/erp/finance/receivables'
  const ap = '/erp/finance/payables'
  const payments = '/erp/finance/payments'
  const actions = ['finance.reconciliation.read']
  const profile = { permissions: actions, effective_session: { actions, pages: ['receivables', 'payables'] } }
  assert.equal(resolve(old, profile, [ar, ap]), `${ar}?finance_view=reconciliation`)
  assert.equal(resolve(old, profile, [ap]), `${ap}?finance_view=reconciliation`)
  assert.equal(resolve(old, profile, [payments]), payments)
  assert.equal(resolve(`${old}?workspace=invoice-checks&receipt_id=23`, profile, [ar, ap]),
    `${ap}?workspace=invoice-checks&receipt_id=23`)
  assert.equal(resolve(`${old}?counterparty_type=SUPPLIER&fact_id=7`, profile, [ap]),
    `${ap}?counterparty_type=SUPPLIER&fact_id=7&finance_view=reconciliation`)
})

test('重定向同步当前账号任务的目标，保留原任务返回路径', () => {
  const pathname = '/erp/production/exceptions'
  const navigation = { taskID: 4, adminID: 8, entryPath: pathname, returnPath: '/erp/task-board?mode=all' }
  const state = { workflowTaskNavigation: navigation, previousTab: 'approval' }
  const result = desktopRouteRedirect({ pathname, state }, { id: 8 })
  assert.equal(result.state.workflowTaskNavigation.entryPath, '/erp/production/progress?display=exceptions')
  assert.equal(result.state.workflowTaskNavigation.returnPath, navigation.returnPath)
  assert.equal(result.state.previousTab, 'approval')
  assert.equal(navigation.entryPath, pathname)
})
