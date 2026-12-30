import assert from 'node:assert/strict'
import test from 'node:test'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { TASK_BOARD_ROLE_OPTIONS } from './workflowTaskBoard.mjs'
import { documentTaskAccess, progressBoardAccess, progressBoardViews, progressTaskNavigation, scopeProgressBoardQuery } from './progressBoardAccess.mjs'

function profile(roles, permissions, effectiveRoles = roles) {
  return {
    id: 1,
    roles: roles.map((role_key) => ({ role_key })),
    permissions,
    effective_session: { roles: effectiveRoles, actions: permissions },
  }
}

test('task permission opens the document task grouping without granting a business progress view', () => {
  for (const { value } of TASK_BOARD_ROLE_OPTIONS) {
    const account = profile([value], [PermissionCode.WORKFLOW_TASK_READ])
    assert.deepEqual(documentTaskAccess(account).roles.map((role) => role.value), [value])
    for (const mobileRole of [undefined, value]) {
      assert.deepEqual(progressBoardViews(progressBoardAccess(account, mobileRole)), [])
    }
  }
  const narrowed = profile(['sales', 'finance'], [PermissionCode.WORKFLOW_TASK_READ], ['sales'])
  assert.deepEqual(documentTaskAccess(narrowed).roles.map(({ value }) => value), ['sales'])
})

test('sales and global views use separate source rights', () => {
  const permissions = [PermissionCode.WORKFLOW_TASK_READ, PermissionCode.SALES_ORDER_READ,
    PermissionCode.SALES_ORDER_ITEM_READ, PermissionCode.PMC_PLAN_READ,
    PermissionCode.FINANCE_RECEIVABLE_READ, PermissionCode.FIELD_FINANCE_SETTLEMENT_READ]
  const sales = progressBoardAccess(profile(['sales'], permissions))
  assert.deepEqual(progressBoardViews(sales).map((view) => view.value), ['orders'])
  const request = scopeProgressBoardQuery({ view: 'production', blocked_only: true, owner: '其他岗位', offset: 20 }, 'orders', sales)
  assert.equal(request.display, 'lines')
  assert.equal(request.blocked_only, false)
  assert.equal(request.owner, '')
  assert.equal(request.offset, 20)
  const boss = progressBoardAccess(profile(['boss'], [...permissions, PermissionCode.ERP_BUSINESS_DASHBOARD_READ]))
  assert.deepEqual(progressBoardViews(boss).map((view) => view.value), ['orders', 'production'])
})

test('cross-role follow-up requires both board and workflow supervision permission', () => {
  const read = PermissionCode.WORKFLOW_TASK_READ
  const supervise = PermissionCode.WORKFLOW_TASK_SUPERVISE
  const global = PermissionCode.ERP_BUSINESS_DASHBOARD_READ
  assert.equal(documentTaskAccess(profile(['boss'], [read, global])).supervise, false)
  assert.equal(documentTaskAccess(profile(['boss'], [read, supervise])).supervise, false)
  assert.equal(documentTaskAccess(profile(['boss'], [global, supervise])).supervise, false)
  const manager = profile(['boss'], [read, global, supervise])
  const access = documentTaskAccess(manager)
  assert.equal(access.supervise, true)
  assert.deepEqual(access.roles.map(({ value }) => value), ['boss'])
  const managerWithoutBusinessRole = documentTaskAccess(profile([], [read, global, supervise]))
  assert.equal(managerWithoutBusinessRole.supervise, true)
})

test('统计与进度的本单任务入口同时核对菜单、有效页面和任务权限', () => {
  const allowedMenuPaths = ['/erp/task-board']
  const account = profile(['sales'], [PermissionCode.WORKFLOW_TASK_READ])
  account.effective_session.pages = ['task-board']
  const source = { adminProfile: account, allowedMenuPaths }
  assert.equal(typeof progressTaskNavigation(source), 'function')
  let saved
  let target
  const taskHistory = { index: 7, read: () => ({ filter: 'right' }), write: (state) => { saved = state } }
  const navigate = (_, options) => { target = options.state }
  progressTaskNavigation({ ...source, taskHistory }, navigate, { current: { scrollTop: 93 } })(42, { rowID: 2 })
  assert.equal(saved.filter, 'right')
  assert.equal(saved.progressReturn.scrollTop, 93)
  assert.equal(saved.progressReturn.triggerKey, 'progress-tasks')
  assert.equal(target.progressOrigin.index, 7)
  assert.equal(progressTaskNavigation({ ...source, allowedMenuPaths: [] }), undefined)
  account.effective_session.pages = []
  assert.equal(progressTaskNavigation(source), undefined)
  account.effective_session.pages = ['task-board']
  account.effective_session.actions = []
  assert.equal(progressTaskNavigation(source), undefined)
})
