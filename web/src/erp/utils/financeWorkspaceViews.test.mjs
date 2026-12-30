import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getFinanceWorkspaceViews,
  financeAccountPage,
  resolveFinanceWorkspaceView,
} from './financeWorkspaceViews.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'

import { purchaseInvoiceAccess } from './purchaseInvoiceAccess.mjs'

const profileFor = (permissions) => ({
  permissions,
  effective_session: { actions: permissions },
})
const fullProfile = {
  ...profileFor(Object.values(PermissionCode)),
  is_super_admin: true,
}
const keys = (moduleKey, profile = fullProfile) =>
  getFinanceWorkspaceViews(moduleKey, profile).map((view) => view.value)

test('按往来类型组织对账、账款调整和采购核对，收付款只保留资金记录', () => {
  assert.deepEqual(keys('finance-payments'), ['payments'])
  assert.deepEqual(keys('receivables'), ['list', 'due', 'records', 'statement', 'credits'])
  assert.deepEqual(keys('payables'), [
    'list', 'due', 'records', 'invoice-checks', 'statement', 'source-adjustments', 'credits',
  ])
})

test('仅对账读取权限不加载账款、调整、期间对账、三单核对和收付款', () => {
  const profile = profileFor(['finance.reconciliation.read'])
  assert.deepEqual(keys('receivables', profile), ['records'])
  assert.deepEqual(keys('payables', profile), ['records'])
  assert.deepEqual(keys('finance-payments', profile), [])
  for (const key of ['receivables', 'payables', 'finance-payments']) {
    assert.deepEqual(keys(key, profileFor([])), [])
  }
})

test('仅开放收付款页面时不接收其他页视图，采购差额必须具备全部来源权限', () => {
  const profile = profileFor(['finance.payment.read', 'finance.payable.read', 'customer.read'])
  assert.deepEqual(keys('finance-payments', profile), ['payments'])
  assert.deepEqual(keys('payables', profile), ['list', 'due', 'credits'])
  assert.deepEqual(keys('receivables', profile), [])
  const sources = ['finance.payment.read', 'finance.payable.read', 'purchase.receipt.read',
    'purchase.return.read', 'purchase.receipt.adjustment.read']
  for (const missing of sources) {
    assert.equal(keys('payables', profileFor(sources.filter((key) => key !== missing))).includes('source-adjustments'), false)
  }
})

test('期间对账只读取当前业务对象，缺少该对象档案、账款或资金权限时隐藏', () => {
  for (const [key, read, party] of [
    ['receivables', 'finance.receivable.read', 'customer.read'],
    ['payables', 'finance.payable.read', 'supplier.read'],
  ]) {
    const actions = [read, party, 'finance.payment.read']
    assert.equal(keys(key, profileFor(actions)).includes('statement'), true)
    for (const missing of actions) {
      const scope = profileFor(actions.filter((item) => item !== missing))
      assert.equal(keys(key, scope).includes('statement'), false)
    }
  }
})

test('只恢复当前可用视图，来源定位优先于上次选择，显式单笔核对可定位', () => {
  const views = getFinanceWorkspaceViews('receivables', fullProfile)
  assert.equal(resolveFinanceWorkspaceView({ views, savedView: 'invoice-checks' }), 'list')
  assert.equal(resolveFinanceWorkspaceView({ views, savedView: 'statement', hasRecordContext: true }), 'list')
  assert.equal(resolveFinanceWorkspaceView({ views, requestedView: 'records', hasRecordContext: true }), 'records')
  assert.equal(resolveFinanceWorkspaceView({
    views: [{ value: 'records' }], requestedView: 'statement', savedView: 'statement',
  }), 'records')
  assert.equal(resolveFinanceWorkspaceView({ views: [], requestedView: 'records' }), undefined)
  assert.equal(resolveFinanceWorkspaceView({
    views: [{ value: 'records' }], hasRecordContext: true,
  }), undefined)
  assert.equal(resolveFinanceWorkspaceView({
    views: [{ value: 'records' }], requestedView: 'records', hasRecordContext: true,
  }), 'records')
})

test('往来类型先于分页与计数，切换状态后导出仍限于相同一方', () => {
  const rows = [
    { id: 1, counterparty_type: 'CUSTOMER', status: 'DRAFT' },
    { id: 2, counterparty_type: 'SUPPLIER', status: 'POSTED' },
    { id: 3, counterparty_type: 'CUSTOMER', status: 'POSTED' },
  ]
  const matches = (row) => row.counterparty_type === 'CUSTOMER'
  const page = financeAccountPage(rows, matches, { offset: 1, limit: 1 })
  assert.equal(page.total, 2)
  assert.deepEqual(page.status_counts, { DRAFT: 1, POSTED: 1 })
  assert.deepEqual(page.rows, [rows[2]])
  assert.deepEqual(financeAccountPage(rows, matches, { status: 'POSTED' }).rows, page.rows)
})

test('对账与采购共用原发票权限，收货、采购、应付、发票缺一不可', () => {
  const read = ['finance.reconciliation.read', 'finance.invoice.read', 'finance.payable.read', 'purchase.order.read', 'purchase.receipt.read']
  assert.ok(keys('payables', profileFor(read)).includes('invoice-checks'))
  assert.equal(purchaseInvoiceAccess(profileFor(read)).save, false)
  assert.equal(purchaseInvoiceAccess(profileFor([...read, 'finance.invoice.confirm'])).save, true)
  for (const missing of read) {
    const profile = profileFor(read.filter((item) => item !== missing))
    const views = getFinanceWorkspaceViews('payables', profile)
    assert.equal(views.some((item) => item.value === 'invoice-checks'), false)
    assert.equal(resolveFinanceWorkspaceView({ views, requestedView: 'invoice-checks' }), missing === 'finance.payable.read' ? 'records' : 'list')
  }
})
