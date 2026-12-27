import { BUSINESS_PAGE_SIZE_OPTIONS } from '../../common/utils/pagination.mjs'
import {
  addBusinessChainMapNode,
  expandBusinessChainMap,
  focusBusinessChainMap,
  arrangeAutomaticBusinessChainMap,
  showBusinessChainWhole,
} from '../config/devBusinessChainMap.mjs'

import { validArchivePaneParam } from '../config/devNodeArchive.mjs'
import { validDirectoryKind, resolveModelWorkspace, validDirectoryDomain } from '../config/devModelWorkspace.mjs'

export function resolveDevFlowExplorerEntry(params, catalog, library) {
  if (params.has('workspace')) return resolveModelWorkspace(params, catalog)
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
    if (!['chain', 'node'].includes(key) || params.getAll(key).length !== 1) {
      return { error: '此链接无法打开，请重新选择业务场景。' }
    }
  }
  if (!params.size) return { entry: null }
  const chain = catalog.businessChains.find(
    (item) => item.key === params.get('chain')
  )
  if (!chain) return { error: '找不到这条业务链路，请重新选择。' }
  const nodeKey = params.get('node')
  if (params.has('node') && !chain.nodes.some((node) => node.key === nodeKey)) {
    return { error: '这个节点不属于所选链路，请重新选择。' }
  }
  return { entry: { chainKey: chain.key, nodeKey } }
}

export function applyDevFlowExplorerEntry(draft, library, entry, preferredMode) {
  if (!entry.nodeKey && !entry.nodeId) {
    const overview = entry.chainKey === 'all'
    const presentation = draft.presentation || {}
    const { mode } = presentation
    const readingMode = preferredMode ?? (overview ? 'overview' : !mode || mode === 'overview' ? 'all' : mode)
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, entry.chainKey), library, readingMode)
    return {
      ...next,
      presentation: {
        ...presentation,
        mode: readingMode,
      },
    }
  }
  const source = library.byId.get(entry.nodeId || `node:${entry.nodeKey}`)
  const node = library.byId.get(source.representedBy || source.id)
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
    presentation: { ...draft.presentation, mode: 'all' },
  }
}
