import { DEV_BUSINESS_CHAIN_OVERVIEW_KEY } from '../config/devBusinessChainCatalog.mjs'
import { DEV_BUSINESS_RULES_ROUTE } from '../config/devRoutes.mjs'

export const DEV_BUSINESS_RULE_VIEWS = Object.freeze(['states', 'processes', 'decisions', 'facts', 'finance_rules', 'formulas'])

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
  formula: 'formula',
  formulaDomain: 'formula_domain',
  formulaLayer: 'formula_layer',
  formulaSearch: 'formula_q',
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
  handling: 'flow_handling',
  roleSubstep: 'flow_substep',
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

export function stateRuleURL(flowKey, { transition, state } = {}) {
  const params = new URLSearchParams({ view: 'states', flow: flowKey })
  if (transition && state) throw new Error('状态和转换不能同时定位')
  if (transition) params.set(DEV_FLOW_STATE_QUERY_KEYS.transition, transition)
  if (state) params.set(DEV_FLOW_STATE_QUERY_KEYS.state, state)
  return `${DEV_BUSINESS_RULES_ROUTE}?${params}`
}

export function decisionRuleURL(decision) {
  return `${DEV_BUSINESS_RULES_ROUTE}?${new URLSearchParams({ view: 'decisions', decision })}`
}

const keys = DEV_FLOW_STATE_QUERY_KEYS
export const ATLAS_QUERY_KEYS = Object.freeze([
  keys.role, keys.relationMachine, keys.relationPermission, keys.relationAction,
  keys.roleStage, keys.roleSubstep, keys.handling, keys.exception, keys.exceptionOrigin, keys.exceptionDecision, keys.exceptionStep,
])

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

export const DEV_FLOW_STATE_DEFAULT_VIEW = 'states'

export const DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS = Object.freeze({
  finance_records: Object.freeze([
    keys.financeFact,
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
  ]),
  finance_rules: Object.freeze([
    keys.financeRule, keys.financeTopic, keys.financeStep, keys.financeStage, keys.financeChange, keys.financeBalance,
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
  ]),
  processes: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.chain,
    DEV_FLOW_STATE_QUERY_KEYS.node,
    DEV_FLOW_STATE_QUERY_KEYS.process,
    DEV_FLOW_STATE_QUERY_KEYS.processNode,
  ]),
  formulas: Object.freeze([
    DEV_FLOW_STATE_QUERY_KEYS.formula,
    DEV_FLOW_STATE_QUERY_KEYS.formulaDomain,
    DEV_FLOW_STATE_QUERY_KEYS.formulaLayer,
    DEV_FLOW_STATE_QUERY_KEYS.formulaSearch,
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
  ...new Set(Object.values(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS).flat()),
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
  const chain = cleanText(next.get(DEV_FLOW_STATE_QUERY_KEYS.chain))
  const overview = chain === DEV_BUSINESS_CHAIN_OVERVIEW_KEY
  if (overview) {
    next.delete(DEV_FLOW_STATE_QUERY_KEYS.node)
  }

  return {
    searchParams: next,
    changed: next.toString() !== current.toString(),
  }
}
