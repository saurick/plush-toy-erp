import {
  assessBusinessChainConnection,
  CHAIN_DESIGN_TYPES,
} from './devBusinessChainDesign.mjs'
import { isBusinessChainStep } from './devBusinessChainDesignView.mjs'
import { defaultChainCanvasTargets, isSplitGroup } from './devBusinessChainMap.mjs'
import { describeDevBusinessChainStep } from './devBusinessChainProjection.mjs'
import { buildDecisionCatalog } from './devDecisionCatalog.mjs'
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
  const tables = buildDecisionCatalog(catalog)
  const entries = new Map(
    library.nodes.map((node) => [
      node.id,
      {
        node,
        contract: buildBusinessNodeContract(node, catalog, tables),
        uses: uses.get(node.representedBy || node.id) || [],
        incoming: [],
        outgoing: [],
      },
    ])
  )
  // 动作引用只指向正式契约，原登记不复制权限或取得独立写入口。
  for (const entry of entries.values()) {
    if (entry.node.representedBy && classifyBusinessNodeRole(entry.node) === 'action') {
      entry.actionSource = entries.get(entry.node.representedBy)
    }
  }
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

export function connectionGaps(edge) {
  if (!edge.ruleCheck) return edge.matched ? ['缺少接续规则'] : []
  return edge.ruleCheck.missing.map(({ label }) => `缺少${label}`)
}

export function connectionCaption(edge) {
  return [edge.branch, edge.label].filter(Boolean).join(' · ')
}

export function businessNodeRuleIds(node) {
  return unique(node.steps.flatMap((step) => step.verificationRuleIds))
}

export function businessNodeRules(node) {
  const ruleIds = businessNodeRuleIds(node)
  return BUSINESS_RULES.filter((rule) => ruleIds.includes(rule.id))
}

// 原始登记按位置互斥划分。流程中的引用保留原位置，动作定义另按契约归并。
export function modelEntryKind(node) {
  if (node.representedBy || node.processNode || node.splitInto?.length) return 'flow'
  if (['document', 'master', 'record'].includes(node.type)) return 'object'
  return classifyBusinessNodeRole(node) === 'action' ? 'action' : 'flow'
}

export const modelEntryLabels = {
  object: '业务对象',
  action: '业务动作',
  flow: '流程环节',
}

// 同一流程的变体共用动作，保留各自的输入、授权和出口。不能仅按名称或 Go 方法合并。
export function standardActionKey(node, byId) {
  if (classifyBusinessNodeRole(node) !== 'action') return null
  if (node.representedBy) {
    const source = byId.get(node.representedBy)
    if (!source || source.representedBy || classifyBusinessNodeRole(source) !== 'action') {
      throw new Error(`动作引用缺少正式契约：${node.id}`)
    }
    return standardActionKey(source)
  }
  if (!node.processNode) return node.id
  const { processKey, nodeKey } = node.processNode
  return JSON.stringify([
    processKey,
    nodeKey,
    node.source.type,
    node.source.action,
    node.source.ports.businessRefType,
  ])
}

export function modelCanvasRole(node, canvasNodeIds) {
  if (node.representedBy) return 'references'
  if (isSplitGroup(node)) return 'splitGroups'
  if (canvasNodeIds.has(node.id)) return 'canvasNodes'
  if (node.processNode) return 'variants'
  throw new Error(`登记项缺少画布归属：${node.id}`)
}

// 数组调用只统计命中项。画布归属必须从完整库投影，不能让检索顺序改变变体代表。
export function modelDirectoryCounts(source, byId = source.byId) {
  const nodes = Array.isArray(source) ? source : source.nodes
  byId ??= new Map(nodes.map((node) => [node.id, node]))
  const counts = Object.fromEntries(Object.keys(modelEntryLabels).map((key) => [key, 0]))
  const definitions = new Set()
  let contracts = 0
  for (const node of nodes) {
    counts[modelEntryKind(node)]++
    const key = standardActionKey(node, byId)
    if (key) {
      contracts++
      definitions.add(key)
    }
  }
  const directory = {
    entries: counts,
    standard: definitions.size,
    roles: { all: nodes.length, action: contracts, carrier: nodes.length - contracts },
  }
  if (Array.isArray(source)) return directory
  const canvasTargets = defaultChainCanvasTargets(source)
  const canvasNodeIds = new Set(canvasTargets.values())
  const totals = { canvasNodes: 0, splitGroups: 0, references: 0, variants: 0 }
  for (const node of nodes) totals[modelCanvasRole(node, canvasNodeIds)]++
  return { ...directory, registered: nodes.length, canvasNodeIds, canvasTargets, ...totals }
}

export function classifyBusinessNodeRole(node) {
  return ['business_action', 'system', 'task'].includes(node.type) &&
    !node.splitInto?.length &&
    node.source?.type !== 'wait_event'
    ? 'action'
    : 'carrier'
}

// 同一状态机可能同时登记草稿、审批、过账和冲正。只按本步的入口或跃迁选表，
// 再带入表中明确声明的直接输入，不能用整条链或相邻对象的 machineKeys 扩大范围。
function localDecisionTables(tables, node, transitions, actions) {
  const keys = new Set()
  const changes = (machine, target) => transitions.some(({ machineKey, to }) => machineKey === machine && to === target)
  const matches = (key) => actions.includes(key) || node.processNode?.nodeKey === key
  if (changes('source.sales_order', 'submitted') || matches('submit_sales_order')) keys.add('sales.approval')
  if (keys.has('sales.approval') || changes('source.sales_order', 'active') || matches('activate_sales_order')) keys.add('source.sales_order')
  if (matches('close_sales_order')) keys.add('sales.close')
  if (changes('source.purchase_order', 'submitted') || matches('submit_purchase_order')) keys.add('purchase.approval')
  if (node.steps.some((step) => step.resultStateRefs.some((ref) => ref.machineKey === 'master.bom' && ref.stateKey === 'ACTIVE'))) keys.add('master.bom')
  if (node.id === 'action:effective_bom:calls_domain_command:material_request:prepare') keys.add('source.engineering_material_request')
  if (changes('fact.purchase_receipt', 'POSTED') || matches('purchase.post_purchase_receipt')) keys.add('fact.purchase_receipt')
  if (matches('inventory.post_inbound')) keys.add('purchase.complete')
  if (matches('warehouse_inbound')) keys.add('purchase.task')
  if (changes('fact.inventory_operation', 'APPROVED')) keys.add('inventory.review')
  if (changes('fact.inventory_operation', 'POSTED')) keys.add('fact.inventory_operation')
  if (changes('source.production_order', 'RELEASED')) keys.add('source.production_order')
  if (matches('production_order.get_production_order_preparation')) keys.add('production.preparation')
  if (node.id === 'step:finished_goods_lot:requires:packaging_execution') keys.add('production.packaging')
  if (changes('fact.production_wip_batch', 'WAITING_QUALITY')) keys.add('quality.route')
  if (changes('source.outsourcing_order', 'confirmed')) keys.add('source.outsourcing_order')
  if (changes('fact.shipment', 'SHIPPED')) {
    keys.add('fact.shipment')
    keys.add('shipment.quality')
  }
  if (node.steps.some((step) => step.factKeys.includes('fact.finance'))) {
    if (matches('OperationalFactUsecase.CreatePayableFromPurchaseReceipt')) keys.add('finance.receipt')
    if (matches('OperationalFactUsecase.CreatePayableFromOutsourcingReturn')) keys.add('outsourcing.return')
    if (matches('operational_fact.create_receivable_from_shipment')) keys.add('finance.receivable')
  }
  const inputs = tables.filter(({ key }) => keys.has(key)).flatMap((table) => table.inputs.map((input) => input.decision))
  return tables.filter(({ key }) => keys.has(key) || inputs.includes(key))
}

function accessGuard({ label, anyOf, required, sourcePermissions, additionalRead, condition }) {
  return [
    label, anyOf.join(' 或 '),
    required.length && `另需 ${required.join('、')}`,
    sourcePermissions.length && `读取来源 ${sourcePermissions.join('、')}`,
    additionalRead && `${additionalRead.label}需 ${additionalRead.permission}`,
    condition,
  ].filter(Boolean).join('，')
}

export function buildBusinessNodeContract(node, catalog, tables = buildDecisionCatalog(catalog)) {
  const nodeRole = node.representedBy ? 'carrier' : classifyBusinessNodeRole(node)
  if (nodeRole === 'carrier') return { nodeRole, fiveTuple: null, decisionKeys: [], tables: [] }
  const runtime = node.processNode && node.source
  const step = node.steps[0]
  const evidence = node.atomicEvidence || describeDevBusinessChainStep(catalog, step)
  const transitions = (runtime ? evidence.step : step).stateTransitionRefs
  const split = !runtime && node.id.startsWith('action:')
  const commands = split && step.key !== step.edgeKey ? step.sourceActionKeys : []
  const access = runtime ? [] : step.actionAccess
  const actions = runtime ? unique([runtime.key, runtime.action]) : unique([
    ...access.map(({ action }) => action),
    ...transitions.map(({ actionKey }) => actionKey),
    ...commands,
    ...step.actionRefs.filter(({ kind }) => kind === 'chain_relation' && !commands.length && (!split || !transitions.length))
      .map(({ key }) => key),
  ])
  const collaboration = node.type === 'task' || (!runtime && (step.ports.outcomeKind === 'creates_task' ||
    actions.includes('start_finance_payment_approval_process') || step.factBoundary === 'orchestration_only'))
  // 拆分后的跃迁有时只保留标识。回到对应状态机读取权限，不合并兄弟动作的授权。
  const permissions = runtime ? runtime.permission : access.length ? [] : split && transitions.length
    ? transitions.flatMap((ref) => ref.capabilityKeys ?? catalog.flows.find((flow) => flow.key === ref.machineKey)
      .transitions.find((rule) => rule.key === ref.transitionKey).permission)
    : step.responsibility.capabilityKeys || []
  const boundary = runtime ? runtime.factBoundary : step.factBoundary
  const facts = collaboration ? [] : unique(node.steps.flatMap((item) => item.factKeys))
    .filter((key) => !split || node.machineKeys.includes(key))
  const decisions = localDecisionTables(tables, node, transitions, actions)
  const fiveTuple = {
    input: unique([node.input, runtime?.ports.businessRefType, runtime?.ports.input.evidence,
      ...(evidence.inputStates || evidence.preconditions)]),
    guard: unique([
      evidence.responsibility || node.roleLabels.join('、') || (node.type === 'system' ? '系统处理' : '岗位待核对'),
      ...permissions, ...access.map(accessGuard), evidence.condition,
      ...transitions.map(({ guard }) => guard), ...(evidence.guards || []),
    ]),
    execution: unique([collaboration ? 'L3 流程协同' : 'L4 领域动作', ...actions]),
    commit: unique([
      split ? `所属步骤边界 ${boundary}` : boundary,
      facts.length && `关联事实 ${facts.join('、')}`,
      collaboration && '只记录协同结果，任务完成不等于事实入账。',
      boundary === 'read_only' ? '只读核对，不写入。' : runtime?.type === 'domain_command'
        ? '校验预期版本与幂等键，领域结果和可重放回执同事务提交，按回执恢复结算。'
        : '按入口核对版本和幂等凭据。冲突时停止，同一意图重试先读回持久结果，有可重放回执时复用原回执。',
    ]),
    output: unique([node.output, ...evidence.results, ...(runtime ? runtime.ports.outputs.map(({ evidence }) => evidence) : [])]),
  }
  return { nodeRole, fiveTuple, actions, access, permissions, facts, boundary, collaboration, decisionKeys: decisions.map(({ key }) => key), tables: decisions }
}

export function describeBusinessNode(entry) {
  const { node, uses, incoming, outgoing } = entry
  const definition = entry.actionSource || entry
  const { nodeRole, fiveTuple, decisionKeys } = definition.contract
  return {
    readOnly: true,
    allowsActionExecution: false,
    id: node.id,
    label: node.label,
    type: CHAIN_DESIGN_TYPES[node.type],
    entryKind: modelEntryKind(node),
    standardActionKey: standardActionKey(definition.node),
    nodeRole,
    fiveTuple,
    decisionKeys,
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
