import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'

const chain = catalog.businessChains.find(
  (chain) => chain.key === 'purchase_to_inventory'
)
const step = chain.steps.find((step) => step.toNodeKey === 'purchase_accepted')
const testingClient = {
  summary: async () => ({ operations: {}, busy: { active: false, kind: '', profile: '' } }),
}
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
    return { status: 200, ok: true, json: async () => url.endsWith('/business-chain-audit') ? { batches: [] } : { status: 'missing' } }
  })
  await harness.render(render(Panel, {}, '?panel=evidence'))
  await harness.flush()
  assert.match(harness.container.textContent, /检验|IQC/u)
  assert.match(harness.container.textContent, /普通测试报告读取失败/u)
  assert(!harness.container.textContent.includes('sensitive internal detail'))
  assert(harness.container.textContent.includes('TestPurchaseReceiptPostgresIncomingAcceptance'))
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
  assert.match(harness.container.textContent, /未采集/u)
  assert(
    calls.every(({ options }) => !options.method || options.method === 'GET')
  )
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
  assert.match(harness.container.textContent, /demo · demo-active.*审批事项已停用，新流程无法启动/u)
  assert.match(harness.container.textContent, /已启动实例沿用启动时冻结的版本/u)
  const tracking = [...harness.container.querySelectorAll('a')].find(({ textContent }) => textContent === '按实际单号或任务查询实例')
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
