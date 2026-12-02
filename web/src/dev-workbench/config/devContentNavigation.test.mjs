import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Linter } from 'eslint'
import * as routes from './devRoutes.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const linter = new Linter()
const directories = new Set([
  'components/DevPageNav.jsx',
  'components/DevToolTable.jsx',
  'pages/DevHubPage.jsx',
  'pages/delivery/DeliveryWorkspace.jsx',
])
const recoveryBoundary = 'components/DevRuntimeRecoveryBoundary.jsx'
const permissionSurfaces = new Set([
  'pages/DevPermissionRelationshipsPage.jsx',
  'components/DevRoleResponsibilityGraph.jsx',
])
const controlExampleDestinations = new Set([
  '/__dev/ui-design?page=controls&control=business-toolbar',
  '/__dev/ui-design?page=login',
  '/__dev/ui-design?view=specification&read=reference#business-toolbar-composition',
])
const ruleDocuments = new Map([
  ['components/DevBusinessRulesPanel.jsx', ['docs/product/自动化测试策略.md']],
  ['components/DevCiWorkflowGuide.jsx', ['section.document']],
  ['components/DevControlStandards.jsx', ['docs/product/ui-design/交互设计说明.md', 'docs/engineering/前端实现与交互约定.md']],
  ['components/flow-state/BusinessChainStepVerification.jsx', ['docs/workflow/业务与协同流程地图.md', 'docs/product/ui-design/交互设计说明.md', 'docs/product/配置与权限策略.md']],
  ['components/quality-gates/QualityGateRulesView.jsx', ['flow.document', 'scripts/README.md']],
  ['components/quality-gates/ServerCiJobGuideDrawer.jsx', ['scripts/qa/README.md']],
])
const contextualTargets = new Map([
  ['components/DevIntegrationArchitecture.jsx', [/^`\$\{DEV_DEVELOPMENT_RESOURCES_ROUTE\}\?view=relationships&example=architecture`$/u]],
  ['components/DevWorkbenchJourney.jsx', ['step.detail.to']],
  ['components/DevWorkspaceSearchResults.jsx', ['to']],
  ['components/DevProjectRelationships.jsx', ['route']],
  ['components/DevRelationshipReading.jsx', ['source.route ?? buildDevDocsLocation(source)']],
  ['components/DevSharedComponentGuide.jsx', [
    'path',
    /^`\$\{path\}&controlSection=usage`$/u,
    /^`\$\{path\}&controlSection=usage&example=\$\{value\}`$/u,
  ]],
  ['components/DevTestingOverview.jsx', ['to']],
  ['components/DevTestingStrategyGuide.jsx', ['buildDevDocsLocation({ path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: selected.anchor })']],
  ['components/DevUIInputExamples.jsx', ['/__dev/ui-design?page=controls&control=source-picker&controlSection=usage']],
  ['components/DevUIPageLayoutGuide.jsx', ['area.example', 'area.rule']],
  ['components/DevVisualizationCatalog.jsx', ['exampleLink(value, first.value)', 'exampleLink(value, id)']],
  ['components/DevVisualizationDiagramExamples.jsx', [/^`\$\{DEV_DEVELOPMENT_RESOURCES_ROUTE\}\?view=relationships&example=architecture`$/u]],
  ['components/DevVisualizationExamples.jsx', ['DEV_FLOW_EXPLORER_ROUTE']],
  ['components/WorkbenchPattern.jsx', ['item.to']],
  ['pages/DevBusinessChainAuditPage.jsx', ['DEV_QUALITY_ROUTE']],
  ['pages/DevBusinessUsabilityPage.jsx', ['/__dev/business-usability?view=results']],
  ['pages/DevTestingPage.jsx', ['to', '/__dev/delivery?view=environments']],
  ['pages/DevWorkbenchAreaPage.jsx', ['/__dev/visualization?type=relations&example=entities', '/__dev/testing?view=server&section=targets']],
  ['pages/customer-config/CustomerConfigImpact.jsx', [/^`\$\{DEV_TESTING_ROUTE\}\?view=coverage&coverage=business`$/u]],
])
const navigationCallbacks = /\b(?:onOpenView|onOpenTopics|onExploreChain|onExploreStage|onExploreNode|onOpenRules|onOpenRecords|openRoleSettings|openChain|openDutyChain|onOpenRole|onOpenChain)\b/u
const permissionCallbacks = /\b(?:openRoleSettings|openChain|openDutyChain|onOpenRole|onOpenChain)\b/u

function permissionDestination(target) {
  return /^\/erp\/system\/permissions(?:\?|$)/u.test(target) || /^\/__dev\/status-flows(?:\?|$)/u.test(target)
}

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    return entry.isDirectory() ? sourceFiles(file) : entry.name.endsWith('.jsx') ? [file] : []
  })
}

function visit(node, inspect) {
  if (!node || typeof node !== 'object') return
  inspect(node)
  for (const [key, value] of Object.entries(node)) {
    if (['loc', 'extra', 'comments', 'tokens', 'parent'].includes(key)) continue
    if (Array.isArray(value)) value.forEach((child) => visit(child, inspect))
    else if (value && typeof value === 'object') visit(value, inspect)
  }
}

function staticTarget(attribute) {
  const value = attribute.value?.expression || attribute.value
  if (['StringLiteral', 'Literal'].includes(value?.type)) return value.value
  if (value?.type === 'Identifier') return routes[value.name] || ''
  if (value?.type === 'TemplateLiteral') return value.quasis[0]?.value.cooked || ''
  return ''
}

function docsLinkProperties(expression) {
  return expression?.type === 'CallExpression' && expression.callee.name === 'buildDevDocsLocation' &&
    expression.arguments.length === 1 && expression.arguments[0].type === 'ObjectExpression'
    ? expression.arguments[0].properties
    : []
}

test('工作台内容区只保留受控对象关联、岗位配置和规则出处，不重复提供通用跨页入口', () => {
  const violations = []
  for (const file of sourceFiles(root)) {
    const relative = path.relative(root, file)
    if (directories.has(relative) || relative === recoveryBoundary) continue
    const source = readFileSync(file, 'utf8')
    let ast
    const syntax = linter.verify(source, [{
      files: ['**/*.jsx'],
      languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { navigation: { rules: { capture: {
        meta: { schema: [] },
        create: () => ({ Program: (node) => { ast = node } }),
      } } } },
      rules: { 'navigation/capture': 'error' },
    }], { filename: relative, allowInlineConfig: false })
    assert.deepEqual(syntax, [], `${relative} must parse before checking navigation`)
    assert(ast, `${relative} must be inspected`)
    const routerLinks = new Set((ast.program || ast).body
      .filter((node) => node.type === 'ImportDeclaration' && node.source.value === 'react-router-dom')
      .flatMap((node) => node.specifiers.filter((item) => ['Link', 'NavLink'].includes(item.imported?.name)).map((item) => item.local.name)))
    visit(ast, (node) => {
      if (permissionSurfaces.has(relative) && node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'navigate') {
        const target = staticTarget({ value: { expression: node.arguments[0] } })
        if (!permissionDestination(target)) violations.push(`${relative}:${node.loc.start.line} 权限页导航超出岗位配置和业务链路范围`)
      }
      if (node.type !== 'JSXOpeningElement' || node.name.type !== 'JSXIdentifier') return
      const attributes = node.attributes.filter((item) => item.type === 'JSXAttribute')
      const destination = attributes.find((item) => ['to', 'href'].includes(item.name.name))
      const target = staticTarget(destination || {})
      const expression = destination?.value?.expression
      const samePageState = expression?.type === 'ObjectExpression' &&
        expression.properties.length > 0 &&
        expression.properties.every((property) => !property.computed && ['search', 'hash'].includes(property.key?.name))
      const destinationSource = expression ? source.slice(...expression.range) : target
      const contextualDestination = contextualTargets.get(relative)?.some(
        (allowed) => typeof allowed === 'string' ? allowed === destinationSource : allowed.test(destinationSource)
      )
      const samePageExample = (relative === 'components/DevSharedComponentGuide.jsx' && target.startsWith('/__dev/ui-design?')) ||
        (relative === 'components/DevControlStandards.jsx' && controlExampleDestinations.has(target))
      const permissionLink = permissionSurfaces.has(relative) && permissionDestination(target)
      const approvalTab = expression?.type === 'TemplateLiteral' && expression.expressions.length === 1
        ? expression.expressions[0]
        : null
      const customerApprovalLink = relative === 'pages/customer-config/CustomerApprovalPolicy.jsx' &&
        target === '/erp/system/permissions?tab=' && approvalTab?.type === 'MemberExpression' &&
        expression.quasis[1].value.cooked === '' && !approvalTab.computed &&
        approvalTab.object.name === 'PERMISSION_CENTER_TAB_KEYS' && approvalTab.property.name === 'APPROVALS'
      const docProperties = docsLinkProperties(expression)
      const ruleDocumentSource = expression?.type === 'CallExpression' && expression.callee.name === 'buildDevDocsLocation' && expression.arguments.length === 1
        ? docProperties.find(({ key }) => key?.name === 'path')?.value?.value || source.slice(...expression.arguments[0].range)
        : null
      const ruleDocumentLink = ruleDocuments.get(relative)?.includes(ruleDocumentSource) &&
        attributes.some(({ name, value }) => name.name === 'target' && value?.value === '_blank')
      const actionDataDictionaryLink = relative === 'components/flow-state/BusinessChainActionContext.jsx' &&
        docProperties.length === 2 && [['path', 'document'], ['headingId', 'anchor']].every(([key, property]) =>
          docProperties.some((item) => item.key.name === key && item.value.type === 'MemberExpression' &&
            item.value.object.name === 'table' && item.value.property.name === property)) &&
        attributes.some(({ name, value }) => name.name === 'target' && value?.value === '_blank')
      const relationshipDictionaryLink = relative === 'components/DevVisualizationDiagramExamples.jsx' &&
        docProperties.length === 2 && [['path', 'document'], ['headingId', 'anchor']].every(([key, property]) =>
          docProperties.some((item) => item.key.name === key && item.value.type === 'MemberExpression' &&
            item.value.object.name === 'node' && item.value.property.name === property)) &&
        attributes.some(({ name, value }) => name.name === 'onClick' && value?.expression?.name === 'rememberReadingPosition')
      const skillSourceLink = relative === 'components/DevProjectSkillsExecutionGuide.jsx' &&
        docProperties.length === 2 &&
        docProperties.some(({ key, value }) => key?.name === 'path' && value?.name === 'sourcePath') &&
        docProperties.some(({ key, value }) => key?.name === 'headingId' &&
          value?.type === 'MemberExpression' && value.object.name === 'note' && value.property.name === 'headingId')
      const skillSourceRecovery = relative === 'pages/DevProjectSkillsPage.jsx' &&
        docProperties.length === 1 &&
        docProperties.some(({ key, value }) => key?.name === 'path' &&
          value?.type === 'MemberExpression' && value.object.name === 'selected' && value.property.name === 'sourcePath')
      const container = node.parent.parent?.type === 'JSXFragment' ? node.parent.parent.parent : node.parent.parent
      const headerTools = container?.type === 'JSXExpressionContainer' ? container.parent : null
      const visualizationSourceLink = relative === 'pages/DevVisualizationPage.jsx' &&
        headerTools?.type === 'JSXAttribute' && headerTools.name.name === 'tools' && headerTools.parent.name.name === 'DevPageHeader' &&
        docProperties.length === 2 &&
        docProperties.some(({ key, value, computed }) => !computed && key?.name === 'path' && value?.value === 'docs/engineering/可视化表达规范.md') &&
        docProperties.some(({ key, value, computed }) => !computed && key?.name === 'headingId' && ['visualization-choices', 'workbench-visualization-entries'].includes(value?.value))
      const controlledReadingLink = relative === 'components/DevReadingNavigation.jsx' &&
        expression?.type === 'Identifier' && expression.name === 'to' &&
        source.includes('if (!isProductCoreReadingDestination(to) && !directoryReading) return')
      const previewDeviceSupport = relative === 'components/DevUIDesignPreviewToolbar.jsx' &&
        target === routes.DEV_TASK_HANDLING_ROUTE && source.includes("const supportLabel = '设备支持范围'")
      const contextualLink = samePageState || contextualDestination || samePageExample || permissionLink || customerApprovalLink || ruleDocumentLink || actionDataDictionaryLink || relationshipDictionaryLink || skillSourceLink || skillSourceRecovery || visualizationSourceLink || controlledReadingLink || previewDeviceSupport
      if (routerLinks.has(node.name.name) && !contextualLink) violations.push(`${relative}:${node.loc.start.line} 内容区路由链接`)
      if ((['Button', 'a'].includes(node.name.name) || routerLinks.has(node.name.name)) && destination && !attributes.some((item) => item.name.name === 'download') && /^\/(?:__dev|erp)(?:\/|\?|$)/u.test(target) && !contextualLink) violations.push(`${relative}:${node.loc.start.line} 内容区跨页地址`)
      const click = attributes.find((item) => item.name.name === 'onClick')
      const clickSource = click ? source.slice(click.range[0], click.range[1]) : ''
      const permissionAction = permissionSurfaces.has(relative) && permissionCallbacks.test(clickSource)
      const contextualRuleAction = relative === 'components/flow-state/BusinessActionRelations.jsx' && /onOpenRules\(action\)/u.test(clickSource)
      const libraryChainAction = relative === 'components/flow-state/BusinessChainNodeLibrary.jsx' && /^onClick=\{\(\) => onOpenChain\(value\)\}$/u.test(clickSource)
      if (node.name.name === 'Button' && click && navigationCallbacks.test(clickSource) && !permissionAction && !contextualRuleAction && !libraryChainAction) violations.push(`${relative}:${node.loc.start.line} 关联跳转回调`)
    })
  }
  assert.deepEqual(violations, [])
})
