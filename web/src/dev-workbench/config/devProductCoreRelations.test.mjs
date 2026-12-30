import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import {
  PRODUCT_CORE_CHAIN_REFERENCES,
  PRODUCT_CAPABILITY_LEDGER,
  changeReference,
  isProductCoreReadingDestination,
  productCapabilitiesForChain,
} from './devProductCoreRelations.mjs'
import { devFlowExplorerChainURL } from './devRoutes.mjs'

test('验收步骤只跳到已登记的规则，拒绝多余参数与重复标识', () => {
  const target = '/__dev/testing?view=coverage&coverage=rules&rule=purchase-inbound'
  assert.equal(isProductCoreReadingDestination(target), true)
  for (const suffix of ['-unknown', '&rule=purchase-inbound', '&file=private', '#other']) {
    assert.equal(isProductCoreReadingDestination(target + suffix), false)
  }
})

test('需求变更和反向引用沿用同一组台账名称及链路，不推导发布状态', () => {
  const ledger = readFileSync(new URL(`../../../../${PRODUCT_CAPABILITY_LEDGER.path}`, import.meta.url), 'utf8')
  assert(ledger.includes(`## ${PRODUCT_CAPABILITY_LEDGER.headingId}\n`))
  const keys = new Set(catalog.businessChains.map(({ key }) => key))
  const names = new Set()
  const referenced = new Set()
  for (const { capability, chainKeys } of PRODUCT_CORE_CHAIN_REFERENCES) {
    assert.equal(ledger.split('\n').filter((line) => line.startsWith(`| ${capability} |`)).length, 1, capability)
    assert(!names.has(capability))
    names.add(capability)
    assert(chainKeys.length && new Set(chainKeys).size === chainKeys.length)
    assert.deepEqual(changeReference({ feature: capability }), { capability, direct: chainKeys })
    const source = `/__dev/product-core?${new URLSearchParams({ capability })}`
    assert.deepEqual(changeReference({ source }), { capability, direct: chainKeys }, '保存过的来源仍能定位')
    for (const key of chainKeys) {
      assert(keys.has(key), key)
      referenced.add(key)
      assert(productCapabilitiesForChain(key).includes(capability))
      assert(isProductCoreReadingDestination(devFlowExplorerChainURL(key)))
      assert(isProductCoreReadingDestination(`/__dev/business-chain-audit?chain=${key}`))
    }
  }
  assert.deepEqual(referenced, keys)
  assert.deepEqual(productCapabilitiesForChain('unknown'), [])
  assert.deepEqual(changeReference({ source: '/__dev/flow-explorer?chain=purchase_to_inventory', feature: '未登记' }).direct, ['purchase_to_inventory'])
  assert.deepEqual(changeReference({ feature: '未登记' }).direct, [])
  assert.deepEqual(changeReference({ feature: '采购订单、收货、质检、退货与调整' }).direct,
    ['purchase_to_inventory', 'purchase_quality_disposition', 'purchase_posting_corrections'])
})

test('关联导航只开放已登记对象和发布记录，不生成通用跨页快捷入口', () => {
  assert(isProductCoreReadingDestination('/__dev/version-center?view=history'))
  for (const url of [
    '', '/__dev/product-core', '/__dev/business-rules', '/__dev/business-chain-audit',
    '/__dev/flow-explorer', '/__dev/flow-explorer?chain=unknown',
    '/__dev/flow-explorer?chain=production_exception&new=blank',
    '/__dev/business-chain-audit?chain=all', '/__dev/business-chain-audit?chain=unknown',
    '/__dev/version-center?view=versions', '/__dev/version-center?view=history&action=release',
    '/__dev/version-center?view=history&view=versions', '/__dev/testing',
    '/erp/task-board', 'https://example.com/', '//example.com/',
  ]) assert.equal(isProductCoreReadingDestination(url), false, url)
})
test('step evidence links validate both chain ownership and the exact step key', () => {
  const step = 'production_exception_execution_task:calls_domain_command:production_exception_execution'
  assert(isProductCoreReadingDestination(`/__dev/business-chain-audit?${new URLSearchParams({ chain: 'production_exception', step })}`))
  assert(isProductCoreReadingDestination(`/__dev/business-chain-audit?${new URLSearchParams({ chain: 'production_exception', step, batch: 'rules-20261103' })}`))
  for (const query of [
    { chain: 'purchase_to_inventory', step },
    { chain: 'production_exception', step: 'unknown' },
    { chain: 'production_exception', step, command: 'run' },
    { chain: 'production_exception', step, batch: '../other' },
    { chain: 'production_exception', step, batch: '' },
  ]) assert.equal(isProductCoreReadingDestination(`/__dev/business-chain-audit?${new URLSearchParams(query)}`), false)
})

test('验收场景与恢复回执链接只接受登记的链路、步骤和目标', () => {
  const chain = catalog.businessChains.find(({ key }) => key === 'purchase_to_inventory')
  const scenario = chain.acceptanceScenarios.find(({ kind }) => kind === 'interruption_recovery')
  const audit = `/__dev/business-chain-audit?chain=${chain.key}&scenario=${scenario.kind}`
  assert(isProductCoreReadingDestination(audit))
  assert(isProductCoreReadingDestination(`${audit}&${new URLSearchParams({ step: scenario.stepKeys[0] })}`))
  const unrelated = chain.steps.find(({ key }) => !scenario.stepKeys.includes(key))
  assert.equal(isProductCoreReadingDestination(`${audit}&${new URLSearchParams({ step: unrelated.key })}`), false)
  assert.equal(isProductCoreReadingDestination(audit.replace(scenario.kind, 'unregistered')), false)

  const recovery = '/__dev/drill-recovery?view=drills&drill=backup-restore-isolated&customer=yoyoosun'
  assert(isProductCoreReadingDestination(`${recovery}&target=customer-test-133`))
  assert.equal(isProductCoreReadingDestination(`${recovery}&target=unregistered`), false)
  assert.equal(isProductCoreReadingDestination(`${recovery}&target=demo-133&target=production-133`), false)
  assert.equal(isProductCoreReadingDestination(`${recovery.replace('yoyoosun', 'unknown')}&target=demo-133`), false)
})

test('版本与部署、部署拓扑只可查阅指定客户和目标的环境证据', () => {
  const entry = '/__dev/delivery?view=environments'
  const target = `${entry}&customer=yoyoosun&target=demo-133`
  assert(isProductCoreReadingDestination(target))
  for (const invalid of [
    entry, `${entry}&customer=yoyoosun`, `${entry}&target=demo-133`,
    target.replace('demo-133', 'unknown'), target.replace('yoyoosun', 'unknown'),
    target.replace('environments', 'overview'), `${target}&target=production-133`,
    `${target}&customer=yoyoosun`, `${target}&action=release`, `${target}#detail`,
  ]) assert.equal(isProductCoreReadingDestination(invalid), false, invalid)
})

test('拒绝已移除的任务查询和含账款身份的设计链接', () => {
  const tracking = '/__dev/flow-explorer?view=tracking&chain=purchase_to_inventory'
  assert(!isProductCoreReadingDestination(tracking))
  assert(!isProductCoreReadingDestination('/__dev/flow-explorer?view=tracking'))
  assert(!isProductCoreReadingDestination(`${tracking}&node=purchase_receipt`))
  assert(!isProductCoreReadingDestination(`${tracking}&node=sales_order`))
  assert(!isProductCoreReadingDestination('/__dev/flow-explorer?view=tracking&node=purchase_receipt'))
  assert(isProductCoreReadingDestination('/__dev/business-rules?view=finance_records'))
  assert(!isProductCoreReadingDestination('/__dev/business-rules?view=finance_records&finance_fact_id=9'))
  assert.equal(isProductCoreReadingDestination(`${tracking}&task_id=17`), false)
  assert.equal(isProductCoreReadingDestination('/__dev/flow-explorer?view=tracking&chain=unknown'), false)
})
