import { businessChainBaseLayer } from '../config/devBusinessChainReading.mjs'
import { modelAction } from '../config/devBusinessModeling.mjs'
import {
  addBusinessChainMapNode,
  expandBusinessChainMap,
  focusBusinessChainMap,
  arrangeAutomaticBusinessChainMap,
  showBusinessChainWhole,
} from '../config/devBusinessChainMap.mjs'

export const DEV_FLOW_EXPLORER_VERIFICATION_KEYS = Object.freeze({
  step: 'step',
  panel: 'panel',
  batch: 'batch',
})

export const NODE_DIRECTORY_PAGE_SIZES = [12, 24, 48]

export function resolveDevFlowExplorerEntry(params, catalog, library) {
  const { step, panel, batch } = DEV_FLOW_EXPLORER_VERIFICATION_KEYS
  if (params.has('model')) {
    const chain = catalog.businessChains.find(({ key }) => key === params.get('model'))
    const ref = params.get('ref')
    if (!chain || (params.has('ref') && !modelAction(library, ref)) ||
      [...params.keys()].some((key) => !['model', 'ref'].includes(key) || params.getAll(key).length !== 1)) {
      return { error: '组合入口已失效，请重新选择链路或动作。' }
    }
    return { modeling: { chain, ref } }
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
    if ((params.has('list') && params.get('list') !== 'table') ||
      (params.has('pageSize') && !NODE_DIRECTORY_PAGE_SIZES.some((size) => String(size) === params.get('pageSize'))) ||
      [...params.keys()].some((key) => !['library', 'chain', 'node', 'q', 'page', 'pageSize', 'type', 'role', 'list'].includes(key) || params.getAll(key).length !== 1)) {
      return { error: '节点库入口无效，请重新选择。' }
    }
    return { entry: null, nodeDirectory: true }
  }
  if (params.size === 1 && params.has('focus')) {
    const key = params.get('focus')
    const node = library?.byId.get(key) || library?.byId.get(`node:${key}`)
    return node ? { entry: { chainKey: node.chainKey, nodeId: node.id } } : { error: '找不到这个业务节点，请从标准节点库重新选择。' }
  }
  if (params.size === 1 && params.get('chain') === 'all') return { entry: { chainKey: 'all' } }
  for (const key of params.keys()) {
    if (!['chain', 'node', step, panel, batch].includes(key) || params.getAll(key).length !== 1) {
      return { error: '此链接无法打开，请重新选择业务场景。' }
    }
  }
  if (!params.size) return { entry: null }
  const chain = catalog.businessChains.find(
    (item) => item.key === params.get('chain')
  )
  if (!chain) return { error: '找不到这条业务链路，请重新选择。' }
  if (params.has(step) || params.has(panel) || params.has(batch)) {
    const action = chain.steps.find(({ key }) => key === params.get(step))
    if (!action || params.has('node')) {
      return { error: '这个核验动作不属于所选链路，请重新选择。' }
    }
    return { entry: null, verification: { chain, action } }
  }
  const nodeKey = params.get('node')
  if (params.has('node') && !chain.nodes.some((node) => node.key === nodeKey)) {
    return { error: '这个节点不属于所选链路，请重新选择。' }
  }
  return { entry: { chainKey: chain.key, nodeKey } }
}

export function applyDevFlowExplorerEntry(draft, library, entry, preferredMode) {
  if (!entry.nodeKey && !entry.nodeId) {
    const overview = entry.chainKey === 'all'
    const { mode, layers } = draft.presentation || {}
    const readingMode = preferredMode ?? (overview ? 'overview' : !mode || mode === 'overview' ? 'all' : mode)
    const nextLayers = overview || mode !== 'overview' || draft.map?.chainKey === entry.chainKey ? layers : undefined
    const baseLayer = overview ? 'mainline' : businessChainBaseLayer(library.chainDefinitions.get(entry.chainKey))
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, entry.chainKey), library, readingMode)
    return {
      ...next,
      presentation: {
        ...draft.presentation,
        mode: readingMode,
        layers: nextLayers?.length ? [...new Set([...nextLayers, baseLayer])] : nextLayers,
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
