import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')

function read(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8')
}

function listJSXFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) return listJSXFiles(entryPath)
    return entry.isFile() && entry.name.endsWith('.jsx') ? [entryPath] : []
  })
}

function occurrenceCount(source, token) {
  return source.split(token).length - 1
}

test('employee runtime does not expose QA-only evidence banners', () => {
  const employeeSource = listJSXFiles(path.join(repoRoot, 'web/src/erp'))
    .map((filePath) => readFileSync(filePath, 'utf8'))
    .join('\n')

  for (const forbiddenCopy of [
    '模拟展示数据',
    '仅用于界面检查',
    '不计入业务流程',
    '不计入流程闭环证据',
    '系统按任务状态、可用操作和关联入口生成',
  ]) {
    assert.doesNotMatch(employeeSource, new RegExp(forbiddenCopy, 'u'))
  }
})

test('routine task and help guidance use compact content instead of alerts', () => {
  const drawer = read(
    'web/src/erp/components/workflow/WorkflowTaskActionDrawer.jsx'
  )
  const handlingChain = read(
    'web/src/erp/components/workflow/WorkflowTaskHandlingChain.jsx'
  )
  const dashboard = read('web/src/erp/pages/DashboardPage.jsx')
  const pageHelp = read('web/src/erp/components/help/BusinessContextHelp.jsx')
  const taskDisplay = read('web/src/erp/utils/dashboardTaskDisplay.mjs')

  const processingHint = dashboard.slice(
    dashboard.indexOf('function TaskProcessingHint'),
    dashboard.indexOf('\nexport default function DashboardPage')
  )
  assert.doesNotMatch(processingHint, /<Alert|showIcon/u)
  assert.match(pageHelp, /<SupplementalHelp/u)
  assert.doesNotMatch(pageHelp, /<Alert|showIcon/u)
  assert.doesNotMatch(taskDisplay, /模拟任务批次/u)
  assert(occurrenceCount(drawer, '<Alert') <= 8)
  const information = read('web/src/erp/components/workflow/WorkflowTaskInformation.jsx')
  assert.match(drawer, /<WorkflowTaskInformation/u)
  assert.equal(occurrenceCount(information, '<WorkflowTaskHandlingChain'), 1)
  assert.doesNotMatch(drawer, /<WorkflowTaskHandlingChain/u)
  assert.match(handlingChain, /role="alert"/u)
  assert.match(handlingChain, /暂时无法读取任务处理链，请重新读取。/u)
  assert.match(drawer, /visibleActionModes\.length \? '选择处理方式' : secondaryActions\.length \? '请选择任务协作操作' : '办理资料'/u)
  const workspace = read('web/src/erp/components/workflow/WorkflowTaskBusinessWorkspace.jsx')
  assert.match(drawer, /const processingStatus =[\s\S]*readonlyReason \|\|[\s\S]*processingStatus=\{processingStatus\}/u)
  assert.match(information, /data-testid="workflow-task-processing-section"[\s\S]*status \|\| '等待责任岗位办理'/u)
  assert.doesNotMatch(workspace, /当前账号没有本次业务办理权限|<div hidden>\{businessPage\}/u)
  assert.match(workspace, /if \(sourceOnly\) return informationStatus \|\| businessPage/u)
})

test('high-density business surfaces keep only action-relevant alert volume', () => {
  const production = read(
    'web/src/erp/components/production-orders/ProductionRouteExecutionModal.jsx'
  )
  const permissionCenter = read('web/src/erp/pages/PermissionCenterPage.jsx')
  const shipment = read('web/src/erp/components/shipments/ShipmentEditor.jsx')
  const finance = read('web/src/erp/pages/FinancePaymentsPage.jsx')
  const financeViews = [
    'FinancePaymentEditor',
    'FinanceAllocationEditor',
    'FinancePaymentAdjustmentModals',
    'FinanceCreditEditor',
    'FinancePaymentDetails',
  ].map((name) => read(`web/src/erp/components/finance/${name}.jsx`))

  assert(occurrenceCount(production, '<Alert') <= 10)
  const permissionViews = [
    'PermissionAccessOverview',
    'PermissionChecklist',
    'RoleAssociatedAccounts',
  ].map((name) => read(`web/src/erp/components/permission-center/${name}.jsx`))
  assert(
    [permissionCenter, ...permissionViews].reduce(
      (total, view) => total + occurrenceCount(view, '<Alert'),
      0
    ) <= 15
  )
  assert(occurrenceCount(shipment, '<Alert') <= 1)
  assert(
    [finance, ...financeViews].reduce(
      (total, view) => total + occurrenceCount(view, '<Alert'),
      0
    ) <= 2
  )

  assert.match(production, /message="请先选择本次外发的材料/u)
  assert.match(
    read('web/src/erp/components/permission-center/PermissionAccessOverview.jsx'),
    /message="暂不能生成岗位菜单"/u
  )
  assert.match(shipment, /message="最终总净重未记录"/u)
  assert.match(finance, /invalidLink \? \(\s*<Result status="warning" title="收付款定位条件无效" extra=\{<Button onClick=\{clearLocation\}>清除定位/u)
  assert.match(financeViews[1], /message="当前没有可核销的应收或应付记录"/u)
})

test('DEV reference sections are readable and warnings and errors stay prominent', () => {
  const densityCSS = read(
    'web/src/dev-workbench/styles/dev-workbench-density.css'
  )
  const guidance = read(
    'web/src/dev-workbench/components/DevStaticGuidance.jsx'
  )
  const sectionCSS = read('web/src/dev-workbench/styles/dev-reading-section.css')
  assert.match(guidance, /<section className="erp-dev-reading-section erp-dev-static-guidance">/u)
  assert.doesNotMatch(guidance, /<Alert\b/u)
  assert.match(
    sectionCSS,
    /\) > h3\s*\{[\s\S]*?font-size: var\(--erp-font-body\);/u
  )
  assert.doesNotMatch(
    densityCSS,
    /:is\([^)]*\.ant-alert-warning[^)]*\)[\s\S]{0,120}display: none/u
  )
  assert.doesNotMatch(
    densityCSS,
    /:is\([^)]*\.ant-alert-error[^)]*\)[\s\S]{0,120}display: none/u
  )
})
