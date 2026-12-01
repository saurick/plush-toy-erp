import { businessChainBaseLayer } from '../config/devBusinessChainReading.mjs'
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

export function resolveDevFlowExplorerEntry(params, catalog) {
  const { step, panel, batch } = DEV_FLOW_EXPLORER_VERIFICATION_KEYS
  if (params.size === 1 && params.get('new') === 'blank') return { entry: null, startBlank: true }
  if (params.size === 1 && params.get('library') === 'all') return { entry: { openLibrary: true } }
  if (params.size === 1 && params.get('view') === 'design') return { entry: null, startDesign: true }
  for (const key of params.keys()) {
    if (!['chain', 'node', step, panel, batch].includes(key) || params.getAll(key).length !== 1) {
      return { error: '探索入口无效，请从「业务链路」重新选择。' }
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

export function applyDevFlowExplorerEntry(draft, library, entry) {
  if (!entry.nodeKey) {
    const baseLayer = businessChainBaseLayer(library.chainDefinitions.get(entry.chainKey))
    const { mode, layout = 'flow', layers = ['mainline'] } = draft.presentation || {}
    const readingMode = !mode || mode === 'overview' ? 'mainline' : mode
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, entry.chainKey), library, readingMode, layout)
    return {
      ...next,
      presentation: {
        ...draft.presentation,
        mode: readingMode,
        layers: [...new Set([...layers, baseLayer])],
      },
    }
  }
  const source = library.byId.get(`node:${entry.nodeKey}`)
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
