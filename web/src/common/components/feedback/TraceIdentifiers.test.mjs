import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { filterChainAuditSteps } from '../../../dev-workbench/config/devBusinessChainAudit.mjs'

registerJSXTestLoader()

test('排障标识分开复制，外链仅发往配置的 Jaeger，换行后不残留', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: IDs, jaegerTraceURL } = await import('./TraceIdentifiers.jsx')
  const traceID = 'ab'.repeat(16)
  const base = 'https://trace.example/jaeger/'
  await ui.render(createElement(IDs, { requestID: 'order-42', traceID, base }))
  assert.equal(ui.container.querySelectorAll('code').length, 2)
  assert.ok(ui.container.querySelector('[aria-label="复制请求号"]'))
  assert.ok(ui.container.querySelector('[aria-label="复制调用链 ID"]'))
  const link = ui.container.querySelector('a')
  assert.equal(link.href, `${base}trace/${traceID}`)
  assert.equal(link.target, '_blank')
  assert.match(link.rel, /noreferrer/u)
  for (const url of ['', 'file:///tmp', 'https://user@example.com', 'bad']) {
    assert.equal(jaegerTraceURL(traceID, url), '')
  }
  for (const id of ['0'.repeat(32), '../other', 'bad']) assert.equal(jaegerTraceURL(id, base), '')
  await ui.render(createElement(IDs, { requestID: 'other' }))
  assert.equal(ui.container.querySelector('a'), null)
  assert.doesNotMatch(ui.container.textContent, /order-42|调用链/u)
  await ui.render(createElement(IDs))
  assert.equal(ui.container.textContent, '')
})

test('实测链路按报告与步骤的请求号和调用链检索，保留状态约束', () => {
  const step = { key: 'a', status: 'passed', actions: [], results: [], preconditions: [], request_id: 'REQ-42' }
  const report = { trace_id: 'ab'.repeat(16), chains: [{ key: 'sample', steps: [step, { ...step, key: 'b', request_id: 'other' }] }] }
  assert.deepEqual(filterChainAuditSteps(report, { keyword: 'req-42' }).map((row) => row.key), ['a'])
  assert.equal(filterChainAuditSteps(report, { keyword: report.trace_id }).length, 2)
  assert.equal(filterChainAuditSteps(report, { keyword: report.trace_id, status: 'failed' }).length, 0)
})
