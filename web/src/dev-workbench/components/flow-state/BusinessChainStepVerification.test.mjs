import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { businessRuleTests, businessTestKey } from '../../../../../scripts/qa/lib/business-rule-catalog.mjs'

const chain = catalog.businessChains.find(
  (chain) => chain.key === 'purchase_to_inventory'
)
const step = chain.steps.find((step) => step.toNodeKey === 'purchase_accepted')
const testingClient = {
  summary: async () => ({ operations: {}, busy: { active: false, kind: '', profile: '' } }),
}
const emptyDatabase = { kind: 'plush.integration-evidence', scenarios: [], current: false, ruleTests: [] }
const render = (Component, props = {}, initial = '') =>
  h(
    MemoryRouter,
    {
      future: { v7_startTransition: true, v7_relativeSplatPath: true },
      initialEntries: [`/${initial}`],
    },
    h(Component, { catalog, chain, step, testingClient, ...props })
  )

test('交接详情保留岗位、独立结果和验证摘要，读取失败可恢复', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  const calls = []
  let fail = true
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    if (fail) throw new Error('sensitive internal detail')
    return { status: 200,
ok: true,
json: async () => url.endsWith('/business-chain-audit') ? { batches: [] }
      : url.endsWith('/integration-evidence') ? emptyDatabase : { status: 'missing' } }
  })
  await harness.render(render(Panel, {}, '?panel=evidence'))
  await harness.flush()
  assert.match(harness.container.textContent, /检验|IQC/u)
  assert.match(harness.container.textContent, /普通测试报告读取失败/u)
  assert(!harness.container.textContent.includes('sensitive internal detail'))
  const checks = harness.container.querySelector('details[data-step-rule]')
  assert.equal(checks.open, false)
  await harness.act(() => checks.querySelector('summary').click())
  assert.equal(checks.open, true)
  assert.match(checks.textContent, /核对分行实收和检验记录/u)
  assert.match(checks.textContent, /尚未登记验证说明/u)
  const identifier = [...checks.querySelectorAll('details')].find((item) => item.textContent.includes('TestPurchaseReceiptPostgresIncomingAcceptance'))
  assert.equal(identifier.open, false)
  await harness.act(() => identifier.querySelector('summary').click())
  assert.equal(identifier.open, true)
  assert(harness.container.textContent.includes('检查项'))
  const tabs = harness.container.querySelector('[role="tablist"]')
  await harness.act(() => [...harness.container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === '办理规则').click())
  assert.equal(harness.container.querySelector('[role="tablist"]') === tabs, true)
  assert.match(harness.container.textContent, /品质|质检/u)
  assert.match(harness.container.textContent, /检验.*通过/u)
  await harness.act(() => [...harness.container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === '验证证据').click())

  fail = false
  await harness.act(() =>
    [...harness.container.querySelectorAll('button')]
      .find((button) => button.textContent === '重新读取')
      .click()
  )
  await harness.flush()
  assert(!harness.container.textContent.includes('普通测试报告读取失败'))
  assert.match(harness.container.textContent, /暂无覆盖报告/u)
  assert(
    calls.every(({ options }) => !options.method || options.method === 'GET')
  )
})

test('领料出库分开说明两层验证目的、缺证和历史失败', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  const production = catalog.businessChains.find(({ key }) => key === 'production_to_inventory')
  const issue = production.steps.find(({ key }) => key === 'production_material_issue:posts_fact:issued_material')
  const dbTest = 'TestProductionMaterialIssuePostgresConcurrentCrossChainIssue'
  let database = emptyDatabase
  t.mock.method(globalThis, 'fetch', async (url) => ({
    status: 200,
ok: true,
json: async () => url.endsWith('/integration-evidence') ? database
      : url.endsWith('/business-chain-audit') ? { batches: [{
        id: 'rule-batch',
title: '规则检查',
status: 'ready',
generatedAt: '2026-12-15T00:00:00Z',
        chainKeys: [production.key],
stepKeysWithEvidence: { [production.key]: [issue.key] },
      }] } : { status: 'missing' },
  }))
  await harness.render(render(Panel, { chain: production, step: issue }, '?panel=evidence'))
  await harness.flush()
  assert.match(harness.container.textContent, /尚未选择链路批次/u)
  const rule = harness.container.querySelector('[data-step-rule="production-material-issue"]')
  await harness.act(() => rule.querySelector('summary').click())
  const [sqlite, postgres] = rule.querySelectorAll('li')
  assert.match(sqlite.textContent, /超领时草稿和库存流水不变.*内存 SQLite.*缺少匹配结果/u)
  assert.match(postgres.textContent, /只允许一笔过账.*隔离 PostgreSQL.*缺少匹配结果/u)
  assert([...rule.querySelectorAll('details')].every(({ open }) => !open))
  const reload = [...harness.container.querySelectorAll('button')].find(({ textContent }) => textContent === '重新读取')
  for (const [current, status, expected] of [
    [true, 'failed', /用例失败/u],
    [false, 'failed', /历史证据 · 当时用例失败/u],
    [true, 'skipped', /已跳过/u],
  ]) {
    database = {
      ...emptyDatabase,
current,
      run: { status: 'failed', cleanupComplete: true, receipt: 'output/dev-workbench/database/ci-sample.json' },
      ruleTests: businessRuleTests('postgres').map((item) => ({
        id: businessTestKey(item), status: item.name === dbTest ? status : 'missing',
      })),
    }
    await harness.act(() => reload.click())
    await harness.flush()
    assert.match(postgres.textContent, expected)
    assert.match(sqlite.textContent, /缺少匹配结果/u)
  }
})

test('生产发布分开呈现 BOM 前提和订单变化，切换动作重置查阅范围', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  t.mock.method(globalThis, 'fetch', async (url) => ({
    status: 200,
    ok: true,
    json: async () => url.endsWith('/business-chain-audit') ? { batches: [] } : { status: 'missing' },
  }))
  const sales = catalog.businessChains.find(({ key }) => key === 'sales_to_production')
  const show = (key) => harness.render(render(Panel, { chain: sales, step: sales.steps.find((s) => s.key === key) }))
  const find = (selector) => harness.container.querySelector(selector)
  await show('effective_bom:creates_source:production_order')
  await harness.flush()
  assert.match(find('[aria-label="必需输入"]').textContent, /有效 BOM 版本生效/u)
  assert.equal(find('[aria-label="办理岗位"] strong').textContent, 'PMC')
  const access = [...find('[aria-label="通用办理规则"]').querySelectorAll('details')].find(
    (item) => item.querySelector('summary').textContent.includes('来源读取与权限'),
  )
  assert.ok(access)
  assert.equal(access.open, false)
  await harness.act(() => access.querySelector('summary').click())
  assert.equal(access.open, true)
  assert.match(access.querySelector('dl').textContent, /发布生产订单.*更新生产计划。来源只读：查看生产计划/u)
  const output = find('[aria-label="业务产出"]')
  assert.match(output.textContent, /生产订单草稿已发布/u)
  assert.equal(output.querySelectorAll('[aria-label="变为"]').length, 1)
  const standard = find('[data-step-rule="production-order-readiness"]')
  assert.equal(standard.open, false)
  await harness.act(() => standard.querySelector('summary').click())
  assert.match(standard.textContent, /来源归属错误或准备失败须回滚/u)
  await show('sales_acceptance:requires:effective_bom')
  assert.equal(access.isConnected, false)
  assert.equal(find('[aria-label="业务产出"]'), null)
  assert.equal(find('[aria-label="变为"]'), null)
  assert.match(find('[aria-label="交接对象"]').textContent, /有效 BOM 版本/u)
  assert.equal(find('[data-step-rule]').open, false)
  const related = [...harness.container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === '上下游与来源')
  await harness.act(() => related.click())
  assert(find('[aria-label="上下游交接图"]'))
  assert.equal(find('code'), null)
  assert.doesNotMatch(harness.container.textContent, /server\/internal|docs\/architecture/u)
})

test('展开交接规则保留触发按钮焦点，不自动移走当前阅读位置', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  t.mock.method(globalThis, 'fetch', async () => ({ status: 200, ok: true, json: async () => ({ status: 'missing' }) }))
  function Reading() {
    const [open, setOpen] = useState(false)
    return h(
      'div',
      null,
      h('button', { onClick: () => setOpen(!open) }, '规则与验证'),
      open ? render(Panel) : null
    )
  }
  await harness.render(h(Reading))
  const trigger = harness.container.querySelector('button')
  trigger.focus()
  await harness.act(() => trigger.click())
  await harness.flush()
  assert.equal(Boolean(harness.container.querySelector('[data-chain-step-verification]')), true)
  assert.equal(document.activeElement === trigger, true)
  await harness.act(() => trigger.click())
  assert.equal(Boolean(harness.container.querySelector('[data-chain-step-verification]')), false)
})

test('独立采购提交流程可重读生效审批设置，失败时保留通用规则', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  const approvalStep = chain.steps.find(({ key }) => key === 'purchase_order:starts_process:purchase_approval')
  let denied = true
  let reads = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!url.endsWith('/permission-relationships')) {
      return { status: 200, ok: true, json: async () => url.endsWith('/business-chain-audit') ? { batches: [] } : { status: 'missing' } }
    }
    reads += 1
    if (denied) return { status: 403, ok: false }
    return {
      status: 200,
      ok: true,
      json: async () => ({
        source: 'local_development_read_only',
        customer_key: 'demo',
        read_at: '2026-11-30T00:00:00Z',
        accounts: [],
        roles: [],
        permissions: [],
        warehouse_options: [],
        access_by_role_key: {},
        approval_settings: {
          source: 'active_customer_config',
          customer_key: 'demo',
          config_revision: 'demo-active',
          config_hash: 'a'.repeat(64),
          items: [{ approval_key: 'purchase_order', configured: true, enabled: false }],
        },
      }),
    }
  })
  await harness.render(render(Panel, { step: approvalStep }))
  await harness.flush()
  assert.match(harness.container.textContent, /暂无可核验的生效设置.*当前连接未通过/u)
  assert.match(harness.container.textContent, /金额缺失或币种不同时仍需人工审批/u)
  assert.equal(harness.container.textContent.includes('新单审批策略'), false)
  denied = false
  const retry = [...harness.container.querySelectorAll('button')].find(({ textContent }) => textContent === '重读审批设置')
  await harness.act(() => retry.click())
  await harness.flush()
  assert.equal(reads, 2)
  assert.match(harness.container.textContent, /审批事项已停用，新流程无法启动/u)
  const versions = harness.container.querySelector('[aria-label="当前生效审批设置"] details')
  await harness.act(() => versions.querySelector('summary').click())
  assert.equal(versions.open, true)
  assert.match(versions.textContent, /demo · demo-active/u)
  assert.match(harness.container.textContent, /已启动实例沿用启动时冻结的版本/u)
  const tracking = [...harness.container.querySelectorAll('a')].find(({ textContent }) => textContent === '按单核对')
  assert.equal(tracking?.getAttribute('href'), '/__dev/status-flows?view=tracking&chain=purchase_to_inventory')
})

test('离开交接详情会中止证据读取，迟到结果不回写', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Panel } = await import('./BusinessChainStepVerification.jsx')
  const signals = []
  const finish = []
  t.mock.method(globalThis, 'fetch', (_url, options) => {
    signals.push(options.signal)
    return new Promise((resolve) =>
      finish.push(() =>
        resolve({
          status: 200,
          ok: true,
          json: async () => ({ status: 'missing' }),
        })
      )
    )
  })
  await harness.render(render(Panel))
  assert.equal(signals.length, 3)
  await harness.render(h('div', null, '已离开'))
  assert(signals.every((signal) => signal.aborted))
  await harness.act(async () => finish.forEach((resolve) => resolve()))
  assert.equal(harness.container.textContent, '已离开')
})
