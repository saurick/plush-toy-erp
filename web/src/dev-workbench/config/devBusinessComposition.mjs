import {
  assessBusinessChainConnection,
  CHAIN_DESIGN_TYPES,
} from './devBusinessChainDesign.mjs'
import { isBusinessChainStep } from './devBusinessChainDesignView.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import { buildFulfillmentRelations } from './devFulfillmentRelations.mjs'
import { checkBusinessConnectionRule, findUnlistedJoinInputs } from './devBusinessConnectionRules.mjs'

const unique = (items) => [...new Set(items.filter(Boolean))]
const decisions = {
  scheduled: '流程交接',
  compatible: '状态相符',
  dependency: '前置依赖',
  reference: '对象关联',
  cross: '跨链引用',
  group: '展开分组',
  unknown: '待核对',
  blocked: '不能直连',
}

export function inspectConnection(library, from, to, assessment, rules) {
  const a = library.byId.get(from)
  const b = library.byId.get(to)
  const check = a && b && (assessment || assessBusinessChainConnection(library, from, to))
  const verdict = (kind, reason, via, branch, overview) => ({
    from,
    to,
    kind,
    label: decisions[kind],
    reason,
    via,
    branch,
    // This checks one edge only. Independent prerequisites still apply.
    matched: kind === 'scheduled' || kind === 'compatible',
    ...(rules && { ruleCheck: checkBusinessConnectionRule(rules, library, { relation: check?.relation, overview, kind }) }),
  })
  if (!a || !b) return verdict('unknown', '找不到登记的节点编号。')
  if (check.status === 'blocked') return verdict('blocked', check.reason)
  if (a.splitInto || b.splitInto || a.representedBy || b.representedBy) {
    return verdict('group', '请展开并核对具体办理动作，不能用分组或别名接续。')
  }
  if (a.chainKey !== b.chainKey) {
    const edge = library.overview.relations.find(
      (item) =>
        item.fromChainKey === a.chainKey &&
        item.toChainKey === b.chainKey &&
        item.fromNodeKey &&
        item.toNodeKey &&
        (from === `node:${item.fromNodeKey}` ||
          library.explorationRelations.some(
            (link) =>
              link.from === from &&
              link.to === `node:${item.fromNodeKey}` &&
              !link.dependency
          )) &&
        (to === `node:${item.toNodeKey}` ||
          library.explorationRelations.some(
            (link) =>
              link.from === `node:${item.toNodeKey}` &&
              link.to === to &&
              !link.dependency
          ))
    )
    return edge
      ? verdict(
          'cross',
          `${edge.label}。沿来源对象核对两端，不能直接串联办理。`,
          edge.readingLabel,
          undefined,
          edge
        )
      : verdict('unknown', '缺少这两个端点之间的跨链登记，不能从链路顺序推断。')
  }
  if (!check.relation) return verdict('unknown', check.reason)
  const { dependency, evidence, branchLabel, kind } = check.relation
  const branch = branchLabel || (kind === 'exception' ? '异常' : undefined)
  if (dependency) {
    return verdict(
      'dependency',
      '需要核对已有依据，不表示上一步生成了它。',
      evidence?.via,
      branch
    )
  }
  if (isBusinessChainStep(a) && isBusinessChainStep(b)) {
    if (check.handoff === 'scheduled') {
      return verdict(
        'scheduled',
        '同一流程已登记交接，仍须核对本单的办理结果和接收条件。',
        evidence?.via,
        branch
      )
    }
    if (check.handoff === 'compatible') {
      return verdict(
        'compatible',
        '产出与前置状态有交集。办理时还要核对同一来源、权限与其余条件。',
        evidence?.via || a.output,
        branch
      )
    }
  }
  return verdict(
    'reference',
    '登记了对象关系，缺少可直接接续的状态或流程交接依据。',
    evidence?.via,
    branch
  )
}

export function checkBusinessPath(library, ids, rules) {
  const edges = ids
    .slice(1)
    .map((to, i) => inspectConnection(library, ids[i], to, undefined, rules))
  const repeated = new Set(ids).size !== ids.length
  return {
    readOnly: true,
    allowsActionExecution: false,
    matched:
      edges.length > 0 && !repeated && edges.every((edge) => edge.matched),
    issue: repeated
      ? '重复节点需分别核对发生位置、退出条件和回接依据。'
      : !edges.length
        ? '至少选择两个动作。'
        : undefined,
    edges,
    ...(rules && { unlistedJoinInputs: findUnlistedJoinInputs(rules, library, ids) }),
  }
}

// Preserve each occurrence, including reinspection and a second receipt for a new batch.
// A stage binding is evidence for the indicated step, not for every child of its group.
export function buildBusinessComposition(catalog, library, scenes) {
  const uses = new Map()
  const remember = (id, item) => {
    const node = library.byId.get(id)
    if (!node) throw new Error(`Missing business map reference: ${id}`)
    const key = node.representedBy || id
    if (!uses.has(key)) uses.set(key, [])
    uses.get(key).push(item)
  }
  for (const scene of scenes) {
    for (const section of scene.sections) {
      for (const row of section.rows) {
        if (!row.nodeID && !row.stepKey) continue
        remember(row.nodeID || `step:${row.stepKey}`, {
          scene: scene.key,
          stage: section.key,
          at: row.id,
          label: [scene.label, section.title, row.label].join(' · '),
          branch: section.branch,
        })
      }
    }
  }
  for (const { stage, actions } of buildFulfillmentRelations(catalog)) {
    for (const action of actions) {
      if (!action.step) continue
      remember(`step:${action.step.key}`, {
        fulfillment: stage.stage,
        substep: action.substepKey,
        action: action.key,
        label: [stage.label, action.label].join(' · '),
      })
    }
  }
  const cross = library.overview.relations
    .filter((edge) => edge.fromNodeKey && edge.toNodeKey)
    .map((edge) => ({
      from: `node:${edge.fromNodeKey}`,
      to: `node:${edge.toNodeKey}`,
    }))
  const links = new Map()
  for (const { from, to } of [
    ...library.explorationRelations,
    ...library.stepRelations,
    ...cross,
  ]) {
    if (!links.has(from)) links.set(from, new Map())
    links.get(from).set(to, inspectConnection(library, from, to))
  }
  const entries = new Map(
    library.nodes.map((node) => [
      node.id,
      {
        node,
        uses: uses.get(node.representedBy || node.id) || [],
        incoming: [],
        outgoing: [],
      },
    ])
  )
  for (const group of links.values()) {
    for (const edge of group.values()) {
      entries.get(edge.from).outgoing.push(edge)
      entries.get(edge.to).incoming.push(edge)
    }
  }
  return entries
}

export function nodePortLabels({ node, incoming, outgoing }) {
  const ports = node.processNode && node.source.ports
  if (ports) {
    return [
      ports.input.kind === 'business_source' ? '来源单据' : '上游办理结果',
      ports.outputs.length ? `${ports.outputs.length} 个交接出口` : '流程结束',
    ]
  }
  if (node.splitInto) {
    return [node.input || '流程分组', `${node.splitInto.length} 个关联节点`]
  }
  if (node.input) {
    const evidence = node.atomicEvidence
    return [
      evidence?.inputStates?.join('、') || node.input,
      evidence?.outputStates?.join('、') || node.output,
    ]
  }
  const producers = incoming.filter((edge) => edge.kind !== 'dependency').length
  return [
    node.entry ? '链路来源' : `${producers} 条流入关系`,
    node.terminal ? '本次终止' : `${outgoing.length} 条流出关系`,
  ]
}

// The scene hash binds the original reading references. Resolve split commands
// for display and CLI consumers without changing those frozen references.
export function scenePorts(composition, action, check) {
  const entry = composition.get(action.nodeID)
  return !check && entry?.node.atomicEvidence
    ? nodePortLabels(entry)
    : [action.input, action.result]
}

export function connectionCaption(edge) {
  return [edge.branch, edge.label].filter(Boolean).join(' · ')
}

export function businessNodeRules(node) {
  const ruleIds = unique(node.steps.flatMap((step) => step.verificationRuleIds))
  return BUSINESS_RULES.filter((rule) => ruleIds.includes(rule.id))
}

export function describeBusinessNode(entry) {
  const { node, uses, incoming, outgoing } = entry
  return {
    readOnly: true,
    allowsActionExecution: false,
    id: node.id,
    label: node.label,
    type: CHAIN_DESIGN_TYPES[node.type],
    portLabels: nodePortLabels(entry),
    domain: node.domain,
    chain: node.chainKey,
    parent: node.parentId,
    members: node.splitInto,
    representedBy: node.representedBy,
    roles: node.roles,
    process: node.processNode,
    runtimePorts: node.processNode ? node.source.ports : undefined,
    runtimePermission: node.processNode ? node.source.permission : undefined,
    relatedSteps: node.steps.map((step) => ({
      key: step.key,
      condition: step.condition,
      ports: step.ports,
      actions: step.actionRefs,
      access: step.actionAccess,
      responsibility: step.responsibility,
      before: step.preconditionStateRefs,
      transitions: step.stateTransitionRefs,
      after: step.resultStateRefs,
      facts: step.factKeys,
      boundary: step.factBoundary,
      scenarios: step.scenarioKeys,
      ruleIds: step.verificationRuleIds,
    })),
    rules: businessNodeRules(node),
    sourceRefs: node.sourceRefs,
    uses,
    incoming,
    outgoing,
  }
}
