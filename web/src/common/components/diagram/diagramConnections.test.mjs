import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import {
  CONNECTIONS,
  connectionIndex,
  connectionStyle,
} from './diagramConnections.mjs'

const nodes = ['甲', '乙', '丙'].map((label, index) => ({
  label,
  key: String(index),
  terminal: index === 2,
}))
const edges = [
  { key: 'a', from: '0', to: '1', kind: 'condition' },
  { key: 'b', from: '1', to: '0', kind: 'return' },
  { key: 'c', from: '1', to: '2', kind: 'exception' },
]
test('十种基础线型分开登记，异常与普通分支去色后仍可区分', () => {
  assert.equal(Object.keys(CONNECTIONS).length, 10)
  assert.deepEqual(
    Object.keys(CONNECTIONS).filter((key) => CONNECTIONS[key].undirected),
    ['association', 'pending']
  )
  const normal = connectionStyle('condition')
  const exception = connectionStyle('exception')
  assert.notEqual(normal.color, exception.color)
  assert.notEqual(normal.strokeDasharray, exception.strokeDasharray)
  const index = connectionIndex({ nodes, edges })
  assert.equal(index.groups.size, 3)
  assert.equal(index.terminals.length, 1)
  for (const extra of [
    edges[0],
    { ...edges[0], key: 'x', from: 'missing' },
    { ...edges[0], key: 'x', kind: 'typo' },
  ]) {
    assert.throws(
      () => connectionIndex({ nodes, edges: [...edges, extra] }),
      /Invalid diagram connection/u
    )
  }
})

async function fixture(t) {
  const harness = await createReactTestHarness(t)
  const {
    ConnectionProvider,
    ConnectionPath,
    ConnectionSurface,
    ConnectionToolbar,
  } = await import('./DiagramConnections.jsx')
  const render = (legend) =>
    harness.render(
      h(
        ConnectionProvider,
        { legend },
        h(ConnectionToolbar, null, '缩放'),
        h(
          ConnectionSurface,
          null,
          h(
            'svg',
            null,
            legend.edges.map((edge, i) =>
              h(ConnectionPath, { key: edge.key, edge, d: `M0 ${i}h40` })
            )
          )
        )
      )
    )
  const get = (selector) => harness.container.querySelector(selector)
  const click = (selector) =>
    harness.act(() =>
      get(selector).dispatchEvent(
        new harness.runtimeWindow.MouseEvent('click', { bubbles: true })
      )
    )
  return {
    render,
    get,
    click,
    all: (selector) => harness.container.querySelectorAll(selector),
  }
}

test('就地多选、单线、未使用示例、恢复与换源互不污染', async (t) => {
  const { render, get, click, all } = await fixture(t)
  await render({ scope: 'test', nodes, edges })
  const lit = () =>
    all('path[data-connection-kind][data-connection-focus="lit"]').length
  await click('[data-line-kind="condition"]')
  await click('[data-line-kind="return"]')
  assert.equal(lit(), 2)
  await click('.erp-connections__more')
  assert.equal(all('.erp-connections__other button').length, 7)
  await click('.erp-connections__other button')
  assert.match(get('.erp-connections__detail').textContent, /示例/u)
  assert.equal(lit(), 2)
  await click('path[data-connection-kind="exception"]')
  assert.equal(lit(), 1)
  assert.equal(
    get('[data-line-kind="exception"]').getAttribute('aria-pressed'),
    'false'
  )
  assert.equal(get('[data-line-kind="exception"]').dataset.related, 'true')
  await click('.erp-connections__detail > button')
  assert.equal(lit(), 2)
  await click('.erp-wire-toggle')
  assert.equal(get('aside'), null)
  assert.equal(lit(), 2)
  await click('.erp-wire-toggle')
  assert.equal(lit(), 2)
  await render({ scope: 'next', nodes, edges: edges.slice(0, 1) })
  assert.equal(lit(), 0)
  assert.equal(get('[data-line-kind="return"]'), null)
  assert.equal(get('.erp-connections__other'), null)
})

test('双向、单向依赖和无向层级端点按声明绘制，只读与隐藏模式不产生高亮', async (t) => {
  const { render, get, click, all } = await fixture(t)
  const demo = {
    scope: 'directions',
    nodes,
    edges: [
      { ...edges[0], kind: 'main', bidirectional: true },
      { ...edges[1], kind: 'reference', label: '依赖' },
      { ...edges[2], kind: 'association', label: '层级归属' },
    ],
  }
  await render({ ...demo, mode: 'readonly' })
  const path = (kind) => get(`path[data-connection-kind="${kind}"]`)
  assert.ok(
    path('main').hasAttribute('marker-start') &&
      path('main').hasAttribute('marker-end')
  )
  assert.ok(
    !path('reference').hasAttribute('marker-start') &&
      path('reference').hasAttribute('marker-end')
  )
  assert.ok(
    !path('association').hasAttribute('marker-start') &&
      !path('association').hasAttribute('marker-end')
  )
  await click('[data-line-kind="reference"]')
  assert.equal(all('[data-connection-focus]').length, 0)
  assert.match(get('.erp-connections__detail').textContent, /来源引用/u)
  await render({ ...demo, mode: 'hidden' })
  assert.equal(get('.erp-wire-toggle'), null)
  assert.equal(get('.erp-connections__legend'), null)
  assert.equal(get('.app-split-layout'), null)
  await render({ ...demo, edges: [] })
  assert.equal(get('.app-split-layout'), null)
  assert.equal(get('.erp-wire-toggle'), null)
})
