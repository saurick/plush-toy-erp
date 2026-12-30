import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useRef, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

test('门禁规则和核对专题切换页面时共用同一个页签条', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation, useDevWorkspaceNavigation } = await import('./DevPageNav.jsx')
  function Page() {
    const { currentTool } = useDevWorkspaceNavigation()
    return h(DevPageHeaderNavigation, { key: currentTool.view.review || 'rules' })
  }
  const header = h(DevWorkspaceNavigation, null, h(Page))
  await ui.render(h(MemoryRouter, { initialEntries: ['/__dev/quality-gates?view=governance'] }, header))
  const strip = ui.container.querySelector('[role="tablist"]')
  assert.ok(strip)
  for (const label of ['同源真源核对', 'CI 与原型门禁', '门禁规则']) {
    const button = [...strip.querySelectorAll('[role="tab"]')].find((item) => item.textContent === label)
    assert.ok(button, label)
    await ui.act(() => button.click())
    assert.equal(ui.container.querySelector('[role="tablist"]') === strip, true)
    assert.equal(button.getAttribute('aria-selected'), 'true')
  }
})

test('GitLab 主按钮和六个快捷入口固定指向项目，新标签页与控制台隔离', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Header } = await import('./DevPageHeader.jsx')
  const { DevWorkspaceNavigation } = await import('./DevPageNav.jsx')
  const header = h(Header, { title: h('h1', null, '质量门禁') })
  await ui.render(h(MemoryRouter, { initialEntries: ['/__dev/quality-gates?view=run'] }, h(DevWorkspaceNavigation, null, header)))
  const group = ui.container.querySelector('[role="group"][aria-label="GitLab"]')
  const more = group.querySelector('button[aria-haspopup="menu"]')
  assert.equal(more.getAttribute('aria-expanded'), 'false')
  assert.equal(group.querySelectorAll('a').length, 1)
  await ui.act(async () => { more.click() })
  await ui.flush()
  assert.equal(more.getAttribute('aria-expanded'), 'true')
  const links = [group.querySelector('a'), ...document.querySelectorAll('[aria-label="GitLab 快捷入口"] a')]
  const expected = [
    ['GitLab 流水线', 'pipelines?ref=main'],
    ['提交记录', 'commits/main'],
    ['作业列表', 'jobs'],
    ['代码仓库', 'tree/main'],
    ['发布版本', 'releases'],
    ['部署环境', 'environments'],
    ['制品仓库', 'packages'],
  ]
  assert.equal(links.length, expected.length)
  for (const [index, [label, path]] of expected.entries()) {
    const link = links[index]
    assert.equal(link.textContent.trim(), label)
    assert.equal(link.href, `https://gitlab.saurick.me/saurick/plush-toy-erp/-/${path}`)
    assert.equal(link.target, '_blank')
    assert.equal(link.rel, 'noopener noreferrer')
  }
})

test('页头导航往返保留标题焦点、页签节点和已有面板状态', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DevWorkspaceNavigation } = await import('./DevPageNav.jsx')
  const [{ default: Header, DevPageRefresh }, { default: Nav }, { default: Tabs }] = await Promise.all([
    import('./DevPageHeader.jsx'),
    import('./DevTaskNav.jsx'),
    import('../../common/components/navigation/SlidingTabs.jsx'),
  ])
  let titleRef
  let refreshes = 0
  function Page() {
    const [view, setView] = useState('versions')
    titleRef = useRef(null)
    const items = [
      { key: 'versions', label: '版本与部署', children: h('input', { 'aria-label': '保留筛选', defaultValue: '' }) },
      { key: 'history', label: '操作记录', children: h('p', null, '已有操作记录') },
    ]
    return h('div', null, h(Header, {
        title: h('h1', { ref: titleRef, tabIndex: -1 }, '版本发布'),
        navigation: h(Nav, { idPrefix: 'dev-header-test', ariaLabel: '版本发布视图', items: items.map(({ key, label }) => ({ value: key, label })), value: view, onChange: setView, compact: true }),
      }), h(DevPageRefresh, { label: '刷新状态', disabled: view === 'history', onClick: () => { refreshes += 1 } }), h(Tabs, { id: 'dev-header-test', activeKey: view, items, onChange: setView, renderTabBar: () => null })
    )
  }
  await ui.render(h(MemoryRouter, null, h(DevWorkspaceNavigation, null, h(Page))))
  const header = ui.container.querySelector('[data-workbench-area="title"]')
  const nav = header.querySelector('[role="tablist"]')
  assert.ok(header.querySelector('header[data-workbench-heading] h1'))
  assert.equal(header.querySelector('header [role="tablist"], header .ant-segmented'), null)
  const title = titleRef.current
  const filter = ui.container.querySelector('input')
  filter.value = '保留这个查询'
  const click = async (node) => {
    await ui.act(() => node.click())
    await ui.flush()
  }
  await click(header.querySelector('.erp-dev-page-header__tools button[data-page-refresh]'))
  assert.equal(refreshes, 1)
  await click(nav.querySelector('#dev-header-test-tab-history'))
  assert.equal(header.querySelector('.erp-dev-page-header__tools button[data-page-refresh]').disabled, true)
  const panel = ui.container.querySelector('#dev-header-test-panel-history')
  assert.equal(panel.getAttribute('aria-labelledby'), 'dev-header-test-tab-history')
  assert.equal(ui.container.querySelectorAll('[role="tablist"]').length, 1)
  await click(nav.querySelector('#dev-header-test-tab-versions'))
  assert.equal(filter.isConnected, true)
  assert.equal(filter.value, '保留这个查询')
  assert.equal(ui.container.querySelector('[data-workbench-area="title"]') === header, true)
  assert.equal(header.querySelector('[role="tablist"]') === nav, true)
  assert.equal(titleRef.current === title, true)
  assert.equal(header.querySelector('.erp-dev-page-header__tools button[data-page-refresh]').disabled, false)
  titleRef.current.focus()
  assert.equal(document.activeElement === title, true)
})

test('无一级页签时不创建空导航，客户范围与失败反馈留在操作区', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Header } = await import('./DevPageHeader.jsx')
  const scope = h('section', { 'aria-label': '客户配置范围' }, h('p', { role: 'alert' }, '当前客户未登记'))
  const { WorkbenchToolbar } = await import('./WorkbenchPattern.jsx')
  await ui.render(h(MemoryRouter, null, h(Header, { title: h('h1', null, '客户配置') }), h(WorkbenchToolbar, { surface: true }, scope)
  ))
  assert.equal(ui.container.querySelector('.erp-dev-page-header__navigation') === null, true)
  assert.equal(ui.container.querySelector('.erp-dev-page-header__tools') === null, true)
  assert.equal(ui.container.querySelectorAll('h1').length, 1)
  assert.equal(ui.container.querySelector('.erp-dev-page-header [role="alert"]'), null)
  assert.equal(ui.container.querySelector('[data-workbench-area="operations"] [role="alert"]').textContent, '当前客户未登记')
})

test('当前视图独占刷新，抽屉重读留在原处，切到静态内容后移除旧回调', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Header, DevPageRefresh } = await import('./DevPageHeader.jsx')
  const { DevWorkspaceNavigation } = await import('./DevPageNav.jsx')
  const calls = []
  function Page({ view, loading }) {
    return h(
      DevWorkspaceNavigation,
      null,
      h(Header, { title: h('h1', null, '接口与数据') }),
      view && h(DevPageRefresh, { label: view, loading, onClick: () => calls.push(view) }),
      h('aside', null, h(DevPageRefresh, { local: true, label: '重读详情', onClick: () => calls.push('详情') })),
    )
  }
  const show = (view, loading = false) => ui.render(h(MemoryRouter, null, h(Page, { view, loading })))
  await show('刷新权限关联')
  const tools = ui.container.querySelector('.erp-dev-page-header__tools')
  const button = tools.querySelector('[data-page-refresh]')
  assert.equal(tools.children.length, 3)
  assert.equal(tools.lastElementChild === button, true)
  assert.equal(button.title, '刷新权限关联')
  await ui.act(() => button.click())
  await show('刷新场景证据', true)
  assert.equal(button.getAttribute('aria-label'), '刷新场景证据')
  await ui.act(() => button.click())
  await show('刷新场景证据')
  await ui.act(() => button.click())
  await ui.act(() => ui.container.querySelector('aside button').click())
  assert.deepEqual(calls, ['刷新权限关联', '刷新场景证据', '详情'])
  await show(null)
  assert.equal(button.isConnected, false)
  assert.equal(tools.children.length, 2)
})
