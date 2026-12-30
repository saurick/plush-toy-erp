import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'
import {
  BUSINESS_FLOW_TYPES,
  BUSINESS_PAGE_AVAILABILITY,
  BUSINESS_PAGE_ROLES,
  WORKFLOW_TASK_PRODUCER_STATUS,
  businessPageFlowDefinitions,
  businessPageLineageDefinitions,
  getBusinessPageLineage,
} from './businessPageLineage.mjs'
import { businessModuleDefinitions } from './businessModules.mjs'
import { RpcMethod, RpcRecordChanges } from '../../common/consts/rpcMethods.generated.mjs'

const formalModuleKeys = businessModuleDefinitions
  .filter((moduleItem) => moduleItem.pageKind === 'formal')
  .map((moduleItem) => moduleItem.key)
const customerConfigDispatchSources = [
  '../../../../server/internal/service/jsonrpc_customer_config.go',
  '../../../../server/internal/service/jsonrpc_customer_config_lifecycle.go',
  '../../../../server/internal/service/jsonrpc_customer_config_runtime_access.go',
]

function serviceMethodActions(relativePaths) {
  const actions = new Set()
  const casePattern = /case\s+((?:"[a-z][a-z0-9_]+"\s*,?\s*)+):/gu
  for (const relativePath of relativePaths) {
    const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
    for (const match of source.matchAll(casePattern)) {
      for (const actionMatch of match[1].matchAll(/"([a-z][a-z0-9_]+)"/gu)) {
        actions.add(actionMatch[1])
      }
    }
  }
  return actions
}

function apiMethodActions(relativePaths) {
  const actions = new Set()
  const callPatterns = [
    /\.call\(\s*['"]([a-z][a-z0-9_]+)['"]/gu,
    /aggregateMutation\(\s*['"]([a-z][a-z0-9_]+)['"]/gu,
    /\baction\(\s*['"]([a-z][a-z0-9_]+)['"]/gu,
  ]
  for (const relativePath of relativePaths) {
    const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
    for (const pattern of callPatterns) {
      for (const match of source.matchAll(pattern)) actions.add(match[1])
    }
    for (const [, domain, key] of source.matchAll(/\.call\(\s*RpcMethod\.([a-z_]+)\.([A-Z][A-Z0-9_]+)/gu)) {
      assert.ok(RpcMethod[domain]?.[key], `${relativePath}: unknown RPC method ${domain}.${key}`)
      actions.add(RpcMethod[domain][key])
    }
  }
  return actions
}

const NON_LINEAGE_READ_ACTIONS = Object.freeze([
  // These methods only read the owning page or a raw fact list. Candidate
  // queries that choose the source of a downstream record belong to lineage.
  'export_bom_usage',
  'export_sales_orders',
  'get_bom_version',
  'get_customer',
  'get_material',
  'get_outsourcing_order',
  'get_process',
  'get_process_recovery_context',
  'get_product',
  'get_product_sku',
  'get_production_bom_impact',
  'get_production_cost_basis',
  'get_production_order',
  'get_production_order_preparation',
  'get_production_wip',
  'get_purchase_order',
  'get_purchase_receipt',
  'get_purchase_receipt_adjustment',
  'get_purchase_return',
  'get_finance_fact',
  'get_finance_month_review',
  'get_finance_payment',
  'get_finance_credit_note',
  'get_inventory_distribution',
  'get_inventory_operation',
  'get_outsourcing_return_disposition',
  'get_production_exception',
  'get_purchase_rejection_disposition',
  'get_sales_order',
  'get_delivery_progress',
  'get_shipment',
  'get_supplier',
  'list_bom_versions',
  'list_contacts_by_owner',
  'list_customers',
  'list_finance_facts',
  'list_finance_credit_notes',
  'list_finance_payments',
  'list_inventory_operations',
  'list_inventory_balances',
  'list_inventory_lots',
  'list_inventory_txns',
  'list_materials',
  'list_payment_method_options',
  'list_payment_methods',
  'list_outsourcing_facts',
  'list_outsourcing_return_dispositions',
  'list_outsourcing_order_items',
  'list_outsourcing_orders',
  'list_outsourcing_order_summary',
  'list_processes',
  'list_product_skus',
  'list_production_cost_reviews',
  'list_production_facts',
  'list_production_exceptions',
  'list_production_orders',
  'list_warehouse_production_work',
  'list_products',
  'list_purchase_order_items',
  'list_purchase_orders',
  'list_purchase_followups',
  'list_purchase_receipt_adjustments',
  'list_purchase_receipts',
  'list_purchase_rejection_dispositions',
  'list_purchase_returns',
  'list_quality_worklist',
  'list_delivery_changes',
  'list_sales_order_items',
  'list_sales_order_summary',
  'list_sales_order_summary_filter_options',
  'list_sales_orders',
  'list_shipments',
  'list_stock_reservations',
  'list_suppliers',
  'list_units',
  'list_warehouses',
  'list_material_warehouses',
])

const NON_LINEAGE_PAGE_LOCAL_CRUD_ACTIONS = Object.freeze([
  // These methods maintain page-owned objects or shared master-data choices. They do
  // not copy a source document, generate a Fact, post/cancel/release a Fact,
  // or provide a source-specific read model.
  'create_contact',
  'create_payment_method',
  'delete_payment_method',
  'disable_contact',
  'save_customer_with_contacts',
  'save_production_order',
  'save_supplier_with_contacts',
  'set_customer_active',
  'set_material_active',
  'set_primary_contact',
  'set_process_active',
  'set_product_active',
  'set_product_sku_active',
  'set_supplier_active',
  'update_contact',
  'update_customer',
  'update_material',
  'update_payment_method',
  'create_warehouse',
  'update_warehouse',
  'update_process',
  'update_product',
  'update_product_sku',
  'update_supplier',
])

const NON_LINEAGE_CUSTOMER_CONFIG_ACTIONS = Object.freeze([
  // Revision management and explanation do not touch formal business data.
  // Process start and execute actions are deliberately not allowlisted.
  'activate_customer_config',
  'apply_approval_settings',
  'check_customer_config_transition',
  'explain_module_status',
  'explain_process_definition',
  'get_approval_settings',
  'get_effective_session',
  'get_process_submission_route',
  'preview_approval_settings',
  'publish_approval_settings',
  'publish_customer_config',
  'rollback_customer_config',
  'validate_customer_config',
])

const FORMAL_UI_PROCESS_RUNTIME_ACTIONS = Object.freeze([
  'get_sales_order_acceptance_process',
  'start_sales_order_acceptance_process',
  'execute_sales_order_acceptance_submit',
  'start_material_supply_purchase_order_process',
  'execute_material_supply_purchase_order_submit',
  'start_finished_goods_delivery_process',
  'start_finance_payment_approval_process',
  'get_finance_payment_approval_process',
  'execute_finance_payment_post',
  'start_inventory_adjustment_approval_process',
  'get_inventory_adjustment_approval_process',
  'execute_inventory_adjustment_submit',
  'execute_inventory_adjustment_post',
  'start_production_exception_approval_process',
  'get_production_exception_approval_process',
  'execute_production_exception_process',
])

const RETIRED_PROCESS_RUNTIME_ACTIONS = Object.freeze([
  'execute_material_supply_purchase_receipt_create',
  'execute_material_supply_quality_gate',
  'execute_material_supply_post_inbound',
  'execute_finished_goods_delivery_quality_decide',
  'execute_finished_goods_delivery_shipment_ship',
  'execute_finished_goods_delivery_receivable_lead',
])

const NON_LINEAGE_BACKEND_ONLY_ACTIONS = Object.freeze([
  // These corrective commands intentionally remain backend-only until their
  // dedicated business pages expose a reviewed entrypoint.
  'cancel_outsourcing_return_disposition',
  'cancel_production_exception',
  'correct_quality_inspection_result',
  'recover_compensated_process_domain_command',
  'resume_blocked_process_node',
  // An approved engineering-material read without a formal Web entry.
  'get_material_preparation_check',
])

test('business page lineage: exactly covers every formal business module once', () => {
  const lineageKeys = businessPageLineageDefinitions.map(
    (definition) => definition.pageKey
  )

  assert.equal(formalModuleKeys.length, 25)
  assert.equal(new Set(lineageKeys).size, lineageKeys.length)
  assert.deepEqual([...lineageKeys].sort(), [...formalModuleKeys].sort())
  assert.equal(getBusinessPageLineage('inbound')?.pageRole, 'source_generated')
  assert.equal(getBusinessPageLineage('shipments')?.pageRole, 'fact_owner')
  assert.equal(getBusinessPageLineage('not-a-page'), null)
})

test('business page lineage: allocation candidates, posting and reversal keep distinct effects', () => {
  const actions = [
    'list_finance_payment_allocation_candidates',
    'allocate_finance_payment',
    'reverse_finance_allocation',
  ]
  assert.deepEqual(
    businessPageFlowDefinitions
      .filter((flow) => actions.includes(flow.action))
      .map(({ fromPageKey, toPageKey, action, flowType }) => [
        fromPageKey,
        toPageKey,
        action,
        flowType,
      ]),
    [
      ['receivables', 'finance-payments', actions[0], 'source_query'],
      ['payables', 'finance-payments', actions[0], 'source_query'],
      ['finance-payments', 'finance-payments', actions[1], 'post_fact'],
      ['finance-payments', 'finance-payments', actions[2], 'fact_reversal'],
    ]
  )
  for (const action of actions) {
    assert.equal(NON_LINEAGE_READ_ACTIONS.includes(action), false)
    assert.equal(NON_LINEAGE_PAGE_LOCAL_CRUD_ACTIONS.includes(action), false)
  }
})

test('business page lineage: declares the complete typed flow vocabulary', () => {
  assert.deepEqual(Object.values(BUSINESS_FLOW_TYPES), [
    'catalog_fill',
    'source_link',
    'source_query',
    'domain_generate',
    'unscoped_mutation',
    'external_import',
    'post_fact',
    'fact_reversal',
    'lifecycle_transition',
    'process_orchestration',
    'read_projection',
    'source_navigation',
    'print_snapshot',
  ])
})

test('返工实物核对只推进生产记录的交接，不登记库存过账', () => {
  const flows = businessPageFlowDefinitions.filter(
    (item) => item.action === 'confirm_production_rework_handover'
  )
  assert.equal(flows.length, 1)
  assert.equal(flows[0].flowType, BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION)
  assert.equal(flows[0].fromPageKey, 'production-progress')
  assert.equal(flows[0].toPageKey, 'production-progress')
})

test('business page lineage: draft saves are self mutations, not record producers', () => {
  const expected = new Map([
    ['save_production_material_issue_draft', 'production-progress'],
    ['save_production_completion_draft', 'production-progress'],
    ['save_production_rework_from_completion_draft', 'production-progress'],
    ['save_outsourcing_material_issue_draft', 'processing-contracts'],
    ['save_outsourcing_return_receipt_draft', 'processing-contracts'],
  ])
  for (const [action, pageKey] of expected) {
    const flow = businessPageFlowDefinitions.find(
      (item) => item.action === action
    )
    assert.equal(flow?.flowType, BUSINESS_FLOW_TYPES.UNSCOPED_MUTATION)
    assert.equal(flow?.fromPageKey, pageKey)
    assert.equal(flow?.toPageKey, pageKey)
    assert.equal(
      businessPageLineageDefinitions.some((definition) =>
        definition.producerActions.includes(action)
      ),
      false
    )
  }
})

test('business page lineage: flow contracts are immutable and well typed', () => {
  const knownPageKeys = new Set(formalModuleKeys)
  const knownFlowTypes = new Set(Object.values(BUSINESS_FLOW_TYPES))
  const knownAvailability = new Set(Object.values(BUSINESS_PAGE_AVAILABILITY))
  const actionFlowTypes = new Set([
    BUSINESS_FLOW_TYPES.SOURCE_QUERY,
    BUSINESS_FLOW_TYPES.DOMAIN_GENERATE,
    BUSINESS_FLOW_TYPES.UNSCOPED_MUTATION,
    BUSINESS_FLOW_TYPES.EXTERNAL_IMPORT,
    BUSINESS_FLOW_TYPES.POST_FACT,
    BUSINESS_FLOW_TYPES.FACT_REVERSAL,
    BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION,
    BUSINESS_FLOW_TYPES.PROCESS_ORCHESTRATION,
  ])
  const discriminatorFlowTypes = new Set([
    BUSINESS_FLOW_TYPES.READ_PROJECTION,
    BUSINESS_FLOW_TYPES.SOURCE_NAVIGATION,
  ])
  const flowKeys = new Set()

  assert.equal(Object.isFrozen(businessPageFlowDefinitions), true)
  for (const flowDefinition of businessPageFlowDefinitions) {
    assert.equal(Object.isFrozen(flowDefinition), true)
    assert.equal(knownFlowTypes.has(flowDefinition.flowType), true)
    assert.equal(knownAvailability.has(flowDefinition.availability), true)
    assert.equal(knownPageKeys.has(flowDefinition.toPageKey), true)

    for (const field of [
      'flowKey',
      'flowType',
      'fromPageKey',
      'toPageKey',
      'externalSourceKey',
      'action',
      'sourceType',
      'availabilityNote',
    ]) {
      assert.equal(typeof flowDefinition[field], 'string', field)
      assert.equal(
        flowDefinition[field].trim(),
        flowDefinition[field],
        `${flowDefinition.flowKey}.${field}`
      )
    }

    assert.equal(
      flowKeys.has(flowDefinition.flowKey),
      false,
      flowDefinition.flowKey
    )
    flowKeys.add(flowDefinition.flowKey)

    if (flowDefinition.flowType === BUSINESS_FLOW_TYPES.EXTERNAL_IMPORT) {
      assert.equal(flowDefinition.fromPageKey, '')
      assert.equal(flowDefinition.externalSourceKey.length > 0, true)
    } else {
      assert.equal(knownPageKeys.has(flowDefinition.fromPageKey), true)
      assert.equal(flowDefinition.externalSourceKey, '')
    }

    assert.equal(
      Boolean(flowDefinition.action),
      actionFlowTypes.has(flowDefinition.flowType),
      `${flowDefinition.flowKey} action contract`
    )
    assert.equal(
      Boolean(flowDefinition.sourceType),
      discriminatorFlowTypes.has(flowDefinition.flowType),
      `${flowDefinition.flowKey} source type contract`
    )
    if (
      flowDefinition.availability !== BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED
    ) {
      assert.equal(flowDefinition.availabilityNote.length > 0, true)
    }
  }
})

test('business page lineage: uses known page keys and immutable typed fields', () => {
  const knownPageKeys = new Set(formalModuleKeys)
  const knownRoles = new Set(Object.values(BUSINESS_PAGE_ROLES))
  const knownAvailability = new Set(Object.values(BUSINESS_PAGE_AVAILABILITY))
  const knownTaskProducerStatuses = new Set(
    Object.values(WORKFLOW_TASK_PRODUCER_STATUS)
  )

  for (const definition of businessPageLineageDefinitions) {
    assert.equal(Object.isFrozen(definition), true)
    assert.equal(knownRoles.has(definition.pageRole), true)
    assert.equal(knownAvailability.has(definition.availability), true)
    assert.equal(
      knownTaskProducerStatuses.has(definition.taskProducerStatus),
      true
    )
    assert.equal(typeof definition.allowsGenericPageCreate, 'boolean')
    assert.equal(typeof definition.availabilityNote, 'string')

    for (const field of [
      'upstreamPageKeys',
      'producerActions',
      'sourceTypes',
      'downstreamPageKeys',
      'taskGroups',
    ]) {
      assert.equal(Array.isArray(definition[field]), true, field)
      assert.equal(Object.isFrozen(definition[field]), true, field)
      assert.equal(
        definition[field].every(
          (value) =>
            typeof value === 'string' && value.trim() === value && value
        ),
        true,
        field
      )
      assert.equal(new Set(definition[field]).size, definition[field].length)
    }

    for (const relatedPageKey of [
      ...definition.upstreamPageKeys,
      ...definition.downstreamPageKeys,
    ]) {
      assert.equal(
        knownPageKeys.has(relatedPageKey),
        true,
        `${definition.pageKey} references unknown page ${relatedPageKey}`
      )
    }

    for (const field of ['incomingFlows', 'outgoingFlows']) {
      assert.equal(Array.isArray(definition[field]), true, field)
      assert.equal(Object.isFrozen(definition[field]), true, field)
    }
    assert.deepEqual(
      definition.incomingFlows,
      businessPageFlowDefinitions.filter(
        (flowDefinition) => flowDefinition.toPageKey === definition.pageKey
      )
    )
    assert.deepEqual(
      definition.outgoingFlows,
      businessPageFlowDefinitions.filter(
        (flowDefinition) => flowDefinition.fromPageKey === definition.pageKey
      )
    )
  }
})

test('business page lineage: every legacy page relation has an explicit typed flow', () => {
  const typedPairs = new Set(
    businessPageFlowDefinitions
      .filter(
        (flowDefinition) =>
          flowDefinition.flowType !== BUSINESS_FLOW_TYPES.SOURCE_NAVIGATION
      )
      .map(
        (flowDefinition) =>
          `${flowDefinition.fromPageKey}->${flowDefinition.toPageKey}`
      )
  )

  for (const definition of businessPageLineageDefinitions) {
    for (const upstreamPageKey of definition.upstreamPageKeys) {
      const pair = `${upstreamPageKey}->${definition.pageKey}`
      assert.equal(typedPairs.has(pair), true, `untyped upstream ${pair}`)
    }
    for (const downstreamPageKey of definition.downstreamPageKeys) {
      const pair = `${definition.pageKey}->${downstreamPageKey}`
      assert.equal(typedPairs.has(pair), true, `untyped downstream ${pair}`)
    }
  }
})

test('business page lineage: source-driven and read-only pages never advertise generic create', () => {
  const noGenericCreateRoles = new Set([
    BUSINESS_PAGE_ROLES.SOURCE_GENERATED,
    BUSINESS_PAGE_ROLES.FACT_PROCESSING,
    BUSINESS_PAGE_ROLES.READ_MODEL,
    BUSINESS_PAGE_ROLES.WORKFLOW_INBOX,
  ])

  for (const definition of businessPageLineageDefinitions) {
    if (noGenericCreateRoles.has(definition.pageRole)) {
      assert.equal(
        definition.allowsGenericPageCreate,
        false,
        definition.pageKey
      )
    }

    const ownsCreate =
      definition.pageRole === BUSINESS_PAGE_ROLES.OWNER ||
      definition.pageRole === BUSINESS_PAGE_ROLES.SOURCE_DOCUMENT_OWNER ||
      definition.pageRole === BUSINESS_PAGE_ROLES.FACT_OWNER
    if (!ownsCreate) {
      assert.equal(
        definition.upstreamPageKeys.length > 0 ||
          definition.availability === BUSINESS_PAGE_AVAILABILITY.DEFERRED ||
          definition.taskProducerStatus ===
            WORKFLOW_TASK_PRODUCER_STATUS.DEFERRED,
        true,
        `${definition.pageKey} needs an upstream page or an explicit deferred producer`
      )
    }
  }
})

test('business page lineage: source-generated and fact pages name real producers and explicit availability', () => {
  const sourceDrivenRoles = new Set([
    BUSINESS_PAGE_ROLES.SOURCE_GENERATED,
    BUSINESS_PAGE_ROLES.FACT_OWNER,
    BUSINESS_PAGE_ROLES.FACT_PROCESSING,
  ])

  for (const definition of businessPageLineageDefinitions) {
    if (!sourceDrivenRoles.has(definition.pageRole)) continue

    assert.notEqual(
      definition.availability,
      BUSINESS_PAGE_AVAILABILITY.DEFERRED
    )
    assert.equal(
      definition.producerActions.length > 0,
      true,
      definition.pageKey
    )
    assert.equal(
      definition.upstreamPageKeys.length > 0,
      true,
      definition.pageKey
    )
    if (definition.availability === BUSINESS_PAGE_AVAILABILITY.PARTIAL) {
      assert.equal(definition.availabilityNote.length > 0, true)
    }
  }
})

test('business page lineage: source-driven producers match domain-generate flows', () => {
  const sourceDrivenRoles = new Set([
    BUSINESS_PAGE_ROLES.SOURCE_GENERATED,
    BUSINESS_PAGE_ROLES.FACT_PROCESSING,
  ])

  for (const definition of businessPageLineageDefinitions) {
    if (!sourceDrivenRoles.has(definition.pageRole)) continue

    const flowActions = [
      ...new Set(
        definition.incomingFlows
          .filter(
            (flowDefinition) =>
              flowDefinition.flowType === BUSINESS_FLOW_TYPES.DOMAIN_GENERATE
          )
          .map((flowDefinition) => flowDefinition.action)
      ),
    ].sort()
    assert.deepEqual(
      flowActions,
      [...definition.producerActions].sort(),
      definition.pageKey
    )
  }

  const shipment = getBusinessPageLineage('shipments')
  assert.equal(shipment?.pageRole, BUSINESS_PAGE_ROLES.FACT_OWNER)
  assert.equal(shipment?.allowsGenericPageCreate, true)
  assert.deepEqual(shipment?.producerActions, [
    'create_shipment_with_items',
    'start_finished_goods_delivery_process',
  ])
  assert.deepEqual(
    shipment?.incomingFlows
      .filter(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.DOMAIN_GENERATE
      )
      .map((flowDefinition) => flowDefinition.action),
    [],
    '普通出货草稿只由出货页面建立'
  )
})

test('business page lineage: producer and typed flow actions are backed by current RPC contracts', () => {
  const sharedFinanceReads = apiMethodActions(['../../common/api/financeReadApi.mjs'])
  const contractSource = [
    '../../../../server/internal/service/jsonrpc_sales_order.go',
    '../api/bomApi.mjs',
    '../api/customerConfigApi.mjs',
    '../api/inventoryApi.mjs',
    '../api/masterDataOrderApi.mjs',
    '../api/operationalFactApi.mjs',
    '../utils/operationalFactDraftEdit.mjs',
    '../api/productionOrderApi.mjs',
    '../api/productionWipApi.mjs',
    '../../common/api/productionWipReadApi.mjs',
    '../api/warehouseProductionApi.mjs',
    '../api/purchaseApi.mjs',
    '../api/qualityApi.mjs',
    '../../../../server/internal/service/jsonrpc_production_wip.go',
    '../../../../server/internal/service/jsonrpc_quality.go',
    ...customerConfigDispatchSources,
  ]
    .map((relativePath) =>
      readFileSync(new URL(relativePath, import.meta.url), 'utf8')
    )
    .join('\n')

  for (const definition of businessPageLineageDefinitions) {
    for (const action of definition.producerActions) {
      assert.equal(
        contractSource.includes(`'${action}'`) ||
          contractSource.includes(`"${action}"`) || sharedFinanceReads.has(action),
        true,
        `${definition.pageKey} producer action is not backed by a current RPC contract: ${action}`
      )
    }
  }

  for (const flowDefinition of businessPageFlowDefinitions) {
    if (!flowDefinition.action) continue
    assert.equal(
      contractSource.includes(`'${flowDefinition.action}'`) ||
        contractSource.includes(`"${flowDefinition.action}"`) || sharedFinanceReads.has(flowDefinition.action),
      true,
      `${flowDefinition.flowKey} is not backed by a current RPC contract`
    )
  }
})

test('business page lineage: every source-derived action is covered by the server source-read contract in both directions', () => {
  const sourcePermissionContract = readFileSync(
    new URL(
      '../../../../server/internal/biz/source_action_permission.go',
      import.meta.url
    ),
    'utf8'
  )
  const contractedActions = new Set(
    [
      ...sourcePermissionContract.matchAll(/Method:\s*"([a-z][a-z0-9_]+)"/gu),
    ].map((match) => match[1])
  )
  const sourceDerivedFlowTypes = new Set([
    BUSINESS_FLOW_TYPES.SOURCE_QUERY,
    BUSINESS_FLOW_TYPES.DOMAIN_GENERATE,
    BUSINESS_FLOW_TYPES.PROCESS_ORCHESTRATION,
  ])
  const requiredActions = new Set(
    businessPageFlowDefinitions
      .filter(
        (flowDefinition) =>
          flowDefinition.availability ===
            BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED &&
          sourceDerivedFlowTypes.has(flowDefinition.flowType)
      )
      .map((flowDefinition) => flowDefinition.action)
  )
  for (const aggregateSourceAction of [
    'create_production_order',
    'save_production_order',
    'create_shipment_with_items',
  ]) {
    requiredActions.add(aggregateSourceAction)
  }

  for (const action of requiredActions) {
    assert.equal(
      contractedActions.has(action),
      true,
      `source-derived action lacks an exact source-read permission contract: ${action}`
    )
  }

  const registeredLineageActions = new Set(
    businessPageFlowDefinitions
      .map((flowDefinition) => flowDefinition.action)
      .filter(Boolean)
  )
  registeredLineageActions.add('create_production_order')
  registeredLineageActions.add('save_production_order')
  registeredLineageActions.add('create_shipment_with_items')
  assert.deepEqual(
    [...contractedActions]
      .filter((action) => !registeredLineageActions.has(action))
      .sort(),
    [],
    'server source-read contracts must stay visible in the page-lineage truth'
  )
})

test('business page lineage: real source and lifecycle service actions are classified in reverse', () => {
  const serviceActions = serviceMethodActions([
    '../../../../server/internal/service/jsonrpc_bom.go',
    '../../../../server/internal/service/jsonrpc_sales_order.go',
    '../../../../server/internal/service/jsonrpc_purchase_order.go',
    '../../../../server/internal/service/jsonrpc_outsourcing_order.go',
    '../../../../server/internal/service/jsonrpc_production_order.go',
    '../../../../server/internal/service/jsonrpc_operational_fact.go',
    '../../../../server/internal/service/jsonrpc_purchase.go',
    '../../../../server/internal/service/jsonrpc_quality.go',
    '../../../../server/internal/service/jsonrpc_production_wip.go',
    ...customerConfigDispatchSources,
  ])
  const apiActions = apiMethodActions([
    '../../common/api/financeReadApi.mjs',
    '../../common/api/inventoryReadApi.mjs',
    '../../common/api/purchaseReceiptReadApi.mjs',
    '../api/bomApi.mjs',
    '../api/customerConfigApi.mjs',
    '../api/inventoryApi.mjs',
    '../api/masterDataOrderApi.mjs',
    '../api/operationalFactApi.mjs',
    '../api/productionOrderApi.mjs',
    '../api/productionWipApi.mjs',
    '../../common/api/productionWipReadApi.mjs',
    '../api/purchaseApi.mjs',
    '../api/qualityApi.mjs',
  ])
  const discoveredActions = new Set([...serviceActions, ...apiActions])
  const registeredActions = new Set(
    [
      ...businessPageFlowDefinitions.map((flowDefinition) =>
        String(flowDefinition.action || '').trim()
      ),
      ...businessPageLineageDefinitions.flatMap(
        (definition) => definition.producerActions
      ),
    ].filter(Boolean)
  )
  const excludedActions = new Set([
    ...NON_LINEAGE_READ_ACTIONS,
    ...NON_LINEAGE_PAGE_LOCAL_CRUD_ACTIONS,
    ...NON_LINEAGE_CUSTOMER_CONFIG_ACTIONS,
    ...NON_LINEAGE_BACKEND_ONLY_ACTIONS,
  ])

  assert.equal(
    serviceActions.has('list_shipment_source_candidates'),
    true,
    '出货来源候选必须由真实 operational_fact RPC 提供，不能回退前端全量拼接'
  )
  for (const processRuntimeAction of [...FORMAL_UI_PROCESS_RUNTIME_ACTIONS]) {
    assert.equal(
      serviceActions.has(processRuntimeAction),
      true,
      `missing customer-config process runtime action: ${processRuntimeAction}`
    )
    assert.equal(
      registeredActions.has(processRuntimeAction),
      true,
      `unregistered customer-config process runtime action: ${processRuntimeAction}`
    )
    assert.equal(excludedActions.has(processRuntimeAction), false)
  }
  const cost = getBusinessPageLineage('production-monthly-cost')
  const save = RpcMethod.production_order.SAVE_PRODUCTION_COST_REVIEW
  assert.deepEqual(cost.producerActions, [save])
  assert.deepEqual(
    businessPageFlowDefinitions.filter(({ action }) => action === save).map(({ flowType, fromPageKey, toPageKey }) => [flowType, fromPageKey, toPageKey]),
    [[BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION, cost.pageKey, cost.pageKey]]
  )
  assert.ok(RpcRecordChanges.includes(`production_order.${save}`))
  assert.equal(excludedActions.has(save), false)
  for (const read of [
    RpcMethod.production_order.GET_PRODUCTION_BOM_IMPACT,
    RpcMethod.production_order.GET_PRODUCTION_COST_BASIS,
    RpcMethod.production_order.LIST_PRODUCTION_COST_REVIEWS,
  ]) {
    assert.ok(NON_LINEAGE_READ_ACTIONS.includes(read), read)
    assert.equal(RpcRecordChanges.includes(`production_order.${read}`), false, read)
  }
  const unclassifiedActions = [...discoveredActions]
    .filter(
      (action) => !registeredActions.has(action) && !excludedActions.has(action)
    )
    .sort()
  assert.deepEqual(
    unclassifiedActions,
    [],
    '每个真实 service/API 动作都必须登记为血缘动作，或明确归类为只读 / 页面内 CRUD'
  )
  for (const action of excludedActions) {
    assert.equal(
      discoveredActions.has(action),
      true,
      `stale non-lineage allowlist action: ${action}`
    )
  }
})

test('business page lineage: retired fact-writing process commands have no current source or recovery alias', () => {
  for (const action of RETIRED_PROCESS_RUNTIME_ACTIONS) {
    assert.equal(
      businessPageFlowDefinitions.some((flow) => flow.action === action),
      false,
      action
    )
    assert.equal(
      businessPageLineageDefinitions.some((page) =>
        page.producerActions.includes(action)
      ),
      false,
      action
    )
  }

  const addItemFlows = businessPageFlowDefinitions.filter(
    (flowDefinition) => flowDefinition.action === 'add_purchase_receipt_item'
  )
  assert.equal(addItemFlows.length > 0, true)
  for (const flowDefinition of addItemFlows) {
    assert.equal(
      flowDefinition.availability,
      BUSINESS_PAGE_AVAILABILITY.PARTIAL
    )
    assert.match(flowDefinition.availabilityNote, /backend-only/u)
    assert.match(flowDefinition.availabilityNote, /正式 Web UI 无调用入口/u)
  }

  const purchaseReceiptPageSource = readFileSync(
    new URL('../pages/PurchaseReceiptsPage.jsx', import.meta.url),
    'utf8'
  )
  assert.doesNotMatch(
    purchaseReceiptPageSource,
    /addPurchaseReceiptItem|add_purchase_receipt_item/u,
    '追加采购入库行没有正式页面入口时不得冒充当前 UI 流程'
  )
})

test('business page lineage: formal order and shipment process starts are implemented UI paths', () => {
  const customerConfigApiSource = readFileSync(
    new URL('../api/customerConfigApi.mjs', import.meta.url),
    'utf8'
  )
  const masterDataOrderApiSource = readFileSync(
    new URL('../api/masterDataOrderApi.mjs', import.meta.url),
    'utf8'
  )
  const salesOrderPageConfigSource = readFileSync(
    new URL(
      '../components/sales-orders/salesOrderPageConfig.mjs',
      import.meta.url
    ),
    'utf8'
  )

  for (const action of FORMAL_UI_PROCESS_RUNTIME_ACTIONS) {
    const actionFlows = businessPageFlowDefinitions.filter(
      (flowDefinition) => flowDefinition.action === action
    )
    assert.equal(actionFlows.length > 0, true, action)
    assert.equal(
      actionFlows.every(
        (flowDefinition) =>
          flowDefinition.availability === BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED
      ),
      true,
      action
    )
  }
  assert.match(
    customerConfigApiSource,
    /submitSalesOrderAcceptanceProcess[\s\S]{0,1800}startSalesOrderAcceptanceProcess\([\s\S]{0,900}executeSalesOrderAcceptanceSubmit\(/u
  )
  assert.match(
    salesOrderPageConfigSource,
    /run:\s*submitSalesOrderAcceptanceProcess/u
  )
  assert.doesNotMatch(
    masterDataOrderApiSource,
    /submitSalesOrder|submit_sales_order/u
  )
  assert.deepEqual(
    businessPageFlowDefinitions.filter(
      (flowDefinition) => flowDefinition.action === 'submit_sales_order'
    ),
    [],
    '正式 UI 不得同时登记直连 submit_sales_order 和 process start + execute 双轨'
  )
})

test('business page lineage: only reconciliation facts advertise settlement', () => {
  const settledPageKeys = businessPageFlowDefinitions
    .filter((flowDefinition) => flowDefinition.action === 'settle_finance_fact')
    .map((flowDefinition) => flowDefinition.fromPageKey)

  assert.deepEqual(settledPageKeys, ['reconciliation'])
})

test('business page lineage: carry-over, generation, WIP quality, and reversal semantics stay distinct', () => {
  const flowsForAction = (action) =>
    businessPageFlowDefinitions.filter(
      (flowDefinition) => flowDefinition.action === action
    )

  for (const genericAggregateAction of [
    'create_production_order',
    'create_shipment_with_items',
  ]) {
    assert.deepEqual(
      flowsForAction(genericAggregateAction),
      [],
      `${genericAggregateAction} is a page aggregate save, not cross-document generation`
    )
  }
  assert.equal(
    businessPageFlowDefinitions.some(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.SOURCE_LINK &&
        flowDefinition.fromPageKey === 'sales-orders' &&
        flowDefinition.toPageKey === 'shipments'
    ),
    true
  )
  assert.equal(
    businessPageFlowDefinitions.some(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.SOURCE_LINK &&
        flowDefinition.fromPageKey === 'processing-contracts' &&
        flowDefinition.toPageKey === 'production-progress'
    ),
    true,
    'WIP outsourcing allocation persists the outsourcing order item source link'
  )
  assert.equal(
    getBusinessPageLineage('production-progress')?.upstreamPageKeys.includes(
      'processing-contracts'
    ),
    true
  )
  assert.equal(
    getBusinessPageLineage('processing-contracts')?.downstreamPageKeys.includes(
      'production-progress'
    ),
    true,
    'WIP outsourcing source links stay visible from both legacy lineage directions'
  )
  assert.equal(
    flowsForAction('list_shipment_source_candidates')[0]?.flowType,
    BUSINESS_FLOW_TYPES.SOURCE_QUERY
  )
  assert.equal(
    flowsForAction('list_production_order_material_requirements')[0]?.flowType,
    BUSINESS_FLOW_TYPES.SOURCE_QUERY
  )
  const receiptProgressFlow = flowsForAction(
    'get_purchase_order_receipt_progress'
  )[0]
  assert.equal(receiptProgressFlow?.flowType, BUSINESS_FLOW_TYPES.SOURCE_QUERY)
  assert.equal(receiptProgressFlow?.fromPageKey, 'inbound')
  assert.equal(receiptProgressFlow?.toPageKey, 'accessories-purchase')
  assert.equal(
    NON_LINEAGE_READ_ACTIONS.includes('get_purchase_order_receipt_progress'),
    false
  )
  assert.equal(
    flowsForAction('copy_bom_version')[0]?.flowType,
    BUSINESS_FLOW_TYPES.DOMAIN_GENERATE
  )
  for (const action of [
    'create_outsourcing_material_issue_from_order',
    'create_outsourcing_return_receipt_from_order',
    'release_production_order',
    'execute_production_wip_action',
  ]) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.DOMAIN_GENERATE
      ),
      true,
      action
    )
  }
  for (const action of [
    'request_delivery_change',
    'confirm_delivery_change',
    'cancel_purchase_receipt',
    'cancel_purchase_return',
    'cancel_purchase_receipt_adjustment',
    'cancel_outsourcing_order',
    'cancel_production_fact',
    'cancel_outsourcing_fact',
    'cancel_shipment',
    'cancel_finance_fact',
  ]) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION
      ),
      true,
      action
    )
    assert.equal(flowsForAction(action).length > 0, true, action)
  }
  for (const action of [
    'cancel_purchase_receipt',
    'cancel_purchase_return',
    'cancel_purchase_receipt_adjustment',
    'cancel_production_fact',
    'cancel_outsourcing_fact',
    'cancel_shipment',
  ]) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.FACT_REVERSAL &&
          flowDefinition.toPageKey === 'inventory'
      ),
      true,
      `${action} inventory reversal`
    )
  }
  for (const action of [
    'start_sales_order_acceptance_process',
    'start_material_supply_purchase_order_process',
    'start_finished_goods_delivery_process',
  ]) {
    assert.equal(
      flowsForAction(action)[0]?.flowType,
      BUSINESS_FLOW_TYPES.PROCESS_ORCHESTRATION,
      action
    )
  }
  for (const action of [
    'create_purchase_receipt_from_purchase_order',
    'add_purchase_receipt_item',
  ]) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.DOMAIN_GENERATE &&
          flowDefinition.toPageKey === 'quality-inspections'
      ),
      true,
      `${action} atomically creates incoming inspections`
    )
  }
  for (const action of [
    'submit_quality_inspection',
    'pass_quality_inspection',
    'reject_quality_inspection',
    'cancel_quality_inspection',
  ]) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType ===
            BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION &&
          flowDefinition.fromPageKey === 'quality-inspections' &&
          flowDefinition.toPageKey === 'inventory'
      ),
      true,
      `${action} can change the linked inventory lot lifecycle`
    )
  }
  assert.equal(
    flowsForAction('release_stock_reservation').some(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION
    ),
    true
  )
  assert.equal(
    flowsForAction('release_stock_reservation').some(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.FACT_REVERSAL
    ),
    false,
    '释放预留只结束预留事实，不伪造库存交易冲正'
  )
  assert.equal(
    flowsForAction('create_finished_goods_quality_inspection_draft').some(
      (flowDefinition) =>
        flowDefinition.fromPageKey === 'shipments' &&
        flowDefinition.toPageKey === 'quality-inspections'
    ),
    true
  )
  assert.equal(
    businessPageFlowDefinitions.some(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.SOURCE_NAVIGATION &&
        flowDefinition.sourceType === 'OUTSOURCING_ORDER' &&
        flowDefinition.fromPageKey === 'processing-contracts' &&
        flowDefinition.toPageKey === 'processing-contracts'
    ),
    true
  )
})

test('business page lineage: source lifecycle actions preserve every workflow projection target', () => {
  const flowsForAction = (action) =>
    businessPageFlowDefinitions.filter(
      (flowDefinition) => flowDefinition.action === action
    )
  const hasFlow = (action, flowType, fromPageKey, toPageKey) =>
    flowsForAction(action).some(
      (flowDefinition) =>
        flowDefinition.flowType === flowType &&
        flowDefinition.fromPageKey === fromPageKey &&
        flowDefinition.toPageKey === toPageKey
    )

  for (const action of ['close_production_order', 'cancel_production_order']) {
    assert.equal(
      hasFlow(
        action,
        BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION,
        'production-orders',
        'production-orders'
      ),
      true,
      `${action} source lifecycle`
    )
    assert.equal(
      hasFlow(
        action,
        BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION,
        'production-orders',
        'production-scheduling'
      ),
      true,
      `${action} production-scheduling projection`
    )
  }

  assert.equal(
    hasFlow(
      'ship_shipment',
      BUSINESS_FLOW_TYPES.POST_FACT,
      'shipments',
      'inventory'
    ),
    true,
    'ship_shipment inventory posting'
  )
  assert.equal(
    hasFlow(
      'ship_shipment',
      BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION,
      'shipments',
      'shipments'
    ),
    true,
    'ship_shipment source document state'
  )
  for (const [flowType, toPageKey] of [
    [BUSINESS_FLOW_TYPES.FACT_REVERSAL, 'inventory'],
    [BUSINESS_FLOW_TYPES.LIFECYCLE_TRANSITION, 'shipments'],
  ]) {
    assert.equal(
      hasFlow('cancel_shipment', flowType, 'shipments', toPageKey),
      true,
      `cancel_shipment ${toPageKey}`
    )
  }
})

test('business page lineage: draft lot creation is visible without claiming inventory posting', () => {
  const flowsForAction = (action) =>
    businessPageFlowDefinitions.filter(
      (flowDefinition) => flowDefinition.action === action
    )
  const draftLotActions = [
    'create_purchase_receipt_from_purchase_order',
    'add_purchase_receipt_item',
    'create_production_completion_from_order',
    'create_outsourcing_return_receipt_from_order',
  ]

  for (const action of draftLotActions) {
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.DOMAIN_GENERATE &&
          flowDefinition.toPageKey === 'inventory'
      ),
      true,
      `${action} visible inventory-lot read model`
    )
    assert.equal(
      flowsForAction(action).some(
        (flowDefinition) =>
          flowDefinition.flowType === BUSINESS_FLOW_TYPES.POST_FACT
      ),
      false,
      `${action} draft lot preparation must not claim inventory posting`
    )
  }

  const purchaseRepoSource = readFileSync(
    new URL(
      '../../../../server/internal/data/purchase_receipt_repo.go',
      import.meta.url
    ),
    'utf8'
  )
  const operationalFactRepoSource = readFileSync(
    new URL(
      '../../../../server/internal/data/operational_fact_repo.go',
      import.meta.url
    ),
    'utf8'
  )
  const productionRepoSource = readFileSync(
    new URL(
      '../../../../server/internal/data/operational_fact_production_repo.go',
      import.meta.url
    ),
    'utf8'
  )
  const outsourcingRepoSource = readFileSync(
    new URL(
      '../../../../server/internal/data/operational_fact_outsourcing_repo.go',
      import.meta.url
    ),
    'utf8'
  )
  const inventoryPageSource = readFileSync(
    new URL('../pages/InventoryLedgerPage.jsx', import.meta.url),
    'utf8'
  )

  assert.match(
    purchaseRepoSource,
    /InventoryLot\.Create\(\)[\s\S]{0,500}SetStatus\(biz\.InventoryLotHold\)/u
  )
  assert.match(
    operationalFactRepoSource,
    /resolveOrCreateSourceInboundLot[\s\S]{0,2400}InventoryLot\.Create\(\)[\s\S]{0,500}SetStatus\(biz\.InventoryLotActive\)/u
  )
  assert.match(
    productionRepoSource,
    /resolveOrCreateSourceInboundLot\(ctx, tx, in\)[\s\S]{0,500}createProductionFactDraftWithClient/u
  )
  assert.match(
    outsourcingRepoSource,
    /resolveOrCreateSourceInboundLot\(ctx, tx, resolved\)[\s\S]{0,500}createOutsourcingFactDraftWithClient/u
  )
  assert.match(inventoryPageSource, /listInventoryLots/u)
})

test('business page lineage: shipment source query is governed by create and source-read permissions', () => {
  const permissionUsageSource = readFileSync(
    new URL(
      '../../../../server/internal/biz/permission_usage.go',
      import.meta.url
    ),
    'utf8'
  )
  const sourcePermissionContract = readFileSync(
    new URL(
      '../../../../server/internal/biz/source_action_permission.go',
      import.meta.url
    ),
    'utf8'
  )
  assert.match(
    permissionUsageSource,
    /shipmentCreateMethods\s*:=\s*append\([\s\S]{0,500}list_shipment_source_candidates/u
  )
  assert.match(
    sourcePermissionContract,
    /Method:\s*"list_shipment_source_candidates"[\s\S]{0,220}PermissionSalesOrderRead,\s*PermissionSalesOrderItemRead/u
  )
  assert.match(permissionUsageSource, /applySourceActionReadPermissionUsages/u)
})

test('business page lineage: current Product Core has no external import flow', () => {
  assert.deepEqual(
    businessPageFlowDefinitions.filter(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.EXTERNAL_IMPORT
    ),
    []
  )
})

test('business page lineage: outsourcing material fill and finished-goods quality entry stay explicit', () => {
  const materialFill = businessPageFlowDefinitions.find(
    (flowDefinition) =>
      flowDefinition.flowType === BUSINESS_FLOW_TYPES.CATALOG_FILL &&
      flowDefinition.fromPageKey === 'materials' &&
      flowDefinition.toPageKey === 'processing-contracts'
  )
  assert.ok(materialFill)
  assert.equal(
    getBusinessPageLineage('processing-contracts')?.upstreamPageKeys.includes(
      'materials'
    ),
    true
  )

  const finishedGoodsQualityLink = businessPageFlowDefinitions.find(
    (flowDefinition) =>
      flowDefinition.flowType === BUSINESS_FLOW_TYPES.SOURCE_LINK &&
      flowDefinition.fromPageKey === 'shipments' &&
      flowDefinition.toPageKey === 'quality-inspections'
  )
  assert.equal(
    finishedGoodsQualityLink?.availability,
    BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED
  )
  assert.match(
    finishedGoodsQualityLink?.availabilityNote || '',
    /客户要求出货验货时.*品质登记客户验货结果/u
  )
})

test('business page lineage: inventory projections preserve every fact discriminator', () => {
  const projectionSourceTypes = businessPageFlowDefinitions
    .filter(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.READ_PROJECTION &&
        flowDefinition.toPageKey === 'inventory'
    )
    .map((flowDefinition) => flowDefinition.sourceType)

  assert.deepEqual(
    projectionSourceTypes,
    getBusinessPageLineage('inventory')?.sourceTypes
  )
})

test('business page lineage: product images enter print drafts only as snapshots', () => {
  const printSnapshotPairs = businessPageFlowDefinitions
    .filter(
      (flowDefinition) =>
        flowDefinition.flowType === BUSINESS_FLOW_TYPES.PRINT_SNAPSHOT
    )
    .map(
      (flowDefinition) =>
        `${flowDefinition.fromPageKey}->${flowDefinition.toPageKey}`
    )

  assert.deepEqual(printSnapshotPairs, [
    'products->material-bom',
    'products->processing-contracts',
  ])
})

test('business page lineage: sourceTypes only names stored discriminators, not direct foreign keys', () => {
  assert.deepEqual(getBusinessPageLineage('inventory')?.sourceTypes, [
    'PURCHASE_RECEIPT',
    'PURCHASE_RETURN',
    'PURCHASE_RECEIPT_ADJUSTMENT',
    'PRODUCTION_FACT',
    'OUTSOURCING_FACT',
    'SHIPMENT',
  ])
  assert.deepEqual(getBusinessPageLineage('outbound')?.sourceTypes, [])
  assert.deepEqual(getBusinessPageLineage('shipments')?.sourceTypes, [])
  assert.deepEqual(getBusinessPageLineage('quality-inspections')?.sourceTypes, [
    'PURCHASE_RECEIPT',
    'OUTSOURCING_FACT',
    'PRODUCTION_WIP',
    'SHIPMENT',
  ])
  assert.equal(
    getBusinessPageLineage('quality-inspections')?.availability,
    BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED
  )
})

test('business page lineage: shipment finished-goods quality producer is wired from the source page', () => {
  const shipmentPageSource = readFileSync(
    new URL('../pages/ShipmentsPage.jsx', import.meta.url),
    'utf8'
  )
  const qualityApiSource = readFileSync(
    new URL('../api/qualityApi.mjs', import.meta.url),
    'utf8'
  )

  assert.match(shipmentPageSource, /createFinishedGoodsQualityInspectionDraft/u)
  assert.match(shipmentPageSource, /listAllFinishedGoodsQualityInspections/u)
  assert.match(
    qualityApiSource,
    /create_finished_goods_quality_inspection_draft/u
  )
})

test('business page lineage: workflow inboxes declare exact source task producers', () => {
  const workflowDefinitions = businessPageLineageDefinitions.filter(
    (definition) => definition.pageRole === BUSINESS_PAGE_ROLES.WORKFLOW_INBOX
  )

  assert.deepEqual(
    workflowDefinitions.map((definition) => definition.pageKey),
    ['production-scheduling', 'production-exceptions']
  )
  assert.deepEqual(
    workflowDefinitions.map((definition) => definition.taskGroups[0]),
    ['production_scheduling', 'production_exception_decision_approval']
  )

  assert.deepEqual(
    workflowDefinitions.map((definition) => definition.upstreamPageKeys),
    [['production-orders'], ['production-orders', 'quality-inspections']]
  )
  assert.deepEqual(
    workflowDefinitions.map((definition) => definition.producerActions),
    [
      ['release_production_order'],
      [
        'submit_production_exception',
        'start_production_exception_approval_process',
      ],
    ]
  )
  assert.deepEqual(
    workflowDefinitions.map((definition) => definition.sourceTypes),
    [['production-orders'], ['production_exception_decision']]
  )
  for (const definition of workflowDefinitions) {
    assert.equal(definition.taskGroups.length, 1)
    assert.equal(
      definition.availability,
      BUSINESS_PAGE_AVAILABILITY.IMPLEMENTED
    )
    assert.equal(
      definition.taskProducerStatus,
      WORKFLOW_TASK_PRODUCER_STATUS.IMPLEMENTED
    )
    assert.equal(definition.availabilityNote.length > 0, true)
  }
})

test('business page registry describes the same source-generated workflow truth', () => {
  const byKey = new Map(
    businessModuleDefinitions.map((definition) => [definition.key, definition])
  )
  const sourceRefs = [
    ['production-scheduling', 'production_orders'],
    ['production-exceptions', 'production_facts'],
  ]
  for (const [pageKey, sourceRef] of sourceRefs) {
    const definition = byKey.get(pageKey)
    assert.equal(definition.sourceRefs.includes(sourceRef), true, pageKey)
    assert.doesNotMatch(definition.description, /尚未接入/u)
    assert.equal(
      definition.currentScope.some((scope) => /生成/u.test(scope)),
      true,
      pageKey
    )
  }
})

test('business page registry keeps current quality and WIP source facts complete', () => {
  const byKey = new Map(
    businessModuleDefinitions.map((definition) => [definition.key, definition])
  )
  const quality = byKey.get('quality-inspections')
  for (const sourceRef of [
    'purchase_receipts',
    'outsourcing_facts',
    'production_wip_batches',
    'shipments',
  ]) {
    assert.equal(quality.sourceRefs.includes(sourceRef), true, sourceRef)
  }
  assert.doesNotMatch(quality.description, /待接入/u)
  assert.doesNotMatch(quality.currentScope.join('\n'), /待接入/u)

  const productionOrders = byKey.get('production-orders')
  for (const sourceRef of ['outsourcing_orders', 'outsourcing_order_items']) {
    assert.equal(
      productionOrders.sourceRefs.includes(sourceRef),
      true,
      sourceRef
    )
    assert.match(productionOrders.factSource, new RegExp(sourceRef, 'u'))
  }
})

test('business page lineage: accepted outsourcing stages generate a contract payable without an inventory return', () => {
  const flow = businessPageFlowDefinitions.find((item) => item.action === 'create_payable_from_outsourcing_order')
  assert.equal(flow?.flowType, BUSINESS_FLOW_TYPES.DOMAIN_GENERATE)
  assert.equal(flow?.fromPageKey, 'processing-contracts')
  assert.equal(flow?.toPageKey, 'payables')
  const payables = getBusinessPageLineage('payables')
  assert.ok(payables.producerActions.includes(flow.action))
  assert.ok(payables.sourceTypes.includes('OUTSOURCING_ORDER'))
})
