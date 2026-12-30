import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'
import { canReadProductionExceptionDecisions } from '../utils/productionRecordViews.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./WorkflowBusinessModulePage.jsx', import.meta.url)),
  'utf8'
)
const productionExceptionPanel = readFileSync(
  fileURLToPath(
    new URL(
      '../components/production-exceptions/ProductionExceptionDecisionPanel.jsx',
      import.meta.url
    )
  ),
  'utf8'
)
const operationalFactsPage = readFileSync(
  fileURLToPath(new URL('./OperationalFactsPage.jsx', import.meta.url)),
  'utf8'
)
const businessListToolbarActions = readFileSync(
  fileURLToPath(
    new URL(
      '../components/business-list/BusinessListToolbarActions.jsx',
      import.meta.url
    )
  ),
  'utf8'
)

test('workflow business page consumes the dashboard source keyword without mutating business data', () => {
  assert.match(source, /useSearchParams/u)
  assert.match(source, /searchParams\.get\('link_keyword'\)/u)
  assert.match(source, /useBusinessPageState\(\s*`keyword:\$\{linkedKeyword\}`,\s*linkedKeyword/u)
  assert.match(source, /linkedKeywordRef\s*=\s*useRef\(linkedKeyword\)/u)
  assert.match(
    source,
    /if \(linkedKeywordRef\.current === linkedKeyword\) return/u
  )
  assert.match(source, /setKeyword\(linkedKeyword\)/u)
  assert.match(source, /formatWorkflowTaskSource/u)
  assert.doesNotMatch(
    source,
    /link_keyword[\s\S]{0,120}(create|update|complete)/u
  )
})

test('production navigation is owned by the persistent module header with no nested approval queue', () => {
  const layout = readFileSync(new URL('../components/production-records/ProductionRecordsLayout.jsx', import.meta.url), 'utf8')
  assert.match(layout, /productionRecordsWorkspace:\s*true/u)
  assert.doesNotMatch(layout, /ProductionRecordsNavigation|PageHeaderCard/u)
  assert.match(layout, /<Suspense[\s\S]*<Outlet/u)
  assert.doesNotMatch(productionExceptionPanel, /tableHeader/u)
  assert.doesNotMatch(operationalFactsPage, /setHeaderStats/u)
})

test('ordinary workflow pages keep the module title without persistent helper tags', () => {
  assert.match(
    source,
    /title=\{moduleItem\.title\}/u
  )
  assert.doesNotMatch(source, /业务处理分开完成/u)
})

test('workflow business page delegates filters and pagination to list_tasks', () => {
  assert.match(source, /buildWorkflowBusinessTaskQuery/u)
  assert.match(source, /taskGroup:\s*config\.taskGroup/u)
  assert.match(source, /keyword,/u)
  assert.match(source, /status,/u)
  assert.match(source, /ownerRoleKey,/u)
  assert.match(source, /dueFrom:\s*toUnixStartSeconds\(dueFrom\)/u)
  assert.match(source, /dueTo:\s*toUnixSeconds\(dueTo\)/u)
  assert.match(source, /pagination,/u)
  assert.match(source, /setTotal\(page\.total\)/u)
  assert.match(source, /createBusinessTablePagination/u)
  assert.doesNotMatch(source, /limit:\s*200/u)
  assert.doesNotMatch(source, /const filteredTasks/u)
})

test('workflow business page resets page filters and recovers an emptied tail page', () => {
  assert.match(
    source,
    /reconcileWorkflowBusinessTaskPage\([\s\S]*pageState\.shouldRetreat[\s\S]*current:\s*pageState\.current/u
  )
  assert.match(
    source,
    /setKeyword\(value\)[\s\S]{0,120}resetBusinessPaginationCurrent\(setPagination\)/u
  )
  assert.match(
    source,
    /setStatus\(value\)[\s\S]{0,120}resetBusinessPaginationCurrent\(setPagination\)/u
  )
  assert.match(
    source,
    /setOwnerRoleKey\(value\)[\s\S]{0,120}resetBusinessPaginationCurrent\(setPagination\)/u
  )
  assert.match(
    source,
    /onRangeChange=\{\(from, to\) => \{\s*setDueFrom\(from\)\s*setDueTo\(to\)\s*resetBusinessPaginationCurrent\(setPagination\)/u
  )
})

test('workflow business pages guard their initial task list with workflow task read', () => {
  assert.match(
    source,
    /hasActionPermission\(\s*adminProfile,\s*'workflow\.task\.read'\s*\)/u
  )
  assert.match(
    source,
    /if \(!config \|\| !canReadWorkflowTasks\) \{[\s\S]*setTasks\(\[\]\)[\s\S]*return false/u
  )
})

test('workflow business module keeps stable task actions while submitting exact process decisions', () => {
  assert.match(source, /SelectionClearAction/u)
  assert.match(source, /workflowActionDisabledReason/u)
  assert.doesNotMatch(source, /shouldShowWorkflowAction/u)
  for (const actionKey of [
    'workflow-task-details',
    'workflow-task-block',
    'workflow-task-reject',
    'workflow-task-resume',
    'workflow-task-urge',
    'workflow-task-attachments',
  ]) {
    assert.match(
      source,
      new RegExp(
        `['"]data-business-action-key['"]?:?\\s*['"]${actionKey}['"]|data-business-action-key="${actionKey}"`,
        'u'
      ),
      `${actionKey} must keep a stable task action slot`
    )
  }
  assert.match(source, /authorized: canCompleteWorkflowTasks, approval: false, label: '完成任务', key: 'workflow-task-complete'/u)
  assert.match(source, /authorized: canApproveAnyTask, approval: true, label: '审批通过', key: 'workflow-task-approve'/u)
  assert.match(source, /data-business-action-key=\{key\}/u)
  assert.match(source, /hasActionPermission\(adminProfile, getWorkflowTaskActionPermission\(mode, selectedTask\)\)/u)
  assert.match(source, /\{canUpdateWorkflowTasks \? \(/u)
  assert.match(source, /\{canRejectWorkflowTasks \? \(/u)
  assert.match(source, /isWorkflowProcessDecisionTask/u)
  assert.match(source, /process_decision/u)
  assert.match(source, /getWorkflowTaskProcessContext/u)
  assert.match(source, /getWorkflowProcessDecisionApprovalForm/u)
  assert.match(source, /buildWorkflowProcessDecision/u)
  assert.match(source, /requireWorkflowProcessDecisionSubmission/u)
  assert.match(source, /taskReasonProcessDecisionReady/u)
  assert.match(source, /workflowProcessDecisionAllowsApprovedQuantity/u)
  assert.match(source, /系统不会按任务名称或页面入口猜测审批字段/u)
  assert.doesNotMatch(source, /workflowTaskAllowsApprovedQuantity/u)
  assert.doesNotMatch(source, /ProcessRecoveryWorkbench/u)
})

test('production exception decision reads expose only real decision-list permissions', () => {
  for (const permission of [
    'pmc.risk.read',
    'production.fact.read',
    'production.exception.submit',
    'production.exception.approve',
  ]) {
    assert.equal(canReadProductionExceptionDecisions({
      permissions: [permission], effective_session: { actions: [permission] },
    }), true)
  }
  assert.equal(canReadProductionExceptionDecisions({ permissions: ['quality.inspection.read'] }), false)
  assert.match(
    productionExceptionPanel,
    /if \(!canRead\) \{[\s\S]*setRows\(\[\]\)[\s\S]*return \[\][\s\S]*listProductionExceptions/u
  )
  assert.match(
    productionExceptionPanel,
    /listProductionExceptions\([\s\S]*signal: request\.signal/u
  )
  assert.match(productionExceptionPanel, /isRpcAbortError/u)
})

test('production exception applications use server-backed filters and a selected-record action bar', () => {
  assert.match(productionExceptionPanel, /<BusinessOperationPanel/u)
  assert.match(productionExceptionPanel, /<SelectionActionBar/u)
  assert.match(productionExceptionPanel, /<SelectionClearAction/u)
  assert.match(productionExceptionPanel, /aria-label="异常类型"/u)
  assert.match(productionExceptionPanel, /aria-label="异常审批状态"/u)
  assert.match(productionExceptionPanel, /aria-label="业务状态"/u)
  assert.match(productionExceptionPanel, /buildProductionExceptionListQuery/u)
  assert.match(productionExceptionPanel, /decisionType:\s*decisionTypeFilter/u)
  assert.match(productionExceptionPanel, /handlingStatus,/u)
  assert.match(productionExceptionPanel, /executionStatus:\s*executionStatusFilter/u)
  assert.match(productionExceptionPanel, /productionOrderID:/u)
  assert.match(productionExceptionPanel, /createBusinessTablePagination/u)
  assert.match(productionExceptionPanel, /requireProductionExceptionRecord/u)
  for (const actionLabel of [
    '核对审批流',
    '核对并撤回',
    '确认执行',
    '确认冲正',
    '撤销额度',
  ]) {
    assert.match(productionExceptionPanel, new RegExp(actionLabel, 'u'))
  }
  assert.doesNotMatch(productionExceptionPanel, /title:\s*'办理'|去任务中心审批|navigate\(['"]\/erp\/task-board/u)
  assert.match(productionExceptionPanel, /<BusinessSearchInput\s+value=\{keyword\}/u)
  assert.match(productionExceptionPanel, /BUSINESS_SEARCH_SCOPES\.production_exception/u)
  assert.match(productionExceptionPanel, /keyword,/u)
})

test('production exception tabs keep column order controls without exposing data export', () => {
  assert.match(businessListToolbarActions, /showExport = true/u)
  assert.match(
    businessListToolbarActions,
    /\.\.\.\(showExport \? \[\{[\s\S]*?key:\s*'export'[\s\S]*?导出筛选结果[\s\S]*?onClick:\s*onExport[\s\S]*?\}\] : \[\]\)/u
  )
  assert.match(
    productionExceptionPanel,
    /moduleKey:\s*'production-exceptions-decisions'/u
  )
  assert.match(
    productionExceptionPanel,
    /<BusinessListToolbarActions[\s\S]{0,180}showExport=\{false\}[\s\S]{0,180}onOpenColumnOrder=\{openColumnOrder\}/u
  )
  assert.match(productionExceptionPanel, /columns=\{tableColumns\}/u)
  assert.match(productionExceptionPanel, /\{columnOrderModal\}/u)
  assert.match(
    source,
    /<BusinessListToolbarActions[\s\S]{0,180}showExport=\{false\}[\s\S]{0,240}onOpenColumnOrder=\{openColumnOrder\}/u
  )
  assert.doesNotMatch(source, /exportDisabledReason=/u)
})

test('异常入口无权不读取，授权后仅刷新处置记录，保留原查询', async (t) => {
  const { createReactTestHarness } = await import('../../../scripts/test/reactRuntime.mjs')
  const ui = await createReactTestHarness(t)
  const { createElement: h } = await import('react')
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessPageContext } = await import('../hooks/useBusinessPageContext.js')
  const { default: Page } = await import('./ProductionExceptionsPage.jsx')
  const { JsonRpc } = await import('../../common/utils/jsonRpc.js')
  const calls = []
  t.mock.method(JsonRpc.prototype, 'call', async (method) => {
    calls.push(method)
    return { code: 0, data: { production_exceptions: [], total: 0 } }
  })
  let refresh
  const registerPageRefresh = (fn) => {
    refresh = fn
    return () => { refresh = null }
  }
  const render = (permissions) => {
    const adminProfile = { id: 7, permissions, effective_session: { actions: permissions } }
    const content = h(BusinessPageContext.Provider, { value: { adminProfile, registerPageRefresh } }, h(Page))
    return ui.render(h(MemoryRouter, { initialEntries: ['/erp/production/exceptions'] }, content))
  }
  await render([])
  assert.match(ui.container.textContent, /前往任务管理/u)
  assert.deepEqual(calls, [])
  await render(['production.exception.submit'])
  await ui.flush()
  assert.deepEqual(calls, ['list_production_exceptions'])
  await ui.act(async () => { assert.equal(await refresh(), true) })
  assert.deepEqual(calls, ['list_production_exceptions', 'list_production_exceptions'])
  await render([])
  assert.equal(refresh, null)
})
