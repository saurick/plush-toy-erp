import {
  CHAIN_DESIGN_NODE_SIZE,
  businessChainNeighbors,
  businessChainPathKey,
  expandBusinessChainView,
  isBusinessChainStep,
  layoutBusinessChainDraft,
  projectBusinessChainDraft,
} from './devBusinessChainDesignView.mjs'
import { arrangeBusinessChainOverview, arrangeBusinessChainReading, businessChainOverviewMainRelations, businessChainOverviewPositions, businessChainRelationLayer, DEFAULT_BUSINESS_CHAIN_LAYOUT } from './devBusinessChainReading.mjs'

const pair = ({ from, to }) => JSON.stringify([from, to])
const unique = (values) => [...new Set(values)]
export const isSplitGroup = (node) =>
  !node.representedBy && Boolean(node.splitInto?.length || node.type === 'group')
const currentNodes = (library) =>
  library.nodes.filter((node) => !node.representedBy && !isSplitGroup(node))
const wholeScopeIds = (library, chainKey) =>
  currentNodes(library)
    .filter((node) => chainKey === 'all' || node.chainKey === chainKey)
    .map(({ id }) => id)
const visibleChains = (map, library) =>
  unique(map.visibleIds.map((id) => library.byId.get(id).chainKey))
const focusPositionsById = (map) =>
  new Map(map.focusPositions.map((position) => [position.id, position]))

function withFocusPositions(draft, positions) {
  return {
    ...draft,
    map: {
      ...draft.map,
      focusPositions: [...positions].map(([id, { x, y }]) => ({ id, x, y })),
    },
  }
}

export function businessChainMapState(draft, library) {
  if (draft.map) return draft.map
  const chains = unique(
    draft.nodes.map(({ id }) => library.byId.get(id).chainKey)
  )
  return {
    scope: 'local',
    chainKey: chains.length === 1 ? chains[0] : 'all',
    focusId: draft.nodes[0]?.id || null,
    visibleIds: draft.nodes.map(({ id }) => id),
    expandedNodes: [],
    summaries: [],
  }
}

// Reading scope and cached coordinates are separate: hiding a region never discards its layout.
export function businessChainMapScope(draft, library) {
  const map = businessChainMapState(draft, library)
  const visible = new Set(map.visibleIds)
  return {
    ...draft,
    nodes: draft.nodes.filter(({ id }) => visible.has(id)),
    edges: draft.edges.filter(
      ({ from, to }) => visible.has(from) && visible.has(to)
    ),
  }
}

function freePosition(nodes, preferred) {
  const { x } = preferred
  let { y } = preferred
  const occupied = (candidate) =>
    nodes.some(
      (node) => Math.abs(node.x - x) < 216 && Math.abs(node.y - candidate) < 120
    )
  while (occupied(y)) y += 144
  return { x, y }
}

function mergeRegion(draft, region, map) {
  const nodes = new Map(draft.nodes.map((node) => [node.id, node]))
  const edges = new Map(draft.edges.map((edge) => [pair(edge), edge]))
  for (const node of region.nodes) {
    if (!nodes.has(node.id)) {
      nodes.set(node.id, {
        ...node,
        ...(node.manual
          ? {}
          : freePosition([...nodes.values()], node)),
      })
    }
  }
  for (const edge of region.edges) edges.set(pair(edge), edge)
  return {
    ...draft,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    map,
  }
}

export function showBusinessChainWhole(
  draft,
  library,
  chainKey = businessChainMapState(draft, library).chainKey
) {
  const ids = new Set(wholeScopeIds(library, chainKey))
  const region = layoutBusinessChainDraft(
    {
      nodes: [...ids].map((id) => ({ id, x: 0, y: 0 })),
      edges: library.explorationRelations
        .filter(({ from, to }) => ids.has(from) && ids.has(to))
        .map(({ from, to }) => ({ from, to, kind: 'known' })),
    },
    library
  )
  const map = { ...businessChainMapState(draft, library) }
  delete map.focusPositions
  return ensureBusinessChainMapLayout(
    mergeRegion(draft, region, {
      ...map,
      scope: 'whole',
      chainKey,
      focusId: null,
      visibleIds: [...ids],
    }),
    library
  )
}

export function addBusinessChainMapNode(draft, library, id) {
  const map = businessChainMapState(draft, library)
  const cached = draft.nodes.find((node) => node.id === id)
  const adjacent = [...library.explorationRelations, ...library.relations].find(
    (edge) =>
      (edge.from === id && map.visibleIds.includes(edge.to)) ||
      (edge.to === id && map.visibleIds.includes(edge.from))
  )
  const anchor =
    adjacent &&
    draft.nodes.find(
      (node) => node.id === (adjacent.from === id ? adjacent.to : adjacent.from)
    )
  const automatic = anchor
    ? { x: anchor.x + (adjacent.from === id ? -252 : 252), y: anchor.y }
    : {
        x: 536 + (map.visibleIds.length % 3) * 252,
        y: 192 + Math.floor(map.visibleIds.length / 3) * 144,
      }
  const next = mergeRegion(
    draft,
    {
      nodes: [cached || { id, ...automatic }],
      edges: [],
    },
    {
      ...map,
      scope: 'local',
      chainKey: map.visibleIds.length
        ? map.chainKey === library.byId.get(id).chainKey
          ? map.chainKey
          : 'all'
        : library.byId.get(id).chainKey,
      focusId: id,
      visibleIds: unique([...map.visibleIds, id]),
    }
  )
  return ensureBusinessChainMapLayout(next, library)
}

export function focusBusinessChainMap(
  draft,
  library,
  id,
  mode = draft.presentation?.mode ?? 'mainline'
) {
  const readingMode = mode === 'overview' ? 'all' : mode
  const map = { ...businessChainMapState(draft, library) }
  delete map.focusPositions
  const root = draft.nodes.find((node) => node.id === id) || {
    id,
    x: 536,
    y: 192,
  }
  const next = {
    ...draft,
    ...(mode === 'overview' ? { presentation: { ...draft.presentation, mode: readingMode } } : {}),
    map: {
      ...map,
      scope: 'local',
      chainKey: map.visibleIds.includes(id) ? map.chainKey : library.byId.get(id).chainKey,
      focusId: id,
      visibleIds: [id],
      expandedNodes: unique([...map.expandedNodes, id]),
    },
  }
  if (!draft.nodes.some((node) => node.id === id)) {
    next.nodes = [...draft.nodes, root]
  }
  const focused = expandBusinessChainMap(next, library, id, 'both')
  const graph = projectBusinessChainMap(focused, library, readingMode)
  const positions = arrangeBusinessChainReading(graph, library, draft.presentation?.layout)
  return extendFocusPositions(withFocusPositions(focused, positions), library)
}

export function expandBusinessChainMap(
  draft,
  library,
  id,
  direction = 'both',
  targetId = null
) {
  const map = businessChainMapState(draft, library)
  const region = expandBusinessChainView(
    businessChainMapScope(draft, library),
    library,
    id,
    direction,
    targetId
  )
  return ensureBusinessChainMapLayout(
    mergeRegion(draft, region, {
      ...map,
      visibleIds: region.nodes.map((node) => node.id),
    }),
    library
  )
}

// 只补出点选的目标。跨越多步的引用没有直接连线，按目标自身的局部范围查看。
export function revealBusinessChainNode(draft, library, originId, targetId) {
  const map = businessChainMapState(draft, library)
  const loaded = map.visibleIds.includes(targetId)
  if (!loaded) {
    const adjacent = ['upstream', 'downstream'].some((side) =>
      businessChainNeighbors(library, originId, side).some(({ from, to }) => (side === 'upstream' ? from : to) === targetId)
    )
    if (!adjacent) return focusBusinessChainMap(draft, library, targetId)
  }
  const next = loaded ? draft : expandBusinessChainMap(draft, library, originId, 'both', targetId)
  return { ...next, map: { ...next.map, expandedNodes: unique([...map.expandedNodes, targetId]) } }
}

function detailedRegion(draft, library, loadedOnly = false) {
  const scope = businessChainMapScope(draft, library)
  const ids = new Set(scope.nodes.map(({ id }) => id))
  const steps = new Set(
    scope.nodes
      .filter(({ id }) => isBusinessChainStep(library.byId.get(id)))
      .map(({ id }) => id)
  )
  const edges = new Map(scope.edges.map((edge) => [pair(edge), edge]))
  const loadedEdges = loadedOnly ? new Set(draft.edges.map(pair)) : null
  // Include the selected steps' immediate documents and the original paths behind condensed edges.
  for (const edge of scope.edges) {
    const paths = library.byPair.get(pair(edge))?.paths
    if (!paths?.length) continue
    if (loadedEdges && paths.flat().some((part) => !loadedEdges.has(pair(part)))) {
      continue
    }
    edges.delete(pair(edge))
    for (const part of paths.flat()) {
      ids.add(part.from)
      ids.add(part.to)
      edges.set(pair(part), { from: part.from, to: part.to, kind: 'known' })
    }
  }
  for (const edge of library.explorationRelations) {
    if (loadedEdges && !loadedEdges.has(pair(edge))) continue
    const from = library.byId.get(edge.from)
    const to = library.byId.get(edge.to)
    if (
      (steps.has(edge.from) &&
        !isBusinessChainStep(to) &&
        !to.splitInto &&
        !to.representedBy) ||
      (steps.has(edge.to) &&
        !isBusinessChainStep(from) &&
        !from.splitInto &&
        !from.representedBy)
    ) {
      ids.add(edge.from)
      ids.add(edge.to)
      edges.set(pair(edge), { from: edge.from, to: edge.to, kind: 'known' })
    }
  }
  return {
    ...scope,
    nodes: [...ids].map((id) => draft.nodes.find((node) => node.id === id) || { id, x: 32, y: 48 }),
    edges: [...edges.values()],
  }
}

export function ensureBusinessChainMapLayout(draft, library) {
  const map = businessChainMapState(draft, library)
  const detail = detailedRegion(draft, library)
  const existing = new Set(draft.nodes.map(({ id }) => id))
  const region = {
    ...detail,
    nodes: detail.nodes.map((node) => {
      if (existing.has(node.id)) return node
      const edge = detail.edges.find(
        (edge) =>
          [edge.from, edge.to].includes(node.id) &&
          existing.has(edge.from === node.id ? edge.to : edge.from)
      )
      const anchor =
        edge &&
        draft.nodes.find(
          ({ id }) => id === (edge.from === node.id ? edge.to : edge.from)
        )
      return {
        ...node,
        x: anchor ? anchor.x : node.x,
        y: anchor ? anchor.y + 144 : node.y,
      }
    }),
  }
  const next = mergeRegion(draft, region, map)
  const summaries = new Map(map.summaries.map((node) => [node.id, node]))
  const overviewPositions = businessChainOverviewPositions(library.overview)
  const chainKeys = visibleChains(map, library)
  for (const key of chainKeys) {
    if (summaries.has(key)) continue
    const index = library.chains.findIndex((chain) => chain.value === key)
    summaries.set(key, {
      id: key,
      ...(overviewPositions.get(`map:${key}`) || { x: 32 + (index % 3) * 300, y: 48 + Math.floor(index / 3) * 180 }),
    })
  }
  const laidOut = { ...next, map: { ...map, summaries: [...summaries.values()] } }
  return map.focusPositions ? extendFocusPositions(laidOut, library) : laidOut
}

function projectVisibleBusinessChainMap(draft, library, map, mode, overviewView) {
  // Only scope actions load related objects; changing detail never adds unsaved graph content.
  const region = detailedRegion(draft, library, true)
  const wholeDetail = map.scope === 'whole' && map.chainKey === 'all' && mode !== 'overview'
  const salesScope = map.scope === 'whole' && map.chainKey === 'sales_to_production'
  const raw = projectBusinessChainDraft(
    region,
    library,
    mode === 'all' ? 'all' : 'mainline',
    map.expandedNodes
  )
  if (wholeDetail) {
    return { ...projectSalesAcceptance(raw, library, true), wholeDetail: true, salesAcceptance: false }
  }
  const graph = salesScope ? projectSalesAcceptance(raw, library) : raw
  if (mode !== 'overview') return graph
  const chains = visibleChains(map, library)
  const summaries = chains.map((key, index) => ({
    ...(map.summaries.find((node) => node.id === key) || {
      x: 32 + (index % 3) * 300,
      y: 48 + Math.floor(index / 3) * 180,
    }),
    id: `map:${key}`,
    chainKey: key,
    summary: true,
    label: library.chains.find((chain) => chain.value === key).label,
    domain: library.nodes.find((node) => node.chainKey === key)?.domain,
    count: salesScope ? graph.nodes.filter(({ id }) => library.byId.get(id).chainKey === key && isBusinessChainStep(library.byId.get(id))).length : map.visibleIds.filter(
      (id) =>
        library.byId.get(id).chainKey === key &&
        isBusinessChainStep(library.byId.get(id))
    ).length,
  }))
  const overviewRelations = map.scope !== 'whole' || map.chainKey !== 'all'
    ? []
    : !overviewView || overviewView === 'main'
      ? businessChainOverviewMainRelations(library.overview)
      : library.overview.relations.filter((edge) => overviewView === 'all' || businessChainRelationLayer(edge) === overviewView)
  return {
    nodes: summaries,
    edges: overviewRelations
      .filter((edge) => chains.includes(edge.fromChainKey) && chains.includes(edge.toChainKey))
      .map((edge) => {
        const layer = businessChainRelationLayer(edge)
        return {
          key: edge.key,
          from: `map:${edge.fromChainKey}`,
          to: `map:${edge.toChainKey}`,
          kind: ['exception', 'correction'].includes(layer) ? layer : 'known',
          paths: [],
          overview: edge,
          readingLabel: overviewView ? edge.readingLabel || '' : '',
        }
      }),
    ...(summaries.length === 1 && summaries[0].chainKey === map.chainKey ? { scopeSummary: summaries[0] } : {}),
  }
}

// 目录只需要默认明细的节点身份，和画布共用变体归并顺序，不执行布局和走线。
export function defaultChainCanvasTargets(library) {
  return projectSalesAcceptanceNodes(currentNodes(library), library, true).visibleId
}

function projectSalesAcceptanceNodes(items, library, autoLayout) {
  const definitions = new Set(library.salesAcceptanceVariants.map(({ key }) => key))
  const groups = new Map()
  const visibleId = new Map()
  const nodes = []
  for (const node of items) {
    const item = library.byId.get(node.id)
    const definition = item?.processNode?.definitionKey
    if (!definitions.has(definition)) {
      nodes.push(node)
      visibleId.set(node.id, node.id)
      continue
    }
    // A shared card preserves the command and responsibility. Its original IDs retain each variant's ports.
    const display = { ...item.source }
    delete display.ports
    const key = JSON.stringify([node.manual && !autoLayout ? node.id : item.chainKey, display, item.roles, item.domain, item.entry, item.terminal, item.exception])
    let group = groups.get(key)
    if (!group) {
      group = { ...node, sourceIds: [] }
      groups.set(key, group)
      nodes.push(group)
    }
    group.sourceIds.push(node.id)
    visibleId.set(node.id, group.id)
  }
  return { groups, visibleId, nodes }
}

// Only the whole-chain reading combines variants. Draft IDs, edits and source paths stay concrete.
function projectSalesAcceptance(graph, library, autoLayout = false) {
  const { groups, visibleId, nodes } = projectSalesAcceptanceNodes(graph.nodes, library, autoLayout)
  const edges = new Map()
  for (const edge of graph.edges) {
    const from = visibleId.get(edge.from)
    const to = visibleId.get(edge.to)
    if (!from || !to) continue
    const key = businessChainPathKey(from, to, edge.kind, edge.dependency, edge.branchLabel)
    const current = edges.get(key)
    if (current) current.paths.push(...edge.paths)
    else edges.set(key, { ...edge, from, to, key, paths: [...edge.paths] })
  }
  const visibleEdges = [...edges.values()]
  for (const node of groups.values()) {
    if (node.sourceIds.length < 2) continue
    const exits = visibleEdges.filter((edge) => edge.from === node.id && edge.kind === 'known' && library.byId.get(edge.to).processNode)
    if (exits.length < 2) continue
    for (const edge of exits) {
      const sources = new Set(edge.paths.map((path) => library.byId.get(path[0].from).processNode?.definitionKey))
      if (sources.size === 1) {
        edge.readingLabel = library.salesAcceptanceVariants.find(({ key }) => sources.has(key))?.readingLabel
      }
    }
  }
  return { ...graph, nodes, edges: visibleEdges, visibleId, salesAcceptance: true }
}

export function projectBusinessChainMap(draft, library, mode = 'mainline', { automaticLayout = false, overviewView } = {}) {
  const map = businessChainMapState(draft, library)
  const graph = projectVisibleBusinessChainMap(draft, library, map, mode, overviewView)
  if (mode === 'overview' && map.scope === 'whole' && map.chainKey === 'all') {
    return arrangeBusinessChainOverview(graph, library.overview)
  }
  const readingWholeChain = automaticLayout && map.scope === 'whole' && map.chainKey !== 'all' && mode !== 'overview'
  const layout = draft.presentation?.layout ?? (readingWholeChain ? DEFAULT_BUSINESS_CHAIN_LAYOUT : undefined)
  if (layout && (readingWholeChain || graph.salesAcceptance) && !draft.nodes.some((node) => node.manual && map.visibleIds.includes(node.id))) {
    // Use the finest graph as the coordinate source across granularities, including restored views.
    const full = mode === 'all' ? graph : projectVisibleBusinessChainMap(draft, library, map, 'all')
    const positions = arrangeBusinessChainReading(full, library, layout)
    return { ...graph, nodes: graph.nodes.map((node) => ({ ...node, ...positions.get(node.id) })) }
  }
  const focus = map.focusPositions && focusPositionsById(map)
  const nodes = focus ? graph.nodes.map((node) => ({ ...node, ...focus.get(node.id) })) : graph.nodes
  // 恢复旧阅读位置时，完全盖住的卡片没有可用接点。只重排当前投影，保留保存的人工位置。
  const { width, height } = CHAIN_DESIGN_NODE_SIZE
  if (automaticLayout && nodes.some((node) => node.manual && nodes.some((other) =>
    other.id !== node.id && Math.abs(node.x - other.x) < width && Math.abs(node.y - other.y) < height))) {
    const positions = arrangeBusinessChainReading(graph, library, layout)
    return {
      ...graph,
      adjustedOverlap: true,
      nodes: nodes.map(({ manual: _manual, ...node }) => ({ ...node, ...positions.get(node.id) })),
    }
  }
  return focus ? { ...graph, nodes } : graph
}

function extendFocusPositions(draft, library) {
  const { map } = draft
  const positions = focusPositionsById(map)
  const { nodes, edges } = projectVisibleBusinessChainMap(
    draft,
    library,
    map,
    'all'
  )
  const ids = [
    ...nodes.map(({ id }) => id),
    ...visibleChains(map, library).map((key) => `map:${key}`),
  ]
  const added = ids.filter((id) => !positions.has(id))
  if (!added.length) return draft

  // Also place detail nodes that the current granularity hides, so revealing them never moves existing nodes.
  const occupied = ids.map((id) => positions.get(id)).filter(Boolean)
  for (const id of added) {
    const edge = edges.find(
      ({ from, to }) =>
        (id === to && positions.has(from)) || (id === from && positions.has(to))
    )
    const anchor = edge && positions.get(id === edge.to ? edge.from : edge.to)
    const position = freePosition(
      occupied,
      anchor
        ? { x: anchor.x + (id === edge.to ? 252 : -252), y: anchor.y }
        : { x: 32, y: 48 }
    )
    positions.set(id, position)
    occupied.push(position)
  }
  return withFocusPositions(draft, positions)
}

export function arrangeBusinessChainMap(draft, library, mode, layout = draft.presentation?.layout ?? DEFAULT_BUSINESS_CHAIN_LAYOUT) {
  const map = businessChainMapState(draft, library)
  const graph = projectBusinessChainMap(draft, library, mode === 'overview' ? mode : 'all')
  const positions = arrangeBusinessChainReading(graph, library, layout)
  if (map.focusPositions) {
    return withFocusPositions(
      draft,
      new Map([...focusPositionsById(map), ...positions])
    )
  }
  return {
    ...draft,
    nodes: draft.nodes.map((node) =>
      positions.has(node.id) ? { id: node.id, ...(node.description && { description: node.description }), ...positions.get(node.id) } : node
    ),
    map: {
      ...map,
      summaries: map.summaries.map((node) =>
        positions.has(`map:${node.id}`)
          ? { id: node.id, ...positions.get(`map:${node.id}`) }
          : node
      ),
    },
  }
}

export function arrangeAutomaticBusinessChainMap(draft, library, mode, layout) {
  const visible = new Set(businessChainMapState(draft, library).visibleIds)
  return draft.nodes.some(({ id, manual }) => manual && visible.has(id))
    ? draft : arrangeBusinessChainMap(draft, library, mode, layout)
}

export function parseBusinessChainMap(map, library, ids) {
  if (
    !map ||
    !['local', 'whole'].includes(map.scope) ||
    !['all', ...library.chains.map(({ value }) => value)].includes(
      map.chainKey
    ) ||
    !(map.focusId === null || ids.has(map.focusId))
  ) {
    throw new Error('Invalid map scope')
  }
  const strings = (values, allowed) => {
    if (
      !Array.isArray(values) ||
      new Set(values).size !== values.length ||
      values.some((id) => !allowed.has(id))
    ) {
      throw new Error('Invalid map expansion')
    }
    return [...values]
  }
  const chainKeys = new Set(library.chains.map(({ value }) => value))
  const positions = (items, allowed, allowManual = false) => {
    if (!Array.isArray(items)) {
      throw new Error('Invalid map layout')
    }
    const seen = new Set()
    return items.map(({ id, x, y, manual }) => {
      if (
        !allowed.has(id) ||
        seen.has(id) ||
        ![x, y].every(Number.isFinite) ||
        (manual !== undefined && (!allowManual || typeof manual !== 'boolean'))
      ) {
        throw new Error('Invalid map layout')
      }
      seen.add(id)
      return { id, x, y, ...(manual ? { manual: true } : {}) }
    })
  }
  if (map.focusPositions !== undefined && map.scope !== 'local') {
    throw new Error('Invalid focus layout scope')
  }
  return {
    scope: map.scope,
    chainKey: map.chainKey,
    focusId: map.focusId,
    visibleIds: strings(map.visibleIds, ids),
    expandedNodes: strings(map.expandedNodes, ids),
    summaries: positions(map.summaries, chainKeys, true),
    ...(map.focusPositions !== undefined
      ? {
          focusPositions: positions(
            map.focusPositions,
            new Set([...ids, ...[...chainKeys].map((key) => `map:${key}`)])
          ),
        }
      : {}),
  }
}
