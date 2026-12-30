export const DOCUMENT_INVENTORY_PATH = 'docs/文档清单.md'

export const RECEIPT_DOCUMENT_TESTS = [
  'web/src/dev-workbench/config/devReceiptConsistency.test.mjs',
  'web/src/dev-workbench/config/devDecisionCatalog.test.mjs',
  'web/src/dev-workbench/config/devModeling.test.mjs',
]

export function isReceiptDocumentInput(file) {
  return file === 'docs/business/warehouse/仓库与品质业务.md' ||
    file === 'server/internal/data/testdata/receipt-gates.json' ||
    file === 'server/internal/biz/workflow_task_catalog.json' ||
    file === 'web/src/common/consts/workflowTaskDiscovery.generated.mjs' ||
    RECEIPT_DOCUMENT_TESTS.includes(file) ||
    /^web\/src\/dev-workbench\/config\/devDecision(?:Definitions|Catalog)\.mjs$/u.test(file) ||
    /^server\/internal\/(?:biz|data)\/(?:quality_inspection|purchase_receipt)(?:_\w+)?\.go$/u.test(file) ||
    /^web\/src\/dev-workbench\/.*\/(?:devModeling|devFulfillmentRelations|devFulfillmentSubflow|devTaskHandling|devTaskSwimlanes|devBpmn|devFlowStateCatalog|devReceiptConsistency|DevReceiptConsistency|DecisionRulesView|TaskSwimlanes)\.(?:mjs|jsx)$/u.test(file)
}

export function listInventoryDocuments(inventory) {
  return Array.from(inventory.matchAll(/^\|[ \t]*`([^`\r\n]+\.md)`[ \t]*\|([^\r\n]*)/gmu), ([, path, use]) => ({
    path,
    bookmark: use.trimStart().startsWith('旧书签入口 · '),
  }))
}

export function listInventoryMarkdownPaths(inventory) {
  return listInventoryDocuments(inventory).map(({ path }) => path)
}

export function isBusinessWorkbenchDocumentPath(file) {
  if (!isWorkbenchDocumentPath(file) || Object.hasOwn(mergedDocumentTargets, file)) return false
  return file === 'docs/README.md' || file === 'docs/manuals/业务使用手册.md' ||
    /^docs\/(?:product|business|customers)\//u.test(file)
}

export function isCoreWorkbenchDocumentPath(file) {
  if (Object.hasOwn(mergedDocumentTargets, file) || file === 'docs/engineering/security/个人信息委托处理协议模板.md') return false
  return file === 'docs/README.md' || /^docs\/(?:product|business|architecture|design|engineering)\//u.test(file)
}

// 旧地址只指向已收录正文，不为已删除文件创建目录项。
export const mergedDocumentTargets = Object.freeze({
  'docs/architecture/各类流程建模边界评审.md': 'docs/architecture/业务节点驱动规范.md#modeling-responsibilities',
  'docs/architecture/产品款号物料清单边界评审.md': 'docs/architecture/主数据源单据事实边界评审.md#product-sku',
  'docs/architecture/客户供应商主数据评审.md': 'docs/architecture/主数据源单据事实边界评审.md#partner-data',
  'docs/architecture/业务附件证据边界评审.md': 'docs/architecture/主数据源单据事实边界评审.md#attachments',
  'docs/architecture/生产工艺路线与在制品边界评审.md': 'docs/architecture/生产订单源单边界评审.md#正式生产主线',
  'docs/architecture/订单采购边界评审.md': 'docs/architecture/生产订单源单边界评审.md#order-purchase',
  'docs/product/产品能力进度台账.md': 'docs/README.md#capability-evidence',
  'docs/customers/yoyoosun/客户交付矩阵.md': 'docs/customers/yoyoosun/README.md#delivery-evidence',
  'docs/customers/yoyoosun/客户配置草案.md': 'docs/customers/yoyoosun/README.md#role-verification',
  'docs/customers/yoyoosun/角色能力与流程矩阵.md': 'docs/customers/yoyoosun/README.md#role-verification',
  'docs/customers/yoyoosun/流程编排闭环矩阵.md': 'docs/customers/yoyoosun/README.md#role-verification',
  'docs/customers/yoyoosun/试用账号角色菜单核对清单.md': 'docs/customers/yoyoosun/README.md#role-verification',
  'docs/customers/yoyoosun/试用人员全页面手工验收清单.md': 'docs/customers/yoyoosun/README.md#role-verification',
  'docs/customers/yoyoosun/客户闭环交付验收清单.md': 'docs/customers/yoyoosun/README.md#delivery-evidence',
  'docs/customers/yoyoosun/问题待办.md': 'docs/customers/yoyoosun/README.md#客户输入与变更',
  'docs/customers/yoyoosun/决策日志.md': 'docs/customers/yoyoosun/README.md#customer-decisions',
  'docs/product/README.md': 'docs/README.md#capability-evidence',
  'docs/product/产品完成路线图.md': 'docs/README.md#product-direction',
  'docs/business/roles/README.md': 'docs/business/roles/角色权限矩阵.md',
  'docs/business/roles/多甲方角色能力与流程编排.md': 'docs/business/roles/角色权限矩阵.md#role-assignment',
  'docs/business/warehouse/README.md': 'docs/business/warehouse/仓库与品质业务.md',
  'docs/business/finance/README.md': 'docs/business/finance/财务业务与核销.md',
  'docs/business/README.md': 'docs/business/页面来源生成入口规则.md',
  'docs/business/workflow/README.md': 'docs/business/页面来源生成入口规则.md#总图',
  'docs/business/workflow/业务与协同流程地图.md': 'docs/business/页面来源生成入口规则.md#总图',
  'docs/business/业务主链路数据流向与字段来源规则.md': 'docs/business/页面来源生成入口规则.md#field-lineage',
  'docs/business/业务数据生命周期与页面动作规则.md': 'docs/business/页面来源生成入口规则.md#lifecycle',
  'docs/business/状态字典与生命周期索引.md': 'docs/business/页面来源生成入口规则.md#精确合同索引--canonical-contract-index',
  'docs/business/workflow/通知预警催办与升级.md': 'docs/business/页面来源生成入口规则.md#escalation',
  'docs/design/README.md': 'docs/design/ui-design/交互设计说明.md',
  'docs/design/ui-design/README.md': 'docs/design/ui-design/交互设计说明.md#预览入口--previews',
  'docs/design/ui-design/设计依据.md': 'docs/design/ui-design/交互设计说明.md#design-rationale',
  'docs/design/移动端岗位任务页改版.md': 'docs/design/ui-design/交互设计说明.md#交互设计',
  'docs/design/菜单与正式入口合同.md': 'docs/design/ui-design/交互设计说明.md#可见与可执行边界',
  'docs/design/打印模板实现原理.md': 'docs/design/打印模板字段与编辑行为清单.md#print-implementation',
  'docs/engineering/文档可视化渲染设计.md': 'docs/design/可视化表达规范.md#rendering-sources',
  'docs/engineering/README.md': 'docs/engineering/模块实施治理.md',
  'docs/engineering/项目治理地图.md': 'docs/engineering/模块实施治理.md#governance',
  'docs/engineering/研发效能工作台设计.md': 'docs/engineering/模块实施治理.md#implementation-workbench-entrypoints',
  'docs/engineering/testing/主链验收计划与证据边界.md': 'docs/engineering/testing/自动化测试策略.md#business-chain-acceptance-matrix',
  'docs/engineering/testing/全页面试用验收数据.md': 'docs/engineering/testing/自动化测试策略.md#seed-business-values',
  'docs/engineering/发布门禁.md': 'docs/engineering/部署约定.md#分层门禁',
  'docs/engineering/持续交付设计.md': 'docs/engineering/部署约定.md#ci-主链',
  'docs/engineering/新增甲方客户实施流程.md': 'docs/engineering/部署约定.md#customer-onboarding',
  'docs/engineering/observability/README.md': 'docs/engineering/observability/日志链路追踪与审计.md',
  'docs/engineering/observability/服务端观测接入.md': 'docs/engineering/observability/日志链路追踪与审计.md#server-observability',
  'docs/engineering/observability/集中日志接入与运维.md': 'docs/engineering/observability/日志链路追踪与审计.md#central-logging',
  'docs/engineering/security/README.md': 'docs/engineering/security/运维安全与勒索恢复.md',
  'docs/engineering/security/应用安全与验证边界.md': 'docs/engineering/security/运维安全与勒索恢复.md#application-security',
  'docs/engineering/security/个人信息处理与系统使用治理.md': 'docs/engineering/security/运维安全与勒索恢复.md#privacy-governance',
  'docs/manuals/README.md': 'docs/manuals/业务使用手册.md',
})

export function readWorkbenchBookmarks(source) {
  const anchors = new Set()
  const rows = source.split(/\r?\n/u).flatMap((line) => {
    const match = /^\|\s*(?:<a id="([\p{L}\p{N}][\p{L}\p{M}\p{N}._:-]*)"><\/a>\s*[^|]*|默认入口)\s*\|\s*\[[^\]]+\]\(([^\s)]+\.md(?:#[^\s)]+)?)\)\s*\|\s*$/u.exec(line)
    if (!match) return []
    const anchor = match[1] || ''
    if (anchors.has(anchor)) throw new Error(`重复的文档书签 ${anchor || '默认入口'}`)
    anchors.add(anchor)
    return [[anchor, match[2]]]
  })
  if (!anchors.has('')) throw new Error('文档书签入口需要明确默认目标')
  return Object.fromEntries(rows)
}

export function isWorkbenchDocumentPath(file) {
  if (['README.md', 'AGENTS.md', 'progress.md', 'tools/plush-erp-mcp/README.md'].includes(file)) return true
  if (!/^(?:config|deployments|docs|scripts|server|web|\.agents\/skills)\/.+\.md$/u.test(file) ||
      /[\\:%?#\u0000]/u.test(file) || file.split('/').slice(1).some((part) => !part || part.startsWith('.'))) {
    return false
  }

  if (/(?:^|\/)(?:raw-source-files|private|assets|output|tmp|node_modules)(?:\/|$)/iu.test(file) ||
      file.endsWith('/甲方反馈记录.md') ||
      file.startsWith('docs/archive/') ||
      /^deployments\/[^/]+\/env\//u.test(file)) {
    return false
  }

  // Deployment evidence is read from its controlled release channel. Only its
  // descriptive README files and templates are part of the document library.
  const evidence = /^deployments\/[^/]+\/evidence\/(.+)$/u.exec(file)?.[1]
  return !evidence || /^(?:[^/]+\/)?(?:README\.md|[^/]+-template\.md)$/u.test(evidence)
}
