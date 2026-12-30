import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { buildFulfillmentChain, buildFulfillmentChainWires, fulfillmentPositions, fulfillmentConnections } from './devFulfillmentChain.mjs'
import { fulfillmentWireCollisions } from '../../../scripts/style-l1/fulfillmentChainAssertions.mjs'

test('the chain retains all canonical positions and keeps payments conditional', () => {
  const chain = buildFulfillmentChain()
  assert.deepEqual(chain.phases.flatMap((phase) => phase.entries).map(({ step }) => step), catalog.fulfillment_flow)
  assert.deepEqual(chain.conditionalEdges, [{ from: 'sales_order', to: 'customer_advance' }, { from: 'purchasing', to: 'supplier_advance' }])
  assert(chain.readingEdges.every((edge) => !['customer_advance', 'supplier_advance'].includes(edge.from) && !['customer_advance', 'supplier_advance'].includes(edge.to)))
  for (const [from, to] of [['incoming_quality', 'cutting_issue'], ['handwork_execute', 'finished_quality'], ['finished_quality', 'finished_inbound'], ['finished_inbound', 'packaging']]) {
    assert(chain.readingEdges.some((edge) => edge.from === from && edge.to === to), `${from} 到 ${to} 的跨阶段阅读顺序必须保留`)
  }
  const { edges } = fulfillmentConnections(chain)
  assert.equal(edges.filter(({ kind }) => kind === 'main').length, 14)
  assert.deepEqual(edges.filter(({ kind }) => kind === 'condition').map(({ from, to }) => ({ from, to })), chain.conditionalEdges)
  const positions = fulfillmentPositions(chain)
  assert.equal(positions.size, 17)
  for (const { from, to } of chain.conditionalEdges) assert.equal(positions.get(from), positions.get(to))
  assert.deepEqual(buildFulfillmentChainWires(fulfillmentConnections(chain), {}).paths, [])
})

test('横排、纵排和窄栏均按来源分支，跨段回接不穿过节点', () => {
  const chain = buildFulfillmentChain()
  const positions = fulfillmentPositions(chain)
  for (const layout of ['horizontal', 'vertical', 'compact']) {
    for (const height of [84, 112]) {
      const vertical = layout !== 'horizontal'
      const stages = {}
      chain.phases.forEach((phase, index) => {
        for (const { step } of phase.entries) {
          const slot = positions.get(step.stage) - 1
          const branch = Number(Boolean(step.branch))
          const column = !vertical ? slot : layout === 'compact' ? branch : branch + [0, 2, 3][index]
          const row = !vertical ? [0, 2, 3][index] + branch : layout === 'compact' ? slot + [0, 5, 12][index] : slot
          stages[step.stage] = { x: 20 + column * 152, y: 40 + row * (height + 50), width: 126, height, phase: phase.key }
        }
      })
      const { paths } = buildFulfillmentChainWires(fulfillmentConnections(chain), { width: 960, height: 3200, stages, vertical })
      const boxes = Object.entries(stages).map(([key, box]) => ({ key, ...box }))
      assert.equal(paths.length, 16)
      assert(paths.every((path) => !/NaN|Infinity/.test(path.d)))
      assert.deepEqual(fulfillmentWireCollisions({ boxes, paths }), [], layout)
      for (const { from, to, d } of paths.filter((path) => path.kind === 'condition')) {
        const a = stages[from]
        const b = stages[to]
        assert.equal(d, vertical
          ? `M ${a.x + a.width} ${a.y + height / 2} H ${b.x - 3}`
          : `M ${a.x + a.width / 2} ${a.y + height} V ${b.y - 3}`)
      }
    }
  }
})
