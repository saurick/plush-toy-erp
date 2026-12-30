import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Linter } from 'eslint'
import * as routes from './devRoutes.mjs'
import { testingDetailTarget } from './devTestingProjectReader.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const linter = new Linter()
const directories = new Set([
  'components/DevPageNav.jsx',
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
  ['components/DevBusinessRulesPanel.jsx', ['docs/engineering/testing/自动化测试策略.md']],
  ['components/DevCiWorkflowGuide.jsx', ['section.document']],
  ['components/DevControlStandards.jsx', ['docs/design/ui-design/交互设计说明.md', 'docs/engineering/前端实现与交互约定.md']],
  ['components/quality-gates/QualityGateRulesView.jsx', ['flow.document', 'scripts/README.md']],
])
const contextualTargets = new Map([
  ['pages/modeling/NodeReader.jsx', [
    'devFlowExplorerChainURL(target.chainKey, target.id, mode)', 'directoryUseURL(use)',
    'approvalDefinitionURL(flow, step.key)', 'stateRuleURL(flow.key)',
  ]],
  ['pages/modeling/NodeArchivePanes.jsx', [
    'decisionRuleURL(selected.key)', 'stateRuleURL(flow.key, { transition: active.value.key })',
    'stateRuleURL(machineKey, { state: stateKey })',
  ]],
  ['pages/modeling/ModelGuide.jsx', ['destination']],
  ['components/DevTestingProcessMap.jsx', ['link.to']],
  ['components/DevTestingBusinessChains.jsx', ["chainStepAuditURL(chain, '', batch)"]],
  ['components/DevProductCoreDecisionDiff.jsx', ['value']],
  ['components/DevExecutionRecords.jsx', ['selected.to', /^`\$\{archive\}&section=directory`$/u]],
  ['components/flow-state/FlowRuleTables.jsx', ['chainRuleTestingURL(id)', /^`\$\{location\.pathname\}\$\{location\.search\}\$\{location\.hash\}`$/u]],
  ['components/DevCheckOverview.jsx', ['item.to']],
  ['components/DevQualityCoverageMap.jsx', [
    'chainStepAuditURL(chain.key, step.key, audit.batch)',
    "entry.recorded ? chainStepAuditURL(entry.key, '', audit.batch) : devFlowExplorerChainURL(entry.key)",
    /^`\$\{gapURL\}#quality-risk-\$\{risk\.key\}`$/u,
  ]],
  ['components/DevUIPaginationExample.jsx', ['/__dev/ui-design?page=controls&control=mobile-list-continuation']],
  ['pages/DevDocsPage.jsx', ['buildDevDocsLocation({ path: DEV_DOCS_HOME_PATH })']],
  ['components/DevDocsContractBanner.jsx', ['ssotHost.to', 'item.to']],
  ['components/DevDocsAtlas.jsx', [/^buildSourceLocation\(/u]],
  ['components/DevWorkspaceSearchResults.jsx', [
    'to', 'DEV_VISUALIZATION_ROUTE',
  ]],
  ['components/DevProjectRelationships.jsx', ['route']],
  ['components/DevRelationshipReading.jsx', ['source.route ?? buildDevDocsLocation(source)']],
  ['components/DevSharedComponentGuide.jsx', ['path']],
  ['components/DevTestingOverview.jsx', ['to', '/__dev/integration?view=changes', 'latestResultLinks.guide.to']],
  ['components/DevTestingStrategyGuide.jsx', ['buildDevDocsLocation({ path: DEV_TESTING_STRATEGY_SOURCE_PATH, headingId: anchor })']],
  ['components/DevUIDesignChapter.jsx', ['counterpart.to', 'sourceLocation(questionRule)', 'sourceLocation(chapter)']],
  ['components/DevUIDesignDocument.jsx', ['sourceLocation(rule, hash)', 'target.href']],
  ['components/DevProjectSkillsHarness.jsx', ['source.to', 'evidence.to', 'related.to']],
  ['components/DevProjectSkillsRules.jsx', ['to', 'flow', 'projectRuleSkillLocation(row, target.id)',
    /^`\$\{DEV_DATABASE_MIGRATION_ROUTE\}\?view=history&operation=\$\{record\.id\}`$/u]],
  ['components/DevUIInputExamples.jsx', ['/__dev/ui-design?page=controls&control=source-picker&controlSection=usage']],
  ['components/DevUIPageLayoutGuide.jsx', ['area.example', 'area.rule']],
  ['components/WorkbenchPattern.jsx', ['item.to']],
  ['pages/DevQualityGatesPage.jsx', [/^`\$\{DEV_TESTING_ROUTE\}\?view=guide`$/u]],
  ['pages/DevTestingPage.jsx', ['to']],
  ['pages/DevDatabaseMigrationPage.jsx', ['DEV_DELIVERY_ROUTE']],
  ['pages/delivery/ReleaseDocumentNotice.jsx', [/^`\$\{DEV_DOCS_ROUTE\}\?sync=review`$/u, /^`\$\{DEV_DOCS_ROUTE\}\?sync=blocked`$/u]],
  ['pages/delivery/recovery/SecurityPanel.jsx', ['to']],
  ['pages/delivery/version/ManualGuidePage.jsx', [/^`\$\{DEV_DELIVERY_ROUTE\}\$\{search\}`$/u]],
  ['pages/delivery/version/shared.jsx', [
    'scoped(DEV_VERSION_CENTER_ROUTE)',
    /^scoped\(`\$\{DEV_VERSION_CENTER_ROUTE\}\?view=overview`\)$/u,
    'DEV_DATABASE_MIGRATION_ROUTE',
    /^scoped\(`\$\{DEV_DELIVERY_ROUTE\}\?view=environments`\)$/u,
    'scoped(DEV_DRILL_RECOVERY_ROUTE)',
  ]],
  ['components/flow-state/BusinessChainLegend.jsx', [
    /^`\$\{DEV_TASK_HANDLING_ROUTE\}\?view=flow`$/u,
    'decisionURL',
    'receiptStateURL',
    /^`\$\{DEV_INTEGRATION_ROUTE\}\?view=architecture&architecture=sequence&chain=purchase_to_inventory`$/u,
    /^`\$\{DEV_INTEGRATION_ROUTE\}\?view=architecture&architecture=entities&chain=purchase_to_inventory`$/u,
  ]],
  ['components/flow-state/DecisionRulesView.jsx', ['link.to', 'receiptFlowURL', /^`\$\{guideURL\}&topic=dmn`$/u]],
  ['components/flow-state/TaskFulfillmentGuide.jsx', ['sceneURL(current.business_chain)']],
  ['components/flow-state/TaskFlowView.jsx', ['approvalDefinitionURL(definition, node)', 'stateRuleURL(flow.key)', 'receiptDecisionURL']],
  ['pages/customer-config/CustomerStrategyReview.jsx', ['approvalDefinitionURL(current.selection.canonicalProcessDefinition)']],
  ['pages/customer-config/CustomerConfigImpact.jsx', [/^`\$\{DEV_TESTING_ROUTE\}\?view=coverage&coverage=business`$/u]],
])
// 查阅组件只控制展示方式，不证明目标属于当前任务。按发起组件和目标对象核对，
// 允许删除入口；新增目的地、从对象定位退回通用页面或重复入口时重新核对交互。
const readingTargets = new Map([
  ['pages/DevWorkbenchAreaPage.jsx', ['DEV_VERSION_CENTER_ROUTE']],
  ['pages/DevInfrastructurePage.jsx', ['/__dev/drill-recovery', '/__dev/drill-recovery?view=backups']],
  ['components/flow-state/BusinessChainDesignDetails.jsx', ['devFlowExplorerLibraryURL']],
  // 证据限定到当前链路、批次、步骤、提交或目标环境。
  ['components/DevDeploymentTopology.jsx', ['DEV_DELIVERY_ROUTE']],
  ['components/DevProductCoreRelations.jsx', ['devFlowExplorerChainURL']],
  ['components/DevProductCoreTrace.jsx', ['historyUrl']],
  ['components/DevTestingSourceCases.jsx', ['DEV_TESTING_ROUTE', 'to']],
  ['pages/delivery/version/VersionOverview.jsx', ['DEV_DRILL_RECOVERY_ROUTE']],
  ['pages/delivery/version/buildVersionWorkspace.jsx', ['DEV_DELIVERY_ROUTE']],
  // 业务对象有明确的引用、验证或配置目标。场景主视图统一从页头进入。
  ['components/DevProductChangeImpact.jsx', ['to']],
  ['pages/DevFlowStateObservatoryPage.jsx', ['DEV_BUSINESS_RULES_ROUTE']],
  ['pages/customer-config/CustomerConfigRelations.jsx', ['DEV_PERMISSION_RELATIONSHIPS_ROUTE']],
  // 目录、文档、图中选定对象及查阅组件内部的转发。
  ['components/DevReadingNavigation.jsx', ['href', 'to']],
  ['components/DevProjectGraphView.jsx', ['to']],
  ['components/DevIntegrationDiagram.jsx', ['documentHref', 'methodHref']],
  ['components/DevIntegrationOperationLinks.jsx', ['to']],
  ['components/DevFigureLibrary.jsx', ['primary.to', 'to']],
  ['components/DevVisualizationDirectory.jsx', ['entry.links[0].to']],
])

// 页面内查询、书签和回退不跨任务。其余命令式导航只能由对应的路由、目录和办理入口发起。
const transitions = new Map([
  ['components/DevBusinessRulesPanel.jsx', ['target.route']],
  ['components/DevPageNav.jsx', ['tab.route']],
  ['components/DevEvidenceNavigation.jsx', ['archive.route', 'destination.route + destination.search']],
  ['components/DevExecutionRecords.jsx', ['returnTo']],
  ['components/DevReadingNavigation.jsx', ['to', 'pathname', 'previous.pathname']],
  ['components/DevUIDesignDocument.jsx', ['to']],
  ['components/flow-state/BusinessMapViewSwitch.jsx', ['modelReadingTarget']],
  ['pages/modeling/FlowTools.jsx', ['workspaceURL']],
  ['pages/modeling/Composition.jsx', ['workspaceURL']],
  ['pages/modeling/ModelExercises.jsx', ['workspaceURL']],
  ['pages/modeling/ProcessReview.jsx', ['workspaceURL']],
  ['components/useDevDocumentReading.js', ['to', 'from.to', 'from.index - index']],
  ['components/useDevReadingHistory.js', ['pathname']],
  ['erp-preview/entry.jsx', ['next']],
  ['pages/DevCustomerConfigPage.jsx', ['REVIEW_TASK', 'task']],
  ['pages/DevDocsPage.jsx', ['buildDevDocsLocation', 'buildSourceLocation', 'to']],
  ['pages/DevFlowStateObservatoryPage.jsx', ['previous.pathname', 'destination', 'DEV_BUSINESS_RULES_ROUTE']],
  ['pages/DevQualityGatesPage.jsx', ['/__dev/testing?view=closeout']],
  ['pages/DevTestingPage.jsx', ['to', 'pathname', 'DEV_QUALITY_ROUTE']],
  ['pages/customer-config/CustomerConfigImpact.jsx', ['REVIEW_TASK', 'RELEASE_TASK']],
  ['pages/customer-config/CustomerStrategyReview.jsx', ['RELEASE_TASK']],
  ['pages/delivery/version/ManualGuidePage.jsx', ['pathname']],
])

function destinationOwner(node, source) {
  if (!node) return ''
  if (node.type === 'Literal') return String(node.value)
  if (node.type === 'CallExpression') return destinationOwner(node.callee, source)
  if (node.type === 'MemberExpression' && node.object.type === 'CallExpression' && node.property.name === 'to') return destinationOwner(node.object, source)
  if (node.type === 'TemplateLiteral' && !node.quasis[0].value.cooked) return destinationOwner(node.expressions[0], source)
  if (node.type === 'ObjectExpression') {
    const location = node.properties.find((item) => item.key?.name === 'pathname')
    if (location) return destinationOwner(location.value, source)
    return node.properties.every((item) => ['search', 'hash', 'state'].includes(item.key?.name) ||
      (item.type === 'SpreadElement' && item.argument.name === 'location')) ? 'location.pathname' : ''
  }
  return source.slice(...node.range)
}

// 原生地址只用于真实出处、同页锚点、下载或独立站点。动态表达式也要校验。
const rawTargets = new Map([
  ['components/DevFigureLibrary.jsx', ['erpHref']],
  ['components/DevPageHeader.jsx', ['gitlabProject + path', 'gitlabProject']],
  ['components/DevReadingNavigation.jsx', ['href', 'to']],
  ['components/DevRuntimeRecoveryBoundary.jsx', ['DEV_DATABASE_MIGRATION_RECOVERY_ROUTE']],
  ['components/DevVerificationEvidence.jsx', ['operation.gitlabRecord.evidenceUrl']],
  ['components/flow-state/BpmnLegend.jsx', ['https://www.iso.org/standard/62652.html']],
  ['pages/DevFlowStateObservatoryPage.jsx', ['erpURL']],
  ['pages/customer-config/CustomerChainReview.jsx', ['erpConfigurationPath']],
])

const readingComponents = new Set(['DevReadingLink', 'DevRouteAction'])
const replacedShortcuts = /^(?:核对同一张收货单|核对生产单与工序|核对齐套与采购入库|查看标准节点与连线|查看完整链路图|节点与连线|带入组合|查看履约工序|查看整体质量门禁|查看网络架构与故障推演|查看验证结果|采购表关系|逐链验收矩阵)$/u

// 跨组件回调无法在单一 JSX 节点上解析。只约束已经确认有同级页签的工作区。
const peerShortcuts = new Map([
  ['pages/customer-config/ReleasePanel.jsx', /^回查配置与差异$/u],
  ['components/flow-state/TaskHandlingMatrix.jsx', /^(?:通用办理规则|筛选全部办理合同(?:（[^）]*）)?|返回任务清单|查看任务流)$/u],
  ['components/flow-state/TaskHandlingFilters.jsx', /^通用办理规则$/u],
  ['components/DevUIStateExamples.jsx', /^(?:返回任务信息|前往办理|查看结果回执)$/u],
  ['pages/DevFlowNodeDirectory.jsx', /^返回建模目录$/u],
])

const navigationCallbacks = /\b(?:onOpenView|onOpenTopics|onExploreChain|onExploreStage|onExploreNode|onOpenRecords|openRoleSettings|openChain|openDutyChain|onOpenRole|onOpenChain)\b/u
const permissionCallbacks = /\b(?:openRoleSettings|openChain|openDutyChain|onOpenRole|onOpenChain)\b/u

function permissionDestination(target) {
  return /^\/erp\/system\/permissions(?:\?|$)/u.test(target)
}

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    return entry.isDirectory() ? sourceFiles(file) : /\.[cm]?[jt]sx?$/u.test(entry.name) && !entry.name.includes('.test.') ? [file] : []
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

function navigationViolations(files) {
  const violations = []
  for (const { relative, source } of files) {
    const directory = directories.has(relative) || relative === recoveryBoundary
    let ast
    let sourceCode
    const syntax = linter.verify(source, [{
      files: ['**/*.{js,mjs,jsx,cjs}'],
      languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { navigation: { rules: { capture: {
        meta: { schema: [] },
        create: (context) => ({
          Program(node) {
            ast = node
            sourceCode = context.sourceCode
          },
        }),
      } } } },
      rules: { 'navigation/capture': 'error' },
    }], { filename: relative, allowInlineConfig: false })
    assert.deepEqual(syntax, [], `${relative} must parse before checking navigation`)
    assert(ast, `${relative} must be inspected`)
    const routerLinks = new Set((ast.program || ast).body
      .filter((node) => node.type === 'ImportDeclaration' && node.source.value === 'react-router-dom')
      .flatMap((node) => node.specifiers.filter((item) => ['Link', 'NavLink'].includes(item.imported?.name)).map((item) => item.local.name)))
    const imports = new Map(ast.body.filter((item) => item.type === 'ImportDeclaration')
      .flatMap((item) => item.specifiers.map((specifier) => [specifier.local.name, specifier.imported?.name || specifier.local.name])))
    const navigators = new Set(['navigate'])
    const reject = (node, reason) => violations.push(`${relative}:${node.loc.start.line} ${reason}`)
    visit(ast, (node) => {
      if (node.type === 'VariableDeclarator' && node.init?.type === 'CallExpression' &&
        (imports.get(node.init.callee.name) || node.init.callee.name) === 'useNavigate') navigators.add(node.id.name)
      if (node.type === 'CallExpression') {
        const call = source.slice(...node.callee.range)
        if (navigators.has(call) || node.callee.property?.name === 'navigate') {
          const target = destinationOwner(node.arguments[0], source)
          if (target !== 'location.pathname' && target !== '-1' && !permissionSurfaces.has(relative) &&
            !transitions.get(relative)?.includes(target)) reject(node, `未登记的路由切换 ${target}`)
        }
        let localOpen = false
        if (call === 'open') {
          for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
            if (scope.set.get('open')?.defs.length) {
              localOpen = true
              break
            }
          }
        }
        if (!localOpen && /^(?:(?:window|globalThis)\.)?(?:open|location\.(?:assign|replace))$/u.test(call) &&
          !(relative === 'standalone.jsx' && call === 'window.location.assign' && node.arguments[0]?.quasis?.[0]?.value.cooked === '/__dev/login?returnTo=')) {
          reject(node, '不能以浏览器跳转绕开查阅和操作区')
        }
      }
      if (node.type === 'AssignmentExpression' && /^(?:(?:window|globalThis|document)\.)?location(?:\.href)?$/u.test(source.slice(...node.left.range))) {
        reject(node, '不能直接改写页面地址')
      }
      if (permissionSurfaces.has(relative) && node.type === 'CallExpression' && (navigators.has(node.callee.name) || node.callee.property?.name === 'navigate')) {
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
        node.name.name === 'DevReferenceLink'
      const skillSourceLink = relative === 'components/DevProjectSkillsExecutionGuide.jsx' &&
        docProperties.length === 2 &&
        docProperties.some(({ key, value }) => key?.name === 'path' && value?.name === 'sourcePath') &&
        docProperties.some(({ key, value }) => key?.name === 'headingId' &&
          value?.type === 'MemberExpression' && value.object.name === 'note' && value.property.name === 'headingId')
      const skillSourceRecovery = relative === 'pages/DevProjectSkillsPage.jsx' &&
        docProperties.length === 1 &&
        docProperties.some(({ key, value }) => key?.name === 'path' &&
          value?.type === 'MemberExpression' && value.object.name === 'selected' && value.property.name === 'sourcePath')
      const controlledReadingLink = relative === 'components/DevReadingNavigation.jsx' &&
        expression?.type === 'Identifier' && expression.name === 'to' &&
        source.includes('if (!isProductCoreReadingDestination(to) && !directoryReading) return')
      const contextualLink = samePageState || contextualDestination || samePageExample || permissionLink || customerApprovalLink || ruleDocumentLink || skillSourceLink || skillSourceRecovery || controlledReadingLink
      const component = imports.get(node.name.name) || node.name.name
      if (readingComponents.has(component) && !contextualDestination && !customerApprovalLink && !samePageState &&
        !readingTargets.get(relative)?.includes(destinationOwner(expression || destination?.value, source))) {
        reject(node, `核对查阅入口的用途与目标 ${component} ${destinationSource}`)
      }
      const label = node.parent.children?.map((child) => child.type === 'JSXText' ? child.value.trim() : '').join('')
      const isTab = attributes.some((attr) => attr.name?.name === 'role' && attr.value?.value === 'tab')
      const repeated = replacedShortcuts.test(label) || peerShortcuts.get(relative)?.test(label)
      if (!isTab && repeated && (destination || attributes.some((attr) => attr.name?.name === 'onClick'))) {
        reject(node, `使用当前对象与原有页签，勿重复提供「${label}」`)
      }
      if (['a', 'Button', 'ToolbarButton'].includes(component) && destination && !target.startsWith('#') &&
        !contextualLink && !attributes.some((item) => item.name.name === 'download') &&
        !rawTargets.get(relative)?.includes(destinationOwner(expression || destination.value, source))) {
        reject(node, '未登记的原生地址或按钮跳转')
      }
      if (directory) return
      const reference = component === 'DevReferenceLink'
      if (reference && (!contextualLink || attributes.some(({ name }) => name.name === 'target'))) {
        violations.push(`${relative}:${node.loc.start.line} 查阅必须使用登记的对象或原文章节，禁止另开页面`)
      }
      const referencePage = ['components/DevTestingOverview.jsx', 'components/DevQualityCoverageMap.jsx', 'components/DevRelationshipReading.jsx',
        'components/DevCheckOverview.jsx', 'components/DevVerificationEvidence.jsx', 'pages/DevInfrastructurePage.jsx',
        'pages/customer-config/CustomerConfigImpact.jsx', 'pages/delivery/recovery/SecurityPanel.jsx'].includes(relative)
      if (routerLinks.has(node.name.name) && (referencePage || (ruleDocumentSource && relative !== 'pages/DevDocsPage.jsx') || /^(?:devFlowExplorerChainURL|chainStepAuditURL)\(/u.test(destinationSource))) {
        violations.push(`${relative}:${node.loc.start.line} 关联资料必须在当前工作区查阅`)
      }
      if (routerLinks.has(node.name.name) && !contextualLink) violations.push(`${relative}:${node.loc.start.line} 内容区路由链接`)
      if ((['Button', 'ToolbarButton', 'a'].includes(node.name.name) || routerLinks.has(node.name.name)) && destination && !attributes.some((item) => item.name.name === 'download') && /^\/(?:__dev|erp)(?:\/|\?|$)/u.test(target) && !contextualLink) violations.push(`${relative}:${node.loc.start.line} 内容区跨页地址`)
      const click = attributes.find((item) => item.name.name === 'onClick')
      const clickSource = click ? source.slice(click.range[0], click.range[1]) : ''
      const permissionAction = permissionSurfaces.has(relative) && permissionCallbacks.test(clickSource)
      const libraryChainAction = relative === 'components/flow-state/BusinessChainNodeLibrary.jsx' && /^onClick=\{\(\) => onOpenChain\(value\)\}$/u.test(clickSource)
      if (['Button', 'ToolbarButton'].includes(node.name.name) && click && navigationCallbacks.test(clickSource) && !permissionAction && !libraryChainAction) violations.push(`${relative}:${node.loc.start.line} 关联跳转回调`)
    })
  }
  return violations
}

test('控制台内容区只保留受控对象关联、岗位配置和规则出处，不重复提供通用跨页入口', () => {
  const files = sourceFiles(root).map((file) => ({ relative: path.relative(root, file), source: readFileSync(file, 'utf8') }))
  assert.deepEqual(navigationViolations(files), [])
})

test('图形目录只能查阅当前图形的使用位置，独立站点缺少本地端口时不提供 ERP 链接', () => {
  const { resolveErpPageHref } = routes
  for (const path of ['/__dev/docs', 'https://example.com/erp/a', '/erp/../__dev']) {
    assert.equal(resolveErpPageHref(path, {}), null)
  }
  for (const source of ['<a href={row.url}>打开</a>', '<DevReadingLink to={other}>查阅</DevReadingLink>']) {
    assert.ok(navigationViolations([{ relative: 'components/DevFigureLibrary.jsx', source }]).length)
  }
  assert.equal(resolveErpPageHref('/erp/warehouse/inbound', {}), '/erp/warehouse/inbound')
  assert.equal(resolveErpPageHref('/erp/warehouse/inbound', { PLUSH_STANDALONE_WORKBENCH: '1' }, 'http://127.0.0.1:15202'), null)
  assert.equal(
    resolveErpPageHref('/erp/warehouse/inbound', { PLUSH_STANDALONE_WORKBENCH: '1', PLUSH_LOCAL_ERP_WEB_PORT: '15173' }, 'http://127.0.0.1:15202'),
    'http://127.0.0.1:15173/erp/warehouse/inbound'
  )
})

test('封装链接、别名和直接改写地址都要检查，保留本地展开和当前筛选', () => {
  const inspect = (source) => navigationViolations([{ relative: 'components/Example.jsx', source }])
  for (const source of [
    "import { DevReadingLink as Jump } from './DevReadingNavigation.jsx'; <Jump to={scene.url}>换场景</Jump>",
    '<DevReadingLink to={other}>查看原件</DevReadingLink>',
    '<a href={row.href}>去查看</a>',
    '<ToolbarButton href={buildURL(row)}>打开</ToolbarButton>',
    "<DevRouteAction to='/__dev/testing'>用例</DevRouteAction>",
    "import { useNavigate as useGo } from 'react-router-dom'; const go = useGo(); go('/__dev/testing')",
    "globalThis.open('/__dev/testing')",
    "window.location.href = '/__dev/testing'",
    '<ToolbarButton onClick={show}>查看完整链路图</ToolbarButton>',
    '<ToolbarButton onClick={lookup}>核对同一张收货单</ToolbarButton>',
  ]) assert.ok(inspect(source).length > 0, source)
  assert.deepEqual(inspect("const open = () => true; open(); navigate({ search: '?tab=flow' })"), [])
  assert.deepEqual(inspect('<Button onClick={close}>返回任务清单</Button>'), [])
  assert.deepEqual(inspect('<Button onClick={closeEditor}>返回列表</Button>'), [])
})

test('已提供同级页签的内容区不再放置互相切换的按钮，保留编辑和真实详情的返回', () => {
  const tasks = 'components/flow-state/TaskHandlingMatrix.jsx'
  for (const [relative, source] of [
    ['pages/customer-config/ReleasePanel.jsx', '<ToolbarButton onClick={review}>回查配置与差异</ToolbarButton>'],
    [tasks, '<ToolbarButton onClick={show}>通用办理规则</ToolbarButton>'],
    [tasks, '<ToolbarButton onClick={browse}>筛选全部办理合同（{rows.length} 项）</ToolbarButton>'],
    [tasks, '<ToolbarButton onClick={show}>查看任务流</ToolbarButton>'],
    ['components/DevUIStateExamples.jsx', '<Button onClick={open}>返回任务信息</Button>'],
    ['pages/DevFlowNodeDirectory.jsx', '<Button onClick={clear}>返回建模目录</Button>'],
  ]) assert.ok(navigationViolations([{ relative, source }]).length > 0, source)
  assert.deepEqual(navigationViolations([
    { relative: tasks, source: '<button role="tab" onClick={show}>通用办理规则</button>' },
    { relative: 'pages/Other.jsx', source: '<Button onClick={close}>返回任务清单</Button>' },
  ]), [])
})

test('整页在主区打开，只有正文和可独立展示的单条回执进入查阅区', () => {
  const detail = (href) => routes.isDevReadingDetail(new URL(href, 'https://workbench.invalid'))
  for (const href of [
    '/__dev/docs?path=README.md#navigation',
    '/__dev/testing?view=data-records&dataReceipt=one',
    '/__dev/testing?view=full-acceptance&receiptRun=one',
    '/__dev/quality-gates?view=run&operation=one',
  ]) assert.equal(detail(href), true, href)
  for (const href of [
    ...Object.keys(routes.DEV_PAGE_TITLE_BY_ROUTE),
    '/__dev/version-center?view=overview&target=demo-133',
    '/__dev/testing?view=server&section=targets',
    '/__dev/delivery?view=environments',
    '/__dev/quality?view=checks',
    '/__dev/quality?view=gaps',
    '/__dev/integration?view=changes',
    '/__dev/testing?view=guide',
    '/__dev/testing?view=coverage&coverage=business',
    '/__dev/quality-gates?view=run&operation=',
    '/__dev/testing?view=data-records&dataReceipt=a&dataReceipt=b',
    '/__dev/testing?view=archive&dataReceipt=one',
    '/__dev/testing?view=pressure&report=one',
    '/__dev/business-chain-audit?batch=one',
  ]) assert.equal(detail(href), false, href)
})

test('测试指引按具体环节或规则查证据，整批、覆盖与门禁进入所属页面', () => {
  const step = 'chain=purchase_to_inventory&step=receipt&batch=current'
  const rule = 'view=coverage&coverage=rules&rule=receipt&ruleQuery=posted'
  assert.deepEqual(testingDetailTarget(`${routes.DEV_BUSINESS_CHAIN_AUDIT_ROUTE}?${step}`), { view: 'chains', search: step })
  assert.deepEqual(testingDetailTarget(`${routes.DEV_TESTING_ROUTE}?${rule}`), { view: 'coverage', search: rule })
  for (const link of [
    '/__dev/business-chain-audit?chain=purchase_to_inventory&batch=current',
    '/__dev/testing?view=coverage&coverage=business',
    '/__dev/testing?view=coverage&coverage=rules',
    '/__dev/testing?view=server&section=targets',
    '/__dev/delivery?view=environments',
    '/__dev/quality?view=checks',
    '/__dev/quality?view=gaps',
    '/__dev/integration?view=changes',
    '/__dev/testing?view=guide',
    '/__dev/quality-gates?view=governance',
  ]) assert.equal(testingDetailTarget(link), null)
})
