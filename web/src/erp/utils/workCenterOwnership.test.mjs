import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { progressBoardViews } from './progressBoardAccess.mjs'
import { TRACKING_VIEW_OPTIONS } from './workflowTrackingFilters.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const desk = 'pages/DashboardPage.jsx'
const home = 'pages/WorkbenchPage.jsx'
const board = 'pages/BusinessDashboardPage.jsx'
const flow = 'components/workflow/'
const progress = 'components/business-visualizations/'
const drawer = `${progress}BusinessProgressDrawer.jsx`
const trackingDrawer = `${flow}WorkflowTrackingDrawer.jsx`
const tracking = `${flow}WorkflowTrackingPanel.jsx`
const orderFlow = `${progress}OrderProcessTracking.jsx`
const workflowData = 'hooks/useWorkflowDashboardData.js'

// 约束清单的挂载点和取数边界。共用面板可以展示本单、本流程的上下文。
const owners = new Map(Object.entries({
  BusinessDashboardPage: ['router.jsx'],
  useBusinessStatistics: [home],
  useWorkflowDashboardData: [desk],
  DocumentTaskPanel: [desk],
  WorkflowTrackingPanel: [desk],
  WorkflowExceptionPanel: [desk, trackingDrawer],
  BusinessProgressDrawer: [board, home],
  OrderInlineProgress: [drawer],
  OrderProcessTracking: [drawer],
  ProgressRelatedTasks: [drawer, `${flow}LinkedDocumentTasks.jsx`],
  getWorkflowTaskBoard: [workflowData, 'hooks/useDesktopTaskCount.js', 'hooks/useWorkflowTaskAssignees.js'],
  getWorkflowTaskDocumentPage: [`${flow}DocumentTaskPanel.jsx`],
  getWorkflowWorkbench: [workflowData],
  listWorkflowExceptions: [`${flow}WorkflowExceptionPanel.jsx`],
  listWorkflowTracking: [tracking, orderFlow, `${flow}WorkflowSourceProgressButton.jsx`, `${flow}TrackingRelatedWork.jsx`],
  getWorkflowTracking: [trackingDrawer, `${flow}ProcessSubmissionReceipt.jsx`, `${flow}TrackingRelatedWork.jsx`, 'pages/AuditLogsPage.jsx'],
  listBusinessProgress: [board],
  getBusinessProgress: [drawer],
  listBusinessProgressTasks: [`${progress}ProgressRelatedTasks.jsx`],
}))

const raw = new Map()
for (const [domain, names] of Object.entries({
  workflow: ['GET_TASK_BOARD', 'GET_WORKBENCH', 'LIST_TRACKING', 'GET_TRACKING', 'LIST_EXCEPTIONS'],
  business: ['LIST_PROGRESS', 'GET_PROGRESS', 'LIST_PROGRESS_TASKS'],
})) {
  for (const name of names) {
    const owner = domain === 'workflow' ? 'api/workflowApi.mjs' : 'api/businessProgressApi.mjs'
    raw.set(name, owner)
    raw.set(RpcMethod[domain][name], owner)
  }
}

function walk(node, accept) {
  if (!node?.type) return
  accept(node)
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach((child) => walk(child, accept))
    else if (value?.type) walk(value, accept)
  }
}

const relevant = new RegExp([...owners.keys(), ...raw.keys(), 'WorkflowTrackingDetailPane', 'workflowApi', 'businessProgressApi'].join('|'), 'u')

const required = {
  [desk]: ['WorkflowTrackingPanel', 'WorkflowExceptionPanel', 'DocumentTaskPanel'],
  'router.jsx': ['BusinessDashboardPage', 'WorkbenchPage'],
  [home]: ['BusinessProgressDrawer'],
  [board]: ['BusinessProgressDrawer'],
  [drawer]: ['OrderInlineProgress', 'OrderProcessTracking', 'ProgressRelatedTasks'],
  [tracking]: ['WorkflowTrackingDetailPane'],
  [orderFlow]: ['WorkflowTrackingDetailPane'],
}

function inspect(file, source) {
  if (file !== home && !required[file] && !relevant.test(source)) return []
  const plugins = file.endsWith('.ts') ? ['typescript'] : file.endsWith('.tsx') ? ['jsx', 'typescript'] : ['jsx']
  const tree = parse(source, { sourceType: 'module', plugins })
  const errors = []
  const fail = (node, text) => errors.push(`${file}:${node.loc.start.line} ${text}`)
  const names = new Map()
  for (const node of tree.program.body) {
    if (node.type !== 'ImportDeclaration') continue
    for (const spec of node.specifiers) {
      const name = spec.imported?.name || path.parse(node.source.value).name
      names.set(spec.local.name, name)
      if (owners.has(name) && !owners.get(name).includes(file)) fail(node, `${name} 请复用 ${owners.get(name).join('、')}`)
    }
  }
  const mounted = new Set()
  let taskTabs
  walk(tree.program, (node) => {
    if (node.type === 'JSXOpeningElement') {
      const name = names.get(node.name.name) || node.name.name
      if (owners.has(name) && !owners.get(name).includes(file)) fail(node, `${name} 重复挂载`)
      if ((owners.has(name) || required[file]?.includes(name)) && mounted.has(name) && !(file === trackingDrawer && name === 'WorkflowExceptionPanel')) fail(node, `${name} 同页重复挂载`)
      mounted.add(name)
    }
    if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
      const name = node.computed ? node.property.value : node.property.name
      if (owners.has(name) && !owners.get(name).includes(file)) fail(node, `${name} 不能另建查询`)
    }
    const key = node.type === 'StringLiteral' ? node.value : node.type === 'Identifier' ? node.name : null
    if (raw.has(key) && raw.get(key) !== file) fail(node, `${key} 不得绕过共用接口`)
    if (file === home && ['MemberExpression', 'OptionalMemberExpression', 'ObjectProperty'].includes(node.type)) {
      const property = node.property || node.key
      if ((property.name || property.value) === 'items') fail(node, '业务汇总只组合授权面板')
    }
    if (file === desk && node.type === 'VariableDeclarator' && node.id.name === 'TASK_BOARD_SCOPE_OPTIONS') {
      const options = node.init.type === 'CallExpression' ? node.init.arguments[0] : node.init
      taskTabs = options.elements?.map((item) => item.properties?.find((p) => p.key?.name === 'value')?.value.value)
    }
  })
  if (file === desk && taskTabs?.join() !== 'todo,approval,risk,all,flow,exceptions') errors.push('任务管理固定六项，风险任务与异常事件分别查询')
  for (const name of required[file] || []) {
    if (!mounted.has(name)) errors.push(`${file} 缺少共用组件 ${name}`)
  }
  return errors
}

test('工作中心的任务、流程、异常和业务进度只在对应入口组织完整清单', () => {
  assert.deepEqual(TRACKING_VIEW_OPTIONS.map((item) => item.value), ['flow', 'exceptions'])
  assert.deepEqual(progressBoardViews({ global: true, sales: true, production: true }).map((item) => item.value), ['orders', 'production'])
  const files = globSync('**/*.{js,jsx,mjs,tsx,ts}', { cwd: root, exclude: ['mobile/**', '**/*.test.*', '**/*.generated.*'] })
  for (const file of [home, ...Object.keys(required)]) assert.ok(files.includes(file), `未检查 ${file}`)
  const failures = files.flatMap((file) => inspect(file, readFileSync(path.join(root, file), 'utf8')))
  assert.deepEqual(failures, [], `工作中心职责冲突，请查《交互设计说明》\n${failures.join('\n')}`)
})

test('反例能拦住清单别名、绕开组件直接取数、概览预览和复制的详情', () => {
  const view = readFileSync(path.join(root, home), 'utf8')
  for (const source of [
    "import { listWorkflowTracking as read } from '../api/workflowApi.mjs'",
    "import Extra from './WorkflowTrackingPanel.jsx'; const view = <Extra />",
    "rpc.call('get_task_board', {})",
    'rpc.call(RpcMethod.workflow.LIST_TRACKING, {})',
    "import { getWorkflowWorkbench } from '../api/workflowApi.mjs'",
    'const rows = page.items.map(toRow)',
  ]) assert.ok(inspect(home, `${view}\n${source}`).length, source)
  assert.doesNotMatch(view, /WorkbenchTaskCounts|desktopTodoCount/u)
  assert.match(view, /useBusinessStatistics\(\{/u)
  assert.doesNotMatch(readFileSync(path.join(root, board), 'utf8'), /useBusinessStatistics/u)
  const dashboard = readFileSync(path.join(root, desk), 'utf8')
  assert.ok(inspect(desk, dashboard.replace("value: 'all'", "value: 'all' }, { value: 'task'")).some((error) => error.includes('任务管理')))
  const text = readFileSync(path.join(root, orderFlow), 'utf8')
  assert.ok(inspect(orderFlow, text.replace('<WorkflowTrackingDetailPane', '<CopiedFlow')).some((error) => error.includes('缺少共用组件')))
})
