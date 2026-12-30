import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { transformWithEsbuild } from 'vite'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  fileURLToPath(
    new URL('./DevPermissionRelationshipsPage.jsx', import.meta.url)
  ),
  'utf8'
)
const navigationSource = readFileSync(
  fileURLToPath(
    new URL('../config/devPermissionNavigation.mjs', import.meta.url)
  ),
  'utf8'
)
const menuSource = readFileSync(
  fileURLToPath(
    new URL(
      '../components/DevPermissionNavigationOverview.jsx',
      import.meta.url
    )
  ),
  'utf8'
)
const graphSource = readFileSync(
  fileURLToPath(
    new URL('../components/DevPermissionRelationshipGraph.jsx', import.meta.url)
  ),
  'utf8'
)
const visualizationSource = readFileSync(
  fileURLToPath(
    new URL('../../common/components/diagram/DiagramViewer.jsx', import.meta.url)
  ),
  'utf8'
)
const responsibilitySource = readFileSync(
  fileURLToPath(
    new URL('../components/DevRoleResponsibilityGraph.jsx', import.meta.url)
  ),
  'utf8'
)
const matrixSource = readFileSync(
  new URL('../components/DevTaskResponsibilityMatrix.jsx', import.meta.url),
  'utf8'
)
const dutyDetailSource = readFileSync(
  new URL('../components/DevTaskDutyDetail.jsx', import.meta.url),
  'utf8'
)

test('permission capability page and menu remain valid JSX', async () => {
  for (const [name, code] of [
    ['page', source],
    ['menu', menuSource],
    ['graph', graphSource],
    ['visualization', visualizationSource],
    ['responsibilities', responsibilitySource],
    ['matrix', matrixSource],
    ['duty-detail', dutyDetailSource],
  ]) {
    await transformWithEsbuild(code, `${name}.jsx`, {
      loader: 'jsx',
      jsx: 'automatic',
    })
  }
})

test('有效权限四个页签分别关联当前面板，面板由选中页签命名', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Page } = await import('./DevPermissionRelationshipsPage.jsx')
  const { DevWorkspaceNavigation } = await import('../components/DevPageNav.jsx')
  const { ERPThemeProvider } = await import('../../common/theme/erpTheme.jsx')
  t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 503 }))
  await ui.render(h(
    MemoryRouter,
    { initialEntries: ['/__dev/permission-relationships?tab=menu'] },
    h(ERPThemeProvider, { browserStorageKey: 'permission-tabs-test' }, h(DevWorkspaceNavigation, null, h(Page)))
  ))
  await ui.flush()
  const list = ui.container.querySelector('[role="tablist"][aria-label="有效权限内容"]')
  assert(list.closest('[data-workbench-area="operations"]'))
  assert.equal(list.querySelectorAll('[role="tab"]').length, 4)
  for (const value of ['menu', 'access', 'review', 'graph']) {
    const tab = list.querySelector(`#permission-effective-tab-${value}`)
    await ui.act(() => tab.click())
    await ui.flush()
    assert.equal(tab.getAttribute('aria-selected'), 'true')
    assert.equal(tab.getAttribute('aria-controls'), `permission-effective-panel-${value}`)
    const panel = ui.container.querySelector(`[role="tabpanel"]#${tab.getAttribute('aria-controls')}`)
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
  }
})

test('权限核对的明细表和规则图解互斥，两种读法保留公式入口', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Review } = await import('../components/DevPermissionReview.jsx')
  const context = { ready: true, roles: [{ role_key: 'reviewer', name: '核对岗', permissions: [] }] }
  for (const diagram of [false, true, false]) {
    await ui.render(h(MemoryRouter, null, h(Review, { context, diagram, permissions: [], rows: [] })))
    assert.equal(Boolean(ui.container.querySelector('table')), !diagram)
    assert.equal(Boolean(ui.container.querySelector('.erp-business-formulas__chart')), diagram)
    assert.equal(ui.container.querySelector('.erp-formula-ref').textContent, '权限公式')
  }
})

test('permission lookup reads the controlled snapshot without business writes or impersonation', () => {
  assert.match(source, /readPermissionRelationshipSnapshot/u)
  assert.match(source, /base|snapshot/u)
  assert.match(source, /AbortController/u)
  assert.match(source, /request === requestRef\.current/u)
  assert.doesNotMatch(
    source + navigationSource + menuSource + dutyDetailSource,
    /adminRpc|JsonRpc|AUTH_SCOPE|admin-login|set_roles|set_role_settings|publishApprovalSettings|applyApprovalSettings/u
  )
  assert.match(source, /getPermissionRelationshipContext/u)
  assert.match(navigationSource, /getPermissionRelationshipContext/u)
  assert.match(source, /实际可用范围以员工登录后的权限结果为准/u)
})

test('permission lookup preserves the shared Mermaid view, capability checks and role responsibilities', () => {
  assert.match(source, /aria-label="岗位与业务能力"/u)
  assert.match(source, /aria-label="功能与可用结果"/u)
  assert.match(source, /buildPermissionCapabilityGroups/u)
  assert.match(source, /搜索功能/u)
  assert.match(source, /DevPermissionRelationshipGraph/u)
  assert.match(graphSource, /<DiagramViewer\b[^>]*\bresponsive\b/u)
  assert.match(visualizationSource, /MermaidRenderer/u)
  assert.match(graphSource, /graph=\{model\}/u)
  assert.match(visualizationSource, /showSourceOnError=\{false\}/u)
  assert.match(graphSource, /请选择功能范围/u)
  assert.match(graphSource, /未授予/u)
  assert.match(source, /<SlidingTabList[^>]*boxed[^>]*aria-label="有效权限内容"/u)
  for (const label of ['权限关系图', '电脑', '手机', '授权明细', '责任矩阵']) {
    assert.match(source, new RegExp(`label: '${label}'`, 'u'))
  }
  assert.match(source, /tabKey === 'graph'/u)
  assert.match(source, /showDuties \? \(/u)
  assert.match(source, /buildTaskResponsibilityView/u)
  assert.match(matrixSource, /buildResponsibilityGraph\(view, roleLabel\)/u)
  assert.match(matrixSource, /graph=\{graph\}/u)
  assert.match(readFileSync(new URL('../config/devRoleResponsibilities.mjs', import.meta.url), 'utf8'), /buildBusinessFlowMermaid\(/u)
  assert.match(dutyDetailSource, /taskHandlingPermissionKeys/u)
  assert.match(source, /DevRoleResponsibilityGraph/u)
  assert.match(responsibilitySource, /BusinessActionRelations/u)
  assert.match(responsibilitySource, /预设功能/u)
  assert.match(responsibilitySource, /另外授权/u)
  assert.match(source, /<AppPanel/u)
  assert.match(source, /tabKey === 'menu'/u)
  assert.match(source, /panel === 'evidence'/u)
  assert.match(source, /panel === 'responsibilities'/u)
  assert.match(source, /单据能否操作还需满足业务状态与责任条件/u)
})

test('岗位职责与动作就地切换，角色配置保留正式入口和返回焦点', () => {
  for (const key of [
    'mode',
    'target',
    'module',
    'q',
    'status',
    'tab',
    'scope',
    'panel',
    'duty',
    'activity',
    'dutyRole',
    'dutyPanel',
    'matrixRole',
    'matrixAction',
  ]) {
    assert.match(source, new RegExp(`['"]${key}['"]`, 'u'))
  }
  assert.match(source, /useNavigate/u)
  assert.match(source, /\/erp\/system\/permissions\?tab=roles&role=/u)
  assert.match(source, /onSelect=\{\(duty\) => updateSearch\(\{ duty, activity: '' \}\)\}/u)
  assert.match(source, /onSelectAction=\{\(activity\) => updateSearch\(\{ activity \}\)\}/u)
  assert.match(responsibilitySource, /selectedKey=\{actionKey\}/u)
  assert.match(responsibilitySource, /onSelect=\{onSelectAction\}/u)
  assert.match(responsibilitySource, /onOpenRole\(role\.key\)/u)
  assert.doesNotMatch(source + responsibilitySource, /onOpenChain/u)
  assert.doesNotMatch(source, /window\.location|window\.open/u)
  assert.match(source, /preventScroll: true/u)
  assert.doesNotMatch(source, /scrollIntoView/u)
})

test('menus keep the shared formal projection instead of copying page capability filters', () => {
  assert.match(
    source,
    /buildPermissionRelationshipNavigationModel\(contextInput\)/u
  )
  for (const helper of [
    'getNavigationSections',
    'getCustomerNavigationPresentation',
    'getSidebarNavigationSections',
    'groupSidebarNavigationSections',
    'buildRoleGuidedNavigation',
  ]) {
    assert.match(navigationSource, new RegExp(helper, 'u'))
  }
  assert.match(menuSource, /实际侧栏 \/ 可用菜单/u)
  assert.doesNotMatch(menuSource, /显示当前对象的完整侧栏入口|完整导航|__order/u)
  assert.match(menuSource, /onPage\(page.key\)/u)
  assert.match(source, /label: '权限核对'/u)
  assert.doesNotMatch(source + menuSource, /\.\.\/\.\.\/erp\/components/u)
})
