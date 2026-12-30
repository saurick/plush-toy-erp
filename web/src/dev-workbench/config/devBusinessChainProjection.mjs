import { getPermissionCenterRoleName } from '../../erp/utils/permissionCenterAccess.mjs'

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function uniqueStrings(values) {
  return Object.freeze([...new Set(asArray(values).filter(Boolean))])
}

function exactChain(catalog, chainKey) {
  const chain = asArray(catalog?.businessChains).find(
    (candidate) => candidate.key === chainKey
  )
  if (!chain) throw new Error(`unknown business chain projection: ${chainKey}`)
  return chain
}

export function buildDevBusinessChainProjection({
  catalog,
  chainKey,
  nodeKey = '',
}) {
  const chain = exactChain(catalog, chainKey)
  const node = nodeKey
    ? chain.nodes.find((candidate) => candidate.key === nodeKey)
    : null
  if (nodeKey && !node) {
    throw new Error(
      `unknown business chain node projection: ${chainKey}/${nodeKey}`
    )
  }
  const steps = Object.freeze(
    node
      ? chain.steps.filter(
          (step) => step.fromNodeKey === node.key || step.toNodeKey === node.key
        )
      : [...chain.steps]
  )
  const stepKeys = new Set(steps.map((step) => step.key))
  const scenarios = Object.freeze(
    chain.acceptanceScenarios.filter((scenario) =>
      scenario.stepKeys.some((key) => stepKeys.has(key))
    )
  )
  const machineKeys = uniqueStrings([
    ...(node?.machineKeys || []),
    ...steps.flatMap((step) =>
      step.preconditionStateRefs.map((ref) => ref.machineKey)
    ),
    ...steps.flatMap((step) =>
      step.resultStateRefs.map((ref) => ref.machineKey)
    ),
    ...steps.flatMap((step) =>
      step.stateTransitionRefs.map((ref) => ref.machineKey)
    ),
  ])
  const processDefinitionKeys = uniqueStrings([
    ...(node?.processDefinitionKeys || []),
    ...steps.flatMap((step) =>
      step.processNodeRefs.map((ref) => ref.processDefinitionKey)
    ),
  ])
  const factKeys = uniqueStrings([
    ...(node?.factKeys || []),
    ...steps.flatMap((step) => step.factKeys),
  ])
  const ownerPoolKeys = uniqueStrings(
    steps.flatMap((step) => step.responsibility.ownerPoolKeys)
  )
  const capabilityKeys = uniqueStrings(
    steps.flatMap((step) => step.responsibility.capabilityKeys)
  )
  const roleModes = uniqueStrings(steps.map((step) => step.responsibility.mode))
  return Object.freeze({
    chain,
    node,
    steps,
    scenarios,
    machineKeys,
    processDefinitionKeys,
    factKeys,
    responsibility: Object.freeze({
      modes: roleModes,
      ownerPoolKeys,
      capabilityKeys,
    }),
    flows: Object.freeze(
      machineKeys.flatMap((key) =>
        asArray(catalog.flows).filter((flow) => flow.key === key)
      )
    ),
    processDefinitions: Object.freeze(
      processDefinitionKeys.flatMap((key) =>
        asArray(catalog.processDefinitions).filter(
          (definition) => definition.key === key
        )
      )
    ),
    factDefinitions: Object.freeze(
      factKeys.flatMap((key) =>
        asArray(catalog.factDefinitions).filter(
          (definition) => definition.factKey === key
        )
      )
    ),
    readOnly: true,
    allowsActionExecution: false,
  })
}

export function projectDevBusinessChainRoles(projection, roles) {
  const ownerPoolKeys = new Set(projection.responsibility.ownerPoolKeys)
  const capabilityKeys = new Set(projection.responsibility.capabilityKeys)
  return Object.freeze(
    asArray(roles)
      .filter(
        (role) =>
          asArray(role.ownerPools).some((key) => ownerPoolKeys.has(key)) ||
          asArray(role.capabilityKeys).some((key) => capabilityKeys.has(key))
      )
      .map((role) =>
        Object.freeze({
          roleKey: role.roleKey,
          displayName: role.displayName,
          ownerPoolKeys: Object.freeze(
            asArray(role.ownerPools).filter((key) => ownerPoolKeys.has(key))
          ),
          capabilityKeys: Object.freeze(
            asArray(role.capabilityKeys).filter((key) =>
              capabilityKeys.has(key)
            )
          ),
        })
      )
  )
}

// 只连接本动作登记的转换。拒绝、冲正和相邻动作的条件各自独立。
export function businessChainStepStates(catalog, step) {
  const state = (machineKey, stateKey) => {
    const flow = catalog.flows.find((item) => item.key === machineKey)
    const value = flow?.states.find((item) => item.key === stateKey)
    if (!value) {
      throw new Error(`unknown chain state: ${machineKey}/${stateKey}`)
    }
    return { machineKey, stateKey, object: flow.label, label: value.label }
  }
  const read = ({ machineKey, stateKey }) => state(machineKey, stateKey)
  const input = step.preconditionStateRefs.map(read)
  const output = step.resultStateRefs.map(read)
  const transitions = step.stateTransitionRefs.map(({ machineKey, from, to }) => ({
    from: state(machineKey, from),
    to: state(machineKey, to),
  }))
  const independent = (side) => ({ machineKey, stateKey }) =>
    !transitions.some((pair) => pair[side].machineKey === machineKey && pair[side].stateKey === stateKey)
  return {
    input,
    output,
    transitions,
    preconditions: input.filter(independent('from')),
    results: output.filter(independent('to')),
  }
}

// 同名状态可能属于不同对象。接续只认本链登记的输出与输入对象，不等同于自动推进。
export function businessChainActionFacts(catalog, chain, step) {
  const states = businessChainStepStates(catalog, step)
  const grouped = (items) => [...Map.groupBy(items, (state) => state.machineKey).values()]
    .map((group) => `${group[0].object} · ${uniqueStrings(group.map(({ label }) => label)).join('、')}`)
  const name = (port) => chain.nodes.find((node) => node.key === port.objectKey).label
  const before = grouped(states.input)
  const after = grouped(states.output)
  const input = name(step.ports.input)
  const output = name(step.ports.output)
  const responsibility = describeDevBusinessChainResponsibility(step.responsibility)
  const successors = chain.steps.filter((next) => next.key !== step.key && next.fromNodeKey === step.toNodeKey)
  return {
    step,
responsibility,
input,
output,
before,
after,
successors,
    keywords: [step.label, responsibility, input, output, step.condition, ...before, ...after, ...successors.map((next) => next.label)],
  }
}

export function describeDevBusinessChainStep(catalog, step) {
  const states = businessChainStepStates(catalog, step)
  const text = ({ object, label }) => `${object}为“${label}”`
  return {
    key: step.key,
    label: step.label,
    condition: step.condition || '',
    preconditions: states.preconditions.map(text),
    results: [
      ...states.transitions.map(({ from, to }) => `${text(from)} → ${text(to)}`),
      ...states.results.map(text),
    ],
    inputStates: states.input.map(text),
    outputStates: states.output.map(text),
  }
}

// Split commands can change one document in place, so compare registered state
// keys even when the aggregate step has different input and output objects.
export function compareBusinessActionStates(from, to) {
  const resultStates = Object.groupBy(from.resultStateRefs, ({ machineKey }) => machineKey)
  const prerequisites = Object.groupBy(to.preconditionStateRefs, ({ machineKey }) => machineKey)
  const comparable = Object.keys(prerequisites).filter((key) => resultStates[key])
  if (comparable.some((key) =>
    !resultStates[key].some(({ stateKey }) => prerequisites[key].some((item) => item.stateKey === stateKey)))) {
    return 'incompatible'
  }
  if (comparable.length && from.ports.outcomeKind !== 'requires') return 'compatible'
  return 'related'
}

export function assessBusinessChainActionHandoff(from, to, processDefinitions = []) {
  const { output } = from.ports
  const { input } = to.ports
  if (output.chainKey !== input.chainKey || output.objectKey !== input.objectKey || output.objectType !== input.objectType ||
    from.toNodeKey !== to.fromNodeKey) return 'unrelated'
  const states = compareBusinessActionStates(from, to)
  if (states !== 'related') return states
  // A requirements edge references an existing object. A runtime binding provides separate handoff evidence.
  const scheduled = from.processNodeRefs.some((first) =>
    to.processNodeRefs.some((second) => {
      if (first.processDefinitionKey !== second.processDefinitionKey) return false
      const process = processDefinitions.find(({ key }) => key === first.processDefinitionKey)
      const producer = process?.nodes.find(({ key }) => key === first.nodeKey)?.ports
      const consumer = process?.nodes.find(({ key }) => key === second.nodeKey)?.ports
      return producer?.outputs.some(({ to, evidence }) =>
        to === second.nodeKey && consumer?.input.evidence === evidence
      ) || false
    }))
  return scheduled ? 'scheduled' : 'related'
}

export function describeDevBusinessChainResponsibility(responsibility) {
  const ownerPools = uniqueStrings(responsibility.ownerPoolKeys)
  const labels = ownerPools.map((key) =>
    getPermissionCenterRoleName({ role_key: key })
  )
  const knownLabels = labels.filter((label) => label !== '已配置岗位')
  const modes = new Set(responsibility.modes || [responsibility.mode])
  const result = [...knownLabels]
  if (
    modes.has('human') &&
    (knownLabels.length !== ownerPools.length ||
      ownerPools.length === 0)
  ) {
    result.push('具有对应业务权限的岗位')
  }
  if (modes.has('system')) result.push('系统自动处理')
  if (modes.has('derived')) result.push('系统按已生效结果计算')
  return uniqueStrings(result).join('、')
}
