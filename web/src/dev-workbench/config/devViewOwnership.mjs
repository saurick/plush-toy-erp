import { parse } from '@babel/parser'

const reader = 'pages/modeling/NodeReader.jsx'
const panes = 'pages/modeling/NodeArchivePanes.jsx'
const sidebar = 'components/flow-state/BusinessChainDesignDetails.jsx'

export const VIEW_OWNERSHIP_RULES = [
  { name: 'SceneActionMapping', allow: ['components/flow-state/BusinessScenarioMap.jsx', 'components/flow-state/SceneActionMapping.jsx'] },
  { name: 'TaskFulfillmentGuide', allow: ['pages/modeling/FlowTools.jsx', 'components/flow-state/TaskFulfillmentGuide.jsx'] },
  { name: 'FulfillmentChainCanvas', allow: ['components/flow-state/TaskFulfillmentGuide.jsx', 'components/flow-state/FulfillmentChainCanvas.jsx'] },
  { name: 'FinanceRelationshipsView', allow: ['pages/DevFlowStateObservatoryPage.jsx', 'components/flow-state/FinanceRelationshipsView.jsx'] },
  { name: 'BusinessChainHandoffMap', allow: ['pages/modeling/ModelExercises.jsx', 'components/flow-state/BusinessChainOverviewNeighbors.jsx', 'components/flow-state/BusinessChainHandoffMap.jsx'] },
  { name: 'DevProjectRelationships', allow: ['components/DevIntegrationArchitecture.jsx', 'components/DevProjectRelationships.jsx'] },
  { name: 'DevDeploymentTopology', deny: ['components/DevVerificationEvidence.jsx', 'pages/DevWorkbenchAreaPage.jsx'] },
  {
    name: 'buildDevFlowStateRuleGraph',
    allow: [
      'pages/devFlowStateRulePresentation.mjs',
      'components/flow-state/StateRulesView.jsx',
      'config/devLegendExamples.mjs',
    ],
  },
  { name: 'ChainApprovalDetails', deny: [reader, panes, sidebar] },
  { name: 'DecisionTable', allow: ['components/flow-state/DecisionRulesView.jsx', panes] },
  { name: 'WorkbenchReadingViews', deny: [reader] },
]

export function viewOwnershipIssues(path, source) {
  const forbidden = new Set(VIEW_OWNERSHIP_RULES
    .filter(({ allow, deny }) => allow ? !allow.includes(path) : deny.includes(path))
    .map(({ name }) => name))
  const issues = new Set()
  function visit(node) {
    if (!node?.type) return
    // 命名导入检查原名，默认导入另查模块名，避免本地别名隐藏完整视图。
    if (node.type === 'Identifier' || node.type === 'JSXIdentifier') {
      if (forbidden.has(node.name)) issues.add(node.name)
      return
    }
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ImportExpression') {
      const name = node.source?.value?.split('/').at(-1).replace(/\.[cm]?jsx?$/u, '')
      if (forbidden.has(name)) issues.add(name)
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit)
      else if (child?.type) visit(child)
    }
  }
  visit(parse(source, { sourceType: 'module', sourceFilename: path, plugins: ['jsx'], createImportExpressions: true }).program)
  return [...issues].map((name) => `${path} 不允许引用 ${name}`)
}
