import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_BUSINESS_RULES_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
} from './devRoutes.mjs'
import { findChainAcceptanceScenario } from './devBusinessChainVerification.mjs'
import { CHAIN_AUDIT_BATCH_PATTERN } from './devBusinessChainAudit.mjs'
import { DEV_BUSINESS_CHAIN_STEP_CONTRACT_DEFINITIONS } from './devBusinessChainStepContracts.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { ROLE_KEY_BY_POOL } from '../../../../config/catalog/customerWorkPoolRoles.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import { DEV_DELIVERY_TARGETS } from './devDelivery.mjs'
import { DEV_CUSTOMER_SCOPE_REGISTRY } from './devCustomerScope.mjs'
import { TASK_HANDLING_ROWS } from './devTaskHandling.mjs'

// References join the capability ledger to existing chains; they carry no status or rules.
export const PRODUCT_CORE_CHAIN_REFERENCES = Object.freeze([
  ['Workflow、ProcessRuntime 与业务事实边界', ['sales_to_production', 'purchase_to_inventory', 'outsourcing_to_inventory', 'delivery_to_settlement', 'finance_payment_and_reversal', 'production_exception']],
  ['主数据、SKU、BOM 与固定生产路线', ['sales_to_production', 'production_to_inventory']],
  ['销售订单', ['sales_to_production', 'delivery_to_settlement']],
  ['采购订单、收货、质检、退货与调整', ['purchase_to_inventory', 'purchase_quality_disposition', 'purchase_posting_corrections']],
  ['库存、批次与预留', ['purchase_to_inventory', 'production_to_inventory', 'outsourcing_to_inventory', 'inventory_adjustment']],
  ['出货', ['delivery_to_settlement']],
  ['应收、应付、发票、收付款、核销与账款调整', ['finance_payment_and_reversal', 'purchase_to_inventory', 'outsourcing_to_inventory', 'delivery_to_settlement', 'purchase_posting_corrections']],
  ['生产订单、WIP、生产事实与委外', ['production_to_inventory', 'outsourcing_to_inventory', 'outsourcing_quality_disposition', 'production_exception']],
].map(([capability, chainKeys]) => Object.freeze({ capability, chainKeys: Object.freeze(chainKeys) })))

export function changeReference(record) {
  const source = record.source && isProductCoreReadingDestination(record.source) ?
    new URL(record.source, 'https://workbench.invalid') : null
  const capability = (source?.pathname === DEV_PRODUCT_CORE_ROUTE && source.searchParams.get('capability')) || record.feature
  const matched = PRODUCT_CORE_CHAIN_REFERENCES.find((item) => item.capability === capability)
  if (source?.pathname === DEV_FLOW_EXPLORER_ROUTE && source.searchParams.has('chain')) {
    return { capability: matched?.capability, direct: [source.searchParams.get('chain')] }
  }
  return { capability: matched?.capability, direct: matched?.chainKeys || [] }
}

export const PRODUCT_CAPABILITY_LEDGER = Object.freeze({
  path: 'docs/product/产品能力进度台账.md',
  headingId: '能力状态',
})

export const PRODUCT_CORE_RELEASE_EVIDENCE_URL = `${DEV_VERSION_CENTER_ROUTE}?view=history`

export function isProductCoreReadingDestination(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return false
  const url = new URL(value, 'https://workbench.invalid')
  if (url.hash || url.origin !== 'https://workbench.invalid') return false
  const query = url.searchParams
  if ([...new Set(query.keys())].some((key) => query.getAll(key).length !== 1)) return false
  const onlyKeys = (keys) => [...query.keys()].every((key) => keys.includes(key))
  const knownChain = (key) => Object.hasOwn(DEV_BUSINESS_CHAIN_STEP_CONTRACT_DEFINITIONS, key)
  if (url.pathname === DEV_PRODUCT_CORE_ROUTE) {
    return onlyKeys(['capability']) && PRODUCT_CORE_CHAIN_REFERENCES.some((entry) => entry.capability === query.get('capability'))
  }
  if (url.pathname === DEV_FLOW_EXPLORER_ROUTE) {
    if (onlyKeys(['library']) && query.get('library') === 'all') return true
    const chain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === query.get('chain'))
    return Boolean(chain && onlyKeys(['chain', 'node', 'step', 'panel']) &&
      (!query.has('node') || (!query.has('step') && !query.has('panel') && chain.nodes.some(({ key }) => key === query.get('node')))) &&
      (!query.has('step') || chain.steps.some(({ key }) => key === query.get('step'))) &&
      (!query.has('panel') || (query.has('step') && ['rules', 'relations', 'evidence'].includes(query.get('panel')))))
  }
  if (url.pathname === DEV_BUSINESS_CHAIN_AUDIT_ROUTE) {
    const scenario = findChainAcceptanceScenario(query.get('chain'), query.get('scenario'))
    return onlyKeys(['chain', 'step', 'batch', 'scenario', 'stepFocus']) && knownChain(query.get('chain')) &&
      (!query.has('batch') || CHAIN_AUDIT_BATCH_PATTERN.test(query.get('batch'))) &&
      (!query.has('scenario') || Boolean(scenario && (!query.has('step') || scenario.stepKeys.includes(query.get('step'))))) &&
      (!query.has('stepFocus') || Boolean(scenario?.stepKeys.includes(query.get('stepFocus')))) &&
      (!query.has('step') || Object.hasOwn(DEV_BUSINESS_CHAIN_STEP_CONTRACT_DEFINITIONS[query.get('chain')].steps, query.get('step')))
  }
  if (url.pathname === DEV_DRILL_RECOVERY_ROUTE) {
    return onlyKeys(['view', 'drill', 'customer', 'target']) &&
      query.get('view') === 'drills' && query.get('drill') === 'backup-restore-isolated' &&
      Object.hasOwn(DEV_CUSTOMER_SCOPE_REGISTRY, query.get('customer')) &&
      DEV_DELIVERY_TARGETS.some(({ key }) => key === query.get('target'))
  }
  if (url.pathname === DEV_BUSINESS_RULES_ROUTE) {
    return onlyKeys(['view']) && query.get('view') === 'finance_records'
  }
  if (url.pathname === DEV_STATUS_FLOWS_ROUTE) {
    if (!onlyKeys(['view', 'chain', 'node']) || query.get('view') !== 'tracking') return false
    if (!query.has('chain')) return !query.has('node')
    const chain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === query.get('chain'))
    return Boolean(chain && (!query.has('node') || chain.nodes.some(({ key }) => key === query.get('node'))))
  }
  if (url.pathname === DEV_CUSTOMER_CONFIG_ROUTE) {
    return onlyKeys(['customer', 'view', 'section']) && query.get('view') === 'preflight' &&
      query.get('section') === 'flow' && DEV_FLOW_STATE_CATALOG.overlays.some(({ key }) => key === query.get('customer'))
  }
  if (url.pathname === DEV_PERMISSION_RELATIONSHIPS_ROUTE) {
    return onlyKeys(['target', 'tab']) && query.get('tab') === 'details' &&
      Object.values(ROLE_KEY_BY_POOL).includes(query.get('target'))
  }
  if (url.pathname === DEV_TESTING_ROUTE) {
    if (query.get('view') === 'coverage') {
      return onlyKeys(['view', 'coverage', 'rule']) && query.get('coverage') === 'rules' &&
        BUSINESS_RULES.some(({ id }) => id === query.get('rule'))
    }
    return onlyKeys(['view', 'section', 'target', 'customer']) &&
      (!query.has('customer') || Object.hasOwn(DEV_CUSTOMER_SCOPE_REGISTRY, query.get('customer'))) &&
      query.get('view') === 'server' && query.get('section') === 'targets' &&
      (!query.has('target') || DEV_DELIVERY_TARGETS.some(({ key }) => key === query.get('target')))
  }
  if (url.pathname === DEV_TASK_HANDLING_ROUTE) {
    return onlyKeys(['role', 'stage']) && TASK_HANDLING_ROWS.some(({ key, roleKeys }) =>
      key === query.get('stage') && roleKeys.includes(query.get('role')))
  }
  return url.pathname === DEV_VERSION_CENTER_ROUTE && onlyKeys(['view']) && query.get('view') === 'history'
}

export function productCapabilitiesForChain(chainKey) {
  return PRODUCT_CORE_CHAIN_REFERENCES.filter((entry) => entry.chainKeys.includes(chainKey))
    .map((entry) => entry.capability)
}
