import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import { mermaidSourceType, resolveDiagramNotation } from '../../src/common/components/diagram/diagramNotation.mjs'

const root = fileURLToPath(new URL('../../src/', import.meta.url))
const components = new Set(['DiagramViewer', 'WorkbenchDiagramCanvas', 'DevCheckOverview', 'WorkbenchTopology'])
const headings = new Set(['DiagramHeading', 'DiagramNotationHelp'])

// 动态表达式在查看器中查实际值。静态声明和专用图源沿用同一个解析器，提交前就能发现错标。
function staticValue(node) {
  if (node?.type === 'StringLiteral') return node.value
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked
  if (!node || node.type.endsWith('Literal') || node.type === 'UnaryExpression' ||
      (node.type === 'Identifier' && node.name === 'undefined')) return null
  return undefined
}

// 按调用位置计数，不能因同文件已有一个图而放过第二个。保留别名导入与命名空间调用。
export function diagramSites(file, source) {
  if (!/DiagramViewer|DiagramHeading|DiagramNotationHelp|WorkbenchDiagramCanvas|DevCheckOverview|WorkbenchTopology|<svg\b/u.test(source)) return []
  const { program } = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] })
  const aliases = new Map()
  for (const item of program.body) {
    if (item.type !== 'ImportDeclaration') continue
    for (const spec of item.specifiers) {
      const name = spec.imported?.name ?? item.source.value.split('/').at(-1).replace(/\.jsx?$/u, '')
      if (components.has(name) || headings.has(name)) aliases.set(spec.local.name, name)
    }
  }
  const sites = []
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    const jsx = node.type === 'JSXOpeningElement'
    const factory = node.type === 'CallExpression' && (node.callee.property ?? node.callee).name === 'createElement'
    if (jsx || factory) {
      const tag = jsx ? node.name : node.arguments[0]
      const name = tag?.property?.name ?? tag?.name ?? tag?.value
      const kind = aliases.get(name) ?? name
      if (kind === 'DiagramViewer' || headings.has(kind)) {
        const attributes = jsx ? node.attributes : node.arguments[1]?.properties
        const prop = (key) => attributes?.find((attr) => (attr.name?.name ?? attr.key?.name ?? attr.key?.value) === key)
        const value = (key) => prop(key)?.value?.expression ?? prop(key)?.value
        const notation = staticValue(value('notation'))
        const chart = staticValue(value('chart'))
        const diagramKind = staticValue(value('diagramKind'))
        const typedSource = kind === 'DiagramViewer' && (chart === undefined || chart?.trim() ||
          staticValue(value('diagram')) === undefined || ['mindmap', 'illustration'].includes(diagramKind))
        assert(notation !== null || (!prop('notation') && typedSource), `${file} 图形必须声明记法或提供带类型的图源`)
        if (typeof notation === 'string' || (chart && notation === null)) {
          try {
            resolveDiagramNotation({ notation, diagramKind, sourceType: mermaidSourceType(chart) })
          } catch (error) {
            throw new Error(`${file} ${error.message}`, { cause: error })
          }
        }
      }
      if (components.has(kind) || (kind === 'svg' && file.startsWith('dev-workbench/'))) {
        const renderer = node.attributes?.find((attr) => attr.name?.name === 'renderer')?.value?.expression?.name
        const caller = file.replace(/^dev-workbench\/(components|pages)\//u, '').replace(/\.jsx$/u, '')
        sites.push(`${caller}#${renderer ?? kind}`)
      }
    }
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key])
  }
  visit(program)
  return sites
}

export function diagramSourceInventory() {
  return globSync('**/*.{js,jsx,mjs,ts,tsx}', { cwd: root, exclude: ['**/*.test.*', '**/*.spec.*', '**/__tests__/**'] })
    .flatMap((file) => diagramSites(file, readFileSync(root + file, 'utf8'))).sort()
}

// 图源与验证入口双向核对。专用画布保留各自的语义与交互场景。
const coverage = {
  'dev-specialist-diagram-legends': ['DevIntegrationDiagram#svg'],
  'dev-diagram-geometry': [
    'delivery/recovery/SecurityPanel#WorkbenchTopology',
    'DevCheckOverview#WorkbenchTopology', 'DevInfrastructurePage#WorkbenchTopology',
    'delivery/DeliveryWorkspace#DevCheckOverview', 'DevTestingOverview#DevCheckOverview',
    'WorkbenchTopology#WorkbenchDiagramCanvas', 'WorkbenchTopology#svg',
    'DevBusinessHandoffs#WorkbenchDiagramCanvas', 'flow-state/BusinessChainHandoffMap#svg',
    'DevIntegrationSequence#DevIntegrationDiagram',
    'DevIntegrationArchitecture#DevIntegrationDiagram', 'DevIntegrationERD#DevIntegrationDiagram',
    'DevIntegrationSystemArchitecture#DevIntegrationDiagram', 'DevProjectGraphView#DiagramViewer',
    'DevProjectRelationships#DevRelationshipCanvas', 'DevRelationshipCanvas#svg',
    'DevSystemArchitecture#DevRelationshipCanvas', 'DevTaskResponsibilityMatrix#DiagramViewer',
    'DevProjectSkillsExecutionGuide#DiagramViewer', 'DevBusinessRulesPanel#DiagramViewer',
    'DevCiWorkflowGuide#DiagramViewer', 'DevTestingProcessRoute#DiagramViewer',
    'flow-state/BusinessChainDesigner#BusinessChainDesignCanvas',
    'flow-state/BusinessChainDesignCanvas#svg',
    'flow-state/BusinessConnectionDiagram#svg', 'flow-state/BusinessScenarioMap#BusinessScenarioMapCanvas',
    'flow-state/BusinessScenarioMap#svg', 'flow-state/BusinessSceneLanes#svg',
    'flow-state/BusinessFlowDiagram#DiagramViewer',
    'WorkbenchMarkdown#DiagramViewer', 'common/components/markdown/index#DiagramViewer',
  ],
  'dev-business-rules-navigation-desktop': ['flow-state/DecisionRequirements#WorkbenchDiagramCanvas', 'flow-state/DecisionRequirements#svg'],
  'dev-page-task-handling-desktop-light': ['flow-state/TaskSwimlanes#WorkbenchDiagramCanvas', 'flow-state/TaskSwimlanes#svg'],
  'dev-flow-explorer-overview-lanes-desktop': ['flow-state/BusinessChainHandoffMap#svg'],
  'dev-business-chain-design-desktop': ['flow-state/BusinessChainLegend#svg'],
  'dev-business-chain-reading-and-export': ['flow-state/FulfillmentChainCanvas#WorkbenchDiagramCanvas', 'flow-state/FulfillmentChainCanvas#svg'],
  // 节点资料的路径、状态、关联与审批共用同一个查看器入口。
  'dev-flow-explorer-composition': ['flow-state/BusinessFlowDiagram#DiagramViewer'],
  'dev-modeling-node-diagrams': [
    'modeling/ModelChart#WorkbenchDiagramCanvas', 'modeling/ModelChart#svg',
    'modeling/StepTransitions#WorkbenchDiagramCanvas', 'modeling/StepTransitions#svg',
  ],
  'dev-handoff-wire-legend': ['modeling/ModelExercises#WorkbenchDiagramCanvas'],
  'dev-page-business-chain-audit-desktop-light': ['DevBusinessChainAuditPage#DiagramViewer', 'DevBusinessChainAuditPage#DiagramViewer'],
  'dev-business-chain-customer-review-print': ['DevBusinessChainCustomerReviewPrint#DiagramViewer'],
  'dev-visualization-standards-desktop': ['DevConnectionDirections#svg', 'flow-state/BusinessConnectionRules#svg',
    'DevVisualizationPage#DevDocumentFigure', 'DevDocumentFigure#WorkbenchDiagramCanvas'],
  'dev-ui-component-directory-search': ['DevControlStandards#DiagramViewer'],
  'dev-visualization-interactions': [
    'flow-state/BusinessChainSymbol#svg', 'flow-state/BpmnLegend#svg', 'DevInteractionExamples#WorkbenchDiagramCanvas',
    'DevLegendExamples#svg', 'DevStateLegend#svg',
  ],
  'dev-database-migration-workspace-desktop': ['DevDatabaseMigrationFlow#DiagramViewer'],
  'dev-delivery-workspace-views-desktop': ['DevDeploymentTopology#DiagramViewer'],
  'dev-document-reading-roundtrip': ['DevDocsDiagram#WorkbenchDiagramCanvas', 'DevDocsDiagram#svg', 'WorkbenchMarkdown#DevDocsDiagram'],
  'dev-document-directory-structure': ['DevDocsMindmap#DiagramViewer'],
  'permission-relationship-mermaid-tools-desktop': ['DevPermissionRelationshipGraph#DiagramViewer'],
  'dev-product-core-change-drafts': ['DevProductChangeImpact#DiagramViewer', 'DevProductCoreChanges#svg'],
  'dev-receipt-consistency': ['flow-state/BpmnLegend#svg'],
  'dev-testing-guide-minimal-desktop-light': ['DevTestingProcessMap#WorkbenchDiagramCanvas', 'DevTestingProcessMap#svg'],
  'dev-testing-source-cases': ['DevTestingSourceCases#DiagramViewer'],
  'dev-ui-design-rule-read-through': ['DevUIDesignMechanisms#DiagramViewer', 'DevUIDesignMechanisms#svg', 'DevUIFeedbackGuide#DiagramViewer'],
  'dev-customer-config-workspace-desktop': ['customer-config/CustomerConfigImpact#DiagramViewer',
    'customer-config/CustomerConfigRelations#DiagramViewer', 'customer-config/CustomerStrategyReview#DiagramViewer'],
  'dev-data-preparation-workflow-desktop': ['data-preparation/AcceptanceBranchMap#DiagramViewer'],
  'dev-version-center-overview-evidence-desktop': ['delivery/version/shared#DiagramViewer', 'delivery/version/shared#DiagramViewer'],
  'dev-quality-gates-desktop-light': ['quality-gates/QualityGateExecutionFlow#DiagramViewer'],
  'dev-quality-gates-rules-desktop-light': ['quality-gates/QualityGateRulesView#DiagramViewer'],
}

export function assertDiagramSources(scenarios, sites = diagramSourceInventory()) {
  for (const name of Object.keys(coverage)) assert(scenarios.has(name), `图形验证场景已失效 ${name}`)
  const remaining = Object.values(coverage).flat()
  for (const site of sites) {
    const index = remaining.indexOf(site)
    assert(index >= 0, `绘图入口缺少验证 ${site}`)
    remaining.splice(index, 1)
  }
  assert.deepEqual(remaining, [], '绘图入口已经移除或改名，检查验证清单')
}
