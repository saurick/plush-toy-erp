import assert from 'node:assert/strict'
import test from 'node:test'

import { readContractSource } from '../../../scripts/test/publicContractSource.mjs'

function read(relativePath) {
  return readContractSource(new URL(relativePath, import.meta.url), 'utf8')
}

test('formal workflow action surfaces use a synchronous task-level in-flight guard', () => {
  const surfaces = [
    '../pages/DashboardPage.jsx',
    '../pages/WorkflowBusinessModulePage.jsx',
    '../mobile/hooks/useMobileRoleTaskActions.js',
    '../components/workflow/useSourceOrderWorkflowActions.mjs',
  ]

  for (const path of surfaces) {
    const source = read(path)
    assert.match(
      source,
      /createTaskMutationInFlightGuard/u,
      `${path} must initialize the shared synchronous guard`
    )
    assert.match(source, /\.acquire\(/u, `${path} must acquire before submit`)
    assert.match(source, /\.release\(/u, `${path} must release in finally`)
    assert.match(
      source,
      /task:\$\{/u,
      `${path} must lock all actions for the same task`
    )
    assert.match(
      source,
      /const\s+\w*[Ll]ease\s*=[\s\S]*?\.acquire\([\s\S]*?if\s*\(!\w*[Ll]ease\)\s*return[\s\S]*?finally\s*\{[\s\S]*?\.release\(\w*[Ll]ease\)/u,
      `${path} must acquire before awaiting and release the same lease in finally`
    )
  }

  assert.doesNotMatch(
    read('../mobile/hooks/useMobileRoleTaskActions.js'),
    /actionInFlightTaskIDsRef/u
  )
})

test('formal workflow action surfaces submit only canonical payload fields', () => {
  const dashboard = read('../pages/DashboardPage.jsx')
  const desktopTaskAction = read('../utils/desktopWorkflowTaskAction.mjs')
  const workflowPage = read('../pages/WorkflowBusinessModulePage.jsx')
  const mobile = read('../mobile/hooks/useMobileRoleTaskActions.js')
  const sourceOrderActions = read(
    '../components/workflow/useSourceOrderWorkflowActions.mjs'
  )

  assert.match(dashboard, /buildDesktopWorkflowTaskActionParams/u)
  assert.match(desktopTaskAction, /surfaceKey = 'desktop_task_board'/u)
  assert.match(desktopTaskAction, /surface_key: surfaceKey/u)
  assert.doesNotMatch(desktopTaskAction, /desktop_task_board_action/u)
  assert.match(workflowPage, /surface_key:\s*'workflow_business_module'/u)
  assert.doesNotMatch(workflowPage, /workflow_page_(?:action|scope)/u)
  assert.match(mobile, /buildMobileTaskActionPayload/u)
  assert.doesNotMatch(mobile, /evidenceText|updateEvidenceText/u)
  assert.doesNotMatch(
    mobile,
    /mobile_role_key|mobile_action_(?:key|recorded_at|role_key)|(?:approval|qc|shipment_release|receivable|invoice|payable|reconciliation)_result/u
  )
  assert.doesNotMatch(
    sourceOrderActions,
    /purchase_order_page_action|outsourcing_order_page_action/u
  )
})

test('workflow task callers own a frozen user-intent attempt store', () => {
  for (const path of [
    '../pages/DashboardPage.jsx',
    '../pages/WorkflowBusinessModulePage.jsx',
    '../mobile/hooks/useMobileRoleTaskActions.js',
    '../components/workflow/useSourceOrderWorkflowActions.mjs',
  ]) {
    const source = read(path)
    const runPattern = path.includes('useMobileRoleTaskActions')
      ? /const mutationAttempts = access\.attempts[\s\S]*?mutationAttempts\.run/u
      : /mutationAttemptsRef\.current\.run/u
    assert.match(
      source,
      /createTaskMutationAttemptStore/u,
      `${path} must create a user-intent attempt store`
    )
    assert.match(
      source,
      runPattern,
      `${path} must route task mutations through the frozen attempt`
    )
    assert.match(
      source,
      /verifyNewWorkflowTaskMutationAttempt/u,
      `${path} must bypass repeated preflight only for an exact retained attempt`
    )
  }
})

test('workflow task request IDs stay cryptographically strong on non-secure HTTP targets', () => {
  const mutationSource = read('../utils/workflowTaskMutation.mjs')
  const secureSource = read('../utils/mutationAttempt.mjs')
  assert.match(mutationSource, /secureMutationUUID/u)
  assert.match(secureSource, /cryptoProvider\?\.randomUUID/u)
  assert.match(secureSource, /cryptoProvider\?\.getRandomValues/u)
  assert.doesNotMatch(secureSource, /Math\.random/u)
})

test('workflow browser and simulated closure fixtures submit idempotency keys', () => {
  const styleScenario = read(
    '../../../scripts/style-l1/dashboardTaskScenarios.mjs'
  )
  const simulatedClosure = read(
    '../../../../scripts/qa/mobile-workflow-simulated-closure.mjs'
  )
  assert.match(styleScenario, /style-l1-dashboard-conflict/u)
  assert.match(simulatedClosure, /mobile-workflow-closure:/u)
})

test('workflow mocks support mobile role reads and the bounded workbench projection', () => {
  for (const path of [
    '../../mocks/jsonRpcMockServer.js',
    '../../../scripts/style-l1/factRpcMocks.mjs',
  ]) {
    const source = read(path)
    assert.match(source, /['"]list_role_tasks['"]/u)
    assert.match(source, /['"]list_workbench_role_tasks['"]/u)
    assert.match(source, /['"]get_workbench['"]/u)
    assert.match(
      source,
      /'workflow\.task\.read'[\s\S]{0,320}\['get_workbench', 'list_workbench_role_tasks'\]\.includes\(method\)[\s\S]{0,240}'erp\.workbench\.read'/u
    )
  }
})

test('workflow mocks enforce the formal task mutation contract', () => {
  for (const path of [
    '../../mocks/jsonRpcMockServer.js',
    '../../../scripts/style-l1/factRpcMocks.mjs',
  ]) {
    const source = read(path)
    assert.match(source, /requireWorkflowTaskMutationParams/u)
    assert.doesNotMatch(source, /params\.task_id\s*\|\|\s*params\.id/u)
    assert.doesNotMatch(source, /params\.action_key\s*\|\|\s*params\.action/u)
    assert.doesNotMatch(source, /params\.action\s*\|\|\s*['"]urge_task/u)
  }
})
