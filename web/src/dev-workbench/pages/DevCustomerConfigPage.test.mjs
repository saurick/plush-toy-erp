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
test('route defaults preserve explicit invalid customer identity and clear stale task parameters', () => {
  assert.equal(
    resolveCustomerConfigLocation('').canonicalSearch,
    'customer=yoyoosun'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=%20').canonicalSearch,
    'customer=yoyoosun'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=unknown').canonicalSearch,
    'customer=unknown'
  )
  assert.equal(
    resolveCustomerConfigLocation('customer=yoyoosun&customer=unknown')
      .canonicalSearch,
    'customer=yoyoosun&customer=unknown'
  )
  const value = resolveCustomerConfigLocation(
    'customer=yoyoosun&view=diff&section=runtime&action=test-apply&release=batch-a'
  )
  assert.equal(
    value.canonicalSearch,
    'customer=yoyoosun&release=batch-a'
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
  assert.match(container.textContent, /暂无流程策略草案/u)
  assert.match(container.textContent, /发布候选流程1 项 · 未核验目标/u)
  assert.match(container.textContent, /此流程选择未匹配登记定义/u)

  await render(h(MemoryRouter, null, h(CustomerStrategyReview, {
    summary: { ...customerPackageSummary, runtimeProcessSelections: [] },
  })))
  assert.match(container.textContent, /暂无流程策略草案/u)
  assert.match(container.textContent, /暂无发布候选流程/u)
  assert.equal(Boolean(container.querySelector('[role="combobox"], [aria-label="当前流程或策略"]')), false)

  await render(h(CustomerExtensionRegistry, { summary: customerPackageSummary }))
  assert.match(container.textContent, /样本扩展/u)
  assert.match(container.textContent, /仅记录待评审扩展候选，当前没有运行时实现/u)
  assert.doesNotMatch(container.textContent, /暂无扩展登记/u)
  const extension = container.querySelector('table[aria-label="客户包扩展登记"] tbody tr')
  assert.equal(extension.getAttribute('aria-expanded'), 'false')
  await act(() => extension.click())
  assert.equal(extension.getAttribute('aria-expanded'), 'true')
  const detail = document.querySelector('[role="dialog"]')
  assert.match(detail.textContent, /样本扩展/u)
  assert.match(detail.textContent, /编译去向/u)
  await act(() => detail.querySelector('button[aria-label="关闭详情"]').click())
  assert.equal(extension.getAttribute('aria-expanded'), 'false')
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
    await act(() => controls.navigate('validation'))
    assert.equal(controls.activeTask, 'validation')
    await act(() => controls.navigate('release'))
    await act(() => controls.navigate('review'))
    assert.equal(controls.activeSection, 'flow')
    await act(() => controls.selectSection('fields'))
    assert.equal(controls.location.search.includes('section='), false)
    await act(() => controls.selectCustomer('unknown'))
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
