import { databaseDictionaryTable } from './devDatabaseDictionary.mjs'
import { businessChainHandoffDestination, businessChainHandoffs, businessChainRelationLayer } from './devBusinessChainReading.mjs'
import { assessBusinessChainActionHandoff, describeDevBusinessChainStep } from './devBusinessChainProjection.mjs'

const objectKinds = {
  source_document: '来源单据',
  masterdata_lifecycle: '主数据',
  workflow_task: '协同任务',
  process_runtime: '协同流程',
  fact_ledger: '事实记录',
  derived_result: '结果投影',
}
const tableNames = {
  'source.sales_order': ['sales_orders', 'sales_order_items'],
  'master.bom': ['bom_headers', 'bom_items'],
  'source.engineering_material_request': ['engineering_material_requests', 'engineering_material_request_items'],
  'source.purchase_order': ['purchase_orders', 'purchase_order_items'],
  'source.production_order': ['production_orders', 'production_order_items'],
  'fact.purchase_receipt': ['purchase_receipts', 'purchase_receipt_items'],
  'fact.quality_inspection': ['quality_inspections'],
  'fact.inventory_lot': ['inventory_lots', 'inventory_txns', 'inventory_balances'],
  'fact.finance': ['finance_facts'],
  'fact.production_wip_batch': ['production_wip_batches'],
  'fact.production': ['production_facts'],
  'fact.production_packaging_confirmation': ['production_packaging_confirmations'],
  'source.outsourcing_order': ['outsourcing_orders', 'outsourcing_order_items'],
  'fact.outsourcing': ['outsourcing_facts'],
  'fact.shipment': ['shipments', 'shipment_items'],
  'fact.shipment_finance_release': ['shipments'],
  'fact.finance_payment': ['finance_payments'],
  'fact.finance_allocation': ['finance_allocations'],
  'fact.finance_credit_note': ['finance_credit_notes'],
  'fact.inventory_operation': ['inventory_operations', 'inventory_operation_items'],
  'source.production_exception_decision': ['production_exception_decisions'],
  'source.production_exception_execution': ['production_exception_decisions'],
  'fact.purchase_rejection_disposition': ['purchase_rejection_dispositions'],
  'fact.outsourcing_return_disposition': ['outsourcing_return_dispositions'],
  'fact.purchase_return': ['purchase_returns', 'purchase_return_items'],
  'fact.purchase_receipt_adjustment': ['purchase_receipt_adjustments', 'purchase_receipt_adjustment_items'],
}
function describeEndpoint(node, catalog) {
  const facts = catalog.factDefinitions.filter(({ factKey }) => node.factKeys.includes(factKey))
  const names = [
    ...node.machineKeys.flatMap((key) => tableNames[key] || []),
    ...(node.layer === 'workflow_task' ? ['workflow_tasks'] : []),
    ...(node.layer === 'process_runtime' ? ['process_instances', 'process_node_instances'] : []),
  ]
  const tables = [...new Set(names)].map(databaseDictionaryTable)
  return { node, kind: objectKinds[node.layer], facts, tables }
}

export function describeBusinessChainActionContext(catalog, chain, step) {
  const input = describeEndpoint(chain.nodes.find(({ key }) => key === step.ports.input.objectKey), catalog)
  const output = describeEndpoint(chain.nodes.find(({ key }) => key === step.ports.output.objectKey), catalog)
  const direct = chain.steps.filter(({ key }) => key !== step.key)
  const upstream = direct.map((item) => ({ step: item, status: assessBusinessChainActionHandoff(item, step, catalog.processDefinitions) }))
    .filter(({ status }) => status !== 'unrelated')
  const downstream = direct.map((item) => ({ step: item, status: assessBusinessChainActionHandoff(step, item, catalog.processDefinitions) }))
    .filter(({ status }) => status !== 'unrelated')
  const handoffs = businessChainHandoffs(catalog, chain.key).flatMap((edge) => {
    const incoming = edge.toChainKey === chain.key
    if (incoming ? edge.toNodeKey !== input.node.key : edge.fromNodeKey !== output.node.key) return []
    return [{ edge, incoming, layer: businessChainRelationLayer(edge), destination: businessChainHandoffDestination(edge, chain.key) }]
  })
  const scenarios = chain.acceptanceScenarios.filter(({ key }) => step.scenarioKeys.includes(key))
  const definitions = new Set(step.processNodeRefs.map(({ processDefinitionKey }) => processDefinitionKey))
  const customerPackages = catalog.overlays.flatMap((overlay) => {
    const selected = overlay.runtimeProcessSelections.filter(({ canonicalProcessDefinition }) =>
      definitions.has(canonicalProcessDefinition?.key))
    return selected.length ? [{ overlay, selected }] : []
  })
  const description = describeDevBusinessChainStep(catalog, step)
  return { input, output, upstream, downstream, handoffs, scenarios, customerPackages, description }
}
