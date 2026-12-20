import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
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
        h(DevWorkspaceNavigation, null, h(Probe))
      )
    )
  )
  const click = async (el) => {
    assert(el)
    await ui.act(() => el.click())
    await ui.flush()
  }
  const filters = () => ui.container.querySelector('[role="group"][aria-label="任务清单筛选"]')
  const selectedOption = (label) => ui.container
    .querySelector(`[role="combobox"][aria-label="${label}"]`)
    ?.closest('.ant-select')
    .querySelector('.ant-select-selection-item, .ant-select-selection-placeholder')
    ?.textContent.trim()
  const tab = (text) => [...ui.container.querySelectorAll('[role="tab"]')]
    .find((item) => item.textContent.trim() === text)
  const choose = async (label, option) => {
    await ui.selectOption(label, option)
    assert.equal(selectedOption(label), option)
  }
  const clearSelect = async (label) => {
    const control = ui.container
      .querySelector(`[aria-label="${label}"][role="combobox"]`)
      .closest('.ant-select')
      .querySelector('.ant-select-clear')
    assert(control)
    await ui.act(() =>
      control.dispatchEvent(
        new ui.runtimeWindow.MouseEvent('mousedown', { bubbles: true })
      )
    )
    await ui.flush()
  }
  const button = (text, container = ui.container) =>
    [...container.querySelectorAll('button')].find(
      (el) => el.textContent.replace(/\s/gu, '') === text.replace(/\s/gu, '')
    )
  const go = (value) => ui.act(() => navigate(value))
  return {
    ...ui,
    click,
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
  assert.deepEqual(tabs.map((tab) => tab.textContent), ['任务清单', '岗位职责', '有效权限'])
  assert.deepEqual(tabs.map((tab) => tab.getAttribute('aria-selected')), ['true', 'false', 'false'])
  for (const tab of tabs.slice(0, 1)) {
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
    [...filters.querySelectorAll('[role="combobox"]')].map((control) => control.getAttribute('aria-label')),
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
  assert.equal(v.container.querySelector('[role="alert"]'), null)
  await v.click(v.container.querySelector('[data-row-key="sewing_execute"] button'))
  assert.equal(v.params().get('stage'), 'sewing_execute')
  await v.clearSelect('关联动作')
  assert.equal(v.params().get('action'), '')
  assert.equal(v.container.querySelector('[data-relation-action]'), null)
  assert(v.container.querySelector('[aria-label="关联动作"]'))
  const listTab = v.tab('任务清单')
  const listPanel = document.getElementById(listTab.getAttribute('aria-controls'))
  const savedSearch = v.params().toString()
  await v.click(v.button('通用办理规则'))
  assert.equal(listTab.getAttribute('aria-selected'), 'true')
  assert.equal(listPanel.firstElementChild.hidden, true)
  assert(v.container.querySelector('[aria-label="任务处理填写规则"]'))
  await v.click(listTab)
  assert.equal(listTab.getAttribute('aria-selected'), 'true')
  assert.equal(document.getElementById(listTab.getAttribute('aria-controls')) === listPanel, true)
  assert.equal(listPanel.firstElementChild.hidden, false)
  assert.equal(v.params().toString(), savedSearch)
  assert(v.container.querySelector('[data-task-detail]'))
  assert.equal(v.container.querySelector('.erp-dev-task-catalog'), null)
  assert.equal(v.container.querySelector('[data-relation-action]'), null)
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().get('view'), 'rules')
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().toString(), savedSearch)
  await v.go(`/__dev/task-handling?${savedSearch}`)
  await v.flush()
  assert.equal(v.container.querySelector('[data-relation-action]'), null)
})

test('任务协作只说明后端条件，审批动作明确属于对应办理事项', async (t) => {
  const v = await mount(t)
  const listTab = v.tab('任务清单')
  await v.click(v.button('通用办理规则'))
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
    assert(v.button(label), label)
  }
  for (const [role, label] of [
    ['PMC', '订单评审'],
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
          row.children[2]?.textContent.startsWith(role)
      )
    )
    assert(v.button(label))
    await v.go(`/__dev/task-handling?${v.params()}`)
    await v.flush()
    assert.equal(v.container.querySelector('[role="alert"]'), null)
    assert(v.button(label))
  }
  await v.clearSelect('办理岗位')
  assert.equal(v.params().has('role'), false)
  assert.equal(v.params().get('kind'), 'decision')
  assert(v.button('订单评审'))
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
  await v.click(v.button('订单评审'))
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
    [...v.container.querySelectorAll('button')].filter(
      (button) => button.textContent === '生产异常决策审批'
    ).length,
    1
  )
  await v.click(v.button('生产异常决策审批'))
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
  await v.click(v.button('通用办理规则'))
  await v.go('/__dev/task-handling?kind=missing')
  await v.flush()
  assert(v.container.querySelector('[role="alert"]'))
  await v.go(-1)
  await v.flush()
  assert.equal(v.params().get('view'), 'rules')
  assert.equal(v.container.querySelector('[role="tab"][aria-selected="true"]')?.textContent, '任务清单')
  assert(v.container.querySelector('[aria-label="任务处理填写规则"]'))
})
