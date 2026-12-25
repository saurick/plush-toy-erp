import assert from 'node:assert/strict'
import test from 'node:test'

import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import {
  buildBusinessChainSelectOptions,
  buildFactDefinitionSelectOptions,
  buildProcessDefinitionSelectOptions,
  buildStateDefinitionSelectOptions,
  filterDefinitionSelectOptions,
} from './devFlowDefinitionSelectOptions.mjs'

function flattenOptions(options) {
  return options.flatMap((option) => option.options || [option])
}

test('business topic selector pins the overview and uses the canonical chain groups', () => {
  const options = buildBusinessChainSelectOptions(DEV_FLOW_STATE_CATALOG)
  const { lanes } = DEV_FLOW_STATE_CATALOG.businessChainOverview

  assert.equal(options[0].value, 'all')
  assert.equal(options[0].label, '订单全流程（销售到出货）')
  assert.equal(options[0].options, undefined)
  assert.deepEqual(
    options.slice(1).map(({ key, label, options }) => ({ key, label, chainKeys: options.map((option) => option.value) })),
    lanes.map(({ key, label, chainKeys }) => ({ key, label: `${label} · ${chainKeys.length}`, chainKeys }))
  )
  assert(
    flattenOptions(options.slice(1)).every(
      (option) => !option.label.includes('业务主链') && !option.machineKey
    )
  )
})

test('fact definition select uses four explicit navigation groups with exact coverage', () => {
  const options = buildFactDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)

  assert.deepEqual(
    options.map((group) => group.label),
    ['采购与质量 · 5', '生产与库存 · 6', '委外与返工 · 2', '出货与财务 · 6']
  )
  const items = flattenOptions(options)
  assert.deepEqual(
    new Set(items.map((option) => option.value)),
    new Set(
      DEV_FLOW_STATE_CATALOG.factDefinitions.map(
        (definition) => definition.factKey
      )
    )
  )
  assert.equal(items.length, DEV_FLOW_STATE_CATALOG.factDefinitions.length)
  assert(
    items.every(
      (option) =>
        option.machineKey === option.value &&
        option.label === `${option.businessLabel} · ${option.machineKey}`
    )
  )
})

test('process definition select groups variants by stable process key with exact coverage', () => {
  const options = buildProcessDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)

  assert.deepEqual(
    options.map((group) => group.label),
    [
      '销售订单受理 · 2',
      '物料供应 · 1',
      '成品交付 · 1',
      '收付款审批 · 1',
      '人工库存调整 · 1',
      '生产异常决策 · 1',
    ]
  )
  const items = flattenOptions(options)
  assert.deepEqual(
    items.map((option) => option.value),
    DEV_FLOW_STATE_CATALOG.processDefinitions.map(
      (definition) => definition.key
    )
  )
  assert(items.every((option) => option.machineKey === option.value))
})

test('state definition select keeps scope boundaries and splits the long Fact group by domain', () => {
  const options = buildStateDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)

  assert.deepEqual(
    options.map((group) => group.label),
    [
      '源单生命周期 · 9',
      'MasterData 生命周期 · 2',
      'Workflow 协同任务 · 1',
      '业务进度投影 · 1',
      'ProcessRuntime · 2',
      'Fact / Ledger · 采购与质量 · 5',
      'Fact / Ledger · 生产与库存 · 6',
      'Fact / Ledger · 委外与返工 · 2',
      'Fact / Ledger · 出货与财务 · 6',
      '客户配置控制面 · 1',
    ]
  )
  const items = flattenOptions(options)
  assert.equal(items.length, DEV_FLOW_STATE_CATALOG.flows.length)
  assert.deepEqual(
    new Set(items.map((option) => option.value)),
    new Set(DEV_FLOW_STATE_CATALOG.flows.map((flow) => flow.key))
  )
  assert(items.every((option) => option.machineKey === option.value))
})

test('definition select grouping fails closed when Fact group metadata is missing', () => {
  assert.throws(
    () =>
      buildFactDefinitionSelectOptions({
        ...DEV_FLOW_STATE_CATALOG,
        factDefinitionGroups: [],
      }),
    /do not exactly cover/u
  )
})

test('分组候选按名称和技术键即时取交集，恢复原组及数量', () => {
  const states = buildStateDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)
  assert.equal(flattenOptions(states).length, DEV_FLOW_STATE_CATALOG.flows.length)
  assert.equal(states.length, 10)
  assert.deepEqual(filterDefinitionSelectOptions(states, '', ''), states)
  assert.deepEqual(
    filterDefinitionSelectOptions(states, '  ＳＯＵＲＣＥ.\u200bＳＡＬＥＳ\n\tＯＲＤＥＲ  ', 'source_document'),
    filterDefinitionSelectOptions(states, 'source.sales_order', 'source_document')
  )
  assert.deepEqual(
    flattenOptions(filterDefinitionSelectOptions(states, 'SOURCE.SALES_ORDER', 'source_document')).map(({ value }) => value),
    ['source.sales_order', 'source.sales_order_delivery_change']
  )
  assert.deepEqual(
    flattenOptions(filterDefinitionSelectOptions(states, '余量改期', 'source_document')).map(({ value }) => value),
    ['source.sales_order_delivery_change']
  )
  assert.deepEqual(filterDefinitionSelectOptions(states, '销售订单', 'fact_ledger'), [])
  assert.deepEqual(
    filterDefinitionSelectOptions(states, '', 'fact_ledger').map(({ label }) => label),
    ['Fact / Ledger · 采购与质量 · 5', 'Fact / Ledger · 生产与库存 · 6', 'Fact / Ledger · 委外与返工 · 2', 'Fact / Ledger · 出货与财务 · 6']
  )
  const processes = buildProcessDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)
  const sales = filterDefinitionSelectOptions(processes, 'sales_order_acceptance', '')
  assert.equal(sales.length, 1)
  assert.equal(sales[0].options.length, 2)
  const facts = buildFactDefinitionSelectOptions(DEV_FLOW_STATE_CATALOG)
  assert.deepEqual(
    flattenOptions(filterDefinitionSelectOptions(facts, '库存批次', '')).map(({ value }) => value),
    ['fact.inventory_lot']
  )
})
