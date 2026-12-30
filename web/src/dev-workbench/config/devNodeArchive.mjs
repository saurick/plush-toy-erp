import { businessNodeRules, modelEntryKind, nodePortLabels } from './devBusinessComposition.mjs'
import { businessChainStepStates, compareBusinessActionStates } from './devBusinessChainProjection.mjs'
import { describeFactBoundary } from './devChainEvidenceLabels.mjs'
import { businessTestKey } from './devBusinessRules.mjs'
import { resolveNodeErpBinding } from './devModelErpBindings.mjs'
import { purchaseChainNodeContract } from './devPurchaseChainContracts.mjs'
import { getDevFlowStateTransitionPresentation as present } from '../pages/devFlowStateRulePresentation.mjs'

const archivePanes = [
  ['impact', '契约全貌'],
  ['conditions', '准入规则'],
  ['states', '状态跃迁'],
  ['collaboration', '协同分工'],
  ['facts', '账本事实'],
  ['uses', '验证依据'],
]

const topicPanes = new Map([
  ['inputs', 'impact'], ['actions', 'impact'], ['version', 'impact'], ['technology', 'impact'],
  ['pre', 'conditions'], ['rules', 'conditions'], ['exceptions', 'conditions'],
  ['state', 'states'], ['events', 'states'],
  ['roles', 'collaboration'], ['tasks', 'collaboration'], ['approval', 'collaboration'], ['docs', 'collaboration'],
  ['records', 'facts'], ['correct', 'facts'],
  ['tests', 'uses'], ['audit', 'uses'],
])

export function validArchivePaneParam(value) {
  return topicPanes.has(value) || archivePanes.some(([pane]) => pane !== 'impact' && pane === value)
}

export function archiveTabs({ model, actions, tables, changes, facts, tests }) {
  const object = !actions.length && modelEntryKind(model.node) === 'object'
  const panes = actions.length ? archivePanes : [
    ['impact', object ? '对象全貌' : '环节全貌'],
    ['states', object ? '生命周期' : '协同引用'],
  ]
  const counts = actions.length ? {
    conditions: tables.length,
    states: changes.length,
    facts: facts.length,
    uses: tests.length,
  } : {}
  return panes.map(([value, label]) => ({
    value,
    label: counts[value] ? `${label} (${counts[value]})` : label,
    tabId: `node-archive-${value}`,
    panelId: 'node-archive-content',
  }))
}

export function resolveArchivePane(pane, detail) {
  const mapped = topicPanes.get(pane) || pane || 'impact'
  if (!detail.actions.length && mapped === 'collaboration') {
    return 'states'
  }
  const tabs = archiveTabs(detail)
  return tabs.some((t) => t.value === mapped) ? mapped : 'impact'
}

const unique = (values) => [...new Set(values.filter(Boolean))]
// 只去掉同一行已经显示的完整段，保留同名登记的不同流程和父级信息。
const labelParts = (values) => values.filter(Boolean).flatMap((text) => text.split('·').map((part) => part.trim()))
export function archiveSubtitle(title, ...values) {
  const shown = new Set(labelParts([title]))
  return unique(labelParts(values)).filter((part) => !shown.has(part)).join(' · ')
}

export const archiveLabel = (...values) => archiveSubtitle('', ...values)

function actionView(catalog, step) {
  const states = businessChainStepStates(catalog, step)
  const changes = step.stateTransitionRefs.map(({ machineKey, transitionKey }) => {
    const flow = catalog.flows.find((item) => item.key === machineKey)
    const t = flow.transitions.find((item) => item.key === transitionKey)
    const info = present(flow, t)
    const label = (key) => flow.states.find((s) => s.key === key).label
    return {
      ...t,
      flow,
      uid: `${flow.key}/${t.key}`,
      start: label(t.from),
      end: label(t.to),
      info,
      label: info.actionLabel,
    }
  })
  return { changes, before: states.preconditions, after: states.results }
}

// 资料档案只引用登记关系。载体与别名不能继承邻接动作的写入权限和过账结果。
export function nodeArchive(catalog, library, entry) {
  const { node: position, contract, uses } = entry
  const action = contract.nodeRole === 'action'
  const node = action && entry.actionSource ? entry.actionSource.node : position
  const source = library.byId.get(position.representedBy)
  const step = action ? (position.processNode ? position.atomicEvidence.step : position.steps[0]) : null
  const purchase = purchaseChainNodeContract(node)
  const overview =
    position.definition ||
    position.source.summary ||
    purchase?.trigger ||
    position.atomicEvidence?.condition ||
    position.chainLabel
  const states = action ? actionView(catalog, step) : { changes: [], before: [], after: [] }
  const rules = action ? businessNodeRules(position) : []
  const tests = [...new Map(rules.flatMap((rule) => rule.tests.map((t) => [businessTestKey(t), t]))).values()]
  const access = action ? contract.access : []
  const permissions = action
    ? unique([...contract.permissions, ...access.flatMap((a) => [...a.anyOf, ...a.required])])
    : []
  const ports = nodePortLabels(entry)
  const facts = action ? catalog.factDefinitions.filter((f) => contract.facts.includes(f.factKey)) : []
  const binding = resolveNodeErpBinding(entry, catalog, library)
  const methods = action ? binding.requests : []
  const rpc = action ? binding.rpc : []
  const tables = action ? [...contract.tables] : []
  const role = node.type === 'system' ? '系统处理' : node.roleLabels.join('、') || '按关联动作核对'
  const flow =
    node.processNode && catalog.processDefinitions.find((d) => d.key === node.processNode.definitionKey)
  const scenarios = step
    ? catalog.businessChains
        .find((c) => c.key === position.chainKey)
        ?.acceptanceScenarios.filter((s) => step.scenarioKeys?.includes(s.key)) || []
    : []
  const layers = [
    ['交互入口', node.label],
    ['岗位与权限', permissions.length ? `${role} · ${permissions.join('、')}` : role],
    ['业务协同', uses.length ? `场景与履约引用 · ${uses.length} 处` : '未单独登记场景或履约引用'],
    ['领域能力 / RPC', rpc.join('、') || '未单列办理接口'],
    [
      '业务事实与数据',
      facts.map((f) => f.label).join('、') || (action ? describeFactBoundary(contract.boundary) : '载体不直接写入事实'),
    ],
    [
      '持久化与事务',
      methods
        .map((m) => m.target)
        .filter(Boolean)
        .join('、') || (action ? contract.fiveTuple.commit.at(-1) : '按关联动作核对原始凭证'),
    ],
  ].map(([label, sub], i) => ({ key: `layer-${i}`, label, sub }))
  return {
    entry,
    node,
    action,
    source,
    role,
    overview,
    binding,
    states,
    tables,
    rules,
    tests,
    access,
    permissions,
    facts,
    methods,
    rpc,
    ports,
    purchase,
    flow,
    step,
    layers,
    scenarios,
  }
}

// 只汇总显式成员，引用保留原编号。相同定义在多个变体中出现时，按定义去重并列出全部来源。
function collect(actions, read, key) {
  const items = new Map()
  for (const part of actions) {
    for (const value of read(part)) {
      const id = key(value)
      if (!items.has(id)) items.set(id, { value, owners: [] })
      const item = items.get(id)
      if (!item.owners.includes(part)) item.owners.push(part)
    }
  }
  return [...items.values()]
}

// 探索图归并同一动作的端点。档案保留各登记位置，包括作为正式定义的第一个位置。
function archivePosition(library, entry) {
  const { node, actionSource } = entry
  const shared = entry.contract.nodeRole === 'action' && !node.processNode &&
    node.relatedNodeIds?.some((id) => library.byId.get(id)?.representedBy === node.id)
  if (!actionSource && !shared) return entry
  // 只在档案里复用正式执行契约，原引用仍无独立写入口。
  const position = actionSource
    ? { ...entry, contract: { ...actionSource.contract, boundary: node.steps[0].factBoundary } }
    : entry
  if (actionSource && (entry.incoming.length || entry.outgoing.length)) return position
  const incoming = []
  const outgoing = []
  for (const edge of library.relations) {
    if (edge.from !== node.id && edge.to !== node.id) continue
    const from = library.byId.get(edge.from)
    const to = library.byId.get(edge.to)
    // 同一分组内按登记前后态核对交接，关联到流程或任务不代表已经办理。
    const matched = Boolean(
      from.parentId && from.parentId === to.parentId &&
      compareBusinessActionStates(from.steps[0], to.steps[0]) === 'compatible'
    )
    const links = edge.to === node.id ? incoming : outgoing
    links.push({
      from: edge.from,
      to: edge.to,
      kind: matched ? 'compatible' : 'reference',
      label: matched ? '状态相符' : '对象关联',
      matched,
      branch: edge.branchLabel,
      via: edge.evidence?.via,
    })
  }
  return incoming.length || outgoing.length ? { ...position, incoming, outgoing } : position
}

// 拓扑把引用端点归并到标准定义。档案优先回到本位置实际连接的登记项，
// 避免从退款草稿点进首款的同名提交动作。其余接续和跨链关系沿用组合投影。
function archivePortNodes(library, entry) {
  const { node, incoming, outgoing } = entry
  const adjacent = library.relations.filter((edge) => edge.from === node.id || edge.to === node.id)
  const resolve = (edges, side) => {
    const endpoints = adjacent.filter((edge) => edge[side] !== node.id).map((edge) => edge[side])
    const positions = Map.groupBy(endpoints, (id) => library.byId.get(id)?.representedBy || id)
    const ids = node.representedBy ? endpoints : edges.flatMap((edge) => positions.get(edge[side]) || [edge[side]])
    const nodes = unique(ids).map((id) => library.byId.get(id)).filter(Boolean)
    return nodes.map((item) => {
      if (!item.parentId || archiveSubtitle(item.label, item.variantLabel) || !nodes.some((other) => other !== item && other.label === item.label)) return item
      return { ...item, parentLabel: library.byId.get(item.parentId)?.label }
    })
  }
  return [resolve(incoming, 'from'), resolve(outgoing, 'to')]
}

function approvalReferences(catalog, parts) {
  const references = new Map()
  const add = (definitionKey, nodeKey) => {
    const flow = catalog.processDefinitions.find((item) => item.key === definitionKey)
    const step = flow?.nodes.find((item) => item.key === nodeKey)
    if (!step) throw new Error(`未登记的审批节点：${definitionKey}/${nodeKey}`)
    references.set(`${definitionKey}:${nodeKey}`, { flow, step })
  }
  for (const part of parts) {
    const process = part.node.processNode || part.source?.processNode
    if (process) add(process.definitionKey, process.nodeKey)
    for (const ref of part.step?.processNodeRefs || []) add(ref.processDefinitionKey, ref.nodeKey)
  }
  return [...references.values()]
}

export function archiveDetail(catalog, library, composition, entry) {
  const readPosition = (item) => nodeArchive(catalog, library, archivePosition(library, item))
  const model = readPosition(entry)
  const members = (entry.node.splitInto || []).map((id) => {
    const ref = library.byId.get(id)
    const target = composition.get(id)
    if (!ref || !target) throw new Error('流程分组的成员未登记')
    const part = readPosition(target)
    const label = archiveLabel(ref.label, ref.variantLabel || part.node.variantLabel)
    return { ...part, ref, label }
  })
  const actions = members.length ? members.filter((part) => part.action) : model.action ? [model] : []
  const own = (read, key) => collect(actions, read, key)
  const tables = own(
    (part) => part.tables,
    (t) => t.key
  )
  const changes = own(
    (part) => part.states.changes,
    (t) => t.uid
  )
  const facts = own(
    (part) => part.facts,
    (f) => f.factKey
  )
  const tests = own((part) => part.tests, businessTestKey)
  const rules = own(
    (part) => part.rules,
    (r) => r.id
  )
  const scenarios = own(
    (part) => part.scenarios,
    (s) => s.key
  )
  // 只展示决策表明示的暂停行，其他表不能由展示文案推测阻断结果。
  const stops = tables.flatMap(({ value, owners }) =>
    value.check.valid
      ? (value.stops || []).map(({ owner, reason, row }) => ({
          owners,
          owner,
          reason,
          result: row.at(-2),
          recovery: row.at(-1),
        }))
      : []
  )
  for (const part of actions) {
    const interruption = part.node.atomicEvidence?.interruption
    if (interruption) stops.push({ ...interruption, owner: part.role, owners: [part] })
  }
  const rejections = own(
    (part) =>
      part.states.changes.flatMap((t) =>
        t.flow.transitions
          .filter(
            (next) =>
              next.from === t.from &&
              next.action === t.action &&
              next.key !== t.key &&
              next.pathKinds.includes('rejected')
          )
          .map((next) => ({
            ...next,
            flow: t.flow,
            source: t.start,
            target: t.flow.states.find((s) => s.key === next.to),
          }))
      ),
    (t) => `${t.flow.key}/${t.key}`
  )
  // 同名登记可能属于不同流程。页内选择保留端点 ID，文本摘要才按名称去重。
  const portNodes = archivePortNodes(library, model.entry)
  const ports = portNodes.map((nodes) => unique(nodes.map((node) => node.label)))
  return {
    model,
    portNodes,
    parents: library.nodes.filter((item) => item.splitInto?.includes(entry.node.id)),
    reusedBy: library.nodes.filter((item) => item.representedBy === entry.node.id),
    approvals: approvalReferences(catalog, [model, ...members]),
    members,
    actions,
    tables,
    changes,
    facts,
    tests,
    rules,
    scenarios,
    rejections,
    stops,
    ports,
  }
}
