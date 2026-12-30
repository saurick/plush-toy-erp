import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { handlingOptions, handlingRows } from './devFulfillmentHandling.mjs'
import { selectFulfillmentException } from './devFulfillmentPresentation.mjs'

// 固定验收时的来源、方案与出口。期望值独立于目录，避免删掉登记后遍历同步漏测。
const finance = (origin) => ({
  refund: ['stop'],
  allocation: ['financial_settlement'],
  cash_record: [origin],
})
const quality = (origin, next) => ({
  original_rework: [origin],
  switch_rework: [origin],
  remake: ['cutting_issue', origin],
  scrap: ['stop'],
  concession: [next],
})
const references = [
  [2, 'customer_advance', 'finance_settlement', finance('customer_advance')],
  [4, 'supplier_advance', 'finance_settlement', finance('supplier_advance')],
  [6, 'incoming_quality', 'purchase_rejection', {
    return_to_vendor: ['stop'],
    replacement: ['purchase_count', 'incoming_quality'],
  }],
  [6, 'incoming_quality', 'posted_purchase', { return: ['stop'], adjust: ['incoming_quality'] }],
  [7, 'cutting_issue', 'over_issue', { allowance: ['external'] }],
  [9, 'cutting_quality', 'production_quality', quality('cutting_quality', 'sewing_execute')],
  [11, 'shell_quality', 'production_quality', quality('shell_quality', 'handwork_execute')],
  [13, 'finished_quality', 'production_quality', quality('finished_quality', 'finished_inbound')],
  [17, 'financial_settlement', 'finance_settlement', finance('financial_settlement')],
]

test('八个来源环节的九处专项引用逐项匹配，独立业务不获得虚构来源', () => {
  const actual = catalog.fulfillment_flow.flatMap((step, i) =>
    handlingOptions(step).filter(({ value }) => value !== 'general')
      .map(({ value }) => [i + 1, step.stage, value])
  )
  assert.equal(actual.length, 9)
  assert.equal(new Set(actual.map(([, stage]) => stage)).size, 8)
  assert.deepEqual(actual, references.map(([n, stage, key]) => [n, stage, key]))
  for (const guide of catalog.exception_guides) {
    const origins = references.filter(([, , key]) => key === guide.key && key !== 'over_issue')
    assert.deepEqual(guide.entry_stages, origins.map(([, stage]) => stage), guide.key)
  }
  assert.deepEqual(catalog.exception_guides.filter((g) => !g.entry_stages.length).map((g) => g.key),
    ['outsourcing_rejection', 'over_issue'])
})

test('逐项核对 29 条方案路径的重新进入、回接、终止和独立出口', () => {
  let count = 0
  for (const [number, stage, guideKey, expected] of references) {
    const step = catalog.fulfillment_flow[number - 1]
    const guide = catalog.exception_guides.find((item) => item.key === guideKey)
    const rows = handlingRows(step, guide)
    assert.deepEqual(rows.map((row) => row.key), Object.keys(expected), stage)
    for (const { key: planKey, label, action, result } of rows) {
      const originStage = guideKey === 'over_issue' ? undefined : stage
      const { graph, plan, origin } = selectFulfillmentException({ guideKey, originStage, planKey })
      assert.equal(origin?.stage, originStage)
      assert.equal(label, plan.label)
      assert.ok(action && result)
      const exit = graph.nodes.find((node) => ['main:return', 'end:result'].includes(node.key))
      const destination = exit.key === 'end:result' ? 'stop' : exit.kind === 'external' ? 'external' : exit.stage
      const actual = [graph.reentryStage?.stage, destination].filter(Boolean)
      assert.deepEqual(actual, expected[planKey], `${stage}/${guideKey}/${planKey}`)
      assert.equal(graph.nodes.some((node) => node.key === 'end:original'), planKey === 'remake')
      count++
    }
  }
  assert.equal(count, 29)
})
