import { act, createElement, Fragment, useState } from 'react'
import { createRoot } from 'react-dom/client'
import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { MessageChannel as NativeMessageChannel } from 'node:worker_threads'
import {
  registerJSXTestLoader,
  installTestDOM,
} from '../../../../scripts/test/reactRuntime.mjs'
import { resolveBusinessActionAvailability } from '../../utils/businessActionAvailability.mjs'

const dom = installTestDOM()
function installActionSpace(t, initialWidth = 420) {
  let availableWidth = initialWidth
  const { prototype } = dom.runtimeWindow.HTMLElement
  const originalRect = prototype.getBoundingClientRect
  prototype.getBoundingClientRect = function getActionRect() {
    let width
    if (this.matches('.erp-business-selection-action-bar__actions--responsive')) width = availableWidth
    else if (this.matches('.erp-business-selection-action-bar__measure-item')) {
      const count = this.querySelectorAll('.ant-btn').length
      width = count * 80 + Math.max(0, count - 1) * 8
    } else if (this.matches('.erp-business-selection-action-bar__measure .ant-btn')) width = 96
    return width === undefined ? originalRect.call(this) : new dom.runtimeWindow.DOMRect(0, 0, width, 32)
  }
  t.after(() => { prototype.getBoundingClientRect = originalRect })
  return (width) => {
    availableWidth = width
    dom.runtimeWindow.dispatchEvent(new dom.runtimeWindow.Event('resize'))
  }
}
const testChannels = []
globalThis.MessageChannel = class TestMessageChannel extends (
  NativeMessageChannel
) {
  constructor() {
    super()
    testChannels.push(this)
  }
}
registerJSXTestLoader()

test('low-frequency wrapped actions stay in the shared more menu on wide pages', async (t) => {
  installActionSpace(t, 1600)
  const [{ MemoryRouter, Routes, Route, Outlet }, { SelectionActionBar, BusinessActionTooltip }, { Button }] = await Promise.all([import('react-router-dom'), import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let returned = 0
  function Frame() { return createElement(Outlet, { context: {} }) }
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  await act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Routes, null, createElement(Route, { element: createElement(Frame) }, createElement(Route, { path: '*', element: createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Button, null, '查看入库结果'), createElement(BusinessActionTooltip, { disabled: false }, createElement(Button, { 'data-business-action-placement': 'more', onClick: () => { returned += 1 } }, '生成采购退货'))) }))))))
  assert.doesNotMatch(container.querySelector('.erp-business-selection-action-bar__compact-visible')?.textContent || '', /生成采购退货/u)
  const more = container.querySelector('.erp-business-selection-action-bar__compact-more')
  assert.ok(Boolean(more))
  await act(async () => more.click())
  const returnAction = [...document.querySelectorAll('.erp-business-selection-action-menu button')].find((button) => button.textContent.includes('生成采购退货'))
  assert.ok(Boolean(returnAction))
  await act(async () => returnAction.click())
  assert.equal(returned, 1)
})
after(() => {
  dom.restore()
  // rc-overflow 的浏览器调度通道在 Node 中需要显式释放句柄。
  for (const channel of testChannels) {
    channel.port1.close()
    channel.port2.close()
  }
  globalThis.MessageChannel = NativeMessageChannel
})

test('手机任务直接提供现场操作，来源编辑与查询留在电脑业务页', async (t) => {
  const [{ MemoryRouter, Routes, Route, Outlet }, { SelectionActionBar, BusinessActionTooltip, BusinessDataTable }, { Button }] = await Promise.all([
    import('react-router-dom'), import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let mobile = true
  let pending = true
  let editable = true
  let formEditing = false
  let editing = 0
  let collaboration = true
  let posted = 0
  let details = 0
  let secondaryClicks = 0
  const actionHost = document.createElement('div')
  document.body.appendChild(actionHost)
  function Frame() { return createElement(Outlet, { context: mobile ? { taskBusiness: { taskID: 31, actionHost, formEditing, device: 'mobile', collaborationExternal: true } } : {} }) }
  function Page() {
    return createElement(Fragment, null, createElement(SelectionActionBar, { selectedCount: 1 }, createElement(BusinessActionTooltip, { disabled: false }, createElement(Button, { 'data-business-action-key': 'view-details', onClick: () => { details += 1 } }, '查看详情')), pending && createElement(Button, { 'data-business-action-key': 'post', 'data-business-action-role': 'primary', onClick: () => { posted += 1 } }, '确认入库'), editable && createElement(Button, { 'data-business-action-role': 'edit', onClick: () => { editing += 1 } }, '编辑草稿'), collaboration && createElement(Button, { 'data-business-action-role': 'collaboration' }, '任务协作'), createElement(BusinessActionTooltip, { disabled: false }, createElement(Button, { 'data-business-action-role': 'related' }, '相关单据')), createElement(Button, { 'data-business-action-role': 'related' }, '查看返工进度'), createElement(Button, { 'data-business-action-group': 'query' }, '附件'), createElement(Button, { 'data-business-action-role': 'output' }, '打印'), createElement(Button, { 'data-business-action-role': 'secondary', onClick: () => { secondaryClicks += 1 } }, '查看关联批次')), createElement(BusinessDataTable, { rowKey: 'id', columns: [{ key: 'no', title: '单号', dataIndex: 'no' }], dataSource: [{ id: 91, no: 'PR-SIM-91' }], rowSelection: { type: 'radio', selectedRowKeys: [91] }, onOpenRecord: () => { details += 1 }, pagination: false }))
  }
  const render = () => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Routes, null, createElement(Route, { element: createElement(Frame) }, createElement(Route, { path: '*', element: createElement(Page) }))))))
  t.after(async () => { await act(async () => root.unmount()); container.remove(); actionHost.remove() })
  await render()
  assert.match(container.textContent, /PR-SIM-91/u)
  assert.doesNotMatch(container.textContent, /查看详情|查看完整单据/u)
  const post = [...actionHost.querySelectorAll('button')].find((button) => button.textContent === '确认入库')
  assert.ok(actionHost.querySelector('.erp-business-selection-action-bar__compact-visible > .erp-business-selection-action-bar__action-item'), '手机任务保留主动作的通栏布局入口')
  assert.equal(post.disabled, false)
  await act(async () => post.click())
  assert.equal(posted, 1)
  assert.equal(container.querySelector('.mobile-task-business-other-actions'), null, 'task actions do not create a second hidden operation page')
  assert.equal(editing, 0)
  assert.doesNotMatch(actionHost.textContent, /编辑草稿/u)
  assert.equal(actionHost.querySelector('.erp-business-selection-action-bar__compact-more'), null)
  assert.doesNotMatch(container.textContent + actionHost.textContent, /相关单据|查看返工进度|附\s*件|打\s*印|查看关联批次/u)
  formEditing = true
  await render()
  assert.equal(actionHost.querySelector('button'), null, 'the form footer replaces business actions while editing')
  assert.equal(container.querySelector('.mobile-task-business-other-actions'), null)
  formEditing = false
  pending = false
  editable = false
  await render()
  assert.equal(actionHost.textContent, '', 'the task host owns its authorized auxiliary actions')
  assert.doesNotMatch(actionHost.textContent, /确认入库|相关单据|查看返工进度|附\s*件/u)
  collaboration = false
  await render()
  assert.equal(actionHost.querySelector('.erp-business-selection-action-bar__compact-visible button'), null, '只剩辅助查询时不把它提升为手机主操作')
  assert.equal(details, 0)
  mobile = false
  await render()
  const detail = [...container.querySelectorAll('button')].find((button) => button.textContent === '查看详情')
  assert.ok(detail)
  await act(async () => detail.click())
  assert.equal(details, 1)
  const secondary = [...container.querySelectorAll('button')].find((button) => button.textContent === '查看关联批次')
  assert.ok(secondary)
  await act(async () => secondary.click())
  assert.equal(secondaryClicks, 1)
  assert.match(container.textContent, /相关单据/u)
  assert.match(container.textContent, /查看返工进度/u)
  assert.match(container.textContent, /附\s*件/u)
})

test('未选和清空时保留禁用操作，选中后按权限启用办理动作', async (t) => {
  const [
    { SelectionActionBar, SelectionClearAction, BusinessActionTooltip },
    { Button },
  ] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let selected = false
  let authorized = true
  let handled = 0
  const render = async () => {
    const state = resolveBusinessActionAvailability({ selected, authorized })
    await act(async () =>
      root.render(
        createElement(
          SelectionActionBar,
          { selectedCount: selected ? 1 : 0 },
          createElement(SelectionClearAction, {
            selectedCount: selected ? 1 : 0,
            onClear: () => {
              selected = false
            },
          }),
          createElement(
            BusinessActionTooltip,
            state,
            createElement(
              Button,
              {
                disabled: state.disabled,
                onClick: () => {
                  handled += 1
                },
              },
              '提交'
            )
          )
        )
      )
    )
  }
  const button = (label) =>
    [...container.querySelectorAll('button')].find(
      (node) => (node.getAttribute('aria-label') || node.textContent).replace(/\s+/gu, '') === label
    )
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  await render()
  assert.equal(container.querySelector('.erp-business-selection-action-bar').hidden, false)
  assert.equal(button('提交')?.disabled, true)
  assert.equal(Boolean(button('清空已选')), false)
  assert.equal(handled, 0)

  selected = true
  await render()
  assert.equal(button('提交')?.disabled, false)
  await act(async () => button('提交').click())
  assert.equal(handled, 1)
  await act(async () => button('清空已选').click())
  await render()
  assert.equal(button('提交')?.disabled, true)
  assert.equal(container.querySelector('.erp-business-selection-action-bar').hidden, false)
  assert.equal(Boolean(button('清空已选')), false)

  authorized = false
  await render()
  assert.equal(Boolean(button('提交')), false)
  assert.equal(Boolean(container.querySelector('[aria-label="当前记录操作"]')), false)
  selected = true
  await render()
  assert.equal(Boolean(button('提交')), false)
  assert.equal(handled, 1)
})

test('更多操作重新打开时使用最新选择状态', async (t) => {
  installActionSpace(t)
  const [{ SelectionActionBar, BusinessActionTooltip }, { Button }] =
    await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let selected = false
  let selectedID = 1
  let printedID = null
  const render = async () =>
    act(async () =>
      root.render(
        createElement(
          SelectionActionBar,
          { selectedCount: 1, selectedLabel: `订单 ${selectedID}` },
          [1, 2, 3, 4].map((index) =>
            createElement(Button, { key: index }, `主操作${index}`)
          ),
          createElement(
            BusinessActionTooltip,
            {
              disabled: !selected,
              disabledReason: '请先选择一条记录',
            },
            createElement(Button, { disabled: !selected, onClick: () => { printedID = selectedID } }, '加工合同打印')
          )
        )
      )
    )
  const more = () =>
    container.querySelector('.erp-business-selection-action-bar__compact-more')
  const menu = () =>
    document.querySelector('.erp-business-selection-action-menu')
  const printButton = () =>
    [...menu().querySelectorAll('button')].find(
      (node) => node.textContent.replace(/\s+/gu, '') === '加工合同打印'
    )
  const click = async (node) => {
    assert(node, '必须找到真实控件')
    await act(async () => node.click())
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  await render()
  await click(more())
  assert.equal(printButton().disabled, true)
  await click(more())

  selected = true
  selectedID = 2
  await render()
  await click(more())
  assert.equal(printButton().disabled, false)
  await click(printButton())
  assert.equal(printedID, 2)
  selectedID = 3
  await render()
  await click(more())
  await click(printButton())
  assert.equal(printedID, 3)
})

test('空间变大展开少量动作，变窄收纳，确认中不迁移触发按钮且权限变化不残留', async (t) => {
  const resize = installActionSpace(t, 240)
  const [{ SelectionActionBar }, { Button, Popconfirm, ConfigProvider }] = await Promise.all([
    import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let related = true
  let writable = true
  let handled = 0
  const render = () => act(async () => root.render(createElement(ConfigProvider, { theme: { token: { motion: false } } }, createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Button, { 'data-business-action-role': 'view' }, '查看明细'), related ? createElement(Button, { 'data-business-action-role': 'related' }, '相关单据') : null, writable ? createElement(Popconfirm, { title: '确认撤销测试出货？', okText: '确认撤销', cancelText: '保留出货', onConfirm: () => { handled += 1 } }, createElement(Button, { danger: true, 'data-business-action-role': 'danger' }, '撤销出货')) : null
    ))))
  const more = () => container.querySelector('.erp-business-selection-action-bar__compact-more')
  const button = (label) => [...document.querySelectorAll('button')].find((node) => node.textContent.replace(/\s+/gu, '') === label)
  const click = (node) => act(async () => { assert(node); node.click() })
  const settle = () => act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await render()
  assert(more())
  await click(more())
  await click(button('撤销出货'))
  assert.equal(handled, 0)
  await act(async () => resize(600))
  await settle()
  assert(more(), '确认期间保持原操作位置')
  assert(button('保留出货'))
  await click(button('保留出货'))
  await settle()
  assert(more(), '菜单仍打开时也保持动作位置，避免用户失去当前项')
  await click(more())
  await settle()
  assert.equal(Boolean(more()), false)
  assert.equal(handled, 0)
  assert.equal(container.querySelectorAll('.erp-business-selection-action-bar__compact-visible button').length, 3)
  await click(button('撤销出货'))
  await click(button('确认撤销'))
  assert.equal(handled, 1)
  related = false
  writable = false
  await render()
  assert.equal(Boolean(more()), false)
  assert.equal(Boolean(button('相关单据')), false)
  assert.equal(Boolean(button('撤销出货')), false)
  await act(async () => resize(200))
  await settle()
  assert.equal(Boolean(more()), false, '少量动作在窄容器仍能放下时不强制收纳')
})

test('其他操作固定收纳，按钮颜色和临时忙碌不改变分组', async (t) => {
  installActionSpace(t, 600)
  const [{ SelectionActionBar }, { Button, Space }] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let busy = false
  const render = () => act(async () => root.render(createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Button, { 'data-business-action-role': 'secondary', type: 'primary' }, '打印'), createElement(Button, { 'data-business-action-role': 'recovery' }, '重新读取'), createElement(Button, { 'data-business-action-role': 'view' }, '查看'), createElement(Button, { 'data-business-action-role': 'edit', disabled: busy }, '编辑'), createElement(Space, { 'data-business-action-role': 'primary' }, createElement(Button, { disabled: busy }, '判定合格'), createElement(Button, { disabled: busy, danger: true }, '判定不合格'))
  )))
  const direct = () => [...container.querySelectorAll('.erp-business-selection-action-bar__record-actions button')].map((button) => button.textContent.replace(/\s+/gu, ''))
  await render()
  assert.deepEqual(direct(), ['编辑', '判定合格', '判定不合格', '查看', '更多操作2'])
  assert.deepEqual([...container.querySelectorAll('.erp-business-selection-action-bar__compact-visible .erp-business-selection-action-bar__group-heading')].map((node) => node.textContent), ['业务办理', '查看与关联'])
  const other = document.querySelector('.erp-business-selection-action-menu [aria-label="其他操作"]')
  assert.deepEqual([...other.querySelectorAll('button')].map((button) => button.textContent.replace(/\s+/gu, '')), ['打印', '重新读取'])
  const measurement = container.querySelector('.erp-business-selection-action-bar__measure')
  assert.equal(measurement.getAttribute('aria-hidden'), 'true')
  assert.equal(measurement.hasAttribute('inert'), true, '测量副本不参与焦点与操作')
  busy = true
  await render()
  assert.deepEqual(direct(), ['编辑', '判定合格', '判定不合格', '查看', '更多操作2'])
  assert.equal([...container.querySelectorAll('button')].find((button) => button.textContent.replace(/\s+/gu, '') === '编辑').disabled, true)
})

test('共享订单动作随状态归类，直接入口与更多菜单保留主次、禁用和调用参数', async (t) => {
  const resize = installActionSpace(t, 1_200)
  const [{ SelectionActionBar, BusinessLifecyclePrimaryAction, BusinessLifecycleSecondaryAction }, { Button }] = await Promise.all([
    import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  const handled = []
  let action
  let disabled = false
  let groupOverride
  const render = () => act(async () => root.render(createElement(SelectionActionBar,
    { selectedCount: 1 },
    createElement(Button, { 'data-business-action-role': 'collaboration' }, '任务协作'),
    createElement(BusinessLifecyclePrimaryAction, {
      action,
      disabled,
      disabledReason: '请先完成前置办理',
      'data-business-action-group': groupOverride,
      onAction: (value) => handled.push(value),
    }),
    createElement(BusinessLifecycleSecondaryAction, {
      action,
      disabled,
      disabledReason: '请先完成前置办理',
      'data-business-action-group': groupOverride,
      onAction: (value) => handled.push(value),
    }),
  )))
  const settle = () => act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const more = () => container.querySelector('.erp-business-selection-action-bar__compact-more')
  const cases = [
    ['submit', '提交订单', '业务办理', false],
    ['confirm', '确认订单', '业务办理', false],
    ['normal_close', '正常关闭', '单据处理', false],
    ['short_close', '提前关闭', '单据处理', true],
    ['cancel', '取消', '单据处理', true],
  ]
  for (const width of [1_200, 180]) {
    await act(async () => resize(width))
    for (const [key, label, group, danger] of cases) {
      action = { key, label, danger }
      await render()
      await settle()
      if (width === 180) await act(async () => more().click())
      const host = width === 180
        ? document.querySelector('.erp-business-selection-action-menu')
        : container.querySelector('.erp-business-selection-action-bar__compact-visible')
      if (width === 180) assert.equal(host.querySelectorAll('.erp-business-selection-action-menu__heading').length, 0, '单一类别的更多菜单不重复显示标题')
      const primary = host.querySelector('[data-business-action-key="lifecycle-primary"]')
      const secondary = host.querySelector(`[data-business-action-key="lifecycle-${key}"]`)
      for (const button of [primary, secondary]) {
        assert.ok(button, `${key} 在当前入口可见`)
        assert.equal(button.closest('[aria-label]')?.getAttribute('aria-label'), group)
        assert.equal(button.classList.contains('ant-btn-dangerous'), danger)
        assert.equal(button.disabled, false)
      }
      assert.equal(primary.classList.contains('ant-btn-primary'), group === '业务办理')
      assert.equal(secondary.classList.contains('ant-btn-primary'), false)
      if (width === 180) await act(async () => more().click())
    }
  }
  await act(async () => resize(1_200))
  groupOverride = 'query'
  disabled = true
  await render()
  await settle()
  const primary = () => container.querySelector('[data-business-action-key="lifecycle-primary"]')
  assert.equal(primary().closest('[role="group"]').getAttribute('aria-label'), '查看与关联', '实例分组覆盖共享动态分组')
  await act(async () => primary().click())
  assert.deepEqual(handled, [])
  disabled = false
  await render()
  await act(async () => primary().click())
  assert.equal(handled.length, 1)
  assert.equal(handled[0], action)
})

test('内部受权限控制的组件没有入口时，不生成空的更多操作', async (t) => {
  const [{ SelectionActionBar }, { Button }] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  function Related({ authorized }) { return authorized ? createElement(Button, null, '相关任务') : null }
  Related.selectionActionRole = 'related'
  Related.selectionActionVisible = ({ authorized }) => authorized
  const render = (authorized) => act(async () => root.render(createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Button, { 'data-business-action-role': 'view' }, '查看详情'), createElement(Related, { authorized })
  )))
  await render(false)
  assert.equal(Boolean(container.querySelector('.erp-business-selection-action-bar__compact-more')), false)
  await render(true)
  assert.equal(Boolean(container.querySelector('.erp-business-selection-action-bar__compact-more')), false)
  assert([...container.querySelectorAll('button')].some((node) => node.textContent === '相关任务'))
})

test('选中记录时新建降低强调，清空后恢复且保留原入口', async (t) => {
  const [{ BusinessOperationPanel, SelectionActionBar, ToolbarButton, BusinessActionTooltip }, { Button, Dropdown, Space }] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let selected = false
  let created = 0
  const createAction = createElement(BusinessActionTooltip, null, createElement(ToolbarButton, { type: 'primary', onClick: () => { created += 1 } }, '新建订单'))
  const importAction = createElement(Dropdown, { menu: { items: [{ key: 'import', label: '从 Excel 新建' }] }, trigger: ['click'] }, createElement(ToolbarButton, { type: 'primary', 'aria-label': '更多新建方式' }, '⌄'))
  const render = () => act(async () => root.render(createElement(BusinessOperationPanel, {
    primaryAction: createElement(Space.Compact, null, createAction, importAction),
  }, createElement(SelectionActionBar, { selectedCount: Number(selected) }, createElement(Button, { type: 'primary', 'data-business-action-role': 'primary' }, '提交订单')))))
  await render()
  const create = () => [...container.querySelectorAll('button')].find((button) => button.textContent === '新建订单')
  assert(create().classList.contains('ant-btn-primary'))
  assert.equal(container.querySelector('.erp-business-selection-action-bar').hidden, false)
  assert.equal(Boolean(container.querySelector('[data-business-selection-placeholder]')), false)
  selected = true
  await render()
  assert.equal(create().classList.contains('ant-btn-primary'), false)
  await act(async () => create().click())
  assert.equal(created, 1)
  const more = container.querySelector('[aria-label="更多新建方式"]')
  assert.equal(more.classList.contains('ant-btn-primary'), false)
  await act(async () => more.click())
  assert(document.querySelector('.ant-dropdown-menu').textContent.includes('从 Excel 新建'))
  await act(async () => more.click())
  selected = false
  await render()
  assert(create().classList.contains('ant-btn-primary'))
  assert(container.querySelector('[aria-label="更多新建方式"]').classList.contains('ant-btn-primary'))
})

test('清空后保留内部尚未确认的办理状态，并允许非记录内容独立显示', async (t) => {
  const [{ BusinessOperationPanel, SelectionActionBar }, { Button }] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let selected = true
  function PendingAction() {
    const [pending, setPending] = useState(false)
    return createElement(Button, { onClick: () => setPending(true) }, pending ? '确认办理结果' : '办理')
  }
  const render = () => act(async () => root.render(createElement(BusinessOperationPanel, null, createElement('span', null, '来源资料尚未加载完成'), createElement(SelectionActionBar, { selectedCount: Number(selected) }, createElement(PendingAction))
  )))
  await render()
  await act(async () => container.querySelector('.erp-business-selection-action-bar button').click())
  selected = false
  await render()
  assert.equal(container.querySelector('.erp-business-selection-action-bar').hidden, false)
  assert.equal(container.querySelector('.erp-business-selection-action-bar button').disabled, true)
  assert.equal(container.querySelector('.erp-business-operation-panel__selection').hidden, false)
  selected = true
  await render()
  assert.match(container.querySelector('.erp-business-selection-action-bar').textContent, /确认办理结果/u)
})

test('表格工具保留导出和列设置各自回调，禁用导出不能执行', async (t) => {
  const [{ BusinessListToolbarActions }, { ConfigProvider }] = await Promise.all([import('./BusinessListToolbarActions.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let exported = 0
  let configured = 0
  let disabled = false
  const render = () => act(async () => root.render(createElement(ConfigProvider, { theme: { token: { motion: false } } }, createElement(BusinessListToolbarActions, {
    onExport: () => { exported += 1 }, onOpenColumnOrder: () => { configured += 1 }, exportDisabled: disabled,
  }))))
  const open = () => act(async () => container.querySelector('button').click())
  const item = (label) => [...document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent === label)
  await render()
  assert.equal(container.querySelector('button').getAttribute('aria-label'), '表格工具')
  await open()
  assert.deepEqual([...document.querySelectorAll('[role="menuitem"]')].map((node) => node.textContent), ['导出筛选结果（Excel）', '列设置'])
  await act(async () => item('导出筛选结果（Excel）').click())
  assert.equal(exported, 1)
  assert.equal(configured, 0)
  await open()
  await act(async () => item('列设置').click())
  assert.equal(configured, 1)
  assert.equal(document.activeElement === container.querySelector('button'), true)
  disabled = true
  await render()
  await open()
  assert.equal(item('导出筛选结果（Excel）').getAttribute('aria-disabled'), 'true')
  await act(async () => item('导出筛选结果（Excel）').click())
  assert.equal(exported, 1)
})

test('长状态组保留快捷按钮、数量和单击筛选，加载与指定记录时不可切换', async (t) => {
  const { default: BusinessStatusFilter } = await import('./BusinessStatusFilter.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let value = 'SUBMITTED'
  let inline = true
  let loading = false
  let exact = false
  const render = () => act(async () => root.render(createElement(BusinessStatusFilter, {
    inline,
    value,
    loading,
    exact,
    'aria-label': '质检状态',
    counts: { DRAFT: 2, SUBMITTED: 3 },
    options: [{ value: 'DRAFT', label: '草稿' }, { value: 'SUBMITTED', label: '已提交' }, { value: 'PASSED', label: '合格' }, { value: 'REJECTED', label: '不合格' }, { value: 'CANCELLED', label: '已取消' }],
    onChange: (next) => { value = next },
  })))
  const button = (label) => [...container.querySelectorAll('button')].find(
    (node) => node.getAttribute('aria-label').startsWith(`${label}，`)
  )
  await render()
  assert.equal(container.querySelectorAll('button').length, 6)
  assert.equal(container.querySelectorAll('[role="combobox"]').length, 0)
  assert.equal(button('不限状态').getAttribute('aria-label'), '不限状态，共 5 条')
  assert.equal(button('已提交').getAttribute('aria-pressed'), 'true')
  assert.equal(button('不合格').getAttribute('aria-label'), '不合格，共 0 条')
  await act(async () => button('草稿').click())
  assert.equal(value, 'DRAFT')
  await render()
  assert.equal(button('草稿').getAttribute('aria-pressed'), 'true')
  loading = true
  await render()
  assert.equal(button('草稿').getAttribute('aria-label'), '草稿，数量暂不可用')
  assert([...container.querySelectorAll('button')].every((node) => node.disabled))
  loading = false
  exact = true
  await render()
  assert([...container.querySelectorAll('button')].every((node) => node.disabled))
  exact = false
  inline = false
  await render()
  assert.equal(container.querySelectorAll('button').length, 6)
  await act(async () => button('不限状态').click())
  assert.equal(value, '')
})

test('更多操作中的单据菜单按 Escape 后同时关闭，焦点恢复且可再次执行', async (t) => {
  installActionSpace(t)
  const [{ SelectionActionBar }, { Button, ConfigProvider, Dropdown }] =
    await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let handled = 0
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await act(async () =>
    root.render(
      createElement(
        ConfigProvider,
        // happy-dom does not finish CSS exit animations; the browser covers them.
        { theme: { token: { motion: false } } },
        createElement(
          SelectionActionBar,
          { selectedCount: 1 },
          [1, 2, 3, 4].map((index) =>
            createElement(
              Button,
              { key: index, type: 'primary' },
              `主操作${index}`
            )
          ),
          createElement(
            Dropdown,
            {
              trigger: ['click'],
              destroyOnHidden: true,
              menu: {
                items: [{ key: 'purchase-order', label: '采购订单' }],
                onClick: () => {
                  handled += 1
                },
              },
            },
            createElement(Button, null, '相关单据')
          )
        )
      )
    )
  )
  const more = container.querySelector(
    '.erp-business-selection-action-bar__compact-more'
  )
  const related = () =>
    [
      ...document.querySelectorAll(
        '.erp-business-selection-action-menu button'
      ),
    ].find((button) => button.textContent === '相关单据')
  const menuItem = () => document.querySelector('[role="menuitem"]')
  const click = async (button) =>
    act(async () => {
      assert(button, '必须找到真实控件')
      button.focus()
      button.click()
    })
  const waitFor = async (condition, message) => {
    const deadline = Date.now() + 1_000
    while (!condition()) {
      assert(Date.now() < deadline, message)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
  }

  for (const focusMenuItem of [false, true]) {
    await click(more)
    await click(related())
    assert.equal(menuItem()?.textContent, '采购订单')
    await act(async () => {
      const target = focusMenuItem ? menuItem() : related()
      target.focus()
      const escape = new dom.runtimeWindow.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      // rc-dropdown reads the legacy keyCode that happy-dom does not initialize.
      Object.defineProperty(escape, 'keyCode', { value: 27 })
      target.dispatchEvent(escape)
    })
    await waitFor(
      () => more.getAttribute('aria-expanded') === 'false',
      'Escape 应关闭外层操作栏'
    )
    await waitFor(() => !menuItem(), 'Escape 应关闭内层单据菜单')
    await waitFor(
      () => document.activeElement === more,
      'Escape 后应聚焦更多操作入口'
    )
    assert.equal(handled, 0)
  }

  await click(more)
  await click(related())
  await click(menuItem())
  await waitFor(
    () => more.getAttribute('aria-expanded') === 'false' && !menuItem(),
    '单据动作执行后应关闭菜单'
  )
  assert.equal(handled, 1)
})

test('更多下拉保留禁用原因、二级确认及弹窗状态，执行后收起且键盘可恢复', async (t) => {
  installActionSpace(t)
  const [
    {
      SelectionActionBar,
      BusinessActionTooltip,
      BusinessLifecycleSecondaryAction,
    },
    { Button, Modal, Popconfirm },
  ] = await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let handled = 0
  function DetailsAction() {
    const [open, setOpen] = useState(false)
    return createElement(
      Fragment,
      null,
      createElement(Button, { onClick: () => setOpen(true) }, '查看详情'),
      createElement(
        Modal,
        {
          open,
          title: '测试单据详情',
          footer: null,
          onCancel: () => setOpen(false),
        },
        '单据内容'
      )
    )
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await act(async () =>
    root.render(
      createElement(
        SelectionActionBar,
        { selectedCount: 1 },
        [1, 2, 3, 4].map((index) =>
          createElement(
            Button,
            { key: index, type: 'primary' },
            `主操作${index}`
          )
        ),
        createElement(DetailsAction),
        createElement(
          BusinessActionTooltip,
          { disabled: true, disabledReason: '资料尚未补齐' },
          createElement(
            Button,
            {
              disabled: true,
              onClick: () => {
                handled += 1
              },
            },
            '受限操作'
          )
        ),
        createElement(
          Popconfirm,
          {
            title: '确认执行测试操作？',
            okText: '确认执行',
            cancelText: '暂不执行',
            onConfirm: () => {
              handled += 1
            },
          },
          createElement(Button, { danger: true }, '危险操作')
        ),
        createElement(BusinessLifecycleSecondaryAction, {
          action: { key: 'normal_close', label: '关闭测试单据' },
          onAction: () => {
            handled += 1
          },
        }),
        createElement(BusinessLifecycleSecondaryAction, {
          action: { key: 'cancel', label: '取消测试单据', danger: true },
          disabled: true,
          disabledReason: '本单暂时不能取消',
          onAction: () => {
            handled += 1
          },
        })
      )
    )
  )
  const more = () =>
    container.querySelector('.erp-business-selection-action-bar__compact-more')
  const menu = () =>
    document.querySelector('.erp-business-selection-action-menu')
  const button = (label, scope = document) =>
    [...scope.querySelectorAll('button')].find(
      (node) => node.textContent.replace(/\s+/gu, '') === label
    )
  const click = async (node) => {
    assert(node, '必须找到真实控件')
    await act(async () => node.click())
  }
  const key = async (node, name, keyCode) =>
    act(async () => {
      const event = new dom.runtimeWindow.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
      })
      // happy-dom does not initialize the legacy keyCode used by rc-dropdown.
      Object.defineProperty(event, 'keyCode', { value: keyCode })
      node.dispatchEvent(event)
    })
  const focusAndKey = async (node, name, keyCode) =>
    act(async () => {
      node.focus()
      const event = new dom.runtimeWindow.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
      })
      Object.defineProperty(event, 'keyCode', { value: keyCode })
      node.dispatchEvent(event)
    })
  const waitFor = async (condition, message) => {
    const deadline = Date.now() + 1_000
    while (!condition()) {
      assert(Date.now() < deadline, message)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
  }

  assert.equal(more().getAttribute('aria-expanded'), 'false')
  await click(more())
  assert.equal(more().getAttribute('aria-expanded'), 'true')
  assert.equal(Boolean(document.querySelector('.ant-drawer-mask')), false)
  assert(menu().querySelector('[aria-label="资料尚未补齐"]'))
  await click(button('受限操作', menu()))
  assert.equal(handled, 0)
  assert.equal(more().getAttribute('aria-expanded'), 'true')

  await focusAndKey(button('查看详情', menu()), 'ArrowDown', 40)
  await waitFor(
    () => document.activeElement.getAttribute('aria-label') === '资料尚未补齐',
    '分组菜单的下一项禁用原因应可通过键盘聚焦'
  )
  await key(document.activeElement, 'Escape', 27)
  await waitFor(
    () =>
      more().getAttribute('aria-expanded') === 'false' &&
      document.activeElement === more(),
    '关闭更多操作后焦点应回到触发按钮'
  )

  await click(more())
  await click(button('危险操作', menu()))
  assert.equal(more().getAttribute('aria-expanded'), 'true')
  assert.equal(handled, 0)
  await click(button('确认执行'))
  assert.equal(handled, 1)
  assert.equal(more().getAttribute('aria-expanded'), 'false')

  await click(more())
  assert.equal(Boolean(button('其他状态操作', menu())), false)
  assert.equal(Boolean(menu().querySelector('[role="menu"]')), false)
  assert(menu().querySelector('[aria-label="本单暂时不能取消"]'))
  await click(button('取消测试单据', menu()))
  assert.equal(more().getAttribute('aria-expanded'), 'true')
  assert.equal(handled, 1)
  await click(button('关闭测试单据', menu()))
  assert.equal(handled, 2)
  assert.equal(more().getAttribute('aria-expanded'), 'false')

  await click(more())
  await click(button('查看详情', menu()))
  assert.equal(more().getAttribute('aria-expanded'), 'false')
  assert.match(
    document.querySelector('[role="dialog"]').textContent,
    /测试单据详情.*单据内容/u
  )
})

test('动作增长到 9、18、30 项时任务协作直达，分类完整且缩放保留输入', async (t) => {
  const resize = installActionSpace(t, 240)
  const [{ SelectionActionBar }, { Button, Input }] = await Promise.all([
    import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  let count = 9
  let selected = true
  let handled = 0
  function Collaboration({ disabled }) {
    const [open, setOpen] = useState(false)
    const [draft, setDraft] = useState('待核对的协作要求')
    return createElement(Fragment, null, createElement(Button, { disabled, onClick: () => setOpen(!open) }, '任务协作'), open ? createElement(Input, { 'aria-label': '协作要求', value: draft, onChange: (event) => setDraft(event.target.value) }) : null)
  }
  Collaboration.selectionActionRole = 'collaboration'
  const roles = ['action', 'view', 'output', 'secondary']
  const render = () => act(async () => root.render(createElement(SelectionActionBar,
    { selectedCount: Number(selected) },
    createElement(Collaboration, { key: 'collaboration' }),
    Array.from({ length: count }, (_, index) => createElement(Button, {
      key: `growth-${index}`,
      'data-business-action-role': roles[index % roles.length],
      'data-business-action-group': index === count - 1 ? 'future-module' : index % roles.length === 3 ? 'lifecycle' : undefined,
      'data-growth-action': index,
      onClick: () => { handled += 1 },
    }, `动作${index + 1}`)))))
  const settle = () => act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const more = () => container.querySelector('.erp-business-selection-action-bar__compact-more')
  for (count of [9, 18, 30]) {
    await act(async () => resize(240))
    await render()
    await settle()
    const task = container.querySelector('.erp-business-selection-action-bar__compact-visible button')
    assert.equal(task.textContent, '任务协作')
    assert.equal(container.querySelectorAll('[data-growth-action]').length, 0)
    await act(async () => more().click())
    const menu = document.querySelector('.erp-business-selection-action-menu')
    assert.equal(menu.querySelectorAll('[data-growth-action]').length, count)
    assert.deepEqual([...menu.querySelectorAll('section')].map((section) => section.getAttribute('aria-label')),
      ['业务办理', '查看与关联', '打印与输出', '单据处理', '其他操作'])
    assert.deepEqual(
      [...menu.querySelectorAll('.erp-business-selection-action-menu__heading')].map((heading) => heading.textContent),
      ['业务办理', '查看与关联', '打印与输出', '单据处理', '其他操作'],
      '多个类别仍保留分类标题'
    )
    const last = menu.querySelector(`[data-growth-action="${count - 1}"]`)
    menu.getBoundingClientRect = () => new dom.runtimeWindow.DOMRect(0, 0, 240, 120)
    last.getBoundingClientRect = () => new dom.runtimeWindow.DOMRect(0, 310, 80, 32)
    menu.scrollTop = 0
    const pageScroll = dom.runtimeWindow.scrollY
    await settle()
    await act(async () => {
      const first = menu.querySelector('button:not(:disabled)')
      first.focus()
      const event = new dom.runtimeWindow.KeyboardEvent('keydown', { key: 'End', bubbles: true })
      Object.defineProperty(event, 'keyCode', { value: 35 })
      first.dispatchEvent(event)
    })
    assert.equal(document.activeElement === last, true, `键盘可直接定位到最后一组动作，当前为 ${document.activeElement?.textContent}`)
    assert(menu.scrollTop > 0, '长菜单应跟随键盘焦点滚动')
    assert.equal(dom.runtimeWindow.scrollY, pageScroll, '菜单滚动不改变页面位置')
    await act(async () => resize(2_800))
    await settle()
    assert.equal(menu.querySelectorAll('[data-growth-action]').length, count, '菜单打开时不移动当前项')
    await act(async () => more().click())
    await settle()
    const direct = container.querySelectorAll('.erp-business-selection-action-bar__compact-visible [data-growth-action]')
    const hidden = document.querySelectorAll('.erp-business-selection-action-menu [data-growth-action]')
    assert.equal(direct.length, Math.min(count - 1, 9), '保留任务协作，整栏至多十个按钮')
    assert.equal(direct.length + hidden.length, count, '直接和收纳入口合计不变')
    assert.equal(new Set([...direct, ...hidden].map((item) => item.dataset.growthAction)).size, count)
    assert.equal(container.querySelector('.erp-business-selection-action-bar__compact-visible button') === task, true)
    assert.equal(more().getAttribute('aria-label'), `更多操作，共 ${hidden.length} 项`)
  }
  const task = container.querySelector('.erp-business-selection-action-bar__compact-visible button')
  await act(async () => task.click())
  const draft = () => container.querySelector('input[aria-label="协作要求"]')
  assert.equal(draft()?.value, '待核对的协作要求')
  await act(async () => resize(240))
  await settle()
  assert.equal(draft()?.value, '待核对的协作要求')
  selected = false
  await render()
  assert.equal(draft()?.value, '待核对的协作要求')
  assert.equal(task.disabled, true)
  await act(async () => more().click())
  const disabledAction = document.querySelector('.erp-business-selection-action-menu [data-growth-action]')
  assert.equal(disabledAction.disabled, true)
  await act(async () => disabledAction.click())
  assert.equal(handled, 0)
})

test('结束动作降低强调，提交类动作保留主按钮', async (t) => {
  const [{ BusinessLifecyclePrimaryAction }, { ConfigProvider }] = await Promise.all([
    import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove() })
  for (const key of ['normal_close', 'short_close', 'cancel', 'submit', 'confirm']) {
    await act(async () => root.render(createElement(ConfigProvider, null, createElement(BusinessLifecyclePrimaryAction, { action: { key, label: key } }))))
    assert.equal(container.querySelector('button').classList.contains('ant-btn-primary'), ['submit', 'confirm'].includes(key))
  }
})

test('任务只读时保留协作入口，隐藏业务写入和整单查询', async (t) => {
  const [{ BusinessPageContext }, { BusinessOperationPanel, SelectionActionBar }, { Button }] = await Promise.all([
    import('../../hooks/useBusinessPageContext.js'), import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  const actionHost = document.createElement('div')
  document.body.append(container, actionHost)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); actionHost.remove() })
  let collaborations = 0
  await act(async () => root.render(createElement(BusinessPageContext.Provider, {
    value: { taskBusiness: { readOnly: true, actionHost, onCollaboration: () => { collaborations += 1 } } },
  }, createElement(BusinessOperationPanel, { primaryAction: createElement(Button, null, '新建') }, createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Button, { 'data-business-action-role': 'primary' }, '确认出货'), createElement(Button, { 'data-business-action-role': 'collaboration' }, '任务协作'), createElement(Button, { 'data-business-action-role': 'related' }, '相关单据'))))))
  const buttons = [...actionHost.querySelectorAll('button')]
  assert.deepEqual(buttons.map((button) => button.textContent), ['任务协作'])
  assert.doesNotMatch(container.textContent + actionHost.textContent, /确认出货|新建|相关单据/)
  await act(async () => buttons[0].click())
  assert.equal(collaborations, 1)
})

test('任务宿主独立提供辅助动作，来源页不重复协作或流程查询', async (t) => {
  const [{ MemoryRouter }, { BusinessPageContext }, { SelectionActionBar }, { default: Progress }, { Button }] = await Promise.all([
    import('react-router-dom'), import('../../hooks/useBusinessPageContext.js'), import('./BusinessListLayout.jsx'), import('../workflow/WorkflowSourceProgressButton.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  const actionHost = document.createElement('div')
  document.body.append(container, actionHost)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); actionHost.remove() })
  let collaborations = 0
  const render = (taskBusiness, duplicate = false, hostAction = true) => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(BusinessPageContext.Provider, {
    value: { taskBusiness: { actionHost, collaborationExternal: true, ...taskBusiness } },
  }, createElement(Fragment, null, hostAction && createElement(Button, { onClick: () => { collaborations += 1 } }, '转交任务'), createElement(SelectionActionBar, { selectedCount: 1 }, createElement(Progress, { sourceType: 'finance_payment', sourceID: 1, profile: { is_super_admin: true } }), createElement(Button, { 'data-business-action-role': 'primary' }, '确认实际收付'), duplicate && createElement(Button, { 'data-business-action-role': 'collaboration' }, '旧协作入口')))))))
  const hostButtons = () => [...container.querySelectorAll('button')].filter((button) => button.textContent === '转交任务')
  await render({})
  assert.equal(actionHost.textContent, '确认实际收付')
  assert.equal(hostButtons().length, 1)
  assert.equal(container.querySelector('.mobile-task-business-other-actions'), null)
  await act(async () => hostButtons()[0].click())
  assert.equal(collaborations, 1)
  await render({ readOnly: true }, true)
  assert.equal(hostButtons().length, 1)
  assert.equal(actionHost.textContent, '')
  assert.doesNotMatch(container.textContent + actionHost.textContent, /确认实际收付|旧协作入口/u)
  await render({ formEditing: true })
  assert.equal(hostButtons().length, 1, 'opening the native editor does not remove the host action')
  assert.equal(actionHost.textContent, '')
  await render({}, false, false)
  assert.equal(hostButtons().length, 0, 'no authorized host action creates no substitute collaboration entry')
})

test('手机只提供适合触屏的当前操作，电脑覆盖相同权限下的编辑和生命周期', async (t) => {
  const [{ MemoryRouter }, { BusinessPageContext }, { SelectionActionBar, BusinessActionTooltip, BusinessLifecyclePrimaryAction, BusinessLifecycleSecondaryAction }, { Button }] = await Promise.all([
    import('react-router-dom'), import('../../hooks/useBusinessPageContext.js'), import('./BusinessListLayout.jsx'), import('antd'),
  ])
  const container = document.createElement('div')
  const actionHost = document.createElement('div')
  document.body.append(container, actionHost)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); actionHost.remove() })
  let handled = 0
  const actions = [
    createElement(BusinessActionTooltip, { key: 'edit' }, createElement(Button, { 'data-business-action-role': 'edit' }, '编辑合同')),
    createElement(Button, { key: 'create', 'data-business-action-role': 'create' }, '新建合同'),
    createElement(BusinessLifecyclePrimaryAction, { key: 'submit', action: { key: 'submit', label: '提交合同' }, onAction: () => { handled += 1 } }),
    createElement(BusinessLifecycleSecondaryAction, { key: 'cancel', action: { key: 'cancel', label: '取消合同' } }),
  ]
  const render = (device, current) => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(BusinessPageContext.Provider, {
    value: { taskBusiness: { actionHost, device } },
  }, createElement(SelectionActionBar, { selectedCount: 1 }, current, createElement(Button, { 'data-business-action-role': 'related' }, '委外记录'))))))
  const text = () => container.textContent + actionHost.textContent
  for (const current of actions) {
    await render('mobile', current)
    assert.doesNotMatch(text(), /编辑合同|新建合同|提交合同|取消合同|委外记录/u)
  }
  await render('mobile', createElement(Button, { 'data-business-action-role': 'action' }, '登记回货'))
  assert.match(text(), /登记回货/u)
  assert.doesNotMatch(text(), /委外记录/u)
  for (const [index, current] of actions.entries()) {
    await render('desktop', current)
    assert.ok(text().includes(['编辑合同', '新建合同', '提交合同', '取消合同'][index]))
    if (index === 2) await act(async () => [...actionHost.querySelectorAll('button')].find((button) => button.textContent === '提交合同').click())
  }
  assert.equal(handled, 1)
})

test('查看与关联达到上限时，相关单据下拉在直显和收纳中都保留唯一触发按钮', async (t) => {
  installActionSpace(t, 1200)
  const [{ SelectionActionBar, BusinessActionTooltip }, { Button, Dropdown }] =
    await Promise.all([import('./BusinessListLayout.jsx'), import('antd')])
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  const views = ['查看详情', '查看交付进度', '查看审批'].map((label) =>
    createElement(Button, { key: label, 'data-business-action-role': 'view' }, label)
  )
  const related = createElement(
    BusinessActionTooltip,
    { disabled: false },
    createElement(
      Dropdown,
      { menu: { items: [{ key: 'receipt', label: '收货记录' }] } },
      createElement(Button, { 'aria-label': '相关单据', 'data-business-action-role': 'related' }, '相关单据')
    )
  )
  for (const count of [0, 2, 3, 0]) {
    for (const selectedCount of [0, 1, 0]) {
      await act(async () => root.render(createElement(SelectionActionBar, { selectedCount }, views.slice(0, count), related)))
      await act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const triggers = document.querySelectorAll('button[aria-label="相关单据"]')
      assert.equal(triggers.length, 1)
      assert.equal(Boolean(triggers[0].closest('.erp-business-selection-action-menu')), count === 3)
      assert.equal(triggers[0].disabled, selectedCount === 0)
    }
  }
})
