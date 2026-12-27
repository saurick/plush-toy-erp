import { businessNodeRules, modelEntryKind, nodePortLabels } from './devBusinessComposition.mjs'
import { businessChainStepStates, compareBusinessActionStates } from './devBusinessChainProjection.mjs'
import { describeFactBoundary } from './devChainEvidenceLabels.mjs'
import { CHAIN_DESIGN_TYPES as types } from './devBusinessChainDesign.mjs'
import { businessTestKey } from './devBusinessRules.mjs'
import { commandRequest } from './devBusinessCommandBindings.mjs'
import { buildDecisionCatalog } from './devDecisionCatalog.mjs'
import { purchaseChainNodeContract } from './devPurchaseChainContracts.mjs'
import { getDevFlowStateTransitionPresentation as present } from '../pages/devFlowStateRulePresentation.mjs'

const archivePanes = [
  ['impact', '节点全貌'],
  ['conditions', '规则与异常'],
  ['states', '状态与任务'],
  ['facts', '事实与技术'],
  ['uses', '测试与审计'],
]

// 历史主题地址只决定打开哪一个页签。
const topicPanes = new Map([
  ['inputs', 'impact'], ['actions', 'impact'],
  ['pre', 'conditions'], ['rules', 'conditions'], ['exceptions', 'conditions'], ['correct', 'conditions'],
  ['state', 'states'], ['roles', 'states'], ['tasks', 'states'], ['approval', 'states'],
  ['docs', 'states'], ['events', 'states'],
  ['records', 'facts'], ['version', 'facts'], ['technology', 'facts'],
  ['tests', 'uses'], ['audit', 'uses'],
])

export function validArchivePaneParam(value) {
  return topicPanes.has(value) || archivePanes.some(([pane]) => pane !== 'impact' && pane === value)
}

export function archiveTabs({ model, actions, tables, changes, facts, tests }) {
  const panes = actions.length ? archivePanes : [
    ['impact', modelEntryKind(model.node) === 'object' ? '对象全貌' : '环节全貌'],
    ['states', '关联状态与分工'],
  ]
  const counts = actions.length ? {
    conditions: tables.length > 0 ? `${tables.length} DMN` : '',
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
  const tabs = archiveTabs(detail)
  return tabs.some((t) => t.value === mapped) ? mapped : 'impact'
}

function buildArchiveSpokes({
  node,
  role,
  tablesCount,
  changesCount,
  inboundText,
  outputText,
  testsCount,
  rulesCount,
  blockedText,
  rpcText,
}) {
  return [
    ['roles', '岗位与权限', role, 'purple'],
    ['rules', '规则清单 (DMN)', `${tablesCount} 张决策表 · ${changesCount} 跃迁`, 'orange'],
    ['input', '输入来源', inboundText, 'blue'],
    ['output', '输出去向', outputText, 'green'],
    ['tests', '测试与验证', `${testsCount} 项依据 · ${rulesCount} 条规则`, 'blue'],
    ['blocked', '阻断与恢复', blockedText, 'red'],
    ['api', '接口与架构', rpcText, 'green'],
    ['center', node.label, `${types[node.type]} · ${node.chainLabel}`, 'center'],
  ].map(([key, label, sub, tone]) => ({ key, label, sub, tone }))
}

const unique = (values) => [...new Set(values.filter(Boolean))]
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
  const { node: position, contract, incoming, outgoing, uses } = entry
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
  const methods = action ? contract.actions.map(commandRequest).filter(Boolean) : []
  const rpc = unique([...access.map((x) => x.action), ...methods.map((x) => x.key)])
  // 整单交接供并排核对，不能合并到逐行入库的直接决策依赖。
  const tables = action ? [...contract.tables] : []
  const related =
    action && purchase?.command && !contract.decisionKeys.includes('purchase.complete')
      ? buildDecisionCatalog(catalog).find((d) => d.key === 'purchase.complete')
      : null
  if (related) tables.push(related)
  const role = node.type === 'system' ? '系统处理' : node.roleLabels.join('、') || '按关联动作核对'
  const inbound =
    action && position.input ? [position.input] : unique(incoming.map((e) => library.byId.get(e.from)?.label))
  const destinations =
    action && position.output ? [position.output] : unique(outgoing.map((e) => library.byId.get(e.to)?.label))
  const direction = (list, label) =>
    list.length ? `${list.length} 项${label} · ${list[0]}` : `无登记${label}`
  const flow =
    node.processNode && catalog.processDefinitions.find((d) => d.key === node.processNode.definitionKey)
  const scenarios = step
    ? catalog.businessChains
        .find((c) => c.key === position.chainKey)
        ?.acceptanceScenarios.filter((s) => step.scenarioKeys?.includes(s.key)) || []
    : []
  const layers = [
    ['交互入口', node.label],
    ['岗位与权限', role + (permissions.length ? ` · ${permissions.join('、')}` : '')],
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
  const inboundText = direction(inbound, '上游')
  const outputText = direction(destinations, '去向')
  const spokes = action
    ? buildArchiveSpokes({
        node,
        role,
        tablesCount: tables.length,
        changesCount: states.changes.length,
        inboundText,
        outputText,
        testsCount: tests.length,
        rulesCount: rules.length,
        blockedText: facts.length ? '异常拦截 · 事后纠正' : '办理条件 · 恢复依据',
        rpcText: `${rpc.length} 项 RPC · ${layers.length} 层映射`,
      })
    : []
  return {
    entry,
    node,
    action,
    source,
    role,
    overview,
    states,
    tables,
    related,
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
    spokes,
    inboundText,
    outputText,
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

export function archiveDetail(catalog, library, composition, entry) {
  const readPosition = (item) => nodeArchive(catalog, library, archivePosition(library, item))
  const model = readPosition(entry)
  const members = (entry.node.splitInto || []).map((id) => {
    const ref = library.byId.get(id)
    const target = composition.get(id)
    if (!ref || !target) throw new Error('流程分组的成员未登记')
    const part = readPosition(target)
    const label = [ref.label, ref.variantLabel || part.node.variantLabel].filter(Boolean).join(' · ')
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
  const ports = [
    model.entry.incoming.map((edge) => library.byId.get(edge.from)?.label),
    model.entry.outgoing.map((edge) => library.byId.get(edge.to)?.label),
  ].map((values) => unique(values))
  const summary = {
    model,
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
  if (members.length && actions.length) {
    summary.model = {
      ...model,
      spokes: buildArchiveSpokes({
        node: model.node,
        role: `${actions.length} 个动作 · 按成员核对`,
        tablesCount: tables.length,
        changesCount: changes.length,
        inboundText: model.inboundText,
        outputText: model.outputText,
        testsCount: tests.length,
        rulesCount: rules.length,
        blockedText: '按成员核对阻断与恢复',
        rpcText: `${unique(actions.flatMap((a) => a.rpc)).length} 项 RPC · 成员引用`,
      }),
    }
  }
  return summary
}
