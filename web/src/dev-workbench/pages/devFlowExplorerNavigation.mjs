import { WorkflowTaskDiscoveryCatalog as tasks } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { ATLAS_QUERY_KEYS, DEV_FLOW_STATE_QUERY_KEYS as keys } from './devFlowStateQuery.mjs'
import { BUSINESS_PAGE_SIZE_OPTIONS } from '../../common/utils/pagination.mjs'
import {
  addBusinessChainMapNode,
  expandBusinessChainMap,
  focusBusinessChainMap,
  arrangeAutomaticBusinessChainMap,
  showBusinessChainWhole,
} from '../config/devBusinessChainMap.mjs'

import { CHAIN_RELATION_LAYERS, revealChainLayer } from '../config/devBusinessChainReading.mjs'
import { validArchivePaneParam } from '../config/devNodeArchive.mjs'
import { validDirectoryKind, resolveModelWorkspace, validDirectoryDomain } from '../config/devModelWorkspace.mjs'

export function resolveDevFlowExplorerEntry(params, catalog, library) {
  if (params.size === 1 && params.get('workspace') === 'directory') {
    return { entry: null, nodeDirectory: true }
  }
  if (!params.size || (params.size === 1 && params.get('workspace') === 'guide')) {
    return { entry: null, workspace: 'atlas' }
  }
  if (params.get('workspace') === 'atlas' || [...params.keys()].some((key) => ATLAS_QUERY_KEYS.includes(key))) {
    const stage = tasks.fulfillment_flow.find((item) => item.stage === params.get(keys.roleStage))
    if ((params.has('workspace') && params.get('workspace') !== 'atlas') ||
        [...params.keys()].some((key) => (key !== 'workspace' && !ATLAS_QUERY_KEYS.includes(key)) || params.getAll(key).length !== 1 || !params.get(key)) ||
        (params.has(keys.roleStage) && !stage) ||
        (params.has(keys.handling) && (!stage || params.get(keys.handling) !== '1' ||
          (params.has(keys.exception) && !stage.handling.guides.includes(params.get(keys.exception))) ||
          (params.has(keys.exceptionOrigin) && params.get(keys.exceptionOrigin) !== stage.stage))) ||
        (params.has(keys.roleSubstep) && !stage?.subflow?.nodes.some((node) => node.key === params.get(keys.roleSubstep))) ||
        (!params.has(keys.exception) && [keys.exceptionOrigin, keys.exceptionDecision, keys.exceptionStep].some((key) => params.has(key)))) {
      return { error: '履约环节或异常入口无效，请重新选择。', workspace: 'atlas' }
    }
    return { entry: null, workspace: 'atlas', atlasChain: stage?.business_chain }
  }
  if (params.has('workspace')) {
    return resolveModelWorkspace(params, catalog)
  }
  if (params.has('scene')) {
    if (
      (params.has('plan') && !/^[a-f0-9]{64}$/u.test(params.get('plan'))) ||
      (params.has('run') &&
        (!params.has('plan') || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(params.get('run')))) ||
      [...params.keys()].some((key) =>
        !['scene', 'stage', 'at', 'display', 'plan', 'run'].includes(key) || params.getAll(key).length !== 1)
    ) {
      return { error: '场景入口无效，请重新选择。' }
    }
    return { entry: null, scene: true }
  }
  if (params.get('library') === 'all') {
    if ((params.has('list') && !['table', 'cards'].includes(params.get('list'))) ||
      (params.has('pane') && !validArchivePaneParam(params.get('pane'))) ||
      (params.has('domain') && !validDirectoryDomain(params.get('domain'))) ||
      (params.has('kind') && !validDirectoryKind(params.get('kind'))) ||
      (params.has('pageSize') && !BUSINESS_PAGE_SIZE_OPTIONS.some((size) => String(size) === params.get('pageSize'))) ||
      [...params.keys()].some((key) => !['library', 'chain', 'node', 'q', 'page', 'pageSize', 'type', 'role', 'kind', 'list', 'domain', 'pane'].includes(key) || params.getAll(key).length !== 1)) {
      return { error: '建模目录入口无效，请重新选择。' }
    }
    return { entry: null, nodeDirectory: true }
  }
  if (params.size === 1 && params.has('focus')) {
    const key = params.get('focus')
    const node = library?.byId.get(key) || library?.byId.get(`node:${key}`)
    return node ? { entry: { chainKey: node.chainKey, nodeId: node.id } } : { error: '找不到这个业务节点，请从建模目录重新选择。' }
  }
  if (params.size === 1 && params.get('chain') === 'all') return { entry: { chainKey: 'all' } }
  for (const key of params.keys()) {
    if (!['chain', 'node', 'layer'].includes(key) || params.getAll(key).length !== 1) {
      return { error: '此链接无法打开，请重新选择业务场景。' }
    }
  }
  const chain = catalog.businessChains.find(
    (item) => item.key === params.get('chain')
  )
  if (!chain) return { error: '找不到这条业务链路，请重新选择。' }
  const nodeKey = params.get('node')
  if (params.has('node') && !chain.nodes.some((node) => node.key === nodeKey)) {
    return { error: '这个节点不属于所选链路，请重新选择。' }
  }
  const layer = params.get('layer')
  if (layer !== null && !CHAIN_RELATION_LAYERS.some(({ value }) => value === layer)) {
    return { error: '找不到这个关系图层，请重新选择。' }
  }
  return { entry: { chainKey: chain.key, nodeKey, ...(layer && { layer }) } }
}

export function applyDevFlowExplorerEntry(draft, library, entry, preferredMode) {
  const { relationLayer: savedLayer, ...presentation } = draft.presentation || {}
  const source = entry.nodeId || entry.nodeKey ? library.byId.get(entry.nodeId || `node:${entry.nodeKey}`) : null
  const node = source && library.byId.get(source.representedBy || source.id)
  if (!node || entry.layer) {
    const overview = entry.chainKey === 'all'
    const { mode } = presentation
    const requested = entry.layer ?? (draft.map?.chainKey === entry.chainKey ? savedLayer : undefined)
    const relationLayer = node ? revealChainLayer(requested, library.byId.get(node.splitInto?.[0] || node.id), library) : requested
    const readingMode = node ? 'all' : preferredMode ?? (overview ? 'overview' : !mode || mode === 'overview' ? 'all' : mode)
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, entry.chainKey), library, readingMode)
    return {
      ...next,
      presentation: {
        ...presentation,
        mode: readingMode,
        ...(relationLayer ? { relationLayer } : {}),
      },
    }
  }
  const ids = node.splitInto || [node.id]
  let next = focusBusinessChainMap(draft, library, ids[0], 'all')
  for (const id of ids.slice(1)) {
    next = expandBusinessChainMap(
      addBusinessChainMapNode(next, library, id),
      library,
      id
    )
  }
  return {
    ...next,
    map: { ...next.map, chainKey: entry.chainKey },
    presentation: { ...presentation, mode: 'all' },
  }
}
