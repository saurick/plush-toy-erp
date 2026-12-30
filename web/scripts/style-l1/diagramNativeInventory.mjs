import { readFileSync, readdirSync } from 'node:fs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { integrationOperations, operationDiagram } from '../../src/dev-workbench/config/devIntegrationOperations.mjs'
import { buildIntegrationERD, layoutRequestSequence } from '../../src/dev-workbench/config/devIntegrationArchitecture.mjs'
import { buildIntegrationChainDiagram, PURCHASE_INTEGRATION_CHAIN } from '../../src/dev-workbench/config/devIntegrationChainDiagrams.mjs'
import { buildIntegrationSystemDiagram, INTEGRATION_SYSTEM_VIEWS } from '../../src/dev-workbench/config/devIntegrationSystemViews.mjs'
import { renderIntegrationArchitectureSvg } from '../../src/dev-workbench/config/devIntegrationArchitectureSvg.mjs'
import { DEV_SYSTEM_ARCHITECTURE_SECTIONS, FULL_ARCHITECTURE_READING } from '../../src/dev-workbench/config/devSystemArchitecture.mjs'
import { DEV_PROJECT_GRAPH_EXAMPLES } from '../../src/dev-workbench/config/devRelationshipPerspectives.mjs'
import { buildProjectGraph, projectGraphConnections, projectGraphEdgeKey } from '../../src/dev-workbench/config/devProjectGraph.mjs'
import { layoutProjectGraph } from '../../src/dev-workbench/config/devProjectGraphLayout.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from '../../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from '../../src/dev-workbench/config/devBusinessChainMap.mjs'
import { CHAIN_READING_LAYERS, CHAIN_RELATION_LAYERS, businessChainReadingLabel } from '../../src/dev-workbench/config/devBusinessChainReading.mjs'
import { projectBusinessChainDrawing, singleChainDrawing } from '../../src/dev-workbench/config/devBusinessChainNotation.mjs'
import { routeBusinessChainEdges, orientBusinessChainPoint, CHAIN_DESIGN_NODE_SIZE } from '../../src/dev-workbench/config/devBusinessChainDesignView.mjs'

export function architectureDiagrams() {
  const dictionary = new URL('../../../server/docs/database/', import.meta.url)
  const docs = Object.fromEntries(readdirSync(dictionary).filter((name) => name.endsWith('.md'))
    .map((name) => [`server/docs/database/${name}`, readFileSync(new URL(name, dictionary), 'utf8')]))
  const result = []
  const add = (key, diagram) => {
    for (const [direction, layout] of Object.entries(diagram.layouts || { fixed: diagram })) {
      const data = { ...diagram, ...layout }
      result.push({ key: `${key}/${direction}`, data })
    }
  }
  for (const { key } of catalog.businessChains) {
    for (const type of ['entities', 'lineage']) {
      const diagram = key === PURCHASE_INTEGRATION_CHAIN && type === 'entities'
        ? buildIntegrationERD(docs)
        : buildIntegrationChainDiagram(key, type, docs)
      add(`${type}/${key}`, diagram)
    }
  }
  for (const op of integrationOperations) {
    const sequence = operationDiagram(op)
    add(op.diagram ? 'sequence' : `sequence/${op.rpc}`, sequence)
    add(`sequence-compact/${op.rpc}`, layoutRequestSequence(sequence, true))
  }
  for (const { value } of INTEGRATION_SYSTEM_VIEWS) add(`system/${value}`, buildIntegrationSystemDiagram(value))
  return result
}

export function architectureCases() {
  return architectureDiagrams().map(({ key, data }) => ({
    key,
    svg: renderIntegrationArchitectureSvg(data),
    offset: data.offset || 0,
    nodes: data.nodes?.map(({ x, y, width, height }) => [x, y, x + width, y + height]) || [],
    count: data.relations?.length ?? data.messages.length,
  }))
}

export function projectCases() {
  const result = []
  const graphs = [
    ...Object.entries(DEV_PROJECT_GRAPH_EXAMPLES),
    ...DEV_SYSTEM_ARCHITECTURE_SECTIONS.map((data) => [`architecture/${data.id}`, { ...data, directed: true }]),
  ]
  for (const [key, item] of graphs) {
    for (const references of item.referenceEdge ? [false, true] : [false]) {
      const graph = DEV_PROJECT_GRAPH_EXAMPLES[key]
        ? buildProjectGraph(key, { references })
        : { ...item, connections: projectGraphConnections(item, FULL_ARCHITECTURE_READING) }
      for (const direction of ['LR', 'TB']) {
        for (const width of [360, 1200]) {
          const layout = layoutProjectGraph(graph, key, width, direction)
          const edges = graph.edges.map((item) => {
            const id = projectGraphEdgeKey(item)
            const { path, label, labelWidth, leader } = layout.edges[id]
            const half = (labelWidth || [...(item.label || '')].length * 12) / 2
            return {
              id,
              d: path,
              continuation: layout.edges[id].continuation,
              text: item.label,
              marker: [0, graph.directed ? 7.1 : 0],
              label: label && item.label ? [label[0] - half, label[1] - 11, label[0] + half, label[1] + 11] : null,
              placement: leader && 'callout',
              leader,
            }
          })
          result.push({
            key: ['project', key, references, direction, width].join('/'),
            canvas: { graph, exampleKey: key, direction, width },
            nodes: Object.values(layout.nodes).map(({ x, y, width, height }) => [x - width / 2, y - height / 2, x + width / 2, y + height / 2]),
            edges,
            labels: edges.filter((e) => e.label).length,
          })
        }
      }
    }
  }
  return result
}

export function chainCases() {
  const library = buildBusinessChainDesignLibrary(catalog)
  const cases = []
  for (const key of ['all', ...catalog.businessChains.map((item) => item.key)]) {
    for (const layout of ['flow', 'lanes']) {
      for (const mode of key === 'all' ? ['overview', 'mainline', 'all'] : ['mainline', 'all']) {
        const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
        draft.presentation = { ...draft.presentation, layout }
        const all = CHAIN_READING_LAYERS.map((l) => l.value)
        const scopes = key === 'all'
          ? [{ layers: ['mainline'] }, { layers: all }]
          : CHAIN_RELATION_LAYERS.map(({ value }) => ({ layers: all, relationLayer: value }))
        for (const { layers, relationLayer } of scopes) {
          const graph = relationLayer ? singleChainDrawing(draft, library, mode, relationLayer)
            : projectBusinessChainMap(draft, library, mode, { automaticLayout: true })
          for (const direction of ['LR', 'TB']) {
            const view = projectBusinessChainDrawing(graph, library, { scope: 'whole', mode, layout, layers, direction })
            const routes = routeBusinessChainEdges(view, direction)
            const size = view.nodeSize || CHAIN_DESIGN_NODE_SIZE
            cases.push({
              key: ['chain', key, mode, layout, direction, relationLayer ?? layers.length].join('/'),
              canvas: { chainKey: key, layout, mode, direction, layers, relationLayer },
              scopeEmpty: layers.length === 1 && !view.nodes.length && !routes.length,
              cards: view.nodes.map((node) => ({ id: node.id, ...orientBusinessChainPoint(node, direction, size), ...size })),
              routes: routes.map((edge) => ({
                key: edge.key,
                kind: edge.kind,
                from: edge.from,
                to: edge.to,
                d: edge.d,
                continuation: edge.continuation,
                segments: edge.segments,
                label: businessChainReadingLabel(edge, key === 'all' ? null : library).caption,
                loopDirection: edge.loopDirection,
                branchLabel: edge.branchLabel,
              })),
            })
          }
        }
      }
    }
  }
  return cases
}
