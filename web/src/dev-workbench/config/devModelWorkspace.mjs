import {
  DEV_FLOW_DEFAULT_SCENE,
  DEV_FLOW_EXPLORER_ROUTE,
} from './devRoutes.mjs'
import { businessChainCanvasTargets, CHAIN_DESIGN_DOMAINS } from './devBusinessChainDesign.mjs'
import { fulfillmentTarget } from './devBusinessScenes.mjs'
import { filterBusinessChainEntries } from './devBusinessChainNodeCatalog.mjs'
import { isSplitGroup } from './devBusinessChainMap.mjs'
import { modelCanvasRole, modelDirectoryCounts, modelEntryKind, standardActionKey, classifyBusinessNodeRole } from './devBusinessComposition.mjs'
import { businessChainHandoffs, minimumChainLayer } from './devBusinessChainReading.mjs'
import { modelSubprocesses } from './devBusinessModeling.mjs'
import { PURCHASE_CHAIN_KEY } from './devPurchaseChainContracts.mjs'

export const firstReceiptAction = 'step:purchase_accepted:posts_fact:purchase_lot'

export const modelWorkspaceViews = {
  process: 'BPMN 泳道与反例',
  atlas: '17 环节履约总图',
  connections: '9 类连线公式',
  handoffs: '11 链跨链交接',
  checks: '验证与连线规则',
  versions: '版本对比',
  receipt: '合格行入库推演',
  batch: '采购分支核对',
  cycle: '生产整单试跑回执',
}

// 目录只能打开已登记的本机查阅目标。候选草案和原图原文不参与路由拼装。
export function modelReadingTarget(to) {
  const path = typeof to === 'string' ? to.split(/[?#]/u)[0] : to?.pathname
  if (path !== DEV_FLOW_EXPLORER_ROUTE) {
    throw new Error('未登记的建模查阅入口')
  }
  return to
}

export function workspaceURL(workspace, chain, selection) {
  const params = new URLSearchParams({ workspace })
  if (chain && chain !== 'all') params.set('chain', chain)
  if (selection) params.set('selection', selection)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${params}`
}

export function sceneURL(chain, stage, at, display) {
  const params = new URLSearchParams({ scene: chain })
  if (stage) params.set('stage', stage)
  if (at) params.set('at', at)
  if (display) params.set('display', display)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${params}`
}

export function directoryUseURL(use) {
  return use.scene
    ? sceneURL(use.scene, use.stage, use.at)
    : fulfillmentTarget(use.fulfillment, use.substep, use.action)
}

// 先解开分组和引用，再按默认单链的折叠结果定位。档案仍保留原登记身份。
export function directoryCanvasLocation(library, node, directory) {
  const [member] = businessChainCanvasTargets(library, node)
  const target = library.byId.get(directory.canvasTargets.get(member.id))
  if (!target) throw new Error(`未找到登记项对应的画布节点：${node.id}`)
  return {
    role: modelCanvasRole(node, directory.canvasNodeIds),
    target,
    mode: minimumChainLayer(target, library),
  }
}

export function resolveModelWorkspace(params, catalog) {
  const raw = params.get('workspace')
  const workspace = ['compose', 'drawing'].includes(raw) ? 'connections' : raw
  const chain = params.get('chain')
  const selection = params.get('selection')
  const scoped = ['connections', 'handoffs', 'checks', 'versions', 'process'].includes(workspace)
  const active = catalog.businessChains.find((c) => c.key === (chain || PURCHASE_CHAIN_KEY))
  if (
    !Object.hasOwn(modelWorkspaceViews, workspace) ||
    (workspace === 'process' && chain && ![PURCHASE_CHAIN_KEY, DEV_FLOW_DEFAULT_SCENE].includes(chain)) ||
    [...params.keys()].some(
      (k) => !['workspace', 'chain', 'selection'].includes(k) || params.getAll(k).length !== 1
    ) ||
    (params.has('chain') && (!scoped || !chain || !active)) ||
    (params.has('selection') &&
      (!selection || raw !== workspace || !['versions', 'checks', 'connections', 'handoffs'].includes(workspace))) ||
    (workspace === 'handoffs' &&
      selection &&
      !businessChainHandoffs(catalog, active.key).some((edge) => edge.key === selection)) ||
    (workspace === 'versions' &&
      selection &&
      !(chain && active ? modelSubprocesses(active, catalog) : catalog.processDefinitions).some(
        (x) => x.key === selection
      )) ||
    (workspace === 'checks' && selection && !active?.acceptanceScenarios.some((x) => x.kind === selection))
  ) {
    return { error: '该工作台入口已变化，请重新选择。' }
  }
  return {
    workspace,
    scope: scoped ? chain || (['connections', 'versions'].includes(workspace) ? null : PURCHASE_CHAIN_KEY) : null,
    selection,
  }
}

export const validDirectoryDomain = (value) => Object.hasOwn(CHAIN_DESIGN_DOMAINS, value)
export const directoryKinds = {
  all: '全部',
  standard: '标准动作',
  object: '业务对象',
  flow: '流程环节',
}

// 旧链接保留原来的登记范围，不作为新的分类选项。
const legacyKinds = {
  direct: (node) => modelEntryKind(node) === 'action',
  process: (node) => !!node.processNode && !node.representedBy,
  group: isSplitGroup,
  reference: (node) => !!node.representedBy,
  rule: (node) => node.type === 'rule',
  action: (node) => classifyBusinessNodeRole(node) === 'action',
  carrier: (node) => classifyBusinessNodeRole(node) === 'carrier',
}

export const validDirectoryKind = (kind) =>
  (kind !== 'all' && Object.hasOwn(directoryKinds, kind)) || Object.hasOwn(legacyKinds, kind)

const presenceRoles = {
  canvas: ['canvasNodes'],
  groups: ['splitGroups'],
  related: ['references', 'variants'],
}
export const validDirectoryPresence = (value) => Object.hasOwn(presenceRoles, value)

// 应收、发票等分组也可包含单据和结果，不能把它们算作可执行动作。
export function groupMemberLabel(node, library) {
  if (!node.splitInto?.length) return ''
  const actions = node.splitInto.every((id) => classifyBusinessNodeRole(library.byId.get(id)) === 'action')
  return `${node.splitInto.length} 个${actions ? '子动作' : '子节点'}`
}

export function directorySelection(library, filters, directory = modelDirectoryCounts(library)) {
  const { chain, search, type, role, kind, domain, selectedId, presence } = filters
  const candidates = chain || search || role || domain
    ? filterBusinessChainEntries(library, { view: 'directory', chain, search, role, domain })
        .flatMap((group) => group.nodes)
    : library.nodes
  const hits = presence
    ? candidates.filter((node) => presenceRoles[presence].includes(modelCanvasRole(node, directory.canvasNodeIds)))
    : candidates
  const { entries, roles, standard } = hits === library.nodes ? directory : modelDirectoryCounts(hits, library.byId)
  const counts = { all: roles.all, standard, object: entries.object, flow: entries.flow }
  const matches = kind === 'standard' ? legacyKinds.action
    : Object.hasOwn(legacyKinds, kind) ? legacyKinds[kind]
    : (node) => !kind || modelEntryKind(node) === kind
  const scoped = hits.filter(matches)
  const types = new Set(scoped.map((node) => node.type))
  const variants = new Map()
  let rows = type ? scoped.filter((node) => node.type === type) : scoped
  if (kind === 'standard') {
    for (const node of rows) {
      const key = standardActionKey(node, library.byId)
      if (!variants.has(key)) variants.set(key, [])
      variants.get(key).push(node)
    }
    rows = Array.from(variants.values(), (items) =>
      items.find((n) => n.id === selectedId) || items.find((n) => !n.representedBy) || items[0]
    )
  }
  return { rows, counts, variants, types }
}

// 关联跳转只移除排斥目标的条件。标准动作先按目标位置选代表，再计算所在页。
export function directoryTargetPatch(library, params, node, pageSize, directory = modelDirectoryCounts(library)) {
  const patch = { node, pane: '' }
  const filters = { selectedId: node }
  const locate = (options) => directorySelection(library, options, directory).rows.findIndex((item) => item.id === node)
  for (const key of ['presence', 'kind', 'type', 'domain', 'role', 'chain', 'q']) {
    const value = params.get(key)
    if (!value || (key === 'chain' && value === 'all')) continue
    const field = key === 'q' ? 'search' : key
    if (locate({ selectedId: node, [field]: value }) < 0) patch[key] = ''
    else filters[field] = value
  }
  const index = locate(filters)
  if (index < 0) throw new Error(`无法定位关联登记项：${node}`)
  return { ...patch, page: Math.floor(index / pageSize) + 1 }
}
