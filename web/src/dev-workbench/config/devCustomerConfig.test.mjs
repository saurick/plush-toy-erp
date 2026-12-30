import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { customerPackageCatalog } from '../../../../config/catalog/customerPackageCatalog.mjs'
import { getCustomerPackage, listCustomerPackageKeys } from '../../../../config/customers/index.mjs'
import { CUSTOMER_DRAFT_JSON_FORMAT } from '../../../../config/customers/customerDraftConfig.mjs'
import {
  DEFAULT_DEV_CUSTOMER_CONFIG_PAGE_KEY,
  DEFAULT_DEV_CUSTOMER_KEY,
  DEV_CUSTOMER_CONFIG_QA_COMMAND,
  DEV_CUSTOMER_CONFIG_REGISTRY,
  DEV_CUSTOMER_CONFIG_ROUTE,
  buildCustomerConfigDevOverview,
  buildCustomerConfigDevOverviewFromSearch,
  buildCustomerMenuRuntimeSummary,
  buildCustomerPackageConsoleSummary,
  buildCustomerPackagePreviewSummary,
  buildFieldNumberingDraftSummary,
  buildPrintTemplateFieldSummary,
  buildImportToolingSummary,
  isDevCustomerConfigEnabled,
  listRegisteredDevCustomerPackages,
  readDevCustomerKeyFromSearch,
  resolveDevCustomerConfigPackage,
} from './devCustomerConfig.mjs'

function collectConsoleVisibleText(summary) {
  const values = []
  const push = (value) => {
    if (typeof value === 'string' && value.trim()) values.push(value)
  }
  push(summary.reviewDecision?.summary)
  push(summary.reviewDecision?.nextAction)
  for (const item of summary.decisionCards || []) {
    push(item.label)
    push(item.outcome)
    push(item.note)
    push(item.nextAction)
  }
  for (const item of summary.preflightStages || []) {
    push(item.label)
    push(item.note)
  }
  for (const item of summary.reviewChecklist || []) {
    push(item.label)
    push(item.role)
    push(item.sourceLabel)
    push(item.nextAction)
  }
  for (const item of summary.validationChecks || []) {
    push(item.label)
    push(item.note)
  }
  return values.join('\n')
}

test('devCustomerConfig: 只通过开发态独立路径暴露', () => {
  assert.equal(DEV_CUSTOMER_CONFIG_ROUTE, '/__dev/customer-config')
  assert.equal(isDevCustomerConfigEnabled({ DEV: true }), true)
  assert.equal(isDevCustomerConfigEnabled({ DEV: false }), false)
  assert(!DEV_CUSTOMER_CONFIG_ROUTE.startsWith('/erp/'))
})

test('devCustomerConfig: 汇总已接前端运行时的 yoyoosun 菜单配置', () => {
  const summary = buildCustomerMenuRuntimeSummary()

  assert.equal(summary.customerKey, 'yoyoosun')
  assert.equal(summary.brand.companyName, '东莞市永绅玩具有限公司')
  assert.equal(summary.brand.brandMark, '永')
  assert.equal(summary.sourceLabel, '客户菜单配置')
  assert.equal(summary.runtimeStatus, 'runtime_frontend_only')
  assert.equal(summary.sectionCount, 12)
  assert.equal(summary.itemCount, 25)
  assert.equal(summary.routeOnlyItemCount, 0)
  assert.equal(summary.formalPageCount, 25)
  assert.deepEqual(
    summary.sections.find(({ title }) => title === '工作中心')?.items,
    ['task-board', 'business-dashboard', 'global-dashboard']
  )
  assert.deepEqual(
    summary.sections.find(({ title }) => title === '生产管理')?.items,
    ['production-orders', 'production-progress']
  )
  assert.deepEqual(
    summary.sections.find(({ title }) => title === '财务管理')?.items,
    ['receivables', 'payables', 'finance-payments']
  )
  assert.deepEqual(summary.routeOnlyItemKeys, [])
  assert.deepEqual(summary.displayDeclarations.desktopMenu.hiddenItemKeys, ['production-monthly-cost', 'invoices'])
  assert.deepEqual(
    summary.sections.map((section) => section.title),
    [
      '工作中心',
      '基础资料',
      '销售管理',
      '产品工程',
      '采购管理',
      '委外管理',
      '生产管理',
      '仓储与发运',
      '质检管理',
      '财务管理',
      '运营工具',
      '系统管理',
    ]
  )
  assert(summary.sections.some((section) => section.title === '系统管理'))
  assert(summary.sections.some((section) => section.title === '仓储与发运'))
  assert(
    summary.sections.some(
      (section) =>
        section.title === '基础资料' && section.items.includes('materials')
    )
  )
  assert(
    summary.sections.some(
      (section) =>
        section.title === '基础资料' && section.items.at(-1) === 'processes'
    )
  )
  assert.deepEqual(
    summary.sections.find((section) => section.title === '仓储与发运')?.items,
    ['inventory', 'inbound', 'outbound', 'shipments']
  )
  assert.deepEqual(
    summary.sections.find((section) => section.title === '采购管理')?.items,
    ['accessories-purchase']
  )
  assert.deepEqual(
    summary.sections.find((section) => section.title === '委外管理')?.items,
    ['processing-contracts']
  )
  assert(
    summary.sections.some(
      (section) =>
        section.title === '生产管理' &&
        section.items.includes('production-orders')
    )
  )
  assert(
    summary.sections.some(
      (section) =>
        section.title === '财务管理' &&
        section.items.includes('finance-payments')
    )
  )
  assert(!summary.sections.some((section) => section.title === '采购/仓储'))
})

test('devCustomerConfig: 默认进入永绅客户包', () => {
  assert.equal(DEFAULT_DEV_CUSTOMER_KEY, '')
  assert.equal(DEFAULT_DEV_CUSTOMER_CONFIG_PAGE_KEY, 'yoyoosun')
  assert.equal(readDevCustomerKeyFromSearch(''), '')

  const overview = buildCustomerConfigDevOverviewFromSearch('')
  assert.equal(overview.status, 'ready')
  assert.equal(overview.customerKey, 'yoyoosun')
  assert.equal(overview.requestedCustomerKey, 'yoyoosun')
  assert.equal(overview.sourceLabel, '客户配置包说明')
  assert(overview.registeredCustomers.some((item) => item.customerKey === 'yoyoosun'))

  const blankQueryOverview =
    buildCustomerConfigDevOverviewFromSearch('?customer=')
  assert.equal(blankQueryOverview.customerKey, 'yoyoosun')

  const unscopedOverview = buildCustomerConfigDevOverview()
  assert.equal(unscopedOverview.status, 'missing')
  assert.equal(unscopedOverview.customerKey, '')
})

test('devCustomerConfig: query customer=yoyoosun 能解析到登记客户包', () => {
  assert.equal(readDevCustomerKeyFromSearch('?customer=yoyoosun'), 'yoyoosun')

  const overview =
    buildCustomerConfigDevOverviewFromSearch('?customer=yoyoosun')
  assert.equal(overview.status, 'ready')
  assert.equal(overview.customerKey, 'yoyoosun')
  assert.equal(overview.sourcePath, 'config/customers/yoyoosun/README.md')
})

test('devCustomerConfig: 未登记客户返回 missing 且不 fallback 到 yoyoosun', () => {
  const resolved = resolveDevCustomerConfigPackage('unknown-customer')
  assert.equal(resolved.status, 'missing')
  assert.equal(resolved.customerKey, 'unknown-customer')
  assert.equal(resolved.packageConfig, null)
  assert.equal(resolveDevCustomerConfigPackage('constructor').status, 'missing')

  const overview = buildCustomerConfigDevOverviewFromSearch(
    '?customer=unknown-customer'
  )
  assert.equal(overview.status, 'missing')
  assert.equal(overview.customerKey, 'unknown-customer')
  assert.equal(overview.requestedCustomerKey, 'unknown-customer')
  assert.equal(overview.sourceLabel, '未登记客户配置包')
  assert.equal(overview.menuSummary, undefined)
  assert.equal(overview.blockedPieces[0].key, 'missing-customer-package')
  assert.equal(overview.blockedPieces[0].title, '未登记客户配置包')
  assert.equal(overview.blockedPieces[0].status, '未登记')
  assert.match(overview.blockedPieces[0].boundary, /不会自动改用其他客户包/)

  const duplicateOverview = buildCustomerConfigDevOverviewFromSearch(
    '?customer=yoyoosun&customer=unknown-customer'
  )
  assert.equal(duplicateOverview.status, 'invalid')
  assert.equal(duplicateOverview.customerKey, '')
  assert.equal(duplicateOverview.requestedCustomerKey, '重复参数')
  assert.equal(
    duplicateOverview.blockedPieces[0].key,
    'duplicate-customer-query'
  )
  assert.match(duplicateOverview.blockedPieces[0].boundary, /不会猜测/u)
})

test('devCustomerConfig: registry 暴露已登记客户列表', () => {
  const keys = listCustomerPackageKeys().filter((key) => key !== 'demo')
  assert.deepEqual(Object.keys(DEV_CUSTOMER_CONFIG_REGISTRY).sort(), keys)
  assert.deepEqual(listRegisteredDevCustomerPackages().map((item) => item.customerKey).sort(), keys)
  assert.deepEqual(listRegisteredDevCustomerPackages().find((item) => item.customerKey === 'yoyoosun'),
    {
      customerKey: 'yoyoosun',
      label: '永绅 yoyoosun',
      sourcePath: 'config/customers/yoyoosun/README.md',
      sourceLabel: '客户配置包说明',
    }
  )
})

test('devCustomerConfig: 样例草稿按自身配置检查、核对和预览', () => {
  const customerKey = 'reference-customer'
  const overview = buildCustomerConfigDevOverviewFromSearch(`?customer=${customerKey}`)
  assert.equal(DEV_CUSTOMER_CONFIG_REGISTRY[customerKey].customerPackage, getCustomerPackage(customerKey))
  assert.equal(overview.status, 'ready')
  assert.equal(overview.customerKey, customerKey)
  assert.equal(overview.customerPackageSummary.previewOnly, true)
  assert.equal(overview.customerPackageSummary.printTemplateDefaultCount, 2)
  assert.equal(overview.packageConsoleSummary.primaryStatus, 'PREVIEW_READY')
  assert.equal(overview.fieldNumberingSummary.fieldCandidateCount, 0)
  assert.equal(overview.menuSummary.sourceLabel, '客户名称与产品默认菜单')
  assert.equal(overview.menuSummary.brand.companyName, getCustomerPackage(customerKey).label)
  assert.equal(overview.menuSummary.runtimeStatus, 'preview_only')
  assert(overview.menuSummary.sections.some(({ items }) => items.includes('suppliers')))
  assert.equal(overview.importSummary.canRunUiDryRun, false)
  assert.equal(overview.importSummary.canCheckReleaseReadiness, false)
  const commands = overview.packageConsoleSummary.qaCommands.map(({ command }) => command)
  assert(commands.every((command) => command.includes(`--customer ${customerKey}`)))
  assert(commands.some((command) => command.endsWith('--mode preview')))
})

test('devCustomerConfig: 草稿品牌与菜单只使用同一客户的本机前端配置', (t) => {
  const previousWindow = globalThis.window
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  const runtimeConfig = {
    customerKey: 'different-customer',
    brand: { companyName: '草稿客户品牌' },
    desktopMenu: {
      hiddenItemKeys: ['suppliers'],
      itemOverrides: { customers: { label: '往来客户' } },
    },
  }
  globalThis.window = { __PLUSH_ERP_CUSTOMER_CONFIG__: runtimeConfig }

  const search = 'customer=reference-customer&view=assets'
  const mismatched = buildCustomerConfigDevOverviewFromSearch(search).menuSummary
  assert.equal(mismatched.sourceLabel, '客户名称与产品默认菜单')
  assert.notEqual(mismatched.brand.companyName, '草稿客户品牌')
  assert(mismatched.sections.some(({ items }) => items.includes('suppliers')))

  runtimeConfig.customerKey = 'reference-customer'
  const matched = buildCustomerConfigDevOverviewFromSearch(search).menuSummary
  assert.equal(matched.sourceLabel, '本机草稿前端配置')
  assert.equal(matched.brand.companyName, '草稿客户品牌')
  assert(!matched.sections.some(({ items }) => items.includes('suppliers')))
  assert.equal(matched.itemLabels.customers, '往来客户')
})

test('devCustomerConfig: JSON 草稿用同一文件核对候选值并预览菜单', (t) => {
  const customerKey = 'draft-toys'
  const customerPackageSourcePath = 'config/customers/draft-toys/customerPackage.json'
  const reference = getCustomerPackage('reference-customer')
  const customerPackage = {
    ...reference,
    customerKey,
    label: 'JSON 草稿玩具厂',
    sourcePolicy: { ...reference.sourcePolicy, trackedConfigFormat: CUSTOMER_DRAFT_JSON_FORMAT },
    desktopMenu: { hiddenItemKeys: ['suppliers'] },
  }
  const previousWindow = globalThis.window
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  })
  globalThis.window = {
    __PLUSH_ERP_CUSTOMER_CONFIG__: {
      customerKey,
      brand: { companyName: '已加载的前端品牌' },
      desktopMenu: { hiddenItemKeys: [] },
    },
  }
  const overview = buildCustomerConfigDevOverview({
    customerKey,
    registry: {
      [customerKey]: {
        customerKey,
        label: customerPackage.label,
        sourcePath: 'config/customers/draft-toys/README.md',
        customerPackage,
        customerPackageSourcePath,
      },
    },
  })
  assert.equal(overview.packageConsoleSummary.primaryStatus, 'PREVIEW_READY')
  assert.equal(overview.customerPackageSummary.sourcePath, customerPackageSourcePath)
  assert.equal(overview.menuSummary.sourcePath, customerPackageSourcePath)
  assert.equal(overview.menuSummary.sourceLabel, '客户草稿 JSON')
  assert.equal(overview.menuSummary.brand.companyName, 'JSON 草稿玩具厂')
  assert(!overview.menuSummary.sections.some(({ items }) => items.includes('suppliers')))
})

test('devCustomerConfig: 字段编号配置保持 draft 且不放开边界', () => {
  const summary = buildFieldNumberingDraftSummary()

  assert.equal(summary.customerKey, 'yoyoosun')
  assert.equal(summary.status, 'draft')
  assert.equal(summary.runtimeEnabled, false)
  assert.equal(summary.fieldModuleCount, 4)
  assert.equal(summary.fieldCandidateCount, 12)
  assert.equal(summary.numberingRuleCount, 5)
  assert.equal(summary.fieldDecisionCounts.review_required, 8)
  assert.equal(summary.fieldDecisionCounts.defer_runtime, 4)
  assert(summary.boundaries.length > 0)
  assert.deepEqual(summary.boundaries[0], {
    key: 'runtimeEnabled',
    label: '运行时启用',
    value: false,
    valueLabel: '否',
    expected: false,
    expectedLabel: '否',
    ok: true,
  })
  assert.deepEqual(
    summary.boundaries.map((item) => item.ok),
    summary.boundaries.map(() => true)
  )
})

test('devCustomerConfig: 导入工具只作为 evidence / report gate', () => {
  const defaultSummary = buildImportToolingSummary()
  assert.equal(defaultSummary.canRunUiDryRun, false)
  assert.equal(defaultSummary.canCheckReleaseReadiness, false)

  const summary = buildImportToolingSummary('yoyoosun')

  assert.equal(summary.canExecuteRealImport, false)
  assert.equal(summary.writesBusinessData, false)
  assert.equal(summary.writesBusinessDataLabel, '不写业务数据')
  assert.equal(summary.writesConfigControl, false)
  assert.equal(summary.writesConfigControlLabel, '只读核对配置')
  assert.equal(summary.canExecuteRealImportLabel, '不执行真实业务数据导入')
  assert.deepEqual(
    summary.executionFlagSummary.map((item) => [
      item.key,
      item.label,
      item.valueLabel,
    ]),
    [
      ['canExecuteRealImport', '真实业务数据导入', '不执行'],
      ['writesBusinessData', '业务数据写入', '不写业务数据'],
    ]
  )
  assert.equal(summary.notBusinessDataImport, true)
  assert.equal(summary.writesDatabase, false)
  assert.equal(summary.canRunUiDryRun, true)
  assert.equal(summary.canCheckReleaseReadiness, true)
  assert.equal(summary.uiDryRunApiPath, '/__dev/api/customer-import/dry-run')
  assert.equal(
    summary.uiOperationsApiPath,
    '/__dev/api/customer-config/operations'
  )
  assert.equal(
    summary.uiReleaseBatchesApiPath,
    '/__dev/api/customer-config/release-batches'
  )
  assert.equal(
    summary.uiReleaseReadinessApiPath,
    '/__dev/api/customer-config/release-readiness'
  )
  assert.equal(summary.releaseApply.status, 'release_gate_required')
  assert.equal(
    summary.releaseApply.target,
    '由正式执行器参数显式确认的目标环境'
  )
  assert.equal(summary.releaseApply.noBusinessDataImport, true)
  assert.deepEqual(summary.releaseApply.operations, [
    'release_readiness_gate',
    'customer_config_release_execute',
    'authenticated_readback',
    'release_report',
  ])
  assert.match(summary.releaseApply.evidenceDir, /<release-batch>$/)
  assert.match(summary.releaseApply.note, /不直接发布或激活/)
  assert.equal(summary.releaseReadbackPreflight.status, 'report_gate_only')
  assert.equal(summary.releaseReadbackPreflight.writesDatabase, false)
  assert.equal(summary.releaseReadbackPreflight.writesConfigControl, false)
  assert.equal(summary.releaseReadbackPreflight.writesBusinessData, false)
  assert.equal(summary.releaseReadbackPreflight.requiresReleaseEvidence, true)
  assert.equal(
    summary.releaseReadbackPreflight.requiresAdminConfirmation,
    false
  )
  assert.equal(
    summary.releaseReadbackPreflight.command,
    'node scripts/deploy/customer-config-release-readiness.mjs --print-input-template'
  )
  assert(!summary.releaseReadbackPreflight.command.includes('<release-batch>'))
  assert(!summary.releaseReadbackPreflight.command.includes('--execute'))
  assert(
    !summary.releaseReadbackPreflight.command.includes(
      'CUSTOMER_CONFIG_ADMIN_TOKEN'
    )
  )
  assert.match(summary.releaseReadbackPreflight.note, /不写入/)
  assert.match(summary.releaseReadbackPreflight.note, /不调用后端/)
  assert.equal(summary.qaCommand, DEV_CUSTOMER_CONFIG_QA_COMMAND)
  assert.deepEqual(
    summary.importFlow.map((item) => item.status),
    [
      'passed',
      'passed',
      'preview_only',
      'preview_only',
      'release_gate_required',
    ]
  )
  assert.deepEqual(
    summary.importFlow.map((item) => item.writesDatabase),
    [false, false, false, false, true]
  )
  assert.deepEqual(
    summary.importFlow.map((item) => item.writeClass),
    [
      'tracked_config_read',
      'no_write_preflight',
      'no_write_diff_preview',
      'no_write_evidence',
      'formal_config_control_write',
    ]
  )
  assert.deepEqual(
    summary.importFlow.map((item) => item.writesBusinessData),
    [false, false, false, false, false]
  )
  assert.deepEqual(
    summary.importFlow.map((item) => item.requiresReleaseEvidence),
    [false, false, false, false, true]
  )
  assert.deepEqual(
    summary.importFlow.map((item) => item.title),
    ['读取已登记包', '校验', '差异对比', '测试试跑', '发布']
  )
  assert.deepEqual(
    summary.databaseTargets.map((item) => item.status),
    [
      'no_write',
      'release_gate_required',
      'release_gate_required',
      'separate_task_required',
    ]
  )
  assert(
    summary.databaseTargets.some(
      (item) =>
        item.key === 'customer-config-publish' &&
        item.target === '目标环境 ERP 应用数据库' &&
        item.writeClass === 'formal_config_control_write' &&
        item.writesConfigControl === true &&
        item.writesBusinessData === false &&
        item.requiresReleaseEvidence === true &&
        item.requiresAdminConfirmation === true &&
        item.writes.includes('customer_config_revisions') &&
        item.reason.includes('客户配置投影')
    )
  )
  assert(
    summary.databaseTargets.some(
      (item) =>
        item.key === 'business-data-import' &&
        item.status === 'separate_task_required' &&
        item.writeClass === 'business_data_import_separate_task' &&
        item.writeClassLabel === '真实业务数据导入专项' &&
        item.writesLabel === '客户、供应商、联系人、销售订单等业务数据' &&
        item.dataBoundaryLabel === '业务数据导入专项' &&
        item.writesConfigControl === false &&
        item.writesBusinessData === true &&
        item.requiresSeparateTask === true
    )
  )
  assert(
    summary.databaseTargets
      .filter((item) => item.key !== 'business-data-import')
      .every((item) => item.writesBusinessData === false)
  )
  assert(
    summary.databaseTargets
      .filter((item) => item.status === 'release_gate_required')
      .every((item) => item.requiresReleaseEvidence === true)
  )
  assert.deepEqual(
    summary.formalGates.map((item) => item.status),
    [
      'required',
      'required',
      'required',
      'snapshot_supported',
      'audit_supported',
      'rollback_supported',
      'separate_task_required',
    ]
  )
  assert.deepEqual(
    summary.versionAuditSupport.map((item) => item.status),
    [
      'snapshot_supported',
      'rollback_supported',
      'audit_supported',
    ]
  )
  assert.deepEqual(
    summary.tools.map((item) => item.status),
    [
      'evidence_only',
      'preview_only',
      'report_gate_only',
      'release_gate_required',
    ]
  )
  assert(
    summary.tools
      .filter((item) => ['freeze', 'dry-run'].includes(item.key))
      .every((item) => item.command.includes('scripts/import'))
  )
  const readbackPreflight = summary.tools.find(
    (item) => item.key === 'release-readback-preflight'
  )
  assert.equal(readbackPreflight.status, 'report_gate_only')
  assert.equal(
    readbackPreflight.command,
    'node scripts/deploy/customer-config-release-readiness.mjs --print-input-template'
  )
  assert(!readbackPreflight.command.includes('<release-batch>'))
  assert(!readbackPreflight.command.includes('--execute'))
  assert(!readbackPreflight.command.includes('CUSTOMER_CONFIG_ADMIN_TOKEN'))
  assert.match(readbackPreflight.note, /不调用后端/)
  assert.match(readbackPreflight.note, /不读取令牌/)
  assert.match(readbackPreflight.note, /不证明真实 active revision/)
  const rollbackExecute = summary.tools.find(
    (item) => item.key === 'release-rollback-execute'
  )
  assert.equal(rollbackExecute.title, '正式发布 / 回滚执行器输入模板')
  assert.equal(
    rollbackExecute.command,
    'node scripts/deploy/customer-config-release-execute.mjs --print-input-template'
  )
  assert(!rollbackExecute.command.includes('CUSTOMER_CONFIG_ADMIN_TOKEN'))
  assert(!rollbackExecute.command.includes('ROLLBACK_YOYOOSUN_CONFIG'))
  assert(!rollbackExecute.command.includes('--execute'))
  assert(!rollbackExecute.command.includes('--rollback'))
  assert(
    summary.tools.every(
      (item) =>
        typeof item.note === 'string' &&
        item.note.trim().length > 0 &&
        !item.command.includes('<release-batch>') &&
        !item.command.includes('CUSTOMER_CONFIG_ADMIN_TOKEN') &&
        !item.command.includes('--execute')
    )
  )
})

test('devCustomerConfig: 客户配置包流程结构只作为 preview', () => {
  const summary = buildCustomerPackagePreviewSummary()

  assert.equal(summary.customerKey, 'yoyoosun')
  assert.equal(summary.status, 'draft')
  assert.equal(summary.runtimeEnabled, false)
  assert.equal(summary.previewOnly, true)
  assert.equal(summary.publishEnabled, false)
  assert.equal(summary.activateEnabled, false)
  assert.equal(summary.rollbackEnabled, false)
  assert.equal(summary.workflowCount, 4)
  assert.equal(summary.workflows.reduce((count, item) => count + item.nodeCount, 0), 18)
  assert.equal(summary.businessFlows.length, 4)
  assert.equal(summary.stateMachines.length, 3)
  assert.equal(summary.processPolicies.length, 3)
  assert.equal(summary.printTemplateDefaultCount, 2)
  assert.deepEqual(
    summary.printTemplateDefaults.map((item) => [
      item.templateKey,
      item.status,
      item.defaultFieldCount,
      item.defaultFieldCountLabel,
      item.supplierDefaultsAllowed,
      item.supplierDefaultsAllowedLabel,
    ]),
    [
      [
        'material-purchase-contract',
        'preview_only',
        5,
        '5 个默认方字段',
        false,
        '供应商快照受保护',
      ],
      [
        'processing-contract',
        'preview_only',
        5,
        '5 个默认方字段',
        false,
        '供应商快照受保护',
      ],
    ]
  )
  assert.equal(summary.missingWorkflowEndCount, 0)
  assert.equal(summary.missingWorkflowRoleCount, 0)
  assert.equal(summary.illegalStateTransitionCount, 0)
  assert.equal(summary.unregisteredPolicyBindingCount, 0)
  assert.equal(summary.unregisteredCommandBindingCount, 0)
  assert.equal(summary.unregisteredExtensionBindingCount, 0)
  assert(
    summary.strategyRegistryChecks.every(
      (item) => item.status === 'preview_only'
    )
  )
  assert(
    summary.commandBindingChecks.every((item) => item.status === 'preview_only')
  )
  assert.deepEqual(summary.extensionRegistryChecks, [
    {
      key: 'controlled-empty-extension-catalog',
      label: '未登记扩展',
      status: 'controlled_empty',
      implementationSource: 'not_implemented',
      implementationSourceLabel: '当前未实现',
      handlerAllowed: false,
      handlerAllowedLabel: '禁止客户包处理器',
      customerPackageHandlerAllowed: false,
      blockedReasons: [
        'no_reviewed_extension_contract',
        'customer_package_handler_forbidden',
      ],
      note: '当前没有运行时扩展能力；有具体需求时先评审用途、影响和验证方式。',
    },
  ])
  assert.deepEqual(
    summary.compiledCatalogSummary.map((item) => [
      item.key,
      item.label,
      item.status,
      item.runtimeEnabled,
      item.runtimeEnabledLabel,
      item.catalogStatus,
      item.catalogStatusLabel,
      item.implementationSourceLabel,
      item.itemCount,
      item.summary,
    ]),
    [
      [
        'flow-catalog',
        '流程目录',
        'preview_only',
        false,
        '运行时关闭',
        'preview_only',
        '预览，不接运行时',
        '编译清单结构预览',
        7,
        '4 条业务流转 / 3 个状态机',
      ],
      [
        'policy-catalog',
        '策略目录',
        'preview_only',
        false,
        '运行时关闭',
        'preview_only',
        '预览，不接运行时',
        '仅声明式预览',
        3,
        '3 条流程策略',
      ],
      [
        'extension-point-catalog',
        '扩展点目录',
        'controlled_empty',
        false,
        '运行时关闭',
        'controlled_empty',
        '受控空目录',
        '当前未实现',
        0,
        '当前未声明扩展候选',
      ],
    ]
  )
  const compiledExtensionCatalog = summary.compiledCatalogSummary.find(
    (item) => item.key === 'extension-point-catalog'
  )
  assert.equal(compiledExtensionCatalog.handlerAllowed, false)
  assert.equal(compiledExtensionCatalog.handlerAllowedLabel, '禁止客户包处理器')
  assert.equal(compiledExtensionCatalog.customerPackageHandlerAllowed, false)
  assert.deepEqual(compiledExtensionCatalog.blockedReasons, [
    'no_reviewed_extension_contract',
    'customer_package_handler_forbidden',
  ])
  assert.match(compiledExtensionCatalog.note, /禁止客户包上传或启用处理器/)
  assert(
    summary.strategyRegistryChecks.every(
      (item) => item.implementationSourceLabel === '仅声明式预览'
    )
  )
  assert(
    summary.commandBindingChecks.every(
      (item) => item.implementationSourceLabel === '仅声明式预览'
    )
  )
  assert(
    summary.extensionRegistryChecks.every(
      (item) =>
        item.implementationSourceLabel === '当前未实现' &&
        item.handlerAllowedLabel === '禁止客户包处理器'
    )
  )
  assert.equal(
    summary.moduleStateCatalogCount,
    customerPackageCatalog.modules.length
  )
  assert.equal(summary.moduleStateOverrideCount, 0)
  assert(summary.moduleStates.every((item) => item.state === 'enabled'))
  assert.equal(
    summary.workflows.find((item) => item.key === 'sales_order_approval')
      ?.factBoundary,
    'workflow_only'
  )
  assert.equal(
    summary.workflows.find((item) => item.key === 'finished_goods_delivery')
      ?.factBoundary,
    'workflow_only'
  )
  assert(summary.qaCommand.includes('customer-package-lint.mjs'))
  assert.deepEqual(
    summary.boundaries.map((item) => item.ok),
    summary.boundaries.map(() => true)
  )
  assert.equal(summary.boundaryOk, true)
})

test('扩展清单缺失、开关未声明、错误类型与明确关闭分别核对', () => {
  const source = DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage
  const summary = (extensionPoints) => buildCustomerPackagePreviewSummary({ ...source, extensionPoints })
  assert.equal(summary([]).extensionRegistryChecks[0].status, 'controlled_empty')
  for (const value of [undefined, null, {}]) {
    const missing = summary(value)
    assert.equal(missing.boundaryOk, false)
    assert.deepEqual(missing.extensionRegistryChecks, [])
    assert.equal(missing.compiledCatalogSummary.find(({ key }) => key === 'extension-point-catalog').status, 'blocked')
  }
  const entry = { key: 'sample', label: '扩展样本', status: 'preview_only' }
  for (const [runtimeEnabled, expected] of [[undefined, '未声明'], ['false', '声明格式有误'], [false, '声明关闭'], [true, '声明开启（未生效）']]) {
    const result = summary([{ ...entry, runtimeEnabled }])
    const [check] = result.extensionRegistryChecks
    assert.equal(check.runtimeEnabledLabel, expected)
    assert.equal(check.status, runtimeEnabled === false ? 'contract_preview_only' : 'blocked')
    assert.equal(result.boundaryOk, runtimeEnabled === false)
  }
  assert.equal(summary([{ ...entry, status: undefined, runtimeEnabled: false }]).extensionRegistryChecks[0].status, 'blocked')
  const blocked = (customerPackageSummary) => buildCustomerPackageConsoleSummary({ customerPackageSummary })
    .validationChecks.filter((check) => check.status === 'blocked' && ['runtime-loader', 'unregistered-extension', 'no-code-sql-secret'].includes(check.key))
    .map((check) => check.key)
  assert.deepEqual(blocked(summary([entry])), ['unregistered-extension'])
  assert.deepEqual(blocked(buildCustomerPackagePreviewSummary({ ...source, runtimeEnabled: undefined })), ['runtime-loader'])
  const forbidden = buildCustomerPackagePreviewSummary({ ...source, nested: { secret: 'do-not-display' } })
  assert.deepEqual(blocked(forbidden), ['no-code-sql-secret'])
  assert.doesNotMatch(JSON.stringify(forbidden), /do-not-display/u)
})

test('devCustomerConfig: 注册检查保留机器 key 但可见 label 不 fallback 到 raw key', () => {
  const defaultSummary = buildCustomerPackagePreviewSummary()
  const registeredCommand = defaultSummary.commandBindingChecks.find(
    (item) => item.key === 'submit_sales_order'
  )

  assert.equal(registeredCommand.label, '提交销售订单')
  assert.notEqual(registeredCommand.label, registeredCommand.key)

  const summary = buildCustomerPackagePreviewSummary({
    ...DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage,
    boundaries: Object.freeze({
      ...DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage.boundaries,
      rawBoundaryKey: false,
    }),
    workflows: Object.freeze([
      Object.freeze({
        key: 'unknown_command_workflow',
        label: '未知命令流程',
        status: 'preview_only',
        sourceModules: Object.freeze(['sales_orders']),
        ownerPools: Object.freeze(['sales']),
        factBoundary: 'workflow_only',
        nodes: Object.freeze([
          Object.freeze({
            key: 'sales_submit',
            type: 'human_task',
            ownerPool: 'sales',
            command: 'unknown_command_key',
          }),
          Object.freeze({
            key: 'end',
            type: 'end',
            ownerPool: 'sales',
          }),
        ]),
        guardrail: '测试未知命令只允许阻断，不把 raw key 当可见 label。',
      }),
    ]),
    processPolicies: Object.freeze([
      Object.freeze({
        key: 'unknown_policy_key',
        label: '',
        status: 'preview_only',
        kind: 'unknown_kind',
        rules: Object.freeze(['blocked']),
        guardrail: '测试空策略标签使用中文兜底。',
      }),
    ]),
    extensionPoints: Object.freeze([
      Object.freeze({
        key: 'raw_extension_key',
        label: '',
        status: 'preview_only',
        runtimeEnabled: false,
        guardrail: '测试空扩展点标签使用中文兜底。',
      }),
      Object.freeze({
        key: 'handler_extension_key',
        label: '测试扩展点处理器',
        status: 'preview_only',
        runtimeEnabled: false,
        handler: 'customerPackageHandler',
        guardrail: '测试 runtimeEnabled=false 也不能豁免客户包处理器。',
      }),
      Object.freeze({
        key: 'module_extension_key',
        label: '测试扩展模块',
        status: 'preview_only',
        runtimeEnabled: false,
        module: 'customerPackageModule',
        guardrail: '模块声明同样属于客户包执行代码，必须阻断。',
      }),
      Object.freeze({
        key: 'runtime_extension_key',
        label: '测试扩展执行开关',
        status: 'preview_only',
        runtimeEnabled: true,
        guardrail: '没有处理器也不能启用扩展执行。',
      }),
    ]),
  })

  const unknownCommand = summary.commandBindingChecks.find(
    (item) => item.key === 'unknown_command_key'
  )
  assert.equal(unknownCommand.status, 'blocked')
  assert.equal(unknownCommand.label, '命令绑定')
  assert.notEqual(unknownCommand.label, unknownCommand.key)

  const unknownPolicy = summary.strategyRegistryChecks.find(
    (item) => item.key === 'unknown_policy_key'
  )
  assert.equal(unknownPolicy.status, 'blocked')
  assert.equal(unknownPolicy.label, '策略预览')
  assert.notEqual(unknownPolicy.label, unknownPolicy.key)

  const unknownExtension = summary.extensionRegistryChecks.find(
    (item) => item.key === 'raw_extension_key'
  )
  assert.equal(unknownExtension.status, 'contract_preview_only')
  assert.equal(unknownExtension.label, '扩展边界')
  assert.notEqual(unknownExtension.label, unknownExtension.key)

  const handlerExtension = summary.extensionRegistryChecks.find(
    (item) => item.key === 'handler_extension_key'
  )
  assert.equal(handlerExtension.status, 'blocked')
  assert.equal(handlerExtension.label, '测试扩展点处理器')
  assert.match(handlerExtension.note, /客户包不得上传扩展点实现/)
  assert.equal(summary.unregisteredExtensionBindingCount, 3)
  assert.equal(handlerExtension.handlerAllowed, false)
  assert.equal('handler' in handlerExtension, false)
  for (const key of ['module_extension_key', 'runtime_extension_key']) {
    assert.equal(
      summary.extensionRegistryChecks.find((item) => item.key === key).status,
      'blocked'
    )
  }

  const unknownBoundary = summary.boundaries.find(
    (item) => item.key === 'rawBoundaryKey'
  )
  assert.equal(unknownBoundary.label, '配置边界')
  assert.notEqual(unknownBoundary.label, unknownBoundary.key)
})

test('devCustomerConfig: 配置字段直接显示路径和取值，技术状态使用可读文案', async () => {
  const source = (await Promise.all([
    'DevCustomerConfigPage.jsx',
    ...['AssetsPanel.jsx', 'CustomerConfigReview.jsx', 'CustomerConfigDeclarationTable.jsx', 'ReviewEvidence.jsx', 'DiffPanel.jsx', 'ValidationPanel.jsx', 'ReleasePanel.jsx', 'DryRunSummary.jsx', 'ReleaseApplySummary.jsx', 'CustomerPackageContents.jsx', 'CustomerStrategyReview.jsx', 'CustomerExtensionRegistry.jsx', 'presentation.jsx'].map((name) => `customer-config/${name}`),
  ].map((name) => readFile(new URL(`../pages/${name}`, import.meta.url), 'utf8')))).join('\n')

  assert.match(source, /ariaLabel="配置核对内容"/)
  assert.match(source, /aria-label="客户包声明"/u)
  assert.match(source, /<code\b[^>]*>\{row\.path\}<\/code>/u)
  assert.match(source, /data-customer-value-label="记录条件">\s*\{row\.conditions\.length \? row\.conditions\.map/u)
  assert.match(source, /const value = <code\b[^>]*>\{row\.value\}<\/code>/u)
  assert.match(source, /data-customer-value-label="声明值">\s*\{wide \? [^\n]+ : value\}/u)
  assert.match(source, /<td colSpan=\{4\}[^>]*>\{value\}<\/td>/u)

  assert.doesNotMatch(source, />runtime off</)
  assert.doesNotMatch(source, />handler forbidden</)
  assert.doesNotMatch(source, /禁止客户包 handler/)
  assert.doesNotMatch(source, /Compiled Catalogs/)
  assert.doesNotMatch(source, /Registry Checks/)
  assert.doesNotMatch(source, /State Machines And Policies/)
  assert.doesNotMatch(source, /Missing Customer Package/)
  assert.doesNotMatch(source, /Product Core/)
  assert.doesNotMatch(source, />business data</)
  assert.doesNotMatch(source, />config boundary</)
  assert.doesNotMatch(source, /fieldTruthCount\} fieldTruth/)
  assert.doesNotMatch(source, /fieldRequirementCount\} fieldRequirements/)
  assert.doesNotMatch(source, /defaultFieldCount\} defaults/)
  assert.doesNotMatch(source, />supplier snapshots protected</)
  assert.doesNotMatch(source, />canExecuteRealImport</)
  assert.doesNotMatch(source, />writesBusinessData</)
  assert.doesNotMatch(source, />writesConfigControl</)
  assert.doesNotMatch(source, />executionBoundary</)
  assert.doesNotMatch(source, /\{item\.implementationSource\}/)
  assert.doesNotMatch(source, /\{item\.catalogStatus\}/)
  assert.doesNotMatch(source, /\{item\.writeClass\}/)
  assert.doesNotMatch(source, /<Text>\{item\.writes\}<\/Text>/)
  assert.doesNotMatch(source, /<Text>\{item\.key\}<\/Text>/)
  assert.doesNotMatch(source, /<Tag>\{item\.moduleKey\}<\/Tag>/)
  assert.doesNotMatch(source, /status=\{item\.state\}/)
  assert.doesNotMatch(source, />override</)
  assert.doesNotMatch(source, /\{result\.reportPreview\}/)
  assert.doesNotMatch(source, /\{candidate\.key\} \/ \{candidate\.source\}/)
  assert.doesNotMatch(source, /<Text strong>\{item\.templateKey\}<\/Text>/)
  assert.doesNotMatch(source, /\{requirement\.key\}/)
  assert.doesNotMatch(source, /<Tag>\{requirement\.key\}<\/Tag>/)
  assert.doesNotMatch(
    source,
    /\{flow\.key\} \/ \{\(flow\.modules \|\| \[\]\)\.join/
  )
  assert.doesNotMatch(source, /\{item\.stateCount\} states/)
  assert.doesNotMatch(source, /\{item\.ruleCount\} rules/)
  assert.doesNotMatch(source, /<Tag>\{template\.key\}<\/Tag>/)
  assert.doesNotMatch(source, /\(item\.partyDefaultKeys \|\| \[\]\)\.join/)
  assert.match(
    source,
    /校验与来源/u
  )
  assert.doesNotMatch(source, /\{overview\.sourcePath\}/u)
  assert.doesNotMatch(source, /\{item\.sourcePath\}/)
  assert.match(source, /<Select\b[^>]*aria-label="客户包选择"/u)
  assert.doesNotMatch(source, /customerKey\.slice/)
  assert.doesNotMatch(source, /\$\{item\.label\} \(\$\{item\.customerKey\}\)/)
  assert.doesNotMatch(source, /\{item\.label\} \/ \{item\.customerKey\}/)
  assert.match(source, /candidate\.fieldKeyLabel/)
  assert.match(source, /candidate\.sourceLabel/)
  assert.match(source, /selectedTemplate\.templateKeyLabel/)
  assert.match(source, /template\.fieldRequirementItems\.map/)
  assert.match(source, /requirement\.requirementKeyLabel/)
  assert.match(source, /item\.buyerCompany/)
  assert.match(source, /item\.templateLabel/)
  assert.match(source, /item\.stateCountLabel/)
})

test('devCustomerConfig: 配置页仅查阅校验报告和发布记录', async () => {
  const source = (await Promise.all([
    'DevCustomerConfigPage.jsx',
    ...['AssetsPanel.jsx', 'CustomerConfigReview.jsx', 'DiffPanel.jsx', 'ValidationPanel.jsx', 'ReleasePanel.jsx', 'DryRunSummary.jsx', 'ReleaseApplySummary.jsx', 'presentation.jsx'].map((name) => `customer-config/${name}`),
  ].map((name) => readFile(new URL(`../pages/${name}`, import.meta.url), 'utf8')))).join('\n')
  assert.match(source, /重读报告/u)
  assert.doesNotMatch(source, /onApplyTestConfig|publishCustomerConfig|activateCustomerConfig/u)
  assert.match(source, /仅对应所选目标和批次/u)
  assert.doesNotMatch(source, /onRunDryRun|handleRunDryRun|onCheckReleaseReadiness|复制已检查清单|运行样本试跑|重新检查发布条件|从模板新建草稿|生成客户包流程候选/u)
})

test('devCustomerConfig: 视图、子任务和证据批次 query 恢复唯一值', async () => {
  const { resolveCustomerConfigLocation } = await import('../pages/customer-config/navigation.mjs')
  const value = resolveCustomerConfigLocation('customer=yoyoosun&view=import&action=test-apply&section=flow&release=a&release=b')
  assert.equal(value.canonicalSearch, 'customer=yoyoosun&view=import')
  assert.equal(value.activeTask, 'validation')
  assert.equal(resolveCustomerConfigLocation('customer=invalid&view=assets').canonicalSearch, 'customer=invalid&view=preflight&section=fields&detail=preview')
  assert.equal(resolveCustomerConfigLocation('view=diff&view=assets&section=flow').activeTask, 'review')
  assert.equal(resolveCustomerConfigLocation('view=preflight&section=evidence').activeDetail, 'evidence')
})

test('devCustomerConfig: 打印模板字段只读进入客户配置控制台', () => {
  const summary = buildPrintTemplateFieldSummary()

  assert.equal(summary.templateCount, 5)
  assert.equal(summary.sourceGroundedCount, 5)
  assert(summary.fieldTruthCount > 0)
  assert(summary.fieldRequirementCount > 0)
  assert.equal(summary.runtimeStatus, 'source_grounded')
  assert.equal(summary.sourcePath, 'web/src/erp/config/printTemplates.mjs')
  assert.equal(summary.sourceLabel, '打印模板字段配置')
  assert.equal(summary.behaviorDocPath, 'docs/design/打印模板字段与编辑行为清单.md')
  assert.equal(summary.behaviorDocLabel, '打印模板字段清单')
  assert.match(summary.boundary, /销售订单受理未接打印模板/)
  assert.deepEqual(
    summary.templates.map((item) => item.title),
    ['采购合同', '加工合同', '物料分析明细表', '色卡', '作业指导书']
  )
  assert(
    summary.templates.every(
      (item) =>
        item.readiness === 'source_grounded' &&
        item.runtimeStatus === 'official_template' &&
        item.factBoundary === 'read_snapshot_only' &&
        item.factBoundaryLabel === '只读快照' &&
        item.fieldTruthCount > 0 &&
        item.fieldTruthCountLabel.includes('字段真源') &&
        item.fieldRequirementCount > 0 &&
        item.fieldRequirementCountLabel.includes('字段要求') &&
        item.fieldRequirementItems.length === item.fieldRequirementCount &&
        item.fieldRequirementItems.every(
          (requirement) =>
            requirement.label &&
            requirement.sourceLabel.startsWith('来源：') &&
            requirement.boundary &&
            requirement.requirementKeyLabel === '字段要求锚点已登记'
        ) &&
        item.templateKeyLabel === '模板锚点已登记' &&
        item.moduleKeys.length > 0 &&
        item.sourceFileCount > 0
    )
  )
})

test('devCustomerConfig: 客户包打印默认方信息经 effective session 投影但不覆盖供应商', () => {
  const overview = buildCustomerConfigDevOverview({ customerKey: 'yoyoosun' })
  const { customerPackageSummary } = overview
  const printReview = overview.packageConsoleSummary.reviewChecklist.find(
    (item) => item.key === 'print-template-field-review'
  )
  assert.equal(customerPackageSummary.printTemplateDefaultCount, 2)
  assert(
    customerPackageSummary.printTemplateDefaults.every(
      (item) =>
        item.runtimeConsumed === true &&
        item.supplierDefaultsAllowed === false &&
        item.templateKeyLabel === '模板锚点已登记' &&
        item.partyDefaultKeysLabel.includes('默认方字段已登记') &&
        item.partyDefaultKeys.includes('buyerCompany') &&
        ['采购合同', '加工合同'].includes(item.templateLabel)
    )
  )
  assert.match(printReview.nextAction, /有效配置投影/)
})

test('devCustomerConfig: moduleStates 进入控制台预检但不改变默认客户包', () => {
  const summary = buildCustomerPackagePreviewSummary({
    ...DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage,
    moduleStates: Object.freeze([
      Object.freeze({
        moduleKey: 'shipments',
        state: 'read_only',
        reason: '试用阶段只允许查看出货模块',
      }),
      Object.freeze({
        moduleKey: 'finance',
        state: 'disabled',
        reason: '试用阶段暂不开放财务模块',
      }),
    ]),
  })

  assert.equal(
    summary.moduleStateCatalogCount,
    customerPackageCatalog.modules.length
  )
  assert.equal(summary.moduleStateOverrideCount, 2)
  assert.equal(
    summary.moduleStates.filter((item) => item.state === 'enabled').length,
    customerPackageCatalog.modules.length - 2
  )
  assert.deepEqual(
    summary.moduleStates.filter((item) => item.state !== 'enabled')
      .map((item) => [item.moduleKey, item.state, item.reason])
      .sort(),
    [
      ['finance', 'disabled', '试用阶段暂不开放财务模块'],
      ['shipments', 'read_only', '试用阶段只允许查看出货模块'],
    ].sort()
  )
  assert(
    summary.moduleStates
      .find((item) => item.moduleKey === 'sales_orders')
      ?.reason.includes('默认按启用处理')
  )
  assert.equal(
    summary.moduleStates.find((item) => item.moduleKey === 'shipments')
      ?.sourceLabel,
    '客户包覆盖'
  )
  assert.equal(
    summary.moduleStates.find((item) => item.moduleKey === 'sales_orders')
      ?.sourceLabel,
    '目录默认'
  )
})

test('devCustomerConfig: moduleStates 可见标签不 fallback 到 raw module key', () => {
  const customCatalog = {
    ...customerPackageCatalog,
    modules: customerPackageCatalog.modules.map((item) =>
      item.key === 'sales_orders' ? { ...item, label: '' } : item
    ),
  }

  const summary = buildCustomerPackagePreviewSummary(
    DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage,
    'config/customers/yoyoosun/customerPackage.mjs',
    customCatalog
  )
  const salesOrderModuleState = summary.moduleStates.find(
    (item) => item.moduleKey === 'sales_orders'
  )

  assert.equal(salesOrderModuleState.label, '已登记模块')
  assert.notEqual(salesOrderModuleState.label, salesOrderModuleState.moduleKey)
  assert.equal(salesOrderModuleState.stateLabel, '启用')
  assert.equal(salesOrderModuleState.sourceLabel, '目录默认')
})

test('devCustomerConfig: 列表字段取值区分覆盖、恢复默认和无效候选', () => {
  const base = DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage
  const override = { surfaceKey: 'sales_orders.default', fieldKey: 'source_no', visible: false, reason: '候选试用范围' }
  const fieldIn = (overrides) => buildCustomerPackagePreviewSummary({
    ...base,
    fieldPolicyOverrides: overrides,
  }).fieldVisibilityReview.find((item) => item.key === 'sales_orders.default.source_no')

  assert.deepEqual(
    [fieldIn([override]).defaultLabel, fieldIn([override]).candidateLabel, fieldIn([override]).sourceLabel],
    ['显示', '隐藏', '客户包覆盖']
  )
  assert.deepEqual(
    [fieldIn([]).candidateLabel, fieldIn([]).sourceLabel],
    ['显示', '目录默认']
  )
  assert.equal(fieldIn([{ ...override, visible: 'false' }]).candidateLabel, '待校验')
  assert.equal(fieldIn([{ ...override, visible: 'false' }]).candidateVisible, undefined)
  assert.equal(fieldIn([{ ...override, reason: { unexpected: true } }]).reason, '')
  assert.equal(fieldIn([override, { ...override, visible: true }]).candidateLabel, '待校验')
})

test('devCustomerConfig: 客户包明细随声明变化，不暴露其余打印方字段', () => {
  const base = DEV_CUSTOMER_CONFIG_REGISTRY.yoyoosun.customerPackage
  const sales = base.runtimeProcessSelections[0]
  const overview = buildCustomerConfigDevOverview({
    customerKey: 'yoyoosun',
    customerPackage: {
      ...base,
      runtimeProcessSelections: [{ ...sales, variantKey: 'approval_pmc' }],
      roleProfiles: [{ ...base.roleProfiles[0], displayName: '样本销售岗位' }],
      printTemplateDefaults: [{
        ...base.printTemplateDefaults[0],
        partyDefaults: { buyerCompany: '样本甲方', buyerPhone: 'SENSITIVE-FIXTURE-VALUE' },
      }],
    },
  })
  const summary = overview.customerPackageSummary
  assert.deepEqual(summary.runtimeProcessSelections, [{ ...sales, variantKey: 'approval_pmc' }])
  assert.deepEqual(summary.roleProfileNames, ['样本销售岗位'])
  assert.equal(summary.printTemplateDefaults[0].buyerCompany, '样本甲方')
  assert(!JSON.stringify(summary).includes('SENSITIVE-FIXTURE-VALUE'))
  assert.equal(summary.processPolicies.find((item) => item.key === 'close_policy').ruleItems[0].triggerLabel, '条件：必需节点完成后')
})

test('devCustomerConfig: 规则策略和打印默认方提供业务可读投影 label', () => {
  const summary = buildCustomerPackagePreviewSummary()
  const firstFieldCandidate =
    buildFieldNumberingDraftSummary().fieldCandidates[0]
  const firstBusinessFlow = summary.businessFlows[0]
  const firstStateMachine = summary.stateMachines[0]
  const firstProcessPolicy = summary.processPolicies[0]

  assert.equal(firstFieldCandidate.fieldKeyLabel, '字段锚点已登记')
  assert.match(firstFieldCandidate.sourceLabel, /^来源：/)
  assert.notEqual(firstFieldCandidate.fieldKeyLabel, firstFieldCandidate.key)

  assert.match(firstBusinessFlow.moduleRouteLabel, /^关联模块：\d+ 个$/)

  assert.match(firstStateMachine.stateCountLabel, /^\d+ 个状态$/)
  assert.match(firstStateMachine.transitionCountLabel, /^\d+ 条转换$/)
  assert.doesNotMatch(firstStateMachine.stateCountLabel, /states/)
  assert.doesNotMatch(firstStateMachine.transitionCountLabel, /transitions/)

  assert.match(firstProcessPolicy.ruleCountLabel, /^\d+ 条规则$/)
  assert.doesNotMatch(firstProcessPolicy.ruleCountLabel, /rules/)
  assert(firstProcessPolicy.ruleItems.length > 0)
  assert.deepEqual(firstProcessPolicy.ruleItems[0], {
    key: 'policy-rule-1',
    triggerLabel: '条件：可选评审未配置时',
    resultLabel: '结果：进入人工评审',
    declaration: { key: 'skip_optional_review_when_unconfigured', decision: 'manual_review_required' },
    note: '',
  })
  assert.doesNotMatch(
    firstProcessPolicy.ruleItems[0].triggerLabel,
    /skip_optional_review_when_unconfigured/
  )
  assert.doesNotMatch(
    firstProcessPolicy.ruleItems[0].resultLabel,
    /manual_review_required/
  )

  assert.deepEqual(
    summary.printTemplateDefaults.map((item) => item.templateLabel),
    ['采购合同', '加工合同']
  )
  assert.deepEqual(
    summary.printTemplateDefaults.map((item) => item.templateKeyLabel),
    ['模板锚点已登记', '模板锚点已登记']
  )
  assert(
    summary.printTemplateDefaults.every((item) =>
      item.partyDefaultKeysLabel.endsWith('默认方字段已登记')
    )
  )
})

test('devCustomerConfig: 配置包预检控制台区分预览与正式发布门禁', () => {
  const overview = buildCustomerConfigDevOverview({ customerKey: 'yoyoosun' })
  const summary = buildCustomerPackageConsoleSummary({
    menuSummary: overview.menuSummary,
    fieldNumberingSummary: overview.fieldNumberingSummary,
    printTemplateSummary: overview.printTemplateSummary,
    customerPackageSummary: overview.customerPackageSummary,
    importSummary: overview.importSummary,
  })

  assert.equal(summary.primaryStatus, 'PREVIEW_READY')
  assert.equal(summary.reviewDecision.status, 'REVIEW_READY')
  assert.match(summary.reviewDecision.summary, /正式发布仍须/)
  assert.match(summary.reviewDecision.nextAction, /核对差异和预览界面/)
  assert.deepEqual(
    summary.decisionCards.map((item) => item.status),
    ['REVIEW_READY', 'blocked_by_design', 'release_gate_required']
  )
  assert.deepEqual(
    summary.preflightStages.map((item) => item.status),
    [
      'passed',
      'passed',
      'preview_only',
      'preview_only',
      'release_gate_required',
    ]
  )
  assert(summary.validationChecks.some((item) => item.key === 'real-import'))
  assert(summary.validationChecks.some((item) => item.key === 'module-states'))
  assert(
    summary.validationChecks.some(
      (item) => item.key === 'unregistered-strategy' && item.status === 'passed'
    )
  )
  assert(
    summary.validationChecks.some(
      (item) =>
        item.key === 'unregistered-extension' && item.status === 'passed'
    )
  )
  assert(
    summary.validationChecks.some(
      (item) => item.key === 'workflow-closed-loop' && item.status === 'passed'
    )
  )
  assert(
    summary.validationChecks.some(
      (item) => item.key === 'role-coverage' && item.status === 'passed'
    )
  )
  assert(
    summary.validationChecks.some(
      (item) =>
        item.key === 'illegal-state-transition' && item.status === 'passed'
    )
  )
  assert(
    summary.validationChecks.some((item) => item.key === 'rollback-no-facts')
  )
  assert(
    summary.validationChecks.some(
      (item) => item.key === 'print-template-boundary'
    )
  )
  assert.deepEqual(
    summary.versionGates.map((item) => item.enabled),
    [false, false, false]
  )
  assert(
    summary.registryChecks.some((item) =>
      item.note.includes('策略实现不得由客户包上传')
    )
  )
  const extensionChecks = buildCustomerPackagePreviewSummary().extensionRegistryChecks
  assert(
    extensionChecks.some((item) =>
      item.note.includes('没有运行时扩展能力')
    )
  )
  const visibleTexts = [
    ...[...summary.registryChecks, ...extensionChecks].flatMap((item) => [
      item.label,
      item.note,
      item.handlerAllowedLabel,
    ]),
    ...(
      buildCustomerPackagePreviewSummary().compiledCatalogSummary || []
    ).flatMap((item) => [item.label, item.summary, item.note]),
  ]
    .filter(Boolean)
    .join('\n')
  assert.doesNotMatch(visibleTexts, /process policy/)
  assert.doesNotMatch(visibleTexts, /business flow/)
  assert.doesNotMatch(visibleTexts, /state machine/)
  assert.doesNotMatch(visibleTexts, /Product Core/)
  assert.doesNotMatch(visibleTexts, /handler/)
  assert.deepEqual(
    summary.versionAuditSupport.map((item) => item.status),
    [
      'snapshot_supported',
      'rollback_supported',
      'audit_supported',
    ]
  )
  assert.deepEqual(
    summary.reviewChecklist.map((item) => item.status),
    [
      'passed',
      'draft_only',
      'preview_only',
      'source_grounded',
      'preview_only',
      'report_gate_only',
      'release_gate_required',
    ]
  )
  assert(
    summary.qaCommands.some((item) =>
      item.command.includes(
        '--out output/customers/yoyoosun/customer-package-preview.json'
      )
    )
  )
  assert.doesNotMatch(
    collectConsoleVisibleText(summary),
    /fieldTruth|override|party defaults|moduleStates|module_states|enabled|read_only|disabled|dry-run evidence|execution report gate|effective session|\bDB\b|config\/customers|web\/src|scripts\/import/u
  )
})

test('devCustomerConfig: 总览区分 runtime、draft 和 blocked 能力', () => {
  const overview = buildCustomerConfigDevOverview({ customerKey: 'yoyoosun' })

  assert.equal(overview.customerKey, 'yoyoosun')
  assert.equal(overview.sourceLabel, '客户配置包说明')
  assert.deepEqual(
    overview.runtimePieces.map((item) => item.key),
    ['brand-menu']
  )
  assert.deepEqual(
    overview.runtimePieces.map((item) => item.sourceLabel),
    ['客户菜单配置']
  )
  assert.deepEqual(
    overview.draftPieces.map((item) => item.key),
    ['field-numbering', 'process-package']
  )
  assert.deepEqual(
    overview.draftPieces.map((item) => item.sourceLabel),
    ['字段编号配置', '客户配置包']
  )
  assert.deepEqual(
    overview.blockedPieces.map((item) => item.key),
    ['real-import']
  )
  assert.deepEqual(
    overview.blockedPieces.map((item) => item.sourceLabel),
    ['导入工具入口']
  )
  assert.equal(overview.packageConsoleSummary.primaryStatus, 'PREVIEW_READY')
})
