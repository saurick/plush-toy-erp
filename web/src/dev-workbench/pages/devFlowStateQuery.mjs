import { DEV_BUSINESS_RULES_ROUTE, DEV_STATUS_FLOWS_ROUTE } from '../config/devRoutes.mjs'

export const DEV_BUSINESS_RULE_VIEWS = Object.freeze(['states', 'processes', 'decisions', 'facts', 'finance_rules'])

export function resolveDevFlowViewRoute(view) {
  if (view === 'finance_records' || DEV_BUSINESS_RULE_VIEWS.includes(view)) return DEV_BUSINESS_RULES_ROUTE
  return DEV_STATUS_FLOWS_ROUTE
}

export const DEV_FLOW_STATE_QUERY_KEYS = Object.freeze({
  view: 'view',
  chain: 'chain',
  node: 'node',
  flow: 'flow',
  state: 'state',
  transition: 'transition',
  ruleAction: 'rule_action',
  process: 'process',
  processNode: 'process_node',
  decision: 'decision',
  decisionDomain: 'decision_domain',
  decisionSearch: 'decision_search',
  fact: 'fact',
  financeFact: 'finance_fact_id',
  financeRule: 'finance_rule',
  financeTopic: 'finance_topic',
  financeStep: 'finance_step',
  financeStage: 'finance_stage',
  financeChange: 'finance_change',
  financeBalance: 'finance_balance',
  role: 'flow_role',
  relationMachine: 'flow_object',
  relationPermission: 'flow_permission',
  relationAction: 'flow_action',
  roleStage: 'flow_stage',
  roleSubstep: 'flow_substep',
  roleTab: 'flow_tab',
  exception: 'flow_exception',
  exceptionDecision: 'flow_decision',
  exceptionStep: 'flow_exception_step',
  exceptionOrigin: 'flow_exception_origin',
})

export function approvalDefinitionURL(definition, nodeKey) {
  const params = new URLSearchParams({ view: 'processes', process: definition.key })
  if (nodeKey) params.set(DEV_FLOW_STATE_QUERY_KEYS.processNode, nodeKey)
  return `${DEV_BUSINESS_RULES_ROUTE}?${params}`
}

export function stateRuleURL(flowKey) {
  return `${DEV_BUSINESS_RULES_ROUTE}?${new URLSearchParams({ view: 'states', flow: flowKey })}`
}

export const DEV_FLOW_RELATION_FILTER_KEYS = Object.freeze({
  role: DEV_FLOW_STATE_QUERY_KEYS.role,
  machine: DEV_FLOW_STATE_QUERY_KEYS.relationMachine,
  permission: DEV_FLOW_STATE_QUERY_KEYS.relationPermission,
})

export function readDevFlowRelationFilters(searchParams) {
  return Object.fromEntries(Object.entries(DEV_FLOW_RELATION_FILTER_KEYS).map(([key, query]) => [key, searchParams.get(query) || 'all']))
}

export function patchDevFlowRelationFilters(searchParams, patch) {
  const next = new URLSearchParams(searchParams)
  for (const [key, value] of Object.entries(patch)) {
    if (!value || value === 'all') next.delete(DEV_FLOW_RELATION_FILTER_KEYS[key])
    else next.set(DEV_FLOW_RELATION_FILTER_KEYS[key], value)
  }
  next.delete(DEV_FLOW_STATE_QUERY_KEYS.relationAction)
  return next
}

export const DEV_FLOW_STATE_DEFAULT_VIEW = 'chain'
export const DEV_FLOW_STATE_OVERVIEW_CHAIN_KEY = 'all'
export const DEV_FLOW_FINANCE_RELATIONS_TAB = 'finance'

export const DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS = Object.freeze({
  finance_records: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
  ]),
  finance_rules: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
  ]),
  processes: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
    DEV_FLOW_STATE_QUERY_KEYS.process,
    DEV_FLOW_STATE_QUERY_KEYS.processNode,
  ]),
  chain: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
  ]),
  decisions: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.decision,
    DEV_FLOW_STATE_QUERY_KEYS.decisionDomain,
    DEV_FLOW_STATE_QUERY_KEYS.decisionSearch,
  ]),
  facts: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
    DEV_FLOW_STATE_QUERY_KEYS.fact,
  ]),
  states: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
    DEV_FLOW_STATE_QUERY_KEYS.flow,
    DEV_FLOW_STATE_QUERY_KEYS.state,
    DEV_FLOW_STATE_QUERY_KEYS.transition,
    DEV_FLOW_STATE_QUERY_KEYS.ruleAction,
  ]),
})

export const DEV_FLOW_STATE_SELECTION_QUERY_KEYS = Object.freeze([
  DEV_FLOW_STATE_QUERY_KEYS.chain,
  DEV_FLOW_STATE_QUERY_KEYS.node,
  DEV_FLOW_STATE_QUERY_KEYS.flow,
  DEV_FLOW_STATE_QUERY_KEYS.state,
  DEV_FLOW_STATE_QUERY_KEYS.transition,
  DEV_FLOW_STATE_QUERY_KEYS.ruleAction,
  DEV_FLOW_STATE_QUERY_KEYS.process,
  DEV_FLOW_STATE_QUERY_KEYS.processNode,
  DEV_FLOW_STATE_QUERY_KEYS.fact,
  ...DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS.decisions,
])

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '')

export function canonicalizeDevFlowStateSearchParams(value, { defaultView = DEV_FLOW_STATE_DEFAULT_VIEW } = {}) {
  const current = new URLSearchParams(value)
  const keys = [...new Set(current.keys())]
  if (keys.some((key) => current.getAll(key).length > 1)) {
    return { searchParams: current, changed: false }
  }

  const view =
    cleanText(current.get(DEV_FLOW_STATE_QUERY_KEYS.view)) ||
    defaultView
  const allowedSelectionKeys = DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS[view]
  if (!allowedSelectionKeys) {
    return { searchParams: current, changed: false }
  }

  const next = new URLSearchParams(current)
  for (const key of DEV_FLOW_STATE_SELECTION_QUERY_KEYS) {
    if (!allowedSelectionKeys.includes(key)) next.delete(key)
  }
  if (view !== 'finance_records') next.delete(DEV_FLOW_STATE_QUERY_KEYS.financeFact)
  // 已分享的履约链接只在地址归一化时迁移，节点交给标准节点库校验。
  const retiredTab = next.get(DEV_FLOW_STATE_QUERY_KEYS.roleTab) === 'ports'
  const node = next.get('flow_port_node')
  const chain = cleanText(next.get(DEV_FLOW_STATE_QUERY_KEYS.chain))
  if (retiredTab) next.delete(DEV_FLOW_STATE_QUERY_KEYS.roleTab)
  next.delete('flow_port_node')
  const overview = chain === DEV_FLOW_STATE_OVERVIEW_CHAIN_KEY
  if (overview) {
    next.delete(DEV_FLOW_STATE_QUERY_KEYS.node)
  }

  return {
    ...(retiredTab && node && view === 'chain' && (!chain || overview) ? { libraryNode: node } : {}),
    searchParams: next,
    changed: next.toString() !== current.toString(),
  }
}
