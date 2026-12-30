import assert from 'node:assert/strict'
import test from 'node:test'
import { buildBusinessFlowMermaid } from '../../common/components/diagram/mermaidGraph.mjs'

import { yoyoosunRoleFlowMatrix } from '../../../../config/customers/yoyoosun/roleFlowMatrix.mjs'
import {
  buildDevBusinessChainProjection,
  projectDevBusinessChainRoles,
  describeDevBusinessChainStep,
  describeDevBusinessChainResponsibility,
} from './devBusinessChainProjection.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'

test('compact topic diagrams keep all paths, branch conditions and fact-posting gates', () => {
  for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
    const compact = buildBusinessFlowMermaid(chain).chart.replaceAll('<br/>', '')
    assert.equal(buildBusinessFlowMermaid(chain).edges.length, chain.edges.length, chain.key)
    for (const edge of chain.edges) {
      if (edge.condition) assert(buildBusinessFlowMermaid(chain).edges.some((item) => item.description === edge.condition), `${chain.key}: ${edge.condition}`)
      else if (edge.kind === 'posts_fact') assert(compact.includes(edge.label), `${chain.key}: ${edge.label}`)
    }
  }
  const delivery = DEV_FLOW_STATE_CATALOG.businessChains.find((chain) => chain.key === 'delivery_to_settlement')
  assert(buildBusinessFlowMermaid(delivery).edges.some((edge) => edge.description.includes('有效放行且发货条件满足')))
  assert(buildBusinessFlowMermaid(delivery).edges.some((edge) => edge.description.includes('审批决定为拒绝')))
})

test('responsibility labels preserve formal roles and explain unresolved pools without a generic role name', () => {
  const text = describeDevBusinessChainResponsibility({
    modes: ['human', 'system'],
    ownerPoolKeys: ['boss', 'finance', 'unregistered-pool'],
    capabilityKeys: [],
  })
  assert.equal(text, '老板、财务、具有对应业务权限的岗位、系统自动处理')
  assert.equal(
    describeDevBusinessChainResponsibility({
      mode: 'derived',
      ownerPoolKeys: [],
      capabilityKeys: [],
    }),
    '系统按已生效结果计算'
  )
})

test('node completion describes actions separately and does not turn incoming ready state into completion', () => {
  const chain = DEV_FLOW_STATE_CATALOG.businessChains.find(
    (item) => item.key === 'sales_to_production'
  )
  const node = chain.nodes.find((item) => item.key === 'sales_tasks')
  const actions = chain.steps.filter((step) => step.fromNodeKey === node.key)
    .map((step) => describeDevBusinessChainStep(DEV_FLOW_STATE_CATALOG, step))
  assert.equal(actions.length, 2)
  const rejection = actions.find((action) => action.condition.includes('拒绝'))
  assert(rejection.results.some((value) => value.includes('已退回')))
  assert(!rejection.results.some((value) => value.includes('已生效')))
  assert(!actions.some((action) => action.label === '按业务分支创建岗位任务'))
})

test('business chain projection classifies responsibility, runtime, Fact, and state views from shared steps', () => {
  for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
    const projection = buildDevBusinessChainProjection({
      catalog: DEV_FLOW_STATE_CATALOG,
      chainKey: chain.key,
    })
    assert.equal(projection.chain, chain)
    assert.equal(projection.steps.length, chain.steps.length)
    assert.equal(
      projection.scenarios.length,
      chain.acceptanceScenarios.length,
      chain.key
    )
    assert.equal(projection.readOnly, true)
    assert.equal(projection.allowsActionExecution, false)
    assert.deepEqual(
      new Set(projection.flows.map((flow) => flow.key)),
      new Set(projection.machineKeys),
      `${chain.key} state projection`
    )
    assert.deepEqual(
      new Set(
        projection.processDefinitions.map((definition) => definition.key)
      ),
      new Set(projection.processDefinitionKeys),
      `${chain.key} process projection`
    )
    assert.deepEqual(
      new Set(
        projection.factDefinitions.map((definition) => definition.factKey)
      ),
      new Set(projection.factKeys),
      `${chain.key} Fact projection`
    )
    const roles = projectDevBusinessChainRoles(
      projection,
      yoyoosunRoleFlowMatrix.roles
    )
    if (projection.responsibility.modes.includes('human')) {
      assert(roles.length > 0, `${chain.key} role projection`)
    }
  }
})

test('business chain node projection keeps only adjacent registered steps and scenarios', () => {
  const projection = buildDevBusinessChainProjection({
    catalog: DEV_FLOW_STATE_CATALOG,
    chainKey: 'delivery_to_settlement',
    nodeKey: 'shipment_release',
  })
  assert.deepEqual(
    projection.steps.map((step) => step.key),
    [
      'shipment_release_task:calls_domain_command:shipment_release',
      'shipment_release:posts_fact:shipped',
      ]
  )
  assert(
    projection.scenarios.some((scenario) => scenario.kind === 'happy_path')
  )
  assert(
    projection.scenarios.some((scenario) => scenario.kind === 'wrong_state')
  )
  assert.deepEqual(projection.factKeys, [
    'fact.shipment_finance_release',
    'fact.shipment',
  ])
})

test('business chain projection fails closed for unknown chain or node', () => {
  assert.throws(
    () =>
      buildDevBusinessChainProjection({
        catalog: DEV_FLOW_STATE_CATALOG,
        chainKey: 'missing',
      }),
    /unknown business chain projection/u
  )
  assert.throws(
    () =>
      buildDevBusinessChainProjection({
        catalog: DEV_FLOW_STATE_CATALOG,
        chainKey: 'sales_to_production',
        nodeKey: 'missing',
      }),
    /unknown business chain node projection/u
  )
})

test('associated views start with the selected object and retain adjacent objects', () => {
  const material = buildDevBusinessChainProjection({
    catalog: DEV_FLOW_STATE_CATALOG,
    chainKey: 'sales_to_production',
    nodeKey: 'material_request',
  })
  assert.equal(material.flows[0].key, 'source.engineering_material_request')
  assert(!material.flows.some((flow) => flow.key === 'source.sales_order_engineering'))

  for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
    for (const node of chain.nodes) {
      const projection = buildDevBusinessChainProjection({
        catalog: DEV_FLOW_STATE_CATALOG,
        chainKey: chain.key,
        nodeKey: node.key,
      })
      assert.deepEqual(projection.flows.map((flow) => flow.key), projection.machineKeys)
      assert.deepEqual(
        projection.processDefinitions.map((definition) => definition.key),
        projection.processDefinitionKeys
      )
      assert.deepEqual(
        projection.factDefinitions.map((definition) => definition.factKey),
        projection.factKeys
      )
    }
  }
})

test('采购应付草稿和过账分别登记，处置分支保留各自条件', () => {
  const catalog = DEV_FLOW_STATE_CATALOG
  const purchase = catalog.businessChains.find((chain) => chain.key === 'purchase_to_inventory')
  const finance = purchase.steps.filter((step) =>
    purchase.nodes.find((node) => node.key === step.toNodeKey).machineKeys.includes('fact.finance'))
  assert.equal(finance.length, 2)
  for (const step of finance) assert.equal(describeDevBusinessChainResponsibility(step.responsibility), '财务')
  const results = finance.map((step) => describeDevBusinessChainStep(catalog, step).results.join('、'))
  assert.match(results[0], /草稿/u)
  assert.match(results[1], /草稿.*已过账/u)
  for (const chain of catalog.businessChains) {
    for (const step of chain.steps) {
      const description = describeDevBusinessChainStep(catalog, step)
      if (step.condition) assert.equal(description.condition, step.condition)
      assert.ok(describeDevBusinessChainResponsibility(step.responsibility), step.key)
    }
  }
})
