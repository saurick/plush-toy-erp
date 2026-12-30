import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { ROLE_DISPLAY_NAMES } from '../../../erp/utils/roleKeys.mjs'
import { TASK_HANDLING_PAGE_SIZE, TASK_HANDLING_ROWS } from '../../config/devTaskHandling.mjs'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

async function mount(t) {
  const ui = await createReactTestHarness(t)
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const { default: Component } = await import('./TaskHandlingMatrix.jsx')
  let location
  let navigate
  function Probe() {
    location = useLocation()
    navigate = useNavigate()
    return h(Component, { businessCatalog: DEV_FLOW_STATE_CATALOG })
  }
  await ui.render(
    h(
      MemoryRouter,
      {
        initialEntries: ['/__dev/task-handling'],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      h(SidePanelLayout, { documentFlow: true }, h(Probe))
    )
  )
  const root = ui.container
  const click = async (el) => {
    assert(el)
    await ui.act(() => el.click())
    await ui.flush()
  }
  const button = (label, container = root) =>
    [...container.querySelectorAll('button')].find(
      (el) => el.textContent.replace(/\s/gu, '') === label.replace(/\s/gu, '')
    )
  const filters = () => root.querySelector('[role="group"][aria-label="任务清单筛选"]')
  const clearFilters = () => click(button('清空筛选', filters()))
  return {
    ui,
    root,
    click,
    entry: (label) => [...ui.container.querySelectorAll('tr[data-task-entry]')]
      .find((row) => row.cells[0].firstChild.textContent === label),
    button,
    back: () => ui.act(() => navigate(-1)),
    choose: async (name, label) => {
      await click(filters().querySelector(`button[aria-label^="${name}："]`))
      await click(button(label, document.querySelector(`[role="group"][aria-label="${name}"]`)))
    },
    clearFilters,
    params: () => new URLSearchParams(location.search),
  }
}

test('清空任务清单的筛选条件后保留所选事项和关联动作', async (t) => {
  const v = await mount(t)
  assert.match(
    v.root.querySelector('[role="status"]').textContent,
    new RegExp(`${TASK_HANDLING_ROWS.length}.*${TASK_HANDLING_ROWS.length}`)
  )
  await v.choose('办理类型', '单据与明细编辑')
  assert.equal(v.params().get('kind'), 'authoring')
  assert(v.root.querySelectorAll('.erp-dev-task-catalog .ant-table-row').length < TASK_HANDLING_ROWS.length)
  await v.click(v.root.querySelector('tr[data-task-entry="sewing_execute"]'))
  assert.equal(v.params().get('stage'), 'sewing_execute')
  const actions = v.root.querySelector(
    'button[aria-label^="关联动作："]'
  )
  assert(actions)
  await v.click(actions)
  const options = [...document.querySelectorAll('[role="group"][aria-label="关联动作"] button')]
  assert(options.length > 1)
  await v.click(options.at(-1))
  assert.equal(v.params().get('stage'), 'sewing_execute')
  const action = v.params().get('action')
  assert(action)
  assert(v.root.querySelector('[data-relation-action]'))
  await v.clearFilters()
  assert.equal(v.params().has('tab'), false)
  assert.equal(v.params().has('kind'), false)
  assert.equal(v.params().get('stage'), 'sewing_execute')
  assert.equal(v.params().get('action'), action)
  assert(v.root.querySelector('[data-relation-action]'))
  assert(v.root.querySelector('.erp-dev-task-catalog tr[data-task-entry="sewing_execute"][aria-selected="true"]'))
  assert(!v.button('返回任务清单'))
  await v.back()
  assert.equal(v.params().get('action'), action)
  await v.back()
  assert.equal(v.params().get('stage'), 'sewing_execute')
  await v.back()
  assert.equal(v.params().get('kind'), 'authoring')
  assert.equal(v.params().has('stage'), false)
  await v.clearFilters()
  assert.equal(
    v.root.querySelectorAll('.erp-dev-task-catalog .ant-table-row').length,
    TASK_HANDLING_PAGE_SIZE
  )
})

test('工程筛选直接说明编制、自动送审与审批交接，不出现订单审批或其他岗位动作', async (t) => {
  const v = await mount(t)
  await v.choose('办理岗位', '工程')
  const rows = [...v.root.querySelectorAll('.erp-dev-task-catalog .ant-table-row')]
  assert.equal(rows.length, 2)
  assert.match(v.root.textContent, /办理条件与输入.*结果与交接/u)
  assert(rows.every((row) => row.children[1]?.textContent === '工程'))
  assert.match(rows.find((row) => row.textContent.includes('工程资料修订与自动送审')).textContent,
    /修改原工程资料并点击“完成工程资料”.*自动送审.*退回后继续修订原资料.*老板审核.*另一位财务复核/u)
  assert.equal(v.entry('销售订单编制与提交'), undefined)
  assert.equal(v.entry('老板审核用料'), undefined)
  await v.click(v.entry('工程资料与 BOM'))
  assert.equal(v.root.querySelector('button[aria-label^="关联动作："]'), null, '单一工程动作直接显示')
  assert.match(v.root.querySelector('[data-relation-action]').textContent, /工程/)
  assert.doesNotMatch(v.root.querySelector('[data-relation-action]').textContent, /老板|财务/u)
})

test('岗位切换核对九岗位完整集合，清空后恢复固定执行和按任务分派事项', async (t) => {
  const v = await mount(t)
  for (const [key, label] of [
    ['sales', '业务'], ['engineering', '工程'], ['purchase', '采购'],
    ['warehouse', '仓库'], ['quality', '品质'], ['production', '生产经理'],
    ['finance', '财务'], ['pmc', ROLE_DISPLAY_NAMES.pmc], ['boss', '老板'],
  ]) {
    await v.choose('办理岗位', label)
    const expected = TASK_HANDLING_ROWS.filter((row) => row.roleKeys.includes(key)).map((row) => row.key)
    const readKeys = () => [...v.root.querySelectorAll('.erp-dev-task-catalog .ant-table-row')].map((row) => row.getAttribute('data-row-key'))
    const keys = readKeys()
    for (let page = 2; (page - 1) * TASK_HANDLING_PAGE_SIZE < expected.length; page += 1) {
      await v.click(v.root.querySelector(`.ant-pagination-item-${page}`))
      keys.push(...readKeys())
    }
    assert.deepEqual(keys, expected)
    assert(keys.length > 0, label)
    assert.equal(v.params().has('stage'), false)
  }
  await v.clearFilters()
  for (const label of ['收付款执行', '人工库存调整执行', '跟进任务']) {
    const index = TASK_HANDLING_ROWS.findIndex((row) => row.label === label)
    const page = Math.floor(index / TASK_HANDLING_PAGE_SIZE) + 1
    if (Number(v.params().get('page') || 1) !== page) await v.click(v.root.querySelector(`.ant-pagination-item-${page}`))
    assert(v.entry(label))
  }
  assert.match(v.entry('跟进任务').closest('tr').textContent, /按任务分派/)
})

test('清单持续挂载，分栏跟随选行、历史和分页，关闭后保留页码', async (t) => {
  const v = await mount(t)
  const table = v.root.querySelector('.erp-dev-task-catalog')
  const detail = () => v.root.querySelector('.app-side-target [data-task-detail]')
  const verify = (key) => {
    assert.equal(v.root.querySelector('.erp-dev-task-catalog') === table, true)
    assert.equal(v.params().get('stage'), key)
    assert.equal(detail()?.getAttribute('aria-label'), TASK_HANDLING_ROWS.find((row) => row.key === key)?.label)
    assert.equal(table.querySelector('tr[aria-expanded="true"]')?.dataset.taskEntry ?? null, key)
    if (key) assert(table.querySelector('tr[aria-expanded="true"][aria-selected="true"]'))
  }
  await v.click(v.entry('成品入库'))
  verify('finished_goods_inbound')
  await v.click(v.entry('工程资料与 BOM'))
  verify('engineering_data')
  await v.back()
  verify('finished_goods_inbound')
  await v.click(v.entry('成品检验').cells[2])
  verify('finished_goods_qc')
  await v.click(table.querySelector('.ant-pagination-next button'))
  verify(null)
  const entry = table.querySelector('tr[data-task-entry]')
  await v.click(entry)
  verify(entry.dataset.taskEntry)
  await v.click(v.root.querySelector('[aria-label="关闭办理条件"]'))
  verify(null)
  assert.equal(v.params().get('page'), '2')
})

test('整行查阅只提供一处示例，按实际登记区分动作、权限和未定位事项', async (t) => {
  const v = await mount(t)
  const table = v.root.querySelector('.erp-dev-task-catalog')
  assert.equal(table.querySelectorAll('input[type="radio"]').length, 0)
  assert.equal(v.button('查看办理条件'), undefined)
  await v.click(v.entry('成品检验'))
  const panel = v.root.querySelector('.app-side-target')
  assert.ok(v.button('含交互示例'))
  assert.deepEqual([...panel.querySelectorAll('[aria-label="事项详情"] [role="tab"]')].map((item) => item.textContent), ['分工契约', '交互示例'])
  await v.click(v.button('交互示例'))
  assert.equal(document.querySelector('.ant-modal'), null)
  await v.click(v.button('分工契约'))
  assert.match(panel.textContent, /手工完工后先送检，放行后才能收仓/u)
  assert.match(panel.textContent, /至少完成一项实检/u)
  assert.doesNotMatch(panel.textContent, /来料|电脑可完成本次办理/u)
  assert.equal(panel.querySelectorAll('h4').length, 0)
  await v.click(v.entry('成品返工'))
  assert.match(panel.textContent, /发起生产返工、确认返工记录/u)
  assert.equal(panel.querySelector('[data-relation-action]'), null)
  assert.equal(v.button('交互示例'), undefined)
  await v.click(v.entry('来料 IQC 检验'))
  assert.match(panel.textContent, /按实收数量记录检验结果/u)
  assert.match(panel.textContent, /至少完成一项实检/u)
  assert.doesNotMatch(panel.textContent, /手工完工|生产返工/u)
})
