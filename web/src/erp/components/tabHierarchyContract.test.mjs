import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

const options = [{ value: 'a', label: '第一项' }, { value: 'b', label: '第二项' }]
const navigation = {
  pathname: '/erp/warehouse/inbound',
search: '',
activeKey: 'a',
label: '收货来源',
  items: options.map(({ value, label }) => ({ key: value, label })),
}

test('按实际获准的模块页签数切换形态，保留选中项、方向键和点击', async (t) => {
  const view = await createReactTestHarness(t)
  const { MemoryRouter } = await import('react-router-dom')
  const { PageTabHierarchy } = await import('./PageTabHierarchy.jsx')
  const { BusinessModuleViewTabs } = await import('./BusinessModuleTabs.jsx')
  const { BusinessViewSwitch } = await import('./business-visualizations/BusinessVisualizationFrame.jsx')
  const changes = []
  const inner = h(BusinessViewSwitch, { options, value: 'a', onChange: (key) => changes.push(key) })
  const warehouse = h(BusinessModuleViewTabs, { navigation })
  const render = (tabs, child) => view.render(h(MemoryRouter, {
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, h(PageTabHierarchy, { workspace: tabs && { tabs } }, child)))
  const check = (label, boxed) => {
    const bar = view.container.querySelector(`[role="tablist"][aria-label="${label}"]`)
    assert.ok(bar, label)
    assert.equal(bar.classList.contains('erp-navigation-tabs--boxed'), boxed)
    assert.equal(bar.classList.contains('erp-navigation-tabs'), !boxed)
    assert.equal(bar.querySelectorAll('[role="tab"]').length, 2)
    assert.equal(bar.querySelector('[aria-selected="true"]').textContent, '第一项')
    return bar
  }
  for (const tabs of [null, [{}], [{}, {}]]) {
    const boxed = tabs?.length > 1
    await render(tabs, warehouse)
    check('收货来源', boxed)
    await render(tabs, inner)
    const bar = check('查询视图', boxed)
    await view.act(async () => {
      bar.firstElementChild.dispatchEvent(new view.runtimeWindow.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    assert.equal(document.activeElement === bar.lastElementChild, true)
  }
  assert.deepEqual(changes, ['b', 'b', 'b'])
  await render(null, h(BusinessModuleViewTabs, { navigation }, inner))
  check('收货来源', false)
  check('查询视图', true)
  assert.equal(view.container.querySelectorAll('.erp-navigation-tabs').length, 1)
})

test('第三层在测试态报错，包括模块页签和工具栏结果区占用的层级', async (t) => {
  await createReactTestHarness(t)
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { PageTabHierarchy, PageTabContent } = await import('./PageTabHierarchy.jsx')
  const { BusinessViewSwitch } = await import('./business-visualizations/BusinessVisualizationFrame.jsx')
  const tabs = (child) => h(BusinessViewSwitch, { options, value: 'b' }, child)
  const third = /最多两层视图页签/u
  assert.throws(() => renderToStaticMarkup(tabs(tabs(tabs()))), third)
  assert.throws(() => renderToStaticMarkup(h(PageTabHierarchy, { workspace: { tabs: [{}, {}] } }, h(PageTabContent, { active: true }, tabs()))), third)
})

// 主视图的第二个兄弟控件不会继承第一个控件的 Context，必须在源码入口拦截。
function checkPage(source, file) {
  const { program } = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const imports = new Map()
  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration') continue
    for (const binding of node.specifiers) {
      imports.set(binding.local.name, binding.imported?.name || basename(node.source.value, '.jsx'))
    }
  }
  const primary = []
  function visit(node, depth = 0) {
    if (!node?.type) return
    if (node.type === 'JSXElement') {
      const tag = node.openingElement
      const name = imports.get(tag.name.name) || tag.name.name
      const attr = (key) => tag.attributes.find((a) => a.name?.name === key)
      const shared = ['BusinessViewSwitch', 'BusinessModuleViewTabs', 'PageViewTabs'].includes(name)
      const raw = ['SlidingTabList', 'SlidingTabs', 'Tabs'].includes(name) ||
        attr('role')?.value?.value === 'tablist'
      if (raw) {
        assert.ok(['DashboardPage.jsx', 'BusinessDashboardPage.jsx', 'WorkbenchPage.jsx',
          'QualityInspectionsPage.jsx', 'PermissionCenterPage.jsx'].includes(file),
          `${file} 必须通过共享视图切换响应模块层级`)
        primary.push(node.loc.start.line)
      } else if (shared) {
        assert.ok(depth < 2, `${file} 第三层视图切换，行号 ${node.loc.start.line}`)
        if (!depth) primary.push(node.loc.start.line)
        depth += 1
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach((child) => visit(child, depth))
      else if (value?.type) visit(value, depth)
    }
  }
  visit(program)
  assert.ok(primary.length <= 1, `${file} 存在多排主视图切换，行号 ${primary.join('、')}`)
}

test('扫描业务页，拦截直接下划线、别名和重复主切换', () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const files = globSync('pages/**/*.jsx', { cwd: root, exclude: ['**/*.test.jsx'] })
  assert.ok(files.includes('pages/OutsourcingOrdersPage.jsx'))
  for (const file of [...files, 'components/finance/FinanceWorkspace.jsx', 'components/production-records/ProductionRecordsLayout.jsx']) {
    checkPage(readFileSync(root + file, 'utf8'), basename(file))
  }
  checkPage('const a = <BusinessViewSwitch><BusinessModuleViewTabs /></BusinessViewSwitch>', 'Other.jsx')
  assert.throws(() => checkPage('const a = <BusinessViewSwitch><BusinessViewSwitch><BusinessViewSwitch /></BusinessViewSwitch></BusinessViewSwitch>', 'Other.jsx'), /第三层/u)
  assert.throws(() => checkPage("import Main from './SlidingTabList.jsx'; const a = <Main />", 'Other.jsx'), /模块层级/u)
  assert.throws(() => checkPage('const a = <SlidingTabList boxed />', 'Other.jsx'), /模块层级/u)
  assert.throws(() => checkPage("import { BusinessViewSwitch as Pick } from './frame'; const a = <><Pick /><Pick /></>", 'Other.jsx'), /多排/u)
})
