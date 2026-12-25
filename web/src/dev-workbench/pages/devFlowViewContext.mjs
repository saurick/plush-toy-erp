import { WorkflowTaskDiscoveryCatalog as tasks } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { DEV_FLOW_STATE_QUERY_KEYS as keys } from './devFlowStateQuery.mjs'

export const FLOW_READING_CONTEXT_KEYS = [
  keys.financeFact,
  keys.financeRule,
  keys.financeTopic,
  keys.financeStep,
  keys.financeStage,
  keys.financeChange,
  keys.financeBalance,
  keys.roleStage,
  keys.roleSubstep,
  keys.relationAction,
  keys.roleTab,
  keys.exception,
  keys.exceptionOrigin,
  keys.exceptionDecision,
  keys.exceptionStep,
]

// 分类共用阅读范围，各自保留规则对象。范围变化时清除旧对象。
export function restoreDevFlowPrimaryContext(previous, current, { independentKeys = [] } = {}) {
  const next = new URLSearchParams(previous)
  const shared = [...FLOW_READING_CONTEXT_KEYS, keys.chain, keys.node, keys.role, keys.relationMachine, keys.relationPermission]
    .filter((key) => !independentKeys.includes(key))
  const contextValue = (params, key) => key === keys.chain ? params.get(key) || 'all' : params.get(key)
  const changed = shared.some((key) =>
    contextValue(next, key) !== contextValue(current, key)
  )
  for (const key of shared) {
    if (current.has(key)) next.set(key, current.get(key))
    else next.delete(key)
  }
  if (changed) [keys.flow, keys.state, keys.transition, keys.ruleAction, keys.process, keys.processNode, keys.fact].forEach((key) => next.delete(key))
  return { searchParams: next, changed }
}

export function resolveDevFlowViewContext({
  catalog,
  searchParams,
}) {
  let chainKey = null
  let nodeKey = null
  if (
    searchParams.get(keys.chain) &&
    searchParams.get(keys.chain) !== 'all'
  ) {
    chainKey = searchParams.get(keys.chain)
    nodeKey = searchParams.get(keys.node)
  } else if (searchParams.get(keys.exception)) {
    chainKey = tasks.exception_guides.find(
      (item) => item.key === searchParams.get(keys.exception)
    )?.business_chain
  } else {
    chainKey = tasks.fulfillment_flow.find(
      (item) => item.stage === searchParams.get(keys.roleStage)
    )?.business_chain
  }
  const chain = catalog.businessChains.find((item) => item.key === chainKey)
  if (!chain || (nodeKey && !chain.nodes.some((item) => item.key === nodeKey))) {
    return null
  }
  return { chainKey: chain.key, nodeKey: nodeKey || '' }
}
