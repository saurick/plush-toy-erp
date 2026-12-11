import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  devFlowExplorerChainURL,
} from './devRoutes.mjs'
import { chainStepAuditURL, findChainAcceptanceScenario } from './devBusinessChainVerification.mjs'
import { CHAIN_AUDIT_BATCH_PATTERN } from './devBusinessChainAudit.mjs'
import { DEV_BUSINESS_CHAIN_STEP_CONTRACT_DEFINITIONS } from './devBusinessChainStepContracts.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { ROLE_KEY_BY_POOL } from '../../../../config/catalog/customerWorkPoolRoles.mjs'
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

const CAPABILITY_CHAIN_ENTRY_NODES = {
  purchase_to_inventory: ['purchase_receipt', 'purchase_quality'],
}

export function productCoreCapabilityURL(capability) {
  return `${DEV_PRODUCT_CORE_ROUTE}?${new URLSearchParams({ capability })}`
}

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
  if (url.pathname === DEV_STATUS_FLOWS_ROUTE) {
    return onlyKeys(['view', 'chain']) && query.get('view') === 'tracking' && knownChain(query.get('chain'))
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
    return onlyKeys(['view', 'section', 'target']) && query.get('view') === 'server' && query.get('section') === 'targets' &&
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

export function buildProductCoreChainRelations(capabilities, catalog, references = PRODUCT_CORE_CHAIN_REFERENCES) {
  const names = new Set(capabilities.map((entry) => entry.capability))
  const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
  const seen = new Set()
  for (const entry of references) {
    if (!names.has(entry.capability) || seen.has(entry.capability) ||
      !entry.chainKeys.length || new Set(entry.chainKeys).size !== entry.chainKeys.length ||
      entry.chainKeys.some((key) => !chains.has(key))) {
      throw new Error('产品能力与业务链路引用不完整')
    }
    seen.add(entry.capability)
  }
  return new Map(references.map((entry) => [entry.capability, entry.chainKeys.map((key) => {
    const chain = chains.get(key)
    const nodes = (CAPABILITY_CHAIN_ENTRY_NODES[key] || []).map((nodeKey) => {
      const node = chain.nodes.find((item) => item.key === nodeKey)
      if (!node) throw new Error('产品能力引用了未登记的链路节点')
      return { key: nodeKey, label: node.label, url: devFlowExplorerChainURL(key, nodeKey) }
    })
    return { key, label: chain.label, definitionURL: devFlowExplorerChainURL(key), evidenceURL: chainStepAuditURL(key, ''), nodes }
  })]))
}
