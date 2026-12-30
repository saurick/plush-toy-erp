import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('侧面板在当前区域内无蒙层展开，多层返回保留前一层输入且解除来源锁定', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SidePanelLayout } = await import('./SidePanelLayout.jsx')
  const { default: Panel } = await import('./AppPanel.jsx')
  const render = (open, review) => ui.render(h(
    SidePanelLayout,
    null,
    h('input', { 'aria-label': '查询' }),
    h(Panel, { open, title: '处理', lockSource: true }, h('input', { 'aria-label': '说明' })),
    h(Panel, { open: review, title: '核对', destroyOnHidden: true }, '核对内容'),
  ))
  await render(false, false)
  const source = ui.container.querySelector('.app-side-source')
  const target = ui.container.querySelector('.app-side-target')
  const main = source.querySelector('input')
  assert.equal(target.hidden, true)
  await render(true, false)
  assert.equal(target.hidden, false)
  assert.equal(source.hasAttribute('inert'), true)
  assert.equal(document.querySelector('.ant-drawer, .ant-modal, .ant-drawer-mask'), null)
  const draft = target.querySelector('input')
  draft.value = '保留本次核对'
  await render(true, true)
  assert.equal(Boolean(draft.closest('[hidden]')), true)
  assert.equal(target.querySelector('[role="dialog"][aria-modal="false"]') !== null, true)
  assert.equal(source.hasAttribute('inert'), true)
  await render(true, false)
  assert.equal(draft.closest('[hidden]'), null)
  assert.equal(target.querySelector('input') === draft, true)
  assert.equal(draft.value, '保留本次核对')
  await render(false, false)
  assert.equal(source.hasAttribute('inert'), false)
  assert.equal(target.hidden, true)
  assert.equal(main === source.querySelector('input'), true)
})

test('同一工作区按用途和内容宽度恢复偏好，内外层互不覆盖且保留草稿', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SidePanelLayout } = await import('./SidePanelLayout.jsx')
  const { default: Panel } = await import('./AppPanel.jsx')
  const storageKey = 'test.panels'
  window.localStorage.setItem(storageKey, '360')
  const task = { purpose: 'task', min: 480, initialRatio: 0.45 }
  const form = { purpose: 'form', min: 480, initialRatio: 0.6 }
  const heavy = { purpose: 'heavy', min: 320, minOther: 260, initialRatio: 0.58, maxRatio: 0.72 }
  const progress = { purpose: 'progress', initialRatio: 0.45 }
  const render = (layout, nested = false) => ui.render(h(
    SidePanelLayout,
    { storageKey },
    h('div', null, '列表'),
    h(Panel, { open: true, title: '任务', sidePanel: layout }, h('input', { 'aria-label': '草稿' })),
    h(Panel, { open: nested, title: '记录', sidePanel: { purpose: 'record', max: 540 } }, '详情'),
  ))
  const Original = globalThis.ResizeObserver
  let resize
  globalThis.ResizeObserver = class extends Original {
    constructor(callback) {
      super(callback)
      this.resize = callback
    }

    observe(node) {
      if (node.classList.contains('app-side-layout')) {
        resize = (width) => ui.act(() => this.resize([{ contentRect: { width } }]))
      }
      super.observe(node)
    }
  }
  t.after(() => { globalThis.ResizeObserver = Original })
  const grip = () => ui.container.querySelector('.app-split-divider')
  const width = () => Number(grip().getAttribute('aria-valuenow'))
  const press = (key) => ui.act(() => grip().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
  await render(task)
  await resize(1698)
  assert.equal(width(), 759)
  const input = ui.container.querySelector('[aria-label="草稿"]')
  input.value = '待保存'
  await press('Home')
  assert.equal(width(), 480)
  await render(progress)
  assert.equal(width(), 759)
  await press('ArrowLeft')
  await render(heavy)
  assert.equal(width(), Math.round((1698 - 12) * 0.58))
  await press('End')
  assert.equal(width(), Math.floor((1698 - 12) * 0.72))
  assert.equal(ui.container.querySelector('.app-side-source').hasAttribute('inert'), false)
  await press('Enter')
  await render(form)
  assert.equal(width(), 1012)
  await press('ArrowRight')
  await render(form, true)
  assert.equal(width(), 540)
  await press('Home')
  assert.equal(width(), 360)
  await render(form)
  assert.equal(width(), 992)
  await resize(1000)
  assert.equal(width(), 568)
  await resize(900)
  assert.equal(grip(), null)
  await resize(1698)
  assert.equal(width(), 992)
  await render(task)
  assert.equal(width(), 480)
  await press('Enter')
  assert.equal(width(), 759)
  assert.equal(window.localStorage.getItem(`${storageKey}:task`), null)
  assert.equal(window.localStorage.getItem(`${storageKey}:form`), '992')
  assert.equal(window.localStorage.getItem(storageKey), '360')
  await render(progress)
  assert.equal(width(), 779)
  assert.equal(input === ui.container.querySelector('[aria-label="草稿"]'), true)
  assert.equal(input.value, '待保存')
})

test('切换到关联详情时保留草稿，返回后只响应冒泡到当前面板的 Escape', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SidePanelLayout } = await import('./SidePanelLayout.jsx')
  const { default: AppPanel } = await import('./AppPanel.jsx')
  const changes = []
  let closes = 0
  const render = (covered, busy = false) => ui.render(h(
    SidePanelLayout,
    null,
    h(AppPanel, {
      open: !covered,
      destroyOnHidden: !covered,
      title: '进度',
      onClose: () => { closes += 1 },
      keyboard: !busy,
      afterOpenChange: (visible) => changes.push(visible),
    }, h('input', { 'aria-label': '备注' })),
    h(AppPanel, { open: covered, title: '关联任务', destroyOnHidden: true }, '内容'),
  ))
  await render(false)
  const draft = ui.container.querySelector('input')
  draft.value = '本次填写'
  await render(true)
  await render(false, true)
  assert.equal(draft === ui.container.querySelector('input'), true)
  assert.equal(draft.value, '本次填写')
  const escape = () => ui.act(() => draft.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true,
  })))
  await escape()
  assert.equal(closes, 0)
  await render(false)
  draft.addEventListener('keydown', (event) => event.stopPropagation(), { once: true })
  await escape()
  assert.equal(closes, 0)
  draft.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
  await escape()
  assert.equal(closes, 1)
  assert.deepEqual(changes, [true, false, true])
})

test('侧面板支持内联展开全宽与恢复分栏，无遮罩且保留两侧输入草稿并在关闭后复位', async (t) => {
  const ui = await createReactTestHarness(t)
  const { useContext } = await import('react')
  const { default: SidePanelLayout, SidePanelContext } = await import('./SidePanelLayout.jsx')
  const { default: AppPanel } = await import('./AppPanel.jsx')
  function MaximizeControls() {
    const host = useContext(SidePanelContext)
    return h('button', {
      type: 'button',
      'data-testid': 'toggle-max',
      onClick: () => host.toggleMaximized(),
    }, host.maximized ? '恢复分栏' : '展开宽屏')
  }
  const render = (open) => ui.render(h(
    SidePanelLayout,
    null,
    h('input', { 'aria-label': '左侧筛选' }),
    h(AppPanel, { open, title: '重度编辑', extra: h(MaximizeControls) }, h('input', { 'aria-label': '右侧草稿' })),
  ))
  await render(true)
  const layout = ui.container.querySelector('.app-side-layout')
  const leftInput = ui.container.querySelector('input[aria-label="左侧筛选"]')
  const rightInput = ui.container.querySelector('input[aria-label="右侧草稿"]')
  leftInput.value = '保留筛选'
  rightInput.value = '保留BOM草稿'
  assert.equal(layout.getAttribute('data-panel-maximized'), null)
  const toggle = () => ui.container.querySelector('[data-testid="toggle-max"]')
  assert.equal(toggle().textContent, '展开宽屏')
  await ui.act(async () => toggle().click())
  assert.equal(layout.getAttribute('data-panel-maximized'), 'true')
  assert.equal(toggle().textContent, '恢复分栏')
  assert.equal(document.querySelector('.ant-modal-mask'), null)
  assert.equal(ui.container.querySelector('input[aria-label="左侧筛选"]') === leftInput, true)
  assert.equal(leftInput.value, '保留筛选')
  assert.equal(ui.container.querySelector('input[aria-label="右侧草稿"]') === rightInput, true)
  assert.equal(rightInput.value, '保留BOM草稿')
  await ui.act(async () => toggle().click())
  assert.equal(layout.getAttribute('data-panel-maximized'), null)
  assert.equal(toggle().textContent, '展开宽屏')
  await ui.act(async () => toggle().click())
  assert.equal(layout.getAttribute('data-panel-maximized'), 'true')
  await render(false)
  assert.equal(layout.getAttribute('data-panel-maximized'), null)
  await render(true)
  assert.equal(layout.getAttribute('data-panel-maximized'), null)
})
