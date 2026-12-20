import { WorkflowTaskDiscoveryCatalog as tasks } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { fulfillmentRoleOptions } from '../../erp/utils/workflowFulfillment.mjs'
import { isWorkflowBusinessChainException } from '../../erp/utils/workflowBusinessChain.mjs'
import { selectFulfillmentException } from '../config/devFulfillmentPresentation.mjs'
import { DEV_FLOW_FINANCE_RELATIONS_TAB, DEV_FLOW_STATE_QUERY_KEYS as keys } from './devFlowStateQuery.mjs'

export const FLOW_READING_CONTEXT_KEYS = [
  keys.financeFact,
  keys.financeRule,
  keys.financeTopic,
  keys.financeStep,
  keys.financeStage,
  keys.financeChange,
  keys.roleStage,
  keys.roleSubstep,
  keys.relationAction,
  keys.roleTab,
  keys.portNode,
  keys.exception,
  keys.exceptionOrigin,
  keys.exceptionDecision,
  keys.exceptionStep,
]

// Main tabs share the reading position; task status/group and selected rule
// objects belong to their own view. A changed context invalidates old objects.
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
  task,
  taskScoped = false,
}) {
  let chainKey = null
  let nodeKey = null
  if (taskScoped && searchParams.get(keys.taskId)) {
    if (!task || String(task.id) !== searchParams.get(keys.taskId)) return null
    const stage = task.discovery?.stage_key
    const definitions = isWorkflowBusinessChainException(task)
      ? tasks.exception_guides.filter((item) => item.stages.includes(stage))
      : tasks.fulfillment_flow.filter((item) => item.stages.includes(stage))
    const matches = [...new Set(definitions.map((item) => item.business_chain))]
    if (matches.length !== 1) return null
    ;[chainKey] = matches
  } else if (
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

// Reading references describe the user's starting point. They must never
// populate the task finder, restrict permissions, or stand in for a task.
export function flowCheckReference(params, chain, relations, source) {
  const nodeKey = params.get(keys.node)
  const node = chain?.nodes.find((item) => item.key === nodeKey)
  const parts = [chain?.label, node?.label]
  if (chain && !nodeKey && source?.chainKey === chain.key) parts.push(source.reference)
  const exception = params.get(keys.exception)
  if (exception) {
    const { origin, guide, plan, selected } = selectFulfillmentException({
      guideKey: exception,
      originStage: params.get(keys.exceptionOrigin),
      planKey: params.get(keys.exceptionDecision),
      stepKey: params.get(keys.exceptionStep),
    })
    parts.push(origin?.label, guide?.label, plan?.label, selected?.label)
  } else if (params.get(keys.roleTab) === DEV_FLOW_FINANCE_RELATIONS_TAB) {
    parts.push('财务关联概览')
  } else {
    const group = relations.find(({ stage }) => stage.stage === params.get(keys.roleStage))
    const substep = group?.stage.subflow?.nodes.find(({ key }) => key === params.get(keys.roleSubstep))
    const action = group?.actions.find(({ key }) => key === params.get(keys.relationAction))
    parts.push(group?.stage.label, substep?.label, action?.label)
  }
  const role = params.get(keys.role)
  if (role && role !== 'all') {
    parts.push(fulfillmentRoleOptions.find((option) => option.value === role)?.label)
  }
  return [...new Set(parts.filter(Boolean))].join(' / ')
}

export function getDevTaskReadingSelection(task) {
  const stage = task?.discovery?.stage_key
  if (!stage) return null
  const clear = Object.fromEntries(
    FLOW_READING_CONTEXT_KEYS.map((key) => [key, null])
  )
  if (isWorkflowBusinessChainException(task)) {
    const matches = tasks.exception_guides.filter((guide) =>
      guide.stages.includes(stage)
    )
    return {
      ...clear,
      [keys.chain]: 'all',
      [keys.roleTab]: 'exceptions',
      [keys.exception]: matches.length === 1 ? matches[0].key : null,
    }
  }
  const matches = tasks.fulfillment_flow.filter((step) =>
    step.stages.includes(stage)
  )
  return matches.length === 1
    ? { ...clear, [keys.chain]: 'all', [keys.roleStage]: matches[0].stage }
    : null
}
