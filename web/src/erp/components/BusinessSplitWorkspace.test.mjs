import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

test('lazy splitter preview clamps physical pointer offsets in both directions without intermediate commits', async (t) => {
  const ui = await createReactTestHarness(t)
  const SplitBar = createRequire(import.meta.url)('antd/lib/splitter/SplitBar').default
  const mouse = (type, x = 500, y = 500) => {
    const event = new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y })
    Object.defineProperties(event, { pageX: { value: x }, pageY: { value: y } })
    return event
  }
  for (const [reverse, size, offset, expected, vertical = false] of [[false, 40, -500, -80], [false, 40, 500, 280], [true, 40, -500, -280], [true, 40, 500, 80], [true, 32, -500, -360], [true, 68, 500, 360], [false, 40, -500, -80, true], [false, 40, 500, 280, true]]) {
    const updates = []
    await ui.render(h(SplitBar, { prefixCls: 'ant-splitter', vertical, reverse, index: 0, active: false, resizable: true, lazy: true, containerSize: 1000, ariaNow: size, ariaMin: 32, ariaMax: 68, onOffsetStart: () => {}, onOffsetUpdate: (...args) => updates.push(args), onOffsetEnd: () => {} }))
    const bar = document.querySelector('.ant-splitter-bar-dragger')
    await ui.act(async () => bar.dispatchEvent(mouse('mousedown')))
    await ui.act(async () => window.dispatchEvent(mouse('mousemove', 500 + (vertical ? 0 : offset), 500 + (vertical ? offset : 0))))
    assert.equal(updates.length, 0, 'pointer movement only changes the preview')
    await ui.act(async () => window.dispatchEvent(mouse('mouseup')))
    assert.equal(updates.length, 1)
    assert.ok(Math.abs(updates[0][vertical ? 2 : 1] - expected) < 0.001, `reverse=${reverse} vertical=${vertical} size=${size} offset=${offset}`)
    assert.equal(updates[0][3], true)
  }
})

async function setup(t, { modalHasChanges = true } = {}) {
  const nativeAbortController = globalThis.AbortController
  const ui = await createReactTestHarness(t)
  globalThis.AbortController = nativeAbortController
  const { createMemoryRouter, RouterProvider, Routes, Route, Outlet, useLocation, useNavigate, useOutletContext } = await import('react-router-dom')
  const { Form, Input } = await import('antd')
  const { default: Workspace } = await import('./BusinessSplitWorkspace.jsx')
  const { default: usePaneSearchParams } = await import('../hooks/usePaneSearchParams.js')
  const paneQueries = {}
  const { useBusinessSplit } = await import('./business-list/BusinessSplitContext.jsx')
  const { default: FormPage } = await import('./business-list/BusinessFormPage.jsx')
  const { default: BusinessModal } = await import('./business-list/BusinessModal.jsx')
  const { PageHeaderCard } = await import('./business-list/BusinessListLayout.jsx')
  const { ERPThemeProvider } = await import('../../common/theme/erpTheme.jsx')
  const events = await import('../../common/utils/rpcChanges.mjs')
  const reads = { one: 0, two: 0, three: 0 }
  const renders = { one: 0, two: 0, three: 0, right: 0 }
  const forms = {}
  const splitContexts = {}
  const editors = {}
  const modals = {}
  let workspace
  let allowRight
  let blockRight = false
  let failReads = false
  let readOverride
  let setOpen
  let setSide
  const sections = [{ title: '业务', items: ['one', 'two', 'three'].map((key) => ({ path: `/erp/${key}`, label: key, key })) }]
  function Page({ name }) {
    splitContexts[name] = useBusinessSplit()
    renders[name] += 1
    const context = useOutletContext()
    const [query, setQuery, read] = usePaneSearchParams()
    paneQueries[name] = { query, setQuery, read }
    const [open, changeOpen] = useState(false)
    const [modalOpen, setModalOpen] = useState(false)
    modals[name] = setModalOpen
    editors[name] = changeOpen
    const [form] = Form.useForm()
    forms[name] = form
    const refresh = useCallback(async () => {
      reads[name] += 1
      if (readOverride) { const value = readOverride(name); if (value !== undefined) return value }
      if (failReads) throw new Error('offline')
      return true
    }, [name])
    useEffect(() => context.registerPageRefresh(refresh), [context, refresh])
    useEffect(() => name === 'two' ? context.registerPageLeaveGuard(() => !blockRight) : undefined, [context, name])
    return h('div', { 'data-page': name }, !open ? h(PageHeaderCard, { title: name }) : null, h(BusinessModal, { open: modalOpen, hasChanges: modalHasChanges, title: `快捷编辑 ${name}`, onCancel: () => setModalOpen(false) }, h('input', { 'aria-label': '浮层草稿', defaultValue: '尚未保存' })), h('output', { 'data-query': name }, query.get('q') || ''), h('button', { 'data-query-button': name, onClick: () => setQuery({ q: '保留搜索' }) }, '筛选'), h(FormPage, { open, form, title: `编辑 ${name}`, onCancel: () => changeOpen(false) }, h(Form, { form, initialValues: { note: `${name} 初始内容`, qty: '12.5' } }, h(Form.Item, { name: 'note' }, h(Input, { 'aria-label': `${name} 备注` })), h(Form.Item, { name: 'qty' }, h(Input))
        )
      )
    )
  }
  const pages = () => ['one', 'two', 'three'].map((name) => h(Route, { key: name, path: name, element: h(Page, { key: name, name }) }))
  function RenderRight({ location, context }) {
    renders.right += 1
    return h(Routes, { location }, h(Route, { path: '/erp', element: h(Outlet, { context }) }, pages()))
  }
  const renderRightPage = (location, context) => h(RenderRight, { location, context })
  function Shell() {
    const location = useLocation()
    const navigate = useNavigate()
    const [open, changeOpen] = useState(false)
    setOpen = changeOpen
    const [activeSide, setActiveSide] = useState('right')
    setSide = setActiveSide
    const [guard, setGuard] = useState(null)
    const [refresh, setRefresh] = useState(null)
    const [allowed, setAllowed] = useState(true)
    allowRight = setAllowed
    const workspaceRef = useRef(null)
    workspace = workspaceRef
    const registerGuard = useCallback((fn) => { setGuard(() => fn); return () => setGuard((old) => old === fn ? null : old) }, [])
    const registerRefresh = useCallback((fn) => { setRefresh(() => fn); return () => setRefresh((old) => old === fn ? null : old) }, [])
    const pageUIState = useMemo(() => ({ generation: 0, values: new Map() }), [])
    const context = useMemo(() => ({ pageUIState, registerPageRefresh: registerRefresh, registerPageLeaveGuard: registerGuard }), [pageUIState, registerRefresh, registerGuard])
    const resolvePage = useCallback((path) => ({ selfContainedHeader: true, allowed: allowed && sections[0].items.some((item) => item.path === path), entry: { path, label: path, key: path } }), [allowed])
    return h(Workspace, { ref: workspaceRef, open, onOpenChange: changeOpen, activeSide, onActiveSideChange: setActiveSide, location, navigate, outletContext: context, leftGuard: guard, leftRefresh: refresh, sections, resolvePage, renderPage: renderRightPage }, h(Outlet, { context }))
  }
  const router = createMemoryRouter([{ path: '*', element: h(Routes, null, h(Route, { path: '/erp', element: h(Shell) }, pages())) }], { initialEntries: ['/erp/one'] })
  t.after(() => router.dispose())
  await ui.render(h(ERPThemeProvider, null, h(RouterProvider, { router, future: { v7_startTransition: true } })))
  return {
    ...ui,
router,
forms,
reads,
renders,
events,
    paneQueries,
    get workspace() { return workspace.current },
    open: () => ui.act(async () => setOpen(true)),
    openModal: (name) => ui.act(async () => modals[name](true)),
    collapse: () => ui.act(async () => setOpen(false)),
    side: (side) => ui.act(async () => setSide(side)),
    allow: (value) => ui.act(async () => allowRight(value)),
    block: (value) => { blockRight = value },
    fail: (value) => { failReads = value },
    read: (handler) => { readOverride = handler },
    related: async (name, request) => { let result; await ui.act(async () => { result = await splitContexts[name].openRelatedCreate(request) }); return result },
    getRelated: (name) => splitContexts[name]?.relatedCreate,
    completeRelated: async (name, id, record) => { let result; await ui.act(async () => { result = await splitContexts[name].completeRelatedCreate(id, record) }); return result },
    navigate: (to, options) => ui.act(async () => workspace.current.navigate(to, options)),
    edit: (name, value = true) => ui.act(async () => editors[name](value)),
    settle: (ms = 120) => ui.act(async () => delay(ms)),
    changed: () => ui.act(async () => {
      document.querySelector('.erp-split-pane--right button').focus()
      events.notifyRpcRecordsChanged('masterdata', 'update_material', events.captureRpcChangeSource())
    }),
  }
}

test('two panes use the same pages with independent location, search and mounted drafts through collapse', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  assert.equal(ui.router.state.location.pathname, '/erp/one')
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 1)
  await ui.act(async () => document.querySelector('[data-query-button="two"]').click())
  assert.equal(document.querySelector('[data-query="two"]').textContent, '保留搜索')
  assert.equal(ui.router.state.location.search, '')
  await ui.edit('one')
  await ui.edit('two')
  await ui.settle(35)
  await ui.act(async () => ui.forms.one.setFieldValue('note', '左栏未保存'))
  await ui.act(async () => ui.forms.two.setFieldValue('note', '右栏未保存'))
  const originalInput = document.querySelector('input[aria-label="two 备注"]')
  await ui.collapse()
  await ui.open()
  assert.equal(document.querySelector('input[aria-label="two 备注"]') === originalInput, true)
  assert.equal(ui.forms.one.getFieldValue('note'), '左栏未保存')
  assert.equal(ui.forms.two.getFieldValue('note'), '右栏未保存')
})

test('width-only changes retain the auxiliary route render while navigation still updates its page', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  await ui.act(async () => { const button = document.querySelector('button[aria-label="分栏布局"]'); button.focus(); button.click() })
  await ui.flush()
  const input = document.querySelector('input[aria-label="左栏宽度百分比"]')
  assert.equal(document.querySelector('.erp-split-layout-options button[aria-label="收起分栏"]') === null, true, 'collapse has one workspace entry outside the layout menu')
  const previous = { right: ui.renders.right, two: ui.renders.two }
  await ui.act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', keyCode: 38, which: 38, bubbles: true })))
  assert.equal(input.value, '51', 'the layout change must actually update the controlled width')
  assert.equal(ui.renders.right, previous.right, 'width changes do not render the auxiliary router again')
  assert.equal(ui.renders.two, previous.two, 'width changes do not recalculate its business page')
  await ui.navigate('/erp/three')
  assert.equal(document.querySelectorAll('[data-page="three"]').length, 1)
  assert.ok(ui.renders.three > 0, 'navigation still renders the new page')
})

test('the outside collapse control remains usable above a scoped modal and restores its exact unsaved draft', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  const pane = document.querySelector('.erp-split-pane--right')
  const anchor = pane.querySelector('button[aria-label="收起分栏"]')
  pane.getBoundingClientRect = () => ({ x: 800, y: 80, width: 600, height: 800 })
  anchor.getClientRects = () => [{}]
  anchor.getBoundingClientRect = () => ({ top: 100, bottom: 132, right: 1380, width: 32, height: 32 })
  await ui.openModal('two')
  await ui.settle()
  const draft = document.querySelector('input[aria-label="浮层草稿"]')
  draft.value = '收起后继续填写'
  assert.equal(pane.hasAttribute('inert'), true)
  const proxy = [...document.querySelectorAll('.app-overlay-chrome-control:not([hidden]) button[aria-label="收起分栏"]')].find((node) => !node.closest('[inert]'))
  assert.equal(Boolean(proxy), true, 'outside control remains accessible while the pane is inert')
  await ui.act(async () => proxy.click())
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-split-open'), 'false')
  assert.equal(draft.closest('.app-overlay-scope').hidden, true)
  await ui.open()
  await ui.settle()
  assert.equal(document.querySelector('input[aria-label="浮层草稿"]') === draft, true)
  assert.equal(draft.value, '收起后继续填写')
  assert.equal(draft.closest('.app-overlay-scope').hidden, false)
  assert.equal(pane.hasAttribute('inert'), true)
})

test('swapping visual sides preserves both drafts, search and page instances without replaying reads', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  await ui.act(async () => document.querySelector('[data-query-button="two"]').click())
  await ui.edit('one')
  await ui.edit('two')
  await ui.settle(35)
  await ui.act(async () => {
    ui.forms.one.setFieldValue('note', '原页面未保存')
    ui.forms.two.setFieldValue('note', '附加页面未保存')
  })
  const one = document.querySelector('input[aria-label="one 备注"]')
  const two = document.querySelector('input[aria-label="two 备注"]')
  const originalHeader = document.querySelector('.erp-split-pane--left .erp-business-form-page__header')
  const attachedHeader = document.querySelector('.erp-split-pane--right .erp-business-form-page__header')
  const layout = () => document.querySelector('button[aria-label="分栏布局"]')
  const swap = () => [...document.querySelectorAll('.erp-split-layout-options button')].find((node) => node.textContent.includes('左右互换'))
  await ui.act(async () => layout().click())
  await ui.flush()
  assert.equal(document.querySelector('input[aria-label="左栏宽度百分比"]').value, '50')
  assert.equal(swap().disabled, false)
  await ui.act(async () => swap().click())
  await ui.settle(35)
  assert.equal(document.querySelector('.erp-split-panels').style.direction, 'rtl')
  assert.equal(document.querySelector('.erp-split-pane--left').getAttribute('aria-label'), '右栏页面')
  assert.equal(document.querySelector('.erp-split-pane--right').getAttribute('aria-label'), '左栏页面')
  assert.equal(document.querySelector('.erp-split-pane--left .erp-business-form-page__header') === originalHeader, true)
  assert.equal(document.querySelector('.erp-split-pane--right .erp-business-form-page__header') === attachedHeader, true)
  assert.equal(document.querySelector('input[aria-label="one 备注"]') === one, true)
  assert.equal(document.querySelector('input[aria-label="two 备注"]') === two, true)
  assert.equal(ui.forms.one.getFieldValue('note'), '原页面未保存')
  assert.equal(ui.forms.two.getFieldValue('note'), '附加页面未保存')
  assert.equal(document.querySelector('[data-query="two"]').textContent, '保留搜索')
  assert.equal(ui.router.state.location.pathname, '/erp/one')
  assert.deepEqual(ui.reads, { one: 0, two: 0, three: 0 })
  await ui.collapse()
  await ui.open()
  assert.equal(document.querySelector('input[aria-label="two 备注"]') === two, true)
  assert.equal(document.querySelector('.erp-split-panels').style.direction, 'rtl')
  await ui.act(async () => layout().click())
  await ui.flush()
  assert.equal(document.querySelector('input[aria-label="左栏宽度百分比"]').value, '50')
  await ui.act(async () => swap().click())
  await ui.flush()
  assert.equal(document.querySelector('.erp-split-panels').style.direction, 'ltr')
  assert.equal(document.querySelector('input[aria-label="one 备注"]') === one, true)
  assert.equal(document.querySelector('input[aria-label="two 备注"]') === two, true)
})

test('related creation opens the original page in the other pane and completes its callback once', async (t) => {
  const ui = await setup(t)
  await ui.edit('one')
  await ui.settle(35)
  await ui.act(async () => ui.forms.one.setFieldValue('note', '原单据输入'))
  const sourceInput = document.querySelector('input[aria-label="one 备注"]')
  const created = []
  await ui.related('one', { path: '/erp/two', initialValues: { name: '待补建材料' }, onCreated: (record) => created.push(record.id) })
  assert.equal(ui.router.state.location.pathname, '/erp/one')
  assert.equal(document.querySelector('.erp-split-workspace').dataset.splitOpen, 'true')
  assert.equal(document.querySelector('input[aria-label="one 备注"]') === sourceInput, true)
  assert.equal(ui.forms.one.getFieldValue('note'), '原单据输入')
  const request = ui.getRelated('two')
  assert.equal(request.initialValues.name, '待补建材料')
  assert.equal(await ui.completeRelated('two', request.id, { id: 800 }), true)
  assert.equal(await ui.completeRelated('two', request.id, { id: 800 }), false)
  assert.deepEqual(created, [800])
  assert.equal(ui.getRelated('two'), null)
})

test('declined target leave guard and unavailable page do not start a related creation', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  ui.block(true)
  assert.equal(await ui.related('one', { path: '/erp/two', onCreated: () => assert.fail('must not bind') }), false)
  assert.equal(ui.getRelated('two'), null)
  await ui.allow(false)
  assert.equal(await ui.related('one', { path: '/erp/three', onCreated: () => assert.fail('must not bind') }), null)
  assert.equal(ui.router.state.location.pathname, '/erp/one')
})

test('related creation in the attached page can open the primary pane without replacing its source', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  const sourcePage = document.querySelector('[data-page="two"]')
  await ui.related('two', { path: '/erp/three', onCreated: () => true })
  assert.equal(ui.router.state.location.pathname, '/erp/three')
  assert.equal(document.querySelector('[data-page="two"]') === sourcePage, true)
  assert.ok(ui.getRelated('three')?.id)
  assert.equal(ui.getRelated('three').sourceSide, 'right')
})

test('source and target navigation invalidate their related callback', async (t) => {
  const ui = await setup(t)
  let binds = 0
  await ui.related('one', { path: '/erp/two', onCreated: () => { binds += 1 } })
  const first = ui.getRelated('two').id
  await ui.navigate('/erp/three')
  assert.equal(ui.getRelated('three'), null)
  assert.equal(await ui.completeRelated('three', first, { id: 800 }), false)
  await ui.related('one', { path: '/erp/two', onCreated: () => { binds += 1 } })
  const second = ui.getRelated('two').id
  await ui.act(async () => ui.router.navigate('/erp/three'))
  assert.equal(await ui.completeRelated('two', second, { id: 801 }), false)
  assert.equal(binds, 0)
})

test('disposing a replaced related request does not cancel the new request', async (t) => {
  const ui = await setup(t)
  const releaseFirst = await ui.related('one', { path: '/erp/two', onCreated: () => assert.fail('old request must not bind') })
  await ui.related('one', { path: '/erp/two', onCreated: () => true })
  const currentID = ui.getRelated('two').id
  await ui.act(async () => releaseFirst())
  assert.equal(ui.getRelated('two').id, currentID)
  assert.equal(await ui.completeRelated('two', currentID, { id: 800 }), true)
})

test('split navigation and controls share each existing heading without an extra workspace row', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  assert.equal(document.querySelectorAll('.erp-split-workspace__toolbar, .erp-split-pane__header').length, 0)
  assert.equal(document.querySelectorAll('.erp-split-pane--left .erp-business-page-header-card .erp-split-page-title').length, 1)
  assert.equal(document.querySelectorAll('button[aria-label="分栏布局"]').length, 1)
  assert.equal(document.querySelectorAll('.erp-split-pane--right button[aria-label="收起分栏"]').length, 1)
  await ui.edit('one')
  await ui.settle(35)
  const editor = document.querySelector('.erp-split-pane--left .erp-business-form-page')
  assert.equal(editor.querySelectorAll('.erp-business-form-page__header .erp-split-page-title').length, 1)
  await ui.act(async () => editor.querySelector('button[aria-label="分栏布局"]').click())
  await ui.act(async () => document.querySelector('input[aria-label="左栏宽度百分比"]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(editor.hidden, false)
  assert.equal(editor.querySelector('button[aria-label="分栏布局"]').getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement === editor.querySelector('button[aria-label="分栏布局"]'), true)
})

test('confirmed changes refresh the other pane once; reads do not loop, and drafts wait until editing ends', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  await ui.changed()
  await ui.changed()
  await ui.settle()
  assert.deepEqual(ui.reads, { one: 1, two: 0, three: 0 })
  await ui.act(async () => ui.events.notifyRpcRecordsChanged('masterdata', 'list_materials', ui.events.captureRpcChangeSource()))
  await ui.settle()
  assert.equal(ui.reads.one, 1)
  await ui.edit('one')
  await ui.settle(35)
  await ui.act(async () => ui.forms.one.setFieldValue('note', '保存后也不能覆盖这段草稿'))
  await ui.changed()
  await ui.settle()
  assert.equal(ui.reads.one, 1)
  assert.equal(ui.forms.one.getFieldValue('note'), '保存后也不能覆盖这段草稿')
  const editor = document.querySelector('.erp-split-pane--left .erp-business-form-page')
  const hint = editor.querySelector('.erp-page-actions [role="status"]')
  assert.equal(hint?.textContent, '相关资料有变动，返回列表后更新。')
  assert.equal(hint.previousElementSibling.getAttribute('aria-label'), '刷新当前页')
  assert.equal(document.querySelectorAll('.erp-split-pane--left > .ant-alert').length, 0)
  await ui.edit('one', false)
  await ui.settle()
  assert.equal(ui.reads.one, 2)
  assert.equal(document.querySelectorAll('.erp-split-pane--left .erp-page-actions [role="status"]').length, 0)
})

test('manual refresh from the pending hint still confirms and preserves a cancelled draft', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  await ui.edit('one')
  await ui.settle(35)
  await ui.act(async () => ui.forms.one.setFieldValue('note', '手动刷新不能丢失草稿'))
  await ui.changed()
  await ui.settle()
  const editor = document.querySelector('.erp-split-pane--left .erp-business-form-page')
  const hint = editor.querySelector('.erp-page-actions [role="status"]')
  assert.equal(Boolean(hint), true)
  await ui.act(async () => hint.previousElementSibling.click())
  await ui.settle(350)
  const confirmation = [...document.querySelectorAll('.ant-modal-confirm')].find((node) => node.textContent.includes('放弃未保存的修改？'))
  assert.equal(Boolean(confirmation), true)
  await ui.act(async () => [...confirmation.querySelectorAll('button')].find((node) => node.textContent.replaceAll(' ', '') === '继续编辑').click())
  await ui.settle(350)
  assert.equal(ui.reads.one, 0, '取消手动刷新保留草稿和待更新状态')
  assert.equal(ui.forms.one.getFieldValue('note'), '手动刷新不能丢失草稿')
  assert.equal(editor.hidden, false)
  assert.equal(editor.querySelectorAll('.erp-page-actions [role="status"]').length, 1)
})

test('right navigation respects the registered guard and permission revocation removes its page', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  ui.block(true)
  await ui.navigate('/erp/three')
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 1)
  assert.equal(document.querySelectorAll('[data-page="three"]').length, 0)
  ui.block(false)
  await ui.navigate('/erp/three')
  assert.equal(document.querySelectorAll('[data-page="three"]').length, 1)
  await ui.allow(false)
  assert.equal(document.querySelectorAll('[data-page="three"]').length, 0)
  assert.match(document.querySelector('.erp-split-pane--right').textContent, /当前账号不能查看这个页面/)
})

test('failed synchronized reads expose a read-only retry without clearing selection or replaying writes', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  ui.fail(true)
  await ui.changed()
  await ui.settle()
  assert.equal(ui.reads.one, 1)
  assert.match(document.querySelector('.erp-split-pane--left').textContent, /关联页面更新失败/)
  assert.equal(document.querySelectorAll('.erp-split-pane--left > .ant-alert-warning').length, 1)
  assert.equal(document.querySelectorAll('.erp-split-pane--left .erp-page-actions [role="status"]').length, 0)
  ui.fail(false)
  await ui.act(async () => [...document.querySelectorAll('button')].find((node) => node.textContent === '重试读取').click())
  assert.equal(ui.reads.one, 2)
  assert.doesNotMatch(document.querySelector('.erp-split-pane--left').textContent, /关联页面更新失败/)
})

test('a later write queues one fresh read and changing a page ignores the earlier read failure', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  let finish
  ui.read((name) => name === 'one' && ui.reads.one === 1 ? new Promise((resolve) => { finish = resolve }) : undefined)
  await ui.changed()
  await ui.settle()
  await ui.changed()
  await ui.settle()
  await ui.act(async () => finish(true))
  await ui.settle()
  assert.equal(ui.reads.one, 2)
  ui.read((name) => name === 'one' ? new Promise((resolve) => { finish = resolve }) : undefined)
  await ui.changed()
  await ui.settle()
  await ui.side('left')
  await ui.navigate('/erp/three')
  await ui.act(async () => finish(false))
  await ui.settle()
  assert.equal(document.querySelectorAll('.erp-split-pane--left [data-page="three"]').length, 1)
  assert.doesNotMatch(document.querySelector('.erp-split-pane--left').textContent, /关联页面更新失败/)
})

test('immediate browser back after a detail link ignores the already released source guard', async (t) => {
  const ui = await setup(t, { modalHasChanges: false })
  await ui.openModal('one')
  let returned = false
  const unsubscribe = ui.router.subscribe((state) => {
    if (!returned && state.location.pathname === '/erp/three') {
      returned = true
      // 历史先更新，React 还未卸载来源详情；用户此时仍能按浏览器后退。
      ui.router.navigate(-1)
    }
  })
  t.after(unsubscribe)
  await ui.act(async () => ui.router.navigate('/erp/three'))
  await ui.settle()
  assert.equal(returned, true)
  assert.equal(ui.router.state.location.pathname, '/erp/one')
  assert.equal(document.querySelectorAll('[data-page="one"]').length, 1)
  assert.equal(ui.router.state.blockers.size, 1, '返回来源后仍保留当前页的离开检查')
})

test('browser back checks an open modal even before a second page is selected', async (t) => {
  const ui = await setup(t)
  await ui.act(async () => ui.router.navigate('/erp/two'))
  await ui.open()
  await ui.openModal('two')
  assert.equal(ui.workspace.ownsNavigation, true)
  const draft = document.querySelector('input[aria-label="浮层草稿"]')
  await ui.act(async () => ui.router.navigate(-1))
  await ui.act(async () => delay(350))
  const confirmation = [...document.querySelectorAll('.ant-modal-confirm')].find((node) => node.textContent.includes('放弃未保存的修改？'))
  assert.equal(Boolean(confirmation), true)
  await ui.act(async () => [...confirmation.querySelectorAll('button')].find((node) => node.textContent.replaceAll(' ', '') === '继续编辑').click())
  await ui.act(async () => delay(350))
  assert.equal(ui.router.state.location.pathname, '/erp/two')
  assert.equal(document.querySelector('input[aria-label="浮层草稿"]') === draft, true)
  assert.equal(draft.value, '尚未保存')
  await ui.act(async () => ui.router.navigate(-1))
  await ui.settle(350)
  const retry = [...document.querySelectorAll('.ant-modal-confirm')].find((node) => !node.closest('[aria-hidden="true"], [inert]') && node.textContent.includes('放弃未保存的修改？'))
  assert.equal(Boolean(retry), true)
  await ui.act(async () => [...retry.querySelectorAll('button')].find((node) => node.textContent.replaceAll(' ', '') === '放弃修改').click())
  await ui.settle(350)
  assert.equal(ui.router.state.location.pathname, '/erp/one', '确认关闭浮层后完成原来的后退')
  assert.equal(document.querySelectorAll('input[aria-label="浮层草稿"]').length, 0)
})

test('a single-page editor retains its leave guard before any secondary page or overlay opens', async (t) => {
  const ui = await setup(t)
  await ui.edit('one')
  await ui.act(async () => ui.forms.one.setFieldValue('note', '保留未保存输入'))
  await ui.settle()
  for (const action of ['继续编辑', '放弃修改']) {
    await ui.act(async () => ui.router.navigate('/erp/three'))
    await ui.settle(350)
    const confirmation = [...document.querySelectorAll('.ant-modal-confirm')].filter((node) => !node.closest('[aria-hidden="true"], [inert]') && node.textContent.includes('放弃未保存的修改？')).at(-1)
    assert.equal(Boolean(confirmation), true)
    await ui.act(async () => [...confirmation.querySelectorAll('button')].find((node) => node.textContent.replaceAll(' ', '') === action).click())
    await ui.settle(350)
    assert.equal(ui.router.state.location.pathname, action === '继续编辑' ? '/erp/one' : '/erp/three')
    if (action === '继续编辑') assert.equal(ui.forms.one.getFieldValue('note'), '保留未保存输入')
  }
})

test('clearing the auxiliary title respects its guard and keeps a focused empty split for choosing another page', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  assert.equal(document.querySelector('.erp-split-pane--left .ant-select-clear') === null, true, 'main page has no clearing action')
  ui.block(true)
  await ui.act(async () => document.querySelector('.erp-split-pane--right .erp-split-page-title .ant-select-clear').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 1)
  ui.block(false)
  await ui.act(async () => document.querySelector('.erp-split-pane--right .erp-split-page-title .ant-select-clear').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 0)
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-split-open'), 'true')
  assert.equal(document.querySelectorAll('.erp-split-pane--right .erp-split-page-title').length, 1)
  assert.equal(document.querySelectorAll('[data-page="one"]').length, 1)
})

test('the auxiliary close button collapses empty and dirty panes in one action while retaining their editors', async (t) => {
  const ui = await setup(t)
  const close = () => document.querySelector('.erp-split-pane--right button[aria-label="收起分栏"]')
  await ui.open()
  assert.equal(Boolean(close()), true, 'an empty auxiliary pane still has a direct collapse button')
  await ui.act(async () => close().click())
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-split-open'), 'false')
  await ui.open()
  await ui.side('right')
  await ui.navigate('/erp/two')
  await ui.edit('two')
  await ui.act(async () => ui.forms.two.setFieldsValue({ note: '保留的附加页输入' }))
  const input = document.querySelector('input[aria-label="two 备注"]')
  await ui.act(async () => close().click())
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-split-open'), 'false')
  assert.equal(input.isConnected, true)
  assert.equal(document.querySelectorAll('.ant-modal-confirm').length, 0, 'hiding a retained draft does not ask to discard it')
  await ui.open()
  assert.equal(document.querySelector('input[aria-label="two 备注"]') === input, true)
  assert.equal(input.value, '保留的附加页输入')
  assert.equal(document.querySelectorAll('.erp-split-pane--left [data-page="one"]').length, 1)
})

test('Delete clears an auxiliary title only when its search text is empty and composition is inactive', async (t) => {
  const ui = await setup(t)
  await ui.open()
  await ui.navigate('/erp/two')
  const input = document.querySelector('.erp-split-pane--right .erp-split-page-title input')
  input.value = '正在搜索'
  await ui.act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })))
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 1)
  input.value = ''
  const composing = new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })
  Object.defineProperty(composing, 'isComposing', { value: true })
  await ui.act(async () => input.dispatchEvent(composing))
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 1)
  await ui.act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })))
  assert.equal(document.querySelectorAll('[data-page="two"]').length, 0)
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-split-open'), 'true')
  assert.equal(document.querySelector('.erp-split-workspace').getAttribute('data-active-pane'), 'right')
  assert.equal(document.querySelectorAll('.erp-split-pane--right .ant-select-clear').length, 0)
  assert.equal(document.querySelectorAll('.erp-split-pane--right button[aria-label="收起分栏"]').length, 1)
})

test('split preferences keep pages independent, restore after clamping and follow the default after reset', async (t) => {
  const ui = await createReactTestHarness(t)
  const { useSplitWidth, useWorkspaceWidth } = await import('../../common/components/layout/SplitDivider.jsx')
  let details
  let workspace
  function Example({ storageKey, max, initial }) {
    details = useSplitWidth({ storageKey, initial, min: 350, max, right: true })
    workspace = useWorkspaceWidth('test.workspace')
    return null
  }
  const render = (key, max = 800, initial = 440) =>
    ui.render(h(Example, { key, storageKey: key, max, initial }))
  await render('test.history')
  await ui.act(() => {
    details.commit(601.5)
    workspace.commit(59)
  })
  await render('test.history', 490)
  assert.equal(details.value, 490)
  await render('test.audit')
  assert.equal(details.value, 440)
  assert.equal(workspace.value, 59)
  await render('test.history')
  assert.equal(details.value, 601.5)
  await ui.act(() => {
    details.reset()
    workspace.reset()
  })
  await render('test.history', 780, 480)
  assert.equal(details.value, 480)
  assert.equal(workspace.value, 50)
  assert.equal(window.localStorage.getItem('test.history'), null)
  assert.equal(window.localStorage.getItem('test.workspace'), null)
})

test('split keyboard sizing still works without browser storage', async (t) => {
  const ui = await createReactTestHarness(t)
  const { useWorkspaceWidth } = await import('../../common/components/layout/SplitDivider.jsx')
  const previous = Object.getOwnPropertyDescriptor(window, 'localStorage')
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('denied') } })
  t.after(() => Object.defineProperty(ui.runtimeWindow, 'localStorage', previous))
  let size
  function Example() {
    size = useWorkspaceWidth('test.disabled')
    return null
  }
  await ui.render(h(Example))
  const press = (key) => ui.act(() => size.keyDown(new window.KeyboardEvent('keydown', { key })))
  await press('ArrowLeft')
  assert.equal(size.value, 49)
  await press('End')
  await press('ArrowRight')
  assert.equal(size.value, 68)
  await press('Home')
  assert.equal(size.value, 32)
  await press('Enter')
  assert.equal(size.value, 50)
})

test('实时调宽合并同帧移动，取消和释放不会留下待写入的旧位置', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SplitDivider, useSplitWidth } = await import('../../common/components/layout/SplitDivider.jsx')
  let renders = 0
  function Layout() {
    renders += 1
    const size = useSplitWidth({ initial: 400, min: 350, max: 600, right: true, storageKey: 'test.live' })
    return h('div', { style: { '--app-split-width': `${size.value}px` } }, h(SplitDivider, { size, label: '调宽' }))
  }
  await ui.render(h(Layout))
  const handle = ui.container.querySelector('[role=slider]')
  const width = () => handle.parentElement.style.getPropertyValue('--app-split-width')
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  let captured
  handle.setPointerCapture = (id) => { captured = id }
  handle.releasePointerCapture = () => { captured = null }
  handle.hasPointerCapture = (id) => captured === id
  const pointer = (type, x, id = 1) => {
    const e = new window.MouseEvent(type, { bubbles: true, clientX: x })
    Object.defineProperties(e, { isPrimary: { value: true }, pointerId: { value: id } })
    handle.dispatchEvent(e)
  }
  const before = renders
  await ui.act(async () => {
    pointer('pointerdown', 500)
    pointer('pointermove', 470)
    pointer('pointermove', 420)
    pointer('pointermove', 410, 2)
    assert.equal(width(), '400px')
    await frame()
    assert.equal(width(), '480px')
    assert.equal(window.localStorage.getItem('test.live'), null)
    assert.equal(renders, before)
    pointer('pointermove', 320)
    pointer('pointercancel', 320)
    await frame()
    assert.equal(width(), '400px')
    assert.equal(handle.hasAttribute('data-resizing'), false)
    pointer('pointerdown', 500)
    pointer('pointermove', 460)
    pointer('pointerup', 440)
    await frame()
  })
  assert.equal(width(), '460px')
  assert.equal(window.localStorage.getItem('test.live'), '460')
  assert.equal(renders, before + 1)
  await ui.act(async () => {
    pointer('pointerdown', 500)
    pointer('pointermove', 300)
    await frame()
    assert.equal(width(), '600px')
    window.dispatchEvent(new window.Event('blur'))
    pointer('pointerup', 300)
    await frame()
  })
  assert.equal(width(), '460px')
  assert.equal(window.localStorage.getItem('test.live'), '460')
})

test('双栏手动刷新成功只提示一次，取消静默，失败显示一处只读重试', async (t) => {
  const ui = await setup(t)
  const { message } = await import('../../common/utils/antdApp.js')
  const notices = []
  for (const key of ['success', 'error', 'warning']) t.mock.method(message, key, (text) => notices.push([key, text]))
  await ui.open()
  await ui.navigate('/erp/two')
  const refresh = () => ui.act(async () => { await ui.workspace.refresh('left') })
  await refresh()
  assert.deepEqual(notices, [['success', '当前页面数据已刷新']])
  ui.read(() => null)
  await refresh()
  assert.equal(notices.length, 1)
  const warnings = () => document.querySelectorAll('.erp-split-pane--left > .ant-alert-warning').length
  assert.equal(warnings(), 0)
  ui.read(() => false)
  await refresh()
  assert.equal(warnings(), 0, '页面已处理失败，分栏不重复提供重试')
  assert.equal(notices.length, 1)
  ui.read(() => Promise.reject(new Error('offline')))
  await refresh()
  assert.equal(warnings(), 1)
  assert.equal(notices.length, 1)
  ui.read(() => true)
  await ui.changed()
  await ui.settle()
  assert.equal(warnings(), 0)
  assert.equal(notices.length, 1)
})

test('右栏连续写入保留本栏参数，不继承左栏筛选', async (t) => {
  const ui = await setup(t)
  await ui.act(async () => ui.paneQueries.one.setQuery({ q: 'left' }))
  await ui.open()
  await ui.navigate('/erp/two?q=right')
  await ui.act(async () => {
    const { setQuery, read } = ui.paneQueries.two
    setQuery((params) => { params.set('scope', 'production'); return params })
    const next = read()
    next.set('page', '2')
    setQuery(next)
  })
  assert.deepEqual(Object.fromEntries(ui.paneQueries.two.query), { q: 'right', scope: 'production', page: '2' })
  assert.equal(ui.router.state.location.search, '?q=left')
})
