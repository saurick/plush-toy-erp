import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import {
  createReactTestHarness,
  installTestDOM,
  registerJSXTestLoader,
} from '../../../scripts/test/reactRuntime.mjs'
import {
  customerConfigTaskSearch,
  releaseHistoryForBatch,
  resolveCustomerConfigLocation,
} from './customer-config/navigation.mjs'

registerJSXTestLoader()
test('配置影响图只展示四条影响与约束关系', async () => {
  const { impactGraph } = await import('./model-review/ReviewGraph.mjs')
  const graph = impactGraph({ key: 'scope', label: '授权范围', nodes: ['stock'] }, 1)
  assert.equal(graph.notation, 'dependency')
  assert.deepEqual(graph.labels, { main: '影响与约束' })
  assert.deepEqual(graph.edges.map(({ from, to, kind }) => [from, to, kind]), [
    ['config', 'nodes', 'main'], ['config', 'tests', 'main'],
    ['nodes', 'guard', 'main'], ['tests', 'guard', 'main'],
  ])
})

test('route defaults preserve explicit invalid customer identity and clear stale task parameters', () => {
  assert.equal(
    resolveCustomerConfigLocation('').canonicalSearch,
    'customer=yoyoosun&review=impact'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=%20').canonicalSearch,
    'customer=yoyoosun&review=impact'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=unknown').canonicalSearch,
    'customer=unknown&review=impact'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=yoyoosun&customer=unknown')
      .canonicalSearch,
    'customer=yoyoosun&customer=unknown&review=impact'
  )
  const value = resolveCustomerConfigLocation(
    'customer=yoyoosun&view=diff&section=runtime&action=test-apply&release=batch-a'
  )
  assert.equal(
    value.canonicalSearch,
    'customer=yoyoosun&release=batch-a&view=preflight&section=fields'
  )
  assert.equal(
    resolveCustomerConfigLocation('view=assets&view=diff&release=a&release=b')
      .activeTask,
    'review'
  )
  assert.equal(
    resolveCustomerConfigLocation('view=assets&view=diff&release=a&release=b')
      .requestedReleaseBatch,
    ''
  )
})

test('validation drops obsolete actions while release keeps its deep link', () => {
  const release = customerConfigTaskSearch(
    'customer=yoyoosun&view=preflight&section=flow&release=batch-a',
    'release'
  )
  const route = resolveCustomerConfigLocation(release)
  assert.equal(route.activeTask, 'release')
  const query = new URLSearchParams(route.canonicalSearch)
  assert.equal(query.get('view'), 'import')
  assert.equal(query.get('action'), 'release')
  assert.equal(route.requestedReleaseBatch, 'batch-a')
  const validation = resolveCustomerConfigLocation('view=import&action=test-apply')
  assert.equal(validation.activeTask, 'validation')
  assert.equal(new URLSearchParams(validation.canonicalSearch).has('action'), false)
  const relation = resolveCustomerConfigLocation('view=preflight&section=flow&detail=relations&field=sample')
  assert.equal(relation.activeDetail, 'relations')
  assert.equal(relation.selectedField, 'sample')
  assert.equal(resolveCustomerConfigLocation('section=extensions&detail=relations').activeDetail, '')
  const normal = customerConfigTaskSearch('view=preflight&section=flow&detail=strategy', 'validation', 'flow')
  assert.deepEqual(Object.fromEntries(new URLSearchParams(normal)), { customer: 'yoyoosun', view: 'import' })
  assert.equal(resolveCustomerConfigLocation(normal).activeTask, 'validation')
  assert.throws(() => customerConfigTaskSearch('', '__proto__'), /Unknown/u)
})

test('SDK 接入链指向受控 API 和领域账本，禁止直写与五个节点的职责可就地查阅', async (t) => {
  const { container, render, runtimeWindow } = await createReactTestHarness(t)
  const { CustomerExtensionRegistry } = await import('./customer-config/CustomerExtensionRegistry.jsx')
  await render(h(MemoryRouter, null, h(CustomerExtensionRegistry, { summary: {} })))
  const chart = container.querySelector('[data-chart="sdk"]')
  assert(chart.querySelector('[data-diagram-notation="c4Container"]'))
  const nodes = [...chart.querySelectorAll('[data-graph-node]')]
  assert.deepEqual(nodes.map((node) => node.dataset.graphNode), ['adapter', 'sdk', 'gateway', 'usecase', 'ledgers'])
  const note = container.querySelector('.erp-archive-note')
  const details = ['外部编码和单位', '不自动重试写操作', '对象范围授权', '唯一写入口', '受控事务']
  for (const [index, node] of nodes.entries()) {
    await act(() => node.dispatchEvent(new runtimeWindow.MouseEvent('click', { bubbles: true })))
    assert.equal(node.getAttribute('aria-pressed'), 'true')
    assert(note.textContent.includes(details[index]), node.dataset.graphNode)
  }
  const blocked = chart.querySelector('path[data-connection-kind="exception"][role="button"]')
  assert.equal(blocked.getAttribute('aria-label'), '禁止越过 L4 直写核心表')
  await act(() => blocked.dispatchEvent(new runtimeWindow.MouseEvent('click', { bubbles: true })))
  assert.match(note.textContent, /禁止越过 L4 直写核心表/u)
  assert.equal(container.querySelector('table'), null)
  await readView(container, '接入合同')
  assert.equal(container.querySelector('[data-chart]'), null)
  assert.match(container.querySelector('table[aria-label="扩展与 SDK 边界"]').textContent, /未联调/u)
  await readView(container, '外部接入图')
  assert.match(container.querySelector('.erp-archive-note').textContent, /禁止越过 L4/u)
})

async function readView(container, label) {
  const option = [...container.querySelectorAll('.erp-filter-chip__label')].find((el) => el.textContent === label)
  assert.ok(option, label)
  await act(() => option.closest('button').click())
  assert.equal(option.closest('button').getAttribute('aria-pressed'), 'true')
}

test('preflight keeps strategy and extension states visible with different package contents', async (t) => {
  const { container, render } = await createReactTestHarness(t)
  const { buildCustomerConfigDevOverview, DEV_CUSTOMER_CONFIG_REGISTRY } = await import('../config/devCustomerConfig.mjs')
  const { default: CustomerStrategyReview } = await import('./customer-config/CustomerStrategyReview.jsx')
  const { CustomerExtensionRegistry } = await import('./customer-config/CustomerExtensionRegistry.jsx')
  const { customerPackage } = DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun
  const { customerPackageSummary } = buildCustomerConfigDevOverview({
    customerKey: 'yoyoosun',
    customerPackage: {
      ...customerPackage,
      processPolicies: [],
      runtimeProcessSelections: [{ ...customerPackage.runtimeProcessSelections[0], variantKey: 'unmatched_variant' }],
      extensionPoints: [{ key: 'test_extension', label: '样本扩展', status: 'preview_only', runtimeEnabled: false }],
    },
  })

  await render(h(MemoryRouter, null, h(CustomerStrategyReview, { summary: customerPackageSummary })))
  assert.doesNotMatch(container.textContent, /暂无流程策略草案/u)
  assert.match(container.textContent, /发布候选流程1 项 · 未核验目标/u)
  assert.match(container.textContent, /此流程选择未匹配登记定义/u)
  await readView(container, '策略草案')
  assert.match(container.textContent, /暂无流程策略草案/u)

  await render(h(MemoryRouter, null, h(CustomerStrategyReview, {
    summary: { ...customerPackageSummary, runtimeProcessSelections: [] },
  })))
  assert.match(container.textContent, /暂无流程策略草案/u)
  await readView(container, '发布候选流程')
  assert.match(container.textContent, /暂无发布候选流程/u)
  assert.equal(Boolean(container.querySelector('[role="combobox"], [aria-label="当前流程或策略"]')), false)

  await render(h(CustomerExtensionRegistry, { summary: customerPackageSummary }))
  const checkBoundaries = () => {
    const table = container.querySelector('table[aria-label="对内配置收窄边界"][data-table-lines="appearance"]')
    assert.deepEqual(Array.from(table.querySelectorAll('tbody tr'), (row) => row.cells[1].textContent), [
      '配置包声明收窄', '客户私有仓隔离', '受控流程与策略变体', '单客私有部署红线',
    ])
    assert.match(table.textContent, /ActiveRevision.*在途.*冻结.*tenant_id/u)
    assert.doesNotMatch(table.textContent, /对外/u)
    assert.equal(container.querySelectorAll('[data-workbench-area="content"], a, [role="link"], [href]').length, 0)
  }
  await readView(container, '配置收窄边界')
  checkBoundaries()
  await readView(container, '本包扩展登记')
  assert.match(container.textContent, /样本扩展/u)
  assert.match(container.textContent, /仅记录待评审扩展候选，当前没有运行时实现/u)
  assert.doesNotMatch(container.textContent, /暂无扩展登记/u)
  const extension = container.querySelector('table[aria-label="客户包扩展登记"] tbody tr')
  assert.match(extension.textContent, /声明状态 · 仅预览.*执行开关 · 声明关闭/u)
  assert.doesNotMatch(extension.textContent, /test_extension|preview_only|false/u)
  assert.equal(extension.getAttribute('aria-expanded'), 'false')
  await act(() => extension.click())
  assert.equal(extension.getAttribute('aria-expanded'), 'true')
  const detail = document.querySelector('[role="dialog"]')
  assert.match(detail.textContent, /样本扩展/u)
  assert.match(detail.textContent, /test_extension/u)
  assert.match(detail.textContent, /编译去向/u)
  await act(() => detail.querySelector('button[aria-label="关闭详情"]').click())
  assert.equal(extension.getAttribute('aria-expanded'), 'false')
  const empty = buildCustomerConfigDevOverview({
    customerKey: 'yoyoosun', customerPackage: { ...customerPackage, extensionPoints: [] },
  })
  await render(h(CustomerExtensionRegistry, { summary: empty.customerPackageSummary }))
  assert.match(container.textContent, /暂无扩展登记.*当前没有运行时扩展能力/u)
  assert.doesNotMatch(container.textContent, /extensionPoints: \[\]/u)
  assert.equal(container.querySelectorAll('table[aria-label="客户包扩展登记"]').length, 0)
  await readView(container, '配置收窄边界')
  checkBoundaries()
  await readView(container, '本包扩展登记')
  await render(h(CustomerExtensionRegistry, { summary: { ...empty.customerPackageSummary, extensionRegistryChecks: [] } }))
  assert.match(container.textContent, /无法核对扩展登记/u)
  assert.doesNotMatch(container.textContent, /暂无扩展登记/u)
})

test('release history is bound to the explicitly selected evidence batch', () => {
  const first = {
    action: 'release-readiness',
    status: 'passed',
    result: { releaseBatch: 'batch-a' },
  }
  const second = {
    action: 'release-readiness',
    status: 'blocked',
    result: { releaseBatch: 'batch-b' },
  }
  assert.equal(releaseHistoryForBatch([first, second], 'batch-b'), second)
  assert.equal(releaseHistoryForBatch([first, second], 'batch-a'), first)
  assert.equal(releaseHistoryForBatch([first], ''), null)
  assert.equal(releaseHistoryForBatch([first], 'batch-b'), null)
})

test('客户配置专题书签保留筛选和选择，显式任务优先且规范化可重复执行', () => {
  const impact = resolveCustomerConfigLocation('review=impact&customer=reference-customer&origin=step&scope=config&item=warehouse')
  assert.equal(impact.activeTask, 'review')
  assert.equal(impact.activeSection, 'impact')
  const query = new URLSearchParams(impact.canonicalSearch)
  assert.deepEqual(Object.fromEntries(query), {
    customer: 'reference-customer', origin: 'step', scope: 'config', item: 'warehouse', review: 'impact',
  })
  assert.equal(resolveCustomerConfigLocation(query).canonicalSearch, impact.canonicalSearch)
  const extension = resolveCustomerConfigLocation('review=extensions')
  assert.equal(extension.activeSection, 'extensions')
  assert.equal(extension.canonicalSearch, 'customer=yoyoosun&review=extensions')
  assert.equal(resolveCustomerConfigLocation('review=impact&view=import&action=release').activeTask, 'release')
  assert.equal(resolveCustomerConfigLocation('view=preflight&section=extensions').canonicalSearch, extension.canonicalSearch)
  assert.equal(resolveCustomerConfigLocation('view=import&section=impact').activeSection, 'impact')
  assert.equal(resolveCustomerConfigLocation('review=impact&review=extensions').activeSection, 'impact')
  assert.equal(resolveCustomerConfigLocation('field=brand.brandMark').activeSection, 'fields')
})

test('URL restores tasks, review tabs, details, and browser history', async () => {
  const dom = installTestDOM()
  const { useCustomerConfigRoute } =
    await import('./customer-config/useCustomerConfigRoute.mjs')
  const root = createRoot(document.createElement('div'))
  let controls
  function Probe() {
    controls = {
      ...useCustomerConfigRoute(),
      location: useLocation(),
      history: useNavigate(),
    }
    return null
  }
  try {
    await act(() =>
      root.render(
        h(
          MemoryRouter,
          {
            initialEntries: [
              '/__dev/customer-config?customer=yoyoosun&view=import&action=test-apply',
            ],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h(Probe)
        )
      )
    )
    assert.equal(controls.activeTask, 'validation')
    await act(() => controls.navigate('release'))
    assert.equal(controls.activeTask, 'release')
    await act(() => controls.history(-1))
    assert.equal(controls.activeTask, 'validation')
    await act(() => controls.history(1))
    assert.equal(controls.activeTask, 'release')
    await act(() => controls.navigate('review'))
    await act(() => controls.selectSection('flow'))
    assert.equal(controls.activeSection, 'flow')
    await act(() => controls.selectDetail('evidence'))
    assert.equal(controls.activeDetail, 'evidence')
    assert.equal(controls.activeSection, 'flow')
    await act(() => controls.selectDetail(''))
    await act(() => controls.selectView('extensions'))
    assert.equal(controls.activeSection, 'extensions')
    await act(() => controls.selectView('impact'))
    assert.equal(controls.activeSection, 'flow')
    await act(() => controls.selectSection('fields'))
    assert.equal(controls.activeSection, 'fields')
    await act(() => controls.selectSection('impact'))
    await act(() => controls.selectImpact({ origin: 'step', item: 'warehouse', scope: 'config' }))
    const impactSearch = controls.location.search
    await act(() => controls.selectSection('validation'))
    assert.equal(controls.activeTask, 'validation')
    await act(() => controls.selectSection('release'))
    assert.equal(controls.activeTask, 'release')
    await act(() => controls.selectSection('impact'))
    assert.equal(controls.activeSection, 'impact')
    assert.equal(controls.location.search, impactSearch)
    assert.equal(new URLSearchParams(controls.location.search).get('item'), 'warehouse')
    await act(() => controls.selectCustomer('unknown'))
    assert.doesNotMatch(controls.location.search, /(?:origin|item|scope)=/u)
    assert.equal(controls.overview.status, 'missing')
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
})

function deferred() {
  let resolve
  const promise = new Promise((accept) => {
    resolve = accept
  })
  return { promise, resolve }
}
const response = (payload) => ({
  ok: true,
  status: 200,
  json: async () => payload,
})

test('重读样本回执时取消迟到读取，旧报告绝不取得新身份', async (t) => {
  const dom = installTestDOM()
  const { useCustomerConfigOperations } = await import('./customer-config/useCustomerConfigOperations.mjs')
  const { buildCustomerConfigDevOverviewFromSearch } = await import('../config/devCustomerConfig.mjs')
  const requests = []
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const read = deferred()
    requests.push({ read, url, options })
    return read.promise
  })
  const root = createRoot(document.createElement('div'))
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  let controls
  function Probe({ activeTask }) {
    controls = useCustomerConfigOperations({ activeTask, overview, requestedReleaseBatch: '' })
    return null
  }
  const sample = (reportPath) => response({
    operations: [
      { customerKey: 'reference-customer', action: 'dry-run', status: 'passed', result: { reportPath: 'another' } },
      { action: 'dry-run', status: 'passed', result: { reportPath: 'unscoped' } },
      { customerKey: overview.customerKey, action: 'dry-run', status: 'passed', result: { reportPath } },
    ],
  })
  try {
    await act(() => root.render(h(Probe, { activeTask: 'review' })))
    assert.equal(requests.length, 0)
    await act(() => root.render(h(Probe, { activeTask: 'validation' })))
    assert.equal(requests.length, 1)
    assert.equal('handleRunDryRun' in controls, false)
    await act(() => controls.retryRead())
    assert.equal(requests[0].options.signal.aborted, true)
    await act(async () => requests[1].read.resolve(sample('latest')))
    await act(async () => requests[0].read.resolve(sample('stale')))
    assert.equal(controls.dryRunState.historical, true)
    assert.equal(controls.dryRunState.result.reportPath, 'latest')
    assert(requests.every(({ url, options }) => String(url).includes('/operations') && !options.body && !options.method))
  } finally {
    await act(() => root.unmount())
    assert(requests.every(({ options }) => options.signal.aborted))
    dom.restore()
  }
})

test('readiness requires a target and preserves history without qualifying a new batch or destination', async (t) => {
  const dom = installTestDOM()
  const { useCustomerConfigOperations } =
    await import('./customer-config/useCustomerConfigOperations.mjs')
  const { buildCustomerConfigDevOverviewFromSearch } =
    await import('../config/devCustomerConfig.mjs')
  const { registerAntdAppApis } = await import('../../common/utils/antdApp.js')
  registerAntdAppApis({ message: { success() {}, warning() {}, error() {} } })
  const testTarget = 'customer-test-133'
  const productionTarget = 'production-133'
  const checks = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('/operations'))
      { return response({
        operations: [
          ...[undefined, 'reference-customer'].map((customerKey) => ({
            customerKey,
            action: 'release-readiness',
            status: 'passed',
            result: { releaseBatch: 'batch-a', deploymentTarget: productionTarget },
          })),
          {
            customerKey: 'yoyoosun',
            action: 'release-readiness',
            status: 'passed',
            result: { customerKey: 'reference-customer', releaseBatch: 'batch-a', deploymentTarget: productionTarget },
          },
          {
            customerKey: 'yoyoosun',
            action: 'release-readiness',
            status: 'passed',
            result: { customerKey: 'yoyoosun', releaseBatch: 'batch-a', deploymentTarget: testTarget },
          },
        ],
      }) }
    if (String(url).includes('/release-batches'))
      { return response({ batches: ['batch-a', 'batch-b'] }) }
    checks.push(url)
    throw new Error('unexpected operation request')
  })
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  const root = createRoot(document.createElement('div'))
  let controls
  function Probe({ batch }) {
    controls = useCustomerConfigOperations({
      activeTask: 'release',
      overview,
      requestedReleaseBatch: batch,
    })
    return null
  }
  try {
    await act(async () => {
      root.render(h(Probe, { batch: 'batch-a' }))
      await Promise.resolve()
    })
    assert.equal(controls.releaseBatch, 'batch-a')
    assert.equal(controls.releaseState.status, 'idle')
    assert.equal('handleCheckReleaseReadiness' in controls, false)
    assert.equal(checks.length, 0)
    await act(() => controls.setReleaseTarget(productionTarget))
    assert.equal(controls.releaseState.status, 'idle')
    await act(() => controls.setReleaseTarget(testTarget))
    assert.equal(controls.releaseState.status, 'historical')
    await act(() => root.render(h(Probe, { batch: 'batch-b' })))
    assert.equal(controls.releaseState.status, 'idle')
    await act(() => root.render(h(Probe, { batch: 'batch-a' })))
    assert.equal(controls.releaseState.status, 'historical')
    await act(() => controls.setReleaseTarget(productionTarget))
    assert.equal(controls.releaseState.status, 'idle')
    assert.deepEqual(checks, [])
    await act(() => root.render(h(Probe, { batch: '' })))
    assert.equal(controls.releaseState.status, 'idle')
  } finally {
    await act(() => root.unmount())
    registerAntdAppApis({})
    dom.restore()
  }
})
