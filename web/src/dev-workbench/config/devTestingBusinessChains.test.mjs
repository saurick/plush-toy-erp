import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import {
  buildTestingChainOverview,
  defaultTestingBatch,
  testingChainMatrix,
  TESTING_REPORT_FRESHNESS,
} from './devTestingBusinessChains.mjs'

const sales = 'sales_to_production'
const production = 'production_to_inventory'
const purchase = 'purchase_to_inventory'
const receipt = (id, chainKeys, day = 25) => ({ id, chainKeys, generatedAt: `2026-11-${day}T12:00:00Z` })
const steps = (key) => DEV_FLOW_STATE_CATALOG.businessChains.find((row) => row.key === key).steps
const overview = (options) => buildTestingChainOverview({ batches: [], ...options }).flatMap((lane) => lane.chains)
const entry = (key, options) => overview(options).find((chain) => chain.key === key)

test('业务链路总览复用完整目录与各业务环节，回执缺失时仍可查阅', () => {
  const lanes = buildTestingChainOverview({ batches: [] })
  assert.deepEqual(lanes.map((lane) => [lane.label, lane.chains.map(({ key }) => key)]),
    DEV_FLOW_STATE_CATALOG.businessChainOverview.lanes.map((lane) => [lane.label, lane.chainKeys]))
  for (const chain of overview()) {
    assert.equal(chain.status.label, '暂无回执')
    assert.deepEqual(chain.steps.map((step) => [step.key, step.label]), steps(chain.key).map((step) => [step.key, step.label]))
  }
})

test('默认使用最广的单一批次，同范围取最新，只计正式链路', () => {
  const focused = receipt('focused', [purchase, 'obsolete-chain', purchase], 29)
  const older = receipt('broad-old', [sales, production], 22)
  const latest = receipt('broad-latest', [sales, production], 24)
  assert.equal(defaultTestingBatch([focused, older, latest]), latest)
  assert.equal(defaultTestingBatch([]), undefined)
})

test('同一所选批次内区分动作结果、当前定义缺项和其他批次记录', () => {
  const onlySales = receipt('only-sales', [sales])
  const olderProduction = receipt('earlier-production', [production], 22)
  const [recordedStep, ...remaining] = steps(sales)
  const audit = {
    batch: onlySales.id,
    freshness: 'historical',
    report: { chains: [{ key: sales, status: 'passed', steps: [{ key: recordedStep.key, status: 'passed' }] }] },
    definitionComparison: { chains: [
      { key: sales, status: 'changed', stepChanges: [{ key: recordedStep.key, status: 'changed' }] },
      { key: production, status: 'changed', stepChanges: [{ key: steps(production)[0].key, status: 'changed' }] },
    ] },
  }
  const options = { audit, batches: [onlySales, olderProduction] }
  const active = entry(sales, options)
  assert.equal(active.status.label, '待复验')
  assert.equal(active.recorded.label, '当批通过')
  assert.equal(active.recordedCount, 1)
  assert.equal(active.steps[0].changed, true)
  assert.equal(active.steps[0].status.label, '当批通过')
  const groups = buildTestingChainOverview(options)
  const summary = testingChainMatrix(groups, 'gap')
  assert.equal(summary.recorded, 1)
  assert.equal(summary.recordedSteps, 1)
  assert.equal(summary.options.find(({ value }) => value === 'pending').count, 1)
  assert.equal(active.changedCount, 1)
  assert(summary.visible.some((group) => group.chains.some(({ key }) => key === sales)))
  assert(testingChainMatrix(groups, 'missing').visible.some((group) => group.chains.some(({ key }) => key === sales)))
  assert.deepEqual(active.steps.slice(1).map(({ status }) => status.label), remaining.map(() => '本批无记录'))
  assert.equal(entry(production, options).status.label, '另有批次回执')
  assert.equal(entry(production, options).otherBatch.id, olderProduction.id)
  assert.equal(entry(production, options).recordedCount, 0)
  assert(entry(production, options).steps.every(({ changed }) => !changed))
  assert.equal(entry(purchase, options).status.label, '暂无回执')
  assert.equal(TESTING_REPORT_FRESHNESS[audit.freshness], '历史批次')
})

test('失败优先保留，批次和定义匹配可展示当批通过但不能证明当前源码', () => {
  const allSteps = steps(sales).map(({ key }) => ({ key, status: 'passed' }))
  const audit = {
    batch: 'sales-receipt',
    freshness: 'unverified',
    report: { chains: [{ key: sales, steps: allSteps, status: 'passed' }] },
    definitionComparison: { chains: [{ key: sales, status: 'unchanged', stepChanges: [] }] },
  }
  assert.equal(entry(sales, { audit }).status.label, '当批通过')
  const matrix = (filter) => testingChainMatrix(buildTestingChainOverview({ audit, batches: [] }), filter)
  assert.deepEqual(matrix('pending').visible, [])
  audit.definitionComparison.chains[0].status = 'changed'
  assert.equal(matrix('pending').visible[0].chains[0].key, sales)
  assert.equal(matrix('missing').options.find(({ value }) => value === 'missing').count, matrix('all').total - 1)
  assert.equal(TESTING_REPORT_FRESHNESS[audit.freshness], '尚不能确认受测版本与当前工作区一致')
  assert.equal(TESTING_REPORT_FRESHNESS.unknown, '未能读取当前工作区版本')
  assert.equal(entry(sales, { audit: { ...audit, definitionComparison: undefined } }).status.label, '待复验')
  audit.report.chains[0].status = 'failed'
  audit.report.chains[0].steps = [{ key: allSteps[0].key, status: 'failed' }]
  assert.equal(entry(sales, { audit }).status.label, '当批阻断')
  assert.deepEqual(matrix('pending').visible, [])
  assert.equal(matrix('blocked').visible[0].chains[0].key, sales)
})

test('加载、读取失败和无法读取的批次各显示自己的状态', () => {
  assert.equal(entry(sales, { inactiveBatchStatus: 'loading' }).status.label, '核对回执中')
  assert.equal(entry(sales, { inactiveBatchStatus: 'error' }).status.label, '读取回执失败')
  assert.equal(entry(sales, { hasInvalidBatches: true }).status.label, '暂无可读回执')
})
