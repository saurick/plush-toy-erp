import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { summarizeModelErpParity } from './devModelErpBindings.mjs'
import { composition, scenes } from './devModelIndex.mjs'
import { modelLibrary } from './devModelLibrary.mjs'
import {
  distinctResultCount,
  reviewCases,
  inventoryCheck,
  simulateReview,
  reviewSettings,
  reviewGaps,
  filterReviewGaps,
  reviewScopes,
} from './devModelReview.mjs'
import { buildBusinessRuleRows, businessTestKey } from './devBusinessRules.mjs'
import { readBusinessConnectionRules } from './devBusinessConnectionRules.mjs'
import { readIntegrationScenarios } from './devIntegration.mjs'
import { devFlowExplorerLibraryURL } from './devRoutes.mjs'
import { modelReviewURL, resolveDevWorkspaceTool, DEV_WORKSPACE_TOOLS } from './devWorkspaceTools.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { directorySelection, firstReceiptAction } from './devModelWorkspace.mjs'
import { PURCHASE_INBOUND_CHECKS } from './devPurchaseInboundChecks.mjs'

const interfaces = readIntegrationScenarios(
  readFileSync(new URL('../../../../server/docs/api.md', import.meta.url), 'utf8')
)
const rules = buildBusinessRuleRows()
const settings = reviewSettings({ runtimeProcessSelections: DEV_FLOW_STATE_CATALOG.processDefinitions })
const connectionRules = readBusinessConnectionRules(
  readFileSync(new URL('../../../../docs/architecture/业务节点驱动规范.md', import.meta.url), 'utf8')
)
const base = { rules, settings, chain: {}, interfaces, connectionRules }
const baseline = reviewCases(base)

test('用例与门禁保留专题入口，客户配置只保留两个新专题，旧任务并入差异与影响', () => {
  const tools = DEV_WORKSPACE_TOOLS.filter((t) => t.views.some((view) => view.review))
  assert.equal(tools.length, 2)
  assert.equal(tools.flatMap((t) => t.views.filter((view) => view.review)).length, 4)
  assert.equal(tools.flatMap((t) => t.subviews).filter((v) => v.review).length, 1)
  assert.deepEqual(DEV_WORKSPACE_TOOLS.filter((t) => !t.views.some((view) => view.review)).map((t) => t.key).sort(), [
    'business-rules', 'customer-config', 'delivery', 'docs', 'drill-recovery', 'execution', 'flow-explorer',
    'infrastructure', 'integration', 'product-core', 'project-skills', 'quality', 'task-handling', 'ui-design', 'version-center',
  ])
  const customer = DEV_WORKSPACE_TOOLS.find((t) => t.key === 'customer-config')
  assert.equal(customer.search, '?review=impact')
  assert.deepEqual(customer.views.map((v) => v.search), ['?review=impact', '?review=extensions'])
  assert.deepEqual(customer.subviews.map((v) => v.label), ['配置字段', '配置声明', '流程与策略', '整包校验', '发布交接'])
  assert(customer.subviews.every((v) => v.primaryLabel === '配置差异与影响'))
  for (const item of tools) {
    assert.equal(item.search, item.views[0].search)
    for (const view of [...item.views, ...item.subviews].filter((v) => v.review)) {
      const url = new URL(modelReviewURL(view.review, { origin: firstReceiptAction }), 'http://localhost')
      assert.equal(resolveDevWorkspaceTool(url.pathname, url.search).view, view)
      assert.equal(url.searchParams.get('origin'), firstReceiptAction)
    }
    for (const v of item.views) assert.equal(resolveDevWorkspaceTool(v.route, v.search).view, v)
  }
  for (const review of ['truth', 'ci']) {
    const route = '/__dev/quality-gates'
    const direct = resolveDevWorkspaceTool(route, `?review=${review}`)
    assert.equal(direct.view.review, review)
    assert.equal(direct.view, resolveDevWorkspaceTool(route, `?view=governance&review=${review}`).view)
  }
  for (const search of [
    '?view=bad&review=ci',
    '?view=&review=truth',
    '?view=governance&view=bad&review=ci',
    '?review=truth&review=ci',
    '?view=governance&review=ci&review=truth',
    '?view=governance&review=truth&guide=flows',
  ]) {
    assert.equal(resolveDevWorkspaceTool('/__dev/quality-gates', search)?.view.review, undefined)
  }
  assert.throws(() => modelReviewURL('https://outside.invalid'), /未登记/u)
})
test('业务用例按节点映射支持直达和原有带规则范围的书签，拒绝混入其他报告条件', () => {
  const route = '/__dev/testing'
  assert.equal(modelReviewURL('mapping'), `${route}?review=mapping`)
  const mapping = resolveDevWorkspaceTool(route, '?review=mapping')
  assert.equal(mapping.view.review, 'mapping')
  assert.equal(mapping.primaryView.label, '业务用例')
  assert(!mapping.tool.views.includes(mapping.view))
  assert.equal(resolveDevWorkspaceTool(route, '?view=coverage&coverage=rules&review=mapping&item=order').view, mapping.view)
  for (const key of ['matrix', 'drift']) {
    assert.equal(modelReviewURL(key), `${route}?view=${key}`)
    assert.equal(resolveDevWorkspaceTool(route, `?review=${key}&item=order`).view.review, key)
    for (const suffix of ['&review=matrix', '&view=coverage', '&coverage=rules', '&view=archive', '&reportSource=snapshot']) {
      assert.equal(resolveDevWorkspaceTool(route, `?review=${key}${suffix}`).view.review, undefined)
    }
  }
  for (const search of ['?review=mapping&review=matrix', '?review=mapping&view=archive', '?review=mapping&caseQuery=x',
    '?view=coverage&coverage=rules&review=mapping&reportSource=snapshot']) {
    assert.notEqual(resolveDevWorkspaceTool(route, search)?.view.review, 'mapping', search)
  }
})

test('业务用例三个索引共用一级选中项，从专题返回时进入默认规则索引', async (t) => {
  const { container, render, act } = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation } = await import('../components/DevPageNav.jsx')
  const { BusinessCaseIndex } = await import('../components/DevBusinessRulesPanel.jsx')
  let current
  function Navigation() {
    const { pathname, search } = useLocation()
    current = resolveDevWorkspaceTool(pathname, search)
    const index = h(BusinessCaseIndex, { value: current.view.review || current.view.sourceKey })
    return h(DevWorkspaceNavigation, null, h(DevPageHeaderNavigation), index)
  }
  await render(h(MemoryRouter, {
    initialEntries: ['/__dev/testing?view=coverage&coverage=rules&reportSource=snapshot&ruleCategory=quantity'],
  }, h(Navigation)))
  const tabs = [...container.querySelectorAll('[role="tab"]')]
  assert.deepEqual(tabs.map((tab) => tab.textContent), [
    '六类验证矩阵', '缺口与漂移', '业务用例', '业务覆盖', '代码覆盖', '验收要求', '测试指引',
  ])
  const choose = async (label) => {
    const button = [...tabs, ...container.querySelectorAll('[aria-label="业务用例索引"] label')]
      .find((item) => item.textContent === label)
    assert(button, label)
    await act(() => button.click())
    const selected = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.textContent)
    assert.deepEqual(selected, [label === '缺口与漂移' ? label : '业务用例'])
  }
  await choose('按节点映射')
  assert.equal(current.view.review, 'mapping')
  await choose('缺口与漂移')
  assert.equal(current.view.review, 'drift')
  await choose('业务用例')
  assert.equal(current.view, current.primaryView)
  assert.equal(current.view.sourceKey, 'rules')
  await choose('按节点映射')
  assert.equal(current.view.review, 'mapping')
  await choose('按链路')
  assert.equal(current.view.sourceKey, 'source-cases')
  await choose('按规则')
  assert.equal(current.view, current.primaryView)
})

test('页头只恢复核对专题的查询，验收要求从运行与验收打开', async (t) => {
  const { container, render, act } = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation } = await import('../components/DevPageNav.jsx')
  let current
  function Navigation() {
    current = useLocation()
    return h(DevWorkspaceNavigation, null, h(DevPageHeaderNavigation))
  }
  const choose = async (label) => {
    const tab = [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent === label)
    await act(() => tab.click())
  }
  const initialEntries = ['/__dev/testing?view=coverage&coverage=gates']
  await render(h(MemoryRouter, { initialEntries }, h(Navigation)))
  await choose('代码覆盖')
  await choose('验收要求')
  assert.equal(current.search, '?view=coverage&coverage=acceptance')
  assert.deepEqual(current.state.toolViews.positions, {})
  const review = '?review=matrix&query=QMS'
  await render(h(MemoryRouter, { key: 'matrix', initialEntries: [`/__dev/testing${review}`] }, h(Navigation)))
  await choose('代码覆盖')
  await choose('六类验证矩阵')
  assert.equal(current.search, review)
})

test('从质量共享入口点击顶栏专题时切换到测试路由并选中对应页签', async (t) => {
  const { container, render, act } = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation } = await import('../components/DevPageNav.jsx')
  let current
  function Navigation() {
    current = useLocation()
    return h(DevWorkspaceNavigation, null, h(DevPageHeaderNavigation))
  }
  const initialEntries = ['/__dev/quality?view=coverage&coverage=rules']
  for (const [label, review] of [['缺口与漂移', 'drift'], ['六类验证矩阵', 'matrix']]) {
    await render(h(MemoryRouter, { key: review, initialEntries }, h(Navigation)))
    assert.equal(current.pathname, '/__dev/quality')
    const tab = [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent === label)
    assert(tab, label)
    await act(() => tab.click())
    assert.equal(current.pathname, '/__dev/testing')
    assert.equal(current.pathname + current.search, modelReviewURL(review))
    assert.equal(container.querySelector('[role="tab"][aria-selected="true"]').textContent, label)
  }
})

test('从质量共享路由切到按节点映射，进入登记的测试路由并保留客户和返回状态', async (t) => {
  const { container, render, act } = await createReactTestHarness(t)
  const { BusinessCaseIndex } = await import('../components/DevBusinessRulesPanel.jsx')
  const state = { flowReturnFrames: [{ pathname: '/__dev/quality' }] }
  let current
  function Index() {
    current = useLocation()
    const { view } = resolveDevWorkspaceTool(current.pathname, current.search)
    return h(BusinessCaseIndex, { value: view.review || view.sourceKey })
  }
  for (const [search, expected] of [
    ['?view=coverage&coverage=rules', '?review=mapping'],
    ['?view=source-cases&customer=yoyoosun&reportSource=snapshot', '?review=mapping&customer=yoyoosun'],
  ]) {
    const initialEntries = [{ pathname: '/__dev/quality', search, state }]
    await render(h(MemoryRouter, { key: search, initialEntries }, h(Index)))
    const mapping = [...container.querySelectorAll('[aria-label="业务用例索引"] label')]
      .find((item) => item.textContent === '按节点映射')
    await act(() => mapping.click())
    assert.equal(current.pathname, '/__dev/testing')
    assert.equal(current.search, expected)
    assert.equal(resolveDevWorkspaceTool(current.pathname, current.search).view.review, 'mapping')
    assert.deepEqual(current.state, state)
  }
})

test('同源盘点覆盖目录全部类型，检查端点缺失和跨链误绑，保留目录筛选键', () => {
  const inventory = inventoryCheck()
  const parity = summarizeModelErpParity(DEV_FLOW_STATE_CATALOG, modelLibrary, composition, scenes)
  assert.equal(parity.nodes, inventory.total)
  assert.equal(parity.standardActionsMapped, inventory.directory.standard)
  assert.equal(parity.objectsMapped, inventory.directory.entries.object)
  assert.deepEqual(parity.problems, [])
  assert.equal(inventory.total, 285)
  assert.deepEqual(inventory.roles, { all: 285, action: 132, carrier: 153 })
  assert.deepEqual(inventory.directory.entries, { object: 69, action: 87, flow: 129 })
  assert.equal(inventory.directory.standard, 118)
  assert.equal(inventory.taskActions, 14)
  for (const [kind, size] of Object.entries({ standard: 118, object: 69, flow: 129, action: 132, carrier: 153 })) {
    assert.equal(directorySelection(modelLibrary, { kind }).rows.length, size)
  }
  assert.equal(inventory.counts.length, 9)
  assert.equal(
    inventory.counts.reduce((sum, c) => sum + c.count, 0),
    inventory.total
  )
  assert.equal(inventory.points.length, 163)
  assert.deepEqual(inventory.missing, [])
  assert.deepEqual(inventory.unresolved, [])
  const first = inventory.points[0]
  const byId = new Map(modelLibrary.byId)
  byId.set(first.id, { chainKey: 'wrong' })
  const malformed = inventoryCheck(DEV_FLOW_STATE_CATALOG, {
    ...modelLibrary,
    byId,
    relations: [{ from: first.id, to: 'missing' }],
  })
  assert(malformed.missing.length > 0)
  assert.equal(malformed.unresolved.length, 1)
  assert.equal(
    devFlowExplorerLibraryURL({ type: 'business_action' }),
    '/__dev/flow-explorer?library=all&type=business_action'
  )
})
test('六类矩阵按真实用例身份去重。未实际执行、仅静态匹配与缺少直接关联分别保留', () => {
  const { rows, mappings } = baseline
  assert.equal(new Set(rows.map((x) => x.key)).size, rows.length)
  assert.deepEqual(new Set(rows.map((r) => r.scope)), new Set(reviewScopes.map((s) => s.value)))
  assert.equal(rows[0].nodes[0], firstReceiptAction)
  assert.equal(rows[0].testID, businessTestKey(PURCHASE_INBOUND_CHECKS.find((c) => c.key === 'partial').test))
  assert.equal(rows.filter((r) => r.scope === 'scene').length, 66)
  assert.equal(rows.filter((r) => r.scope === 'external').length, interfaces.length + 1)
  assert.equal(rows.filter((r) => r.scope === 'edge').length, modelLibrary.stepRelations.length + 1)
  assert.equal(mappings.length, rules.length)
  assert.deepEqual(
    rows.filter((r) => r.status === 'passed'),
    []
  )
  assert(rows.every((row) => row.nodes.every((id) => modelLibrary.byId.has(id))))
  assert(rows.some((r) => r.status === 'matched'))
  const gaps = reviewGaps(rows, mappings, inventoryCheck())
  for (const { id } of mappings.filter((r) => !r.nodes.length)) assert(gaps.some((g) => g.rule?.id === id))
  assert(gaps.some((g) => g.type === '未接入'))
})
test('缺口按全部来源检索后计数，证据变化和推演保留同一对象身份', () => {
  const { rows, mappings } = baseline
  const inventory = {
    missing: [{ key: 'case-a', scenario: '跨链场景', id: 'missing-step' }],
    unresolved: [{ from: 'first-step', to: 'missing-step' }],
  }
  const gaps = reviewGaps(rows, mappings, inventory)
  assert.equal(new Set(gaps.map((gap) => gap.key)).size, gaps.length)
  const search = (term, kind = '') => filterReviewGaps(gaps, term, kind)
  const filtered = search(' MISSING-step ', 'point')
  assert.equal(filtered.matches.length, 1)
  assert.equal(filtered.matches[0].label, '跨链场景')
  assert.deepEqual(filtered.options.map((option) => option.count).filter(Boolean), [2, 1, 1])
  const rule = gaps.find((gap) => gap.rule?.tests.length)
  for (const term of [rule.target, rule.rule.standard, rule.rule.tests[0].name]) {
    assert(search(term, 'rule').matches.includes(rule))
  }
  assert.equal(search('无匹配的缺口编号').matches.length, 0)
  assert.equal(search('QMS', 'rule').matches.length, 0)
  const external = search('QMS', 'unwired').matches.find((gap) => gap.check.config === 'external-qms')
  assert.equal(search(external.target).matches[0].key, external.key)
  const updated = reviewGaps(simulateReview(rows, 'qms', settings), [], inventoryCheck())
  const selected = updated.find((gap) => gap.key === external.key)
  assert.equal(selected.check.actual, 'unwired')
  assert.equal(selected.direction, '核对推演条件')
  assert.match(selected.advice, /历史结果/u)
  assert.equal(search('', 'unverified').matches.length, rows.filter((row) => row.status === 'unverified').length)
})
test('反例推演不改写实测，仓库只读不污染未关联节点。取消后恢复原始证据', () => {
  const sample = baseline.rows.map((r) =>
    r.nodes.includes(firstReceiptAction) ? { ...r, status: 'passed' } : r
  )
  for (const mode of ['readonly', 'reject', 'missingBranch', 'qms']) {
    const rows = simulateReview(sample, mode, settings)
    assert(rows.some((row) => row.reason))
    assert.deepEqual(
      rows.map((r) => r.actual),
      sample.map((r) => r.status)
    )
  }
  const rejected = simulateReview(sample, 'reject', settings)
  assert.equal(rejected[0].status, 'passed')
  assert.equal(rejected.find((row) => row.key === 'edge:reject-inbound').status, 'intercept')
  const partial = sample.filter((row) => row.testID === sample[0].testID)
  assert.equal(partial.length, 2)
  assert.equal(distinctResultCount(partial, ['passed']), 1)
  const rows = simulateReview(sample, 'readonly', settings)
  assert.equal(rows[0].status, 'intercept')
  assert.equal(rows[0].actual, 'passed')
  assert.equal(sample[0].status, 'passed')
  assert.equal(rows.find((r) => r.config === 'external-qms').status, 'unwired')
  assert.deepEqual(
    simulateReview(sample, 'baseline', settings).map((r) => r.status),
    sample.map((r) => r.status)
  )
})
test('接续条件不足时静态匹配不通过，整段与边均指出缺项，缺少授权时不能从节点推定具备能力', () => {
  const handoff = baseline.rows.find((row) => row.label === '生成采购应付草稿 → 过账采购应付')
  const path = baseline.rows.find((row) => row.label === '采购到货至应付')
  for (const row of [handoff, path]) {
    assert.equal(row.status, 'attention')
    assert.match(row.expected, /缺少接续条件/u)
  }
  const status = (roles) =>
    reviewCases({ ...base, settings: reviewSettings({}, roles) }).rows.find(
      (row) => row.config === 'warehouse'
    ).status
  assert.equal(status(), 'undeclared')
  assert.equal(status([]), 'attention')
  assert.equal(status([{ capabilityKeys: ['warehouse.inbound.confirm'] }]), 'matched')
})
test('只有当批接口用例执行通过且清理完毕才显示通过。未知变体不指向已有流程', () => {
  const current = {
    current: true,
    scenarios: [{ ...interfaces[0], status: 'passed' }],
    run: { status: 'passed', cleanupComplete: true },
  }
  const result = (integration) =>
    reviewCases({ ...base, integration }).rows.find((r) => r.key === `external:${interfaces[0].test}`).status
  assert.equal(result(current), 'passed')
  assert.equal(result({ ...current, current: false }), 'stale')
  assert.equal(result({ ...current, run: { status: 'passed', cleanupComplete: false } }), 'blocked')
  assert.equal(result({ ...current, scenarios: [] }), 'missing')
  const unknown = reviewSettings({
    runtimeProcessSelections: [{ ...DEV_FLOW_STATE_CATALOG.processDefinitions[0], variantKey: 'missing' }],
  }).find((x) => x.source === '流程变体')
  assert.equal(unknown.valid, false)
  assert.deepEqual(unknown.nodes, [])
  assert(settings.filter((x) => x.category === 'fixed').every((x) => !x.mode))
})

test('每个侧栏工具的一级页签与实际页头逐项一致，默认只选首项', async (t) => {
  const { container, render } = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation } = await import('../components/DevPageNav.jsx')
  for (const tool of DEV_WORKSPACE_TOOLS) {
    const navigation = h(DevWorkspaceNavigation, null, h(DevPageHeaderNavigation))
    await render(h(MemoryRouter, { key: tool.key, initialEntries: [tool.route + tool.search] }, navigation))
    const tabs = [...container.querySelectorAll('[role="tab"]')]
    const labels = tool.views.length === 1 ? [] : tool.views.map((view) => view.label)
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('aria-label') || tab.textContent), labels, tool.key)
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('aria-selected')), labels.map((_, i) => String(i === 0)), tool.key)
  }
})
