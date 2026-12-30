import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { ROLE_DISPLAY_NAMES } from '../../erp/utils/roleKeys.mjs'
import {
  TASK_HANDLING_ROWS,
  TASK_HANDLING_PAGE_SIZE,
  buildTaskHandlingRows,
  taskHandlingActions,
  validateTaskHandlingSearch,
  patchTaskHandlingSearch,
} from '../config/devTaskHandling.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'

async function mount(t, url = '/__dev/task-handling') {
  const ui = await createReactTestHarness(t)
  const { default: SidePanelLayout } = await import('../../common/components/layout/SidePanelLayout.jsx')
  const { default: Page } = await import('./DevTaskHandlingPage.jsx')
  const { DevWorkspaceNavigation } = await import('../components/DevPageNav.jsx')
  const { ERPThemeProvider } = await import('../../common/theme/erpTheme.jsx')
  let location
  let navigate
  function Probe() {
    location = useLocation()
    navigate = useNavigate()
    return h(Page)
  }
  await ui.render(
    h(
      MemoryRouter,
      {
        initialEntries: [url],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      h(
        ERPThemeProvider,
        { browserStorageKey: 'task-handling-test-theme' },
        h(DevWorkspaceNavigation, null, h(SidePanelLayout, { documentFlow: true }, h(Probe)))
      )
    )
  )
  const click = async (el) => {
    assert(el)
    await ui.act(() => el.click())
    await ui.flush()
  }
  const filters = () => ui.container.querySelector('[role="group"][aria-label="任务清单筛选"]')
  const trigger = (label) => document.querySelector(`button[aria-label^="${label}："]`)
  const selectedOption = (label) => trigger(label)?.textContent.trim()
  const tab = (text) => [...ui.container.querySelectorAll('[role="tab"]')]
    .find((item) => item.textContent.trim() === text)
  const choose = async (label, option) => {
    await click(trigger(label))
    const group = document.querySelector(`[role="group"][aria-label="${label}"]`)
    assert(group, label)
    await click([...group.querySelectorAll('button')].find((item) => item.textContent.trim() === option))
    assert.equal(selectedOption(label), option)
  }
  const clearSelect = (label) => choose(label, {
    手机支持: '全部手机范围',
    办理岗位: '全部岗位',
    关联动作: '选择关联动作',
  }[label])
  const button = (text, container = ui.container) =>
    [...container.querySelectorAll('button')].find(
      (el) => el.textContent.replace(/\s/gu, '') === text.replace(/\s/gu, '')
    )
  const go = (value) => ui.act(() => navigate(value))
  return {
    ...ui,
    click,
    entry: (label) => [...ui.container.querySelectorAll('tr[data-task-entry]')]
      .find((row) => row.cells[0].firstChild.textContent === label),
    choose,
    clearSelect,
    button,
    filters,
    selectedOption,
    tab,
    go,
    params: () => new URLSearchParams(location.search),
  }
}

test('任务清单直接显示三组筛选，组合筛选、清空和历史导航恢复时保留页头', async (t) => {
  const v = await mount(t)
  const header = v.container.querySelector('.erp-dev-task-handling__header')
  const toolbar = header.querySelector('.erp-dev-page-header__navigation [role="tablist"]')
  const tabs = [...toolbar.querySelectorAll('[role="tab"]')]
  const main = v.container.querySelector('main')
  assert.equal(v.container.querySelectorAll('[aria-label="岗位与任务视图"][role="tablist"]').length, 1)
  assert.equal(main.querySelector('[role="tablist"]'), null)
  assert.deepEqual(tabs.map((tab) => tab.textContent), ['任务清单', '任务流', '通用办理规则', '岗位职责', '有效权限'])
  assert.deepEqual(tabs.map((tab) => tab.getAttribute('aria-selected')), ['true', 'false', 'false', 'false', 'false'])
  for (const tab of tabs.slice(0, 3)) {
    const panel = document.getElementById(tab.getAttribute('aria-controls'))
    assert.equal(toolbar.contains(tab), true)
    assert.equal(main.contains(panel), true)
    assert.equal(panel.getAttribute('role'), 'tabpanel')
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
    assert.equal(panel.hidden, tab.getAttribute('aria-selected') !== 'true')
  }
  assert.doesNotMatch(v.container.textContent, /场景原型|演练任务|重置演练/u)
  const filters = v.filters()
  assert.deepEqual(
    [...filters.querySelectorAll('button[data-picker="fixed"]')].map((control) => control.getAttribute('aria-label').split('：')[0]),
    ['办理岗位', '办理类型', '手机支持']
  )
  assert.equal(Boolean(v.button('筛选')), false)
  assert.equal(Boolean(v.button('收起', filters)), false)
  const clear = v.button('清空筛选', filters)
  assert.equal(clear.disabled, true)
  await v.choose('办理岗位', '业务')
  assert.equal(v.params().get('role'), 'sales')
  assert.equal(clear.disabled, false)
  assert.equal(v.container.querySelector('[role="alert"]'), null)
  await v.choose('办理类型', '单据与明细编辑')
  await v.choose('手机支持', '仅查看')
  assert.deepEqual(
    ['办理岗位', '办理类型', '手机支持'].map(v.selectedOption),
    ['业务', '单据与明细编辑', '仅查看']
  )
  assert.equal(v.container.querySelector('[role="alert"]'), null)
  await v.clearSelect('手机支持')
  assert.equal(v.params().has('mobile'), false)
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().get('mobile'), 'desktop')
  assert.equal(v.selectedOption('手机支持'), '仅查看')
  await v.go(1)
  await v.flush()
  assert.equal(v.params().has('mobile'), false)
  assert.equal(v.selectedOption('手机支持'), '全部手机范围')
  assert.equal(
    v.container.querySelector('.erp-dev-task-handling__header') === header,
    true
  )
  await v.choose('手机支持', '仅查看')
  assert.equal(clear.disabled, false)
  await v.click(clear)
  assert.equal(clear.disabled, true)
  assert.equal(document.activeElement === filters, true)
  assert.equal(v.params().has('role'), false)
  assert.equal(v.params().has('kind'), false)
  assert.equal(v.params().has('mobile'), false)
  assert.deepEqual(
    ['办理岗位', '办理类型', '手机支持'].map(v.selectedOption),
    ['全部岗位', '全部类型', '全部手机范围']
  )
  assert.equal(
    v.container.querySelectorAll('.erp-dev-task-catalog .ant-table-row').length,
    TASK_HANDLING_PAGE_SIZE
  )
})

test('有筛选的独立深链直接打开，动作清空不回选且保留环节', async (t) => {
  const v = await mount(
    t,
    '/__dev/task-handling?role=production&kind=authoring&mobile=desktop'
  )
  assert.equal(Boolean(v.container.querySelector('[role="alert"]')), false)
  await v.click(v.container.querySelector('tr[data-task-entry="sewing_execute"]'))
  assert.equal(v.params().get('stage'), 'sewing_execute')
  await v.clearSelect('关联动作')
  assert.equal(v.params().get('action'), '')
  assert.equal(Boolean(v.container.querySelector('[data-relation-action]')), false)
  assert.equal(v.selectedOption('关联动作'), '选择关联动作')
  const listTab = v.tab('任务清单')
  const listPanel = document.getElementById(listTab.getAttribute('aria-controls'))
  const savedSearch = v.params().toString()
  const rulesTab = v.tab('通用办理规则')
  assert.equal(Boolean(v.button('通用办理规则')), false)
  await v.click(rulesTab)
  assert.equal(rulesTab.getAttribute('aria-selected'), 'true')
  assert.equal(listTab.getAttribute('aria-selected'), 'false')
  assert.equal(listPanel.hidden, true)
  const rulesPanel = document.getElementById(rulesTab.getAttribute('aria-controls'))
  assert.equal(rulesPanel.getAttribute('aria-labelledby'), rulesTab.id)
  assert.equal(rulesPanel.hidden, false)
  const examples = rulesPanel.querySelector('[data-workbench-area="operations"][aria-label="通用办理规则操作"]')
  assert(examples)
  assert.match(examples.textContent, /本岗视角/u)
  const reading = rulesPanel.querySelector('[data-workbench-area="content"]')
  assert(reading)
  assert.equal(reading.querySelectorAll('.erp-diagram-view-controls [aria-label="查看图形规范"]').length, 1)
  assert(reading.querySelector('.erp-diagram-canvas .erp-business-formulas__chart > svg[viewBox]'))
  const badge = reading.querySelector('[data-workbench-heading] button[data-formula-codes]')
  assert.equal(reading.querySelectorAll('button[data-formula-codes]').length, 1)
  assert.equal(badge.textContent, '守恒公式')
  await v.click(badge)
  const formulas = document.getElementById(badge.getAttribute('aria-controls'))
  assert.equal(formulas.querySelector('a[href]'), null)
  const choices = [...formulas.querySelectorAll('[aria-label="切换公式图解"] label')]
  assert.deepEqual(choices.map((choice) => choice.textContent.trim()), ['W01', 'W02', 'W03', 'W04'])
  for (const choice of choices) {
    await v.click(choice)
    assert.equal(formulas.querySelectorAll('[data-ref-code]').length, 1)
    assert.equal(formulas.querySelector('[data-ref-code]').dataset.refCode, choice.textContent.trim())
    assert.equal(formulas.querySelectorAll('svg.erp-formula-mini-svg').length, 1)
    assert.equal(badge.getAttribute('aria-pressed'), 'true')
    if (choice.textContent.trim() === 'W03') {
      assert.match(formulas.textContent, /W03 任务总数守恒.*total = todo \+ history/su)
    }
  }
  assert.match(formulas.textContent, /overdue <= risk/u)
  await v.click(badge)
  assert.deepEqual([...reading.querySelectorAll('button, input, select, [role="tablist"]')]
    .filter((control) => control !== badge && !control.closest('.erp-diagram-view-controls'))
    .map((control) => control.getAttribute('aria-label') || control.tagName), [])
  assert.doesNotMatch(rulesPanel.textContent, /筛选全部办理合同|返回任务清单/u)
  assert.equal(examples.querySelectorAll('[role="tablist"]').length, 1)
  assert.equal(reading.querySelector('table'), null)
  await v.click(v.tab('协作与填写要求'))
  assert(reading.querySelector('[aria-label="任务处理填写规则"]'))
  assert.equal(reading.querySelector('.erp-diagram-canvas'), null)
  await v.click(v.tab('任务数量守恒'))
  assert(reading.querySelector('.erp-diagram-canvas'))
  assert.equal(reading.querySelector('table'), null)
  await v.click(listTab)
  assert.equal(listTab.getAttribute('aria-selected'), 'true')
  assert.equal(document.getElementById(listTab.getAttribute('aria-controls')) === listPanel, true)
  assert.equal(listPanel.hidden, false)
  assert.equal(rulesPanel.hidden, true)
  assert.equal(v.params().toString(), savedSearch)
  assert(v.container.querySelector('[data-task-detail]'))
  assert(v.container.querySelector('.erp-dev-task-catalog tr[data-task-entry="sewing_execute"][aria-selected="true"]'))
  assert.equal(Boolean(v.container.querySelector('[data-relation-action]')), false)
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().get('view'), 'rules')
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().toString(), savedSearch)
  await v.go(`/__dev/task-handling?${savedSearch}`)
  await v.flush()
  assert.equal(Boolean(v.container.querySelector('[data-relation-action]')), false)
})

test('通用办理规则随清单筛选和历史回退恢复子页签，独立入口仍显示守恒规则', async (t) => {
  const v = await mount(t)
  const selected = (label) => assert.equal(v.tab(label).getAttribute('aria-selected'), 'true')
  await v.click(v.tab('通用办理规则'))
  selected('任务数量守恒')
  await v.click(v.tab('协作与填写要求'))
  assert.equal(v.params().toString(), 'view=rules')
  await v.click(v.tab('任务清单'))
  await v.choose('办理岗位', '业务')
  await v.click(v.tab('通用办理规则'))
  selected('协作与填写要求')
  assert(v.container.querySelector('[aria-label="任务处理填写规则"]'))
  await v.click(v.tab('任务数量守恒'))
  await v.go(-1)
  await v.flush()
  selected('任务清单')
  assert.equal(v.params().get('role'), 'sales')
  await v.go(-2)
  await v.flush()
  selected('协作与填写要求')
  await v.go('/__dev/task-handling?view=rules')
  await v.flush()
  selected('任务数量守恒')
})

test('任务协作只说明后端条件，审批动作明确属于对应办理事项', async (t) => {
  const v = await mount(t)
  const listTab = v.tab('任务清单')
  await v.click(v.tab('通用办理规则'))
  await v.click(v.tab('协作与填写要求'))
  const conditions = v.container.querySelector('[aria-label="通用任务协作条件"]')
  assert.deepEqual([...conditions.querySelectorAll('dt')].map((node) => node.textContent), ['标记任务受阻', '解除任务阻塞', '转交任务', '催办任务'])
  assert.equal(conditions.querySelector('button'), null, 'the workbench never grants live task operations')
  assert.match(conditions.textContent, /任务处于受阻状态.*后端允许改派.*不能代为办理/su)
  await v.click(listTab)
  await v.choose('办理类型', '审核决策')
  const approval = v.container.querySelector('[data-row-key="process/sales_order_acceptance/order_approval"]')
  assert.match(approval.textContent, /审批通过 \/ 审批退回/u)
  assert.doesNotMatch(approval.textContent, /标记任务受阻/u)
  const material = v.container.querySelector('[data-row-key="source/sales_order/finance_review"]')
  assert.match(material.textContent, /批准并生成采购订单 \/ 确认退回工程/u)
})

test('非法、重复和跨环节动作参数停止显示，清空不是字符串 undefined', () => {
  for (const query of [
    'role=no-such-role',
    'role=sales&role=finance',
    'page=0',
    'page=2&page=3',
    'surprise=1',
    'stage=engineering_data&action=wrong',
    'tab=preview',
    'tab=matrix',
    'scene=bom',
    'identity=handler',
    'condition=ready',
    'device=mobile',
  ]) {
    assert(
      validateTaskHandlingSearch(
        new URLSearchParams(query),
        DEV_FLOW_STATE_CATALOG
      )
    )
  }
  const params = patchTaskHandlingSearch(
    new URLSearchParams('role=sales&action=selected'),
    { role: undefined, action: '' }
  )
  assert.equal(params.has('role'), false)
  assert.equal(params.get('action'), '')
  assert.equal(params.toString().includes('undefined'), false)
})

test('审核清单展示具体事项及办理岗位，岗位和类型组合筛选可刷新恢复', async (t) => {
  const v = await mount(t, '/__dev/task-handling?kind=decision')
  assert.match(v.container.textContent, /办理岗位/)
  assert.ok(v.container.querySelector('table[aria-label="岗位办理事项清单"]'))
  const filters = v.filters()
  assert.match(filters.querySelector('[role="status"]').textContent, /^\d+ \/ 63 项$/u)
  assert.doesNotMatch(filters.textContent, /岗位职责矩阵/u)
  const help = filters.querySelector('button[aria-label="查看办理入口统计说明"]')
  await v.click(help)
  const explanation = document.getElementById(help.getAttribute('aria-controls'))
  assert.match(explanation.textContent, /63 项办理入口.*岗位职责矩阵.*60 项，另 3 项按任务分派/u)
  assert.match(explanation.textContent, /审批岗位以生效配置和任务分派为准/u)
  await v.click(help)
  for (const label of [
    '订单审批',
    '订单评审',
    '采购订单审批',
    '出货财务审批',
    '收付款审批',
    '人工库存调整审批',
    '老板审核用料',
    '另一位财务复核',
  ]) {
    assert(v.entry(label), label)
  }
  for (const [role, label] of [
    [ROLE_DISPLAY_NAMES.pmc, '订单评审'],
    ['财务', '出货财务审批'],
    ['老板', '订单审批'],
  ]) {
    await v.choose('办理岗位', role)
    const dataRows = [...v.container.querySelectorAll('.erp-dev-task-catalog .ant-table-row')]
    assert(dataRows.length > 0)
    assert(
      dataRows.every(
        (row) =>
          row.querySelector('[data-col="roles"]')?.textContent.startsWith(role) ||
          row.children[1]?.textContent.startsWith(role)
      )
    )
    assert(v.entry(label))
    await v.go(`/__dev/task-handling?${v.params()}`)
    await v.flush()
    assert.equal(v.container.querySelector('[role="alert"]'), null)
    assert(v.entry(label))
  }
  await v.clearSelect('办理岗位')
  assert.equal(v.params().has('role'), false)
  assert.equal(v.params().get('kind'), 'decision')
  assert(v.entry('订单评审'))
})

test('审批事项和默认岗位来自正式节点，流程变体去重且不能遗漏固定两级用料审核', () => {
  for (const definition of DEV_FLOW_STATE_CATALOG.processDefinitions) {
    for (const node of definition.nodes.filter(
      (item) => item.type === 'approval'
    )) {
      const rows = TASK_HANDLING_ROWS.filter((row) =>
        row.processRefs?.some(
          (ref) =>
            ref.definition.key === definition.key && ref.node.key === node.key
        )
      )
      assert(rows.length > 0, `${definition.key}/${node.key}`)
      assert(
        rows.every((row) => row.kind === 'decision' && row.mobile === 'full')
      )
    }
  }
  assert.equal(
    TASK_HANDLING_ROWS.filter(
      (row) => row.key === 'process/sales_order_acceptance/order_approval'
    ).length,
    1
  )
  for (const substep of ['boss_review', 'finance_review']) {
    const key = `source/sales_order/${substep}`
    const row = TASK_HANDLING_ROWS.find((item) => item.key === key)
    assert.equal(row.kind, 'decision')
    assert.equal(taskHandlingActions(DEV_FLOW_STATE_CATALOG, key).length, 2)
  }
  const changed = {
    ...DEV_FLOW_STATE_CATALOG,
    processDefinitions: DEV_FLOW_STATE_CATALOG.processDefinitions.map(
      (definition) => ({
        ...definition,
        nodes: definition.nodes.map((node) =>
          node.key === 'order_approval'
            ? { ...node, ownerPool: 'finance' }
            : node
        ),
      })
    ),
  }
  const row = buildTaskHandlingRows(changed).find(
    (item) => item.key === 'process/sales_order_acceptance/order_approval'
  )
  assert.deepEqual(
    row.roleKeys,
    ['finance'],
    '读取节点责任，不能按订单审批名称写死老板'
  )
})

test('PMC 评审展开只显示本节点责任、权限和真实后继，刷新保留节点', async (t) => {
  const v = await mount(t, '/__dev/task-handling?kind=decision&role=pmc')
  await v.click(v.entry('订单评审'))
  const facts = v.container.querySelector('[aria-label="当前任务节点"]')
  assert(facts)
  assert.match(facts.textContent, /PMC/)
  assert.match(facts.textContent, /完成.*任务/)
  assert.doesNotMatch(facts.textContent, /老板|生效销售订单/)
  assert.equal(v.container.querySelector('[data-relation-action]'), null)
  assert.deepEqual(
    taskHandlingActions(
      DEV_FLOW_STATE_CATALOG,
      'process/sales_order_acceptance/order_review'
    ),
    []
  )
  await v.go(`/__dev/task-handling?${v.params()}`)
  await v.flush()
  assert(v.container.querySelector('[aria-label="当前任务节点"]'))
})

test('同一生产异常审批合并一项并保留适用工序，不按显示名称合并不同节点', () => {
  const rows = TASK_HANDLING_ROWS.filter(
    (row) => row.label === '生产异常决策审批'
  )
  assert.equal(rows.length, 1)
  const [row] = rows
  assert.deepEqual(row.roleKeys, ['boss'])
  assert.equal(row.group, '适用：裁片、车缝、手工')
  assert.equal(
    row.key,
    'process/production_exception_approval/production_exception_decision_approval'
  )
  assert.equal(
    validateTaskHandlingSearch(
      new URLSearchParams({ kind: 'decision', role: 'boss', stage: row.key }),
      DEV_FLOW_STATE_CATALOG
    ),
    ''
  )
  const changed = {
    ...DEV_FLOW_STATE_CATALOG,
    processDefinitions: DEV_FLOW_STATE_CATALOG.processDefinitions.map(
      (definition) => ({
        ...definition,
        nodes: definition.nodes.map((node) =>
          node.key === 'purchase_order_approval'
            ? { ...node, label: row.label }
            : node
        ),
      })
    ),
  }
  const sameLabel = buildTaskHandlingRows(changed).filter(
    (item) => item.label === row.label
  )
  assert.equal(sameLabel.length, 2)
  assert.equal(new Set(sameLabel.map((item) => item.key)).size, 2)
})

test('合并后的异常审批可展开与刷新，岗位筛选保留适用范围', async (t) => {
  const v = await mount(t, '/__dev/task-handling?kind=decision&role=boss')
  assert.equal(
    v.container.querySelectorAll('tr[data-task-entry="process/production_exception_approval/production_exception_decision_approval"]').length,
    1
  )
  await v.click(v.entry('生产异常决策审批'))
  assert.match(v.container.textContent, /适用：裁片、车缝、手工/)
  assert(v.container.querySelector('[aria-label="当前任务节点"]'))
  await v.go(`/__dev/task-handling?${v.params()}`)
  await v.flush()
  assert.equal(v.container.querySelector('[role="alert"]'), null)
  assert(v.container.querySelector('[aria-label="当前任务节点"]'))
})

test('已移除的演示参数可恢复任务清单，回退保留先前视图', async (t) => {
  const v = await mount(
    t,
    '/__dev/task-handling?tab=preview&scene=bom&identity=handler&condition=ready'
  )
  assert(v.container.querySelector('[role="alert"]'))
  assert.equal(v.container.querySelectorAll('[aria-label="岗位与任务视图"][role="tablist"]').length, 1)
  assert.equal(v.container.querySelector('[role="tabpanel"]'), null)
  await v.click(v.button('重新选择'))
  assert.equal(v.params().toString(), '')
  assert.equal(v.container.querySelector('[role="alert"]'), null)
  assert.equal(v.container.querySelector('[role="tab"][aria-selected="true"]')?.textContent, '任务清单')
  assert.equal(
    v.container.querySelectorAll('.erp-dev-task-catalog .ant-table-row').length,
    TASK_HANDLING_PAGE_SIZE
  )
  await v.click(v.tab('通用办理规则'))
  await v.go('/__dev/task-handling?kind=missing')
  await v.flush()
  assert(v.container.querySelector('[role="alert"]'))
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().get('view'), 'rules')
  assert.equal(v.container.querySelector('[role="tab"][aria-selected="true"]')?.textContent, '通用办理规则')
  assert.equal(v.tab('任务数量守恒').getAttribute('aria-selected'), 'true')
  await v.click(v.tab('协作与填写要求'))
  assert(v.container.querySelector('[aria-label="任务处理填写规则"]'))
})

test('任务流按登记分支和变体取数，退回只到重新送审，目录覆盖每项一次', async () => {
  const { materialApprovalFlow, processRoutes, taskFlowGroups } = await import('../config/devTaskFlow.mjs')
  const choices = taskFlowGroups.flatMap((group) => group.options.map((option) => option.value))
  assert.deepEqual(choices.sort(), TASK_HANDLING_ROWS.map((row) => row.key).sort())
  const flow = materialApprovalFlow(DEV_FLOW_STATE_CATALOG)
  assert.deepEqual(flow.paths.map((edges) => edges.map((edge) => edge.to)), [
    ['boss_review', 'finance_review', 'purchase'],
    ['boss_review', 'revise', 'material_submit'],
    ['boss_review', 'finance_review', 'revise', 'material_submit'],
  ])
  for (const definition of DEV_FLOW_STATE_CATALOG.processDefinitions) {
    const routes = processRoutes(definition)
    assert.deepEqual(new Set(routes.flatMap((route) => route.edges)), new Set(definition.edges))
    for (const route of routes) {
      assert.equal(route.steps[0].key, definition.initial)
      assert.equal(route.steps.at(-1).type, 'end')
    }
    const start = definition.initial
    assert.deepEqual(processRoutes({ ...definition, edges: [...definition.edges, { from: start, to: start }] }), [])
    assert.deepEqual(processRoutes({ ...definition, edges: [{ from: start, to: 'missing' }] }), [])
  }
  assert.equal(validateTaskHandlingSearch(new URLSearchParams('view=flow&stage=engineering'), DEV_FLOW_STATE_CATALOG), '')
  assert(validateTaskHandlingSearch(new URLSearchParams('view=flow&view=rules'), DEV_FLOW_STATE_CATALOG))
})

test('任务流的事项与模拟路径共用顶部操作区，正文跟随退回路径', async (t) => {
  const v = await mount(t, '/__dev/task-handling?view=flow')
  const flow = v.container.querySelector('.erp-task-flow')
  assert.deepEqual([...flow.children].map((node) => node.dataset.workbenchArea), ['operations', 'content'])
  const [operations, content] = flow.children
  assert(operations.querySelector('#task-flow-step'))
  const paths = operations.querySelector('[aria-label="模拟审批路径"]')
  assert(paths)
  assert.equal(content.querySelector('[aria-label="模拟审批路径"]'), null)
  const reject = [...paths.querySelectorAll('label')].find((item) => item.textContent === '财务退回')
  await v.click(reject)
  assert.match(content.textContent, /退回时填写原因/u)
  assert.equal(content.querySelector('[aria-label="另一位财务复核"]')?.getAttribute('aria-pressed'), 'true')
})

test('没有正式路径的事项保留登记分工，返回清单保留原来的查询与选中行', async (t) => {
  const v = await mount(t, '/__dev/task-handling?stage=followup')
  assert.equal(v.button('查看任务流', document), undefined)
  await v.click(v.tab('任务流'))
  assert.equal(v.tab('任务流').getAttribute('aria-selected'), 'true')
  assert.match(v.container.querySelector('.erp-task-flow').textContent, /没有可核对的上下游连线/u)
  assert.equal(v.container.querySelector('.erp-task-pool'), null)
  await v.click(v.tab('任务清单'))
  assert.equal(v.params().toString(), 'stage=followup')
  assert.equal(v.container.querySelector('[data-task-entry="followup"]').getAttribute('aria-selected'), 'true')
})

test('任务流只定位到所选对象的正式规则，审批流程携带变体和节点', async () => {
  const { taskRuleObjects } = await import('../config/devTaskFlow.mjs')
  const { approvalDefinitionURL, stateRuleURL } = await import('./devFlowStateQuery.mjs')
  const keys = (context) => taskRuleObjects(DEV_FLOW_STATE_CATALOG, context).map((flow) => flow.key).sort()
  for (const node of ['boss_review', 'finance_review', 'revise']) {
    assert.deepEqual(keys({ stage: 'sales_order', node }), ['source.engineering_material_request', 'workflow.task'])
  }
  assert.deepEqual(keys({ stage: 'sales_order', node: 'purchase' }), ['source.purchase_order', 'workflow.task'])
  assert.deepEqual(keys({ stage: 'incoming_quality', node: 'inbound' }), ['fact.purchase_receipt', 'workflow.task'])
  assert.deepEqual(keys({ stage: 'incoming_quality', node: 'inspect' }), ['fact.quality_inspection', 'workflow.task'])
  assert.deepEqual(keys({}), ['workflow.task'])
  assert.equal(stateRuleURL('workflow.task'), '/__dev/business-rules?view=states&flow=workflow.task')
  for (const definition of DEV_FLOW_STATE_CATALOG.processDefinitions) {
    const objects = keys({ definition })
    assert.equal(objects.length, 2, definition.key)
    assert(objects.includes('workflow.task'))
    const url = new URL(approvalDefinitionURL(definition, definition.initial), 'http://localhost')
    assert.equal(url.pathname, '/__dev/business-rules')
    assert.equal(url.searchParams.get('view'), 'processes')
    assert.equal(url.searchParams.get('process'), definition.key)
    assert.equal(url.searchParams.get('process_node'), definition.initial)
    assert(!approvalDefinitionURL(definition).includes('process_node'))
  }
})
