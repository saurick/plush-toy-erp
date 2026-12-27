import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Remarkable } from 'remarkable'
import { buildBusinessFlowMermaid } from '../../src/common/components/diagram/mermaidGraph.mjs'
import { getMermaidDirection, toggleMermaidDirection, withMermaidDirection } from '../../src/common/components/diagram/mermaidViewport.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildDevFlowStateRuleGraph, buildDevFlowRecordRelationship } from '../../src/dev-workbench/pages/devFlowStateRulePresentation.mjs'
import { buildFactRuleGraph, buildActionRelationGraph, buildMasterLifecycleGraph } from '../../src/dev-workbench/config/devBusinessRuleGraphs.mjs'
import { buildDevBusinessChainCustomerReview } from '../../src/dev-workbench/config/devBusinessChainCustomerReview.mjs'
import { QUALITY_GATE_FLOWS } from '../../src/dev-workbench/config/devQualityGateGuide.mjs'
import { CI_WORKFLOW_SECTIONS } from '../../src/dev-workbench/config/devCiWorkflow.mjs'
import { BUSINESS_RULE_DIAGRAMS } from '../../src/dev-workbench/config/devBusinessRules.mjs'
import { DEV_PROJECT_GRAPH_EXAMPLES } from '../../src/dev-workbench/config/devRelationshipPerspectives.mjs'
import { buildResponsibilityGraph, buildTaskResponsibilityView, getTaskResponsibilityRoleOptions } from '../../src/dev-workbench/config/devRoleResponsibilities.mjs'
import { buildProjectGraph, integrationBoundaryGraph } from '../../src/dev-workbench/config/devProjectGraph.mjs'

import { DOCUMENT_INVENTORY_PATH, isWorkbenchDocumentPath, listInventoryDocuments } from '../../../scripts/docs/workbench-documents.mjs'
import { buildDevDocsTree, buildDevDocsDirectoryGraph, buildDevDocsItems } from '../../src/dev-workbench/config/devDocs.mjs'
import { buildProjectSkillDiagram, inspectProjectSkillExecutionGuides } from '../../src/dev-workbench/config/devProjectSkills.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = (file) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8')

export function diagramCases() {
  const result = []
  const add = (name, source, options = {}) => {
    const chart = typeof source === 'string' ? source : source.chart
    if (!chart?.trim()) throw new Error(`缺少图源 ${name}`)
    const dir = getMermaidDirection(chart)
    for (const direction of [...new Set([dir, toggleMermaidDirection(dir)])]) {
      const directed = withMermaidDirection(chart, direction)
      const input = typeof source === 'string'
        ? { chart: directed }
        : { graph: { chart: directed, notation: source.notation, fanOut: source.fanOut, connections: source.connections } }
      result.push({ key: `${name}/${direction || 'fixed'}`, props: { ...options, ...input } })
    }
  }
  const addFlow = (name, graph, detailed) =>
    add(name, graph, { detailed, interactiveNodes: graph.nodes, interactiveEdges: graph.edges })
  const flow = (name, data, detailed = false, notation = data.notation) =>
    addFlow(name, buildBusinessFlowMermaid({ ...data, notation }, { detailed }), detailed)
  const markdown = new Remarkable()
  for (const file of globSync(['docs/**/*.md', '.agents/skills/*/SKILL.md', 'server/{,third_party/}README.md',
    'scripts/**/*.md', 'deployments/**/*.md', 'tools/plush-erp-mcp/README.md', 'README.md', 'web/**/*.md'], {
    cwd: root, exclude: ['**/node_modules/**', '**/output/**', '**/dist/**', '**/.vite-cache/**'],
  }).sort()) {
    const source = read(file)
    if (file.endsWith('/SKILL.md')) {
      for (const [i, topic] of inspectProjectSkillExecutionGuides(source).topics.entries()) {
        if (!topic.chart) continue
        const { chart, notation, nodes, edges } = buildProjectSkillDiagram(topic)
        add(`guide/${file}/${i}`, chart, {
          notation,
          connectionLegend: { notation, nodes, edges },
          flowchartHtmlLabels: false,
        })
      }
    }
    if (!source.includes('mermaid')) continue
    for (const token of markdown.parse(source, {})) {
      if (token.type === 'fence' && token.params.trim() === 'mermaid') add(`${file}#${token.lines[0]}`, token.content)
    }
  }
  for (const file of globSync('web/src/**/*.{jsx,mjs}', { cwd: root, exclude: ['**/*.test.*'] }).sort()) {
    for (const [, key, chart] of read(file).matchAll(/const (\w+) = (?:String\.raw)?\x60((?:flowchart |sequenceDiagram|stateDiagram)[^\x60]*)\x60/gu)) {
      if (!chart.includes('${')) add(`${file}#${key}`, chart)
    }
  }
  for (const [key, data] of Object.entries(QUALITY_GATE_FLOWS)) {
    for (const [i, { chart }] of (data.charts || [data]).entries()) add(`gate/${key}/${i}`, chart, { flowchartHtmlLabels: false })
  }
  for (const item of CI_WORKFLOW_SECTIONS) if (item.chart) add(`ci/${item.key}`, item.chart)
  for (const [key, item] of Object.entries(BUSINESS_RULE_DIAGRAMS)) add(`rule/${key}`, item.chart)
  for (const item of catalog.flows) {
    const graph = buildDevFlowStateRuleGraph(item)
    const record = buildDevFlowRecordRelationship(item)
    const sources = Map.groupBy(item.transitions.filter((t) => t.from !== t.to), (t) => t.from)
    const forks = [...sources.values()].filter((edges) => new Set(edges.map((e) => e.to)).size > 1)
    flow(`state/${item.key}`, record || graph, !record && (forks.length > 1 || Boolean(graph.groups)), record ? 'lineage' : 'state')
    for (const rule of item.lifecycleRules) flow(`life/${item.key}/${rule.key}`, buildMasterLifecycleGraph(rule), false, 'association')
    for (const rule of item.actionRules) flow(`action/${item.key}/${rule.key}`, buildActionRelationGraph(rule), false, 'lineage')
  }
  for (const item of catalog.factDefinitions) flow(`fact/${item.factKey}`, buildFactRuleGraph(item), true, 'lineage')
  for (const item of catalog.processDefinitions) flow(`process/${item.key}`, item, true)
  for (const chain of catalog.businessChains) {
    flow(`chain/${chain.key}`, chain, false, 'dependency')
    const { chain: review } = buildDevBusinessChainCustomerReview({ catalog, chainKey: chain.key })
    for (const part of review.diagram.parts) add(`review/${chain.key}/${part.key}`, part.mermaidSource, { flowchartHtmlLabels: false })
  }
  for (const key of Object.keys(DEV_PROJECT_GRAPH_EXAMPLES)) {
    const graph = buildProjectGraph(key)
    if (graph.chart) add(`project/${key}`, graph)
  }
  for (const { id } of DEV_PROJECT_GRAPH_EXAMPLES.integration.nodes) {
    const graph = integrationBoundaryGraph(id)
    add(`integration/boundary/${id}`, graph, {
      nativeSize: true,
      selectedNodeId: id,
      interactiveNodes: graph.nodes,
      interactiveEdges: graph.connections.edges,
    })
  }
  for (const role of [...getTaskResponsibilityRoleOptions().map(({ value }) => value), 'all']) {
    const scopes = buildTaskResponsibilityView(role).groups
    for (const scope of role === 'all' ? scopes : ['all', ...scopes]) {
      const view = buildTaskResponsibilityView(role, scope)
      const graph = buildResponsibilityGraph(view)
      addFlow(`duty/${role}/${scope}`, graph)
    }
  }
  const documents = listInventoryDocuments(read(DOCUMENT_INVENTORY_PATH))
    .filter(({ path, bookmark }) => !bookmark && isWorkbenchDocumentPath(path))
  const tree = buildDevDocsTree(buildDevDocsItems(Object.fromEntries(documents.map(({ path }) => [path, read(path)]))))
  const visit = (folder, children) => {
    const { nodes, edges } = buildDevDocsDirectoryGraph(tree, folder)
    const graph = buildBusinessFlowMermaid({
      direction: 'LR', nodeSpacing: 18, nodes, edges, notation: 'structure',
    }, { nodeLabelWidth: 32 })
    addFlow(`directory/${folder || 'root'}`, graph)
    for (const dir of children) if (dir.type === 'directory') visit(dir.path, dir.children)
  }
  visit('', tree)
  return result
}
