import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { buildFulfillmentChain, buildFulfillmentChainWires, fulfillmentPositions, fulfillmentConnections, fulfillmentSingleRowWidth } from './devFulfillmentChain.mjs'
import { assertHorizontalFulfillment, fulfillmentWireCollisions } from '../../../scripts/style-l1/fulfillmentChainAssertions.mjs'

test('the chain retains all canonical positions and keeps payments conditional', () => {
  const chain = buildFulfillmentChain()
  assert.deepEqual(chain.phases.map((phase) => phase.stages.length), [4, 6, 5])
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
      // 第一阶段下方单独留一行给两条首付分支。
      const phaseOffsets = [0, 2, 3]
      chain.phases.forEach((phase, index) => {
        for (const { step } of phase.entries) {
          const slot = positions.get(step.stage) - 1
          const branch = Number(Boolean(step.branch))
          const column = !vertical ? slot : layout === 'compact' ? branch : branch + phaseOffsets[index]
          const row = !vertical ? phaseOffsets[index] + branch : layout === 'compact' ? slot + [0, 5, 12][index] : slot
          stages[step.stage] = { x: 20 + column * 152, y: 40 + row * (height + 50), width: 126, height, phase: phase.key }
        }
      })
      const { paths } = buildFulfillmentChainWires(fulfillmentConnections(chain), { width: 960, height: 3200, stages, vertical })
      const boxes = Object.entries(stages).map(([key, box]) => ({ key, ...box }))
      if (!vertical) {
        const main = chain.phases.flatMap((phase) => phase.stages.map(({ step }) => step.stage))
        const narrow = fulfillmentSingleRowWidth - 1
        assertHorizontalFulfillment(main, stages, paths, narrow)
        const turns = []
        for (const wire of paths.filter((path) => path.kind === 'main')) {
          const { from, to, d } = wire
          const a = stages[from]
          const b = stages[to]
          if (a.phase === b.phase) {
            assert.equal(d, `M ${a.x + a.width} ${a.y + height / 2} H ${b.x - 3}`)
          } else {
            turns.push(wire)
            assert.equal(d, `M ${a.x + a.width / 2} ${a.y + height} V ${b.y - 25} H ${b.x + b.width / 2} V ${b.y - 3}`)
          }
        }
        assert.deepEqual(turns.map(({ from, to }) => [from, to]), [
          ['incoming_quality', 'cutting_issue'], ['handwork_execute', 'finished_quality'],
        ])
        const singleRow = Object.fromEntries(main.map((key, i) => [key, { ...stages[key], x: 10 + i * 152, y: 40 }]))
        for (const { from, to } of chain.conditionalEdges) singleRow[to] = { ...singleRow[from], y: 40 + height + 50 }
        const wide = buildFulfillmentChainWires(fulfillmentConnections(chain), { width: fulfillmentSingleRowWidth, height: 500, stages: singleRow, vertical: false })
        assertHorizontalFulfillment(main, singleRow, wide.paths, fulfillmentSingleRowWidth)
        assert.throws(() => assertHorizontalFulfillment(main, stages, paths, fulfillmentSingleRowWidth), /共轴/u)
        assert.throws(() => assertHorizontalFulfillment(main, singleRow, wide.paths, narrow), /三个阶段分行/u)
        const replaceTurn = (d) => paths.map((wire) => wire === turns[0] ? { ...wire, d } : wire)
        const diagonal = turns[0].d.replace(/ H (\d+) V /u, ' L $1 ')
        const reversed = turns[0].d.replace(/ V \d+$/u, ' V 0')
        assert.throws(() => assertHorizontalFulfillment(main, stages, replaceTurn(diagonal), narrow), /正交换行线/u)
        assert.throws(() => assertHorizontalFulfillment(main, stages, replaceTurn(reversed), narrow), /向下接入/u)
      }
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
