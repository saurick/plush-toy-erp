import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_BUSINESS_RULES_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DOCS_ROUTE,
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_VISUALIZATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_HUB_ROUTE,
  DEV_INFRASTRUCTURE_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_UI_DESIGN_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_TASK_HANDLING_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
} from './devRoutes.mjs'

export { DEV_HUB_ROUTE }
export const DEV_HUB_ALL_GROUP = 'all'

export const DEV_HUB_ITEMS = Object.freeze([
  Object.freeze({
    key: 'product-core',
    searchKeywords: Object.freeze(['需求记录', '决定版本', '影响范围']),
    englishTitle: 'Requirement Changes',
    group: '产品治理 / Product Governance',
    route: DEV_PRODUCT_CORE_ROUTE,
    source: 'web/dev-server/README.md',
    truthSource: '控制台专用数据库中的需求记录和决定历史',
    status: '需求记录与版本追溯',
    guardrails: Object.freeze([
      '确认需求不等于发布或验收',
      '不进生产构建 / No prod build',
    ]),
    description: '登记需求、追溯决定版本和影响范围',
  }),
  Object.freeze({
    key: 'permission-relationships',
    englishTitle: 'Effective Access',
    group: '权限治理 / Access Governance',
    route: DEV_PERMISSION_RELATIONSHIPS_ROUTE,
    source: 'docs/architecture/配置与权限策略.md',
    truthSource:
      '员工账号、岗位、最终权限解释、正式菜单投影、仓库范围与已启用审批设置',
    status: '只读运行投影 / Read-only projection',
    guardrails: Object.freeze([
      '只读复用现有权限与菜单投影 / Existing access and menu projection only',
      '不汇入任务、单据、流程或业务事实 / Permission relationships only',
      '不在本页写权限 / No permission writes',
      '不进生产构建 / No prod build',
    ]),
    description: '岗位权限、实际侧栏与数据范围',
  }),
  Object.freeze({
    key: 'status-flows',
    searchKeywords: Object.freeze(['业务链观察', '订单全流程', '财务关联', '异常处理']),
    englishTitle: 'Business Chain Observatory',
    group: '业务链治理 / Business Chain Governance',
    route: DEV_STATUS_FLOWS_ROUTE,
    source: 'docs/architecture/业务链与运行轨迹边界.md',
    truthSource: '代码合同、业务链与运行轨迹文档及已登记客户配置包',
    status: '只读观察与差异检查 / Read-only inspection',
    guardrails: Object.freeze([
      '来源、协同、运行与事实分层 / Layered chain truth',
      '客户配置只叠加 / Customer overlay only',
      '禁止通用改状态 / No generic status write',
      '不进生产构建 / No prod build',
    ]),
    description: '查看订单全流程、异常处理、财务关联和节点输入输出。',
  }),
  Object.freeze({
    key: 'flow-explorer',
    englishTitle: 'Flow Explorer',
    group: '业务链治理 / Business Chain Governance',
    route: DEV_FLOW_EXPLORER_ROUTE,
    source: 'docs/engineering/研发效能工作台设计.md#business-chain-design-draft',
    truthSource: '复用已登记业务链路、规则与岗位责任投影',
    status: '本地阅读视图 / Local reading views',
    guardrails: Object.freeze([
      '视图只保存在当前浏览器 / Browser-local views only',
      '不修改正式流程、状态或业务事实 / No business writes',
      '不进生产构建 / No prod build',
    ]),
    description: '查看节点、链路、业务场景和订单履约，沿上下游查阅办理条件与结果。',
  }),
  Object.freeze({
    key: 'business-rules',
    searchKeywords: Object.freeze(['状态机', '状态流转', '红冲', '生命周期', '财务口径', '决策规则', '决策表', 'DMN']),
    englishTitle: 'Business Rules',
    group: '业务链治理 / Business Chain Governance',
    route: DEV_BUSINESS_RULES_ROUTE,
    source: 'docs/business/状态字典与生命周期索引.md',
    truthSource: '状态、动作、流程、事实、交接与财务的正式合同及同源规则目录',
    status: '只读规则定义 / Read-only definitions',
    guardrails: Object.freeze([
      '规则与业务链同源 / Shared rule definitions',
      '记录引用不伪装成状态转换 / Record relations are not transitions',
      '不进生产构建 / No prod build',
    ]),
    description: '查看状态流转、流程定义、事实规则与财务口径。',
  }),
  Object.freeze({
    key: 'task-handling',
    englishTitle: 'Task Handling',
    group: '业务链治理 / Business Chain Governance',
    route: DEV_TASK_HANDLING_ROUTE,
    source: 'docs/design/ui-design/交互设计说明.md',
    truthSource: '正式任务目录、动作规则与共享办理分类',
    status: '只读任务清单、任务流和通用办理规则',
    guardrails: Object.freeze(['电脑覆盖同权限下的手机办理能力', '只读核对，不执行业务操作', '不进生产构建 / No prod build']),
    description: '按事项核对岗位交接和设备分工，切换流程分支并查阅关联规则。',
  }),
  Object.freeze({
    key: 'integration',
    englishTitle: 'Interfaces and Data',
    group: '产品治理 / Product Governance',
    route: DEV_INTEGRATION_ROUTE,
    source: 'server/docs/api.md',
    truthSource: '公共契约生成物、正式 API 文档及既有质量门禁证据',
    status: '只读合同与边界 / Read-only contracts and boundaries',
    guardrails: Object.freeze([
      '图与项目关系图同源 / Shared boundary graph',
      '验证结果回到既有门禁 / Existing quality evidence only',
      '外部协作身份尚未开放 / External collaboration identities are not open',
      '不进生产构建 / No prod build',
    ]),
    description: '接口合同、授权、并发幂等与验证依据',
  }),
  Object.freeze({
    key: 'infrastructure',
    englishTitle: 'Network and Storage',
    group: '研发资源 / Development Resources',
    route: DEV_INFRASTRUCTURE_ROUTE,
    source: 'server/deploy/compose/prod/README.md',
    truthSource: '部署拓扑、登录合同与成套恢复指引',
    status: '只读设计推演',
    guardrails: Object.freeze(['不探测网络和存储', '推演不能替代环境回执', '不进生产构建 / No prod build']),
    description: '查厂内与外网路径、业务数据、附件、故障影响与恢复条件',
    searchKeywords: ['VPN', 'Tunnel', '短信', 'S3', '隔离恢复'],
  }),
  Object.freeze({
    key: 'docs',
    searchKeywords: Object.freeze(['开发文档']),
    englishTitle: 'Project Docs',
    group: '文档治理 / Docs',
    route: DEV_DOCS_ROUTE,
    source: 'docs/**/*.md',
    truthSource: '当前工作区 Markdown / Workspace Markdown',
    status: '本地只读 / Local read-only',
    guardrails: Object.freeze([
      '不进菜单 / No menu',
      '不接 RBAC / No RBAC',
      '不进生产构建 / No prod build',
    ]),
    description: '搜索与阅读正式依据',
  }),
  Object.freeze({
    key: 'project-skills',
    searchKeywords: Object.freeze(['工程规范与 Skill', '项目规则', 'AGENTS.md', '授权边界']),
    englishTitle: 'Project Skills',
    group: '文档治理 / Docs',
    route: DEV_PROJECT_SKILLS_ROUTE,
    source: '.agents/skills/README.md',
    truthSource: '仓库 AGENTS.md、项目 Skill、metadata 与 skill-health 检查',
    status: '只读选用与结构检查 / Read-only guidance',
    guardrails: Object.freeze([
      '来源随仓库维护 / Repository sources only',
      '结构检查不代表实际执行 / Structure is not execution evidence',
      '不进生产构建 / No prod build',
    ]),
    description: '查项目规则、任务授权、Skill 流程和 Agent 分工',
  }),
  Object.freeze({
    key: 'visualization',
    searchKeywords: Object.freeze(['图例', '图解', '可视化表达', '建模规范', 'BPMN', 'DMN']),
    englishTitle: 'Visualization Guide',
    group: '文档治理 / Docs',
    route: DEV_VISUALIZATION_ROUTE,
    source: 'docs/design/可视化表达规范.md',
    truthSource: '可视化表达规范与隔离图例',
    status: '只读选用 / Read-only guidance',
    guardrails: Object.freeze([
      '图例不代表运行或验收 / Examples are not runtime evidence',
      '不进生产构建 / No prod build',
    ]),
    description: '按读者任务选择表达，查看可点图例',
  }),
  Object.freeze({
    key: 'testing',
    searchKeywords: Object.freeze(['改动验证', '测试执行']),
    englishTitle: 'Verification',
    group: '验证治理 / QA',
    route: DEV_TESTING_ROUTE,
    source: 'docs/engineering/testing/自动化测试策略.md',
    truthSource: '测试策略与原始回执',
    status: '只读证据 / Read-only evidence',
    guardrails: Object.freeze([
      'Codex 负责选测、准备数据、执行和核对回执',
      '历史证据对应原受测版本与范围',
      '命令索引使用正式文档 / No reference commands',
      '不进生产构建 / No prod build',
    ]),
    description: '看验证步骤和分类，按需查看实际报告',
  }),
  Object.freeze({
    key: 'business-chain-audit',
    searchKeywords: Object.freeze(['链路实测']),
    englishTitle: 'Business Chain Reports',
    group: '验证治理 / QA',
    route: DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
    source: 'docs/engineering/研发效能工作台设计.md#链路实测报告-__devbusiness-chain-audit',
    truthSource: '当前控制台保存的实跑批次、逐步观察、问题与原始证据清单',
    status: '只读批次报告 / Read-only reports',
    guardrails: Object.freeze([
      '历史证据独立呈现 / Historical evidence stays distinct',
      '不替代当前业务链定义 / Reuse current chain definitions',
      '不执行复跑或修改结论 / No execution or manual verdict writes',
      '不进生产构建 / No prod build',
    ]),
    description: '实跑批次、问题与逐步证据',
  }),
  Object.freeze({
    key: 'quality-gates',
    englishTitle: 'Quality Gates',
    group: '验证治理 / QA',
    route: DEV_QUALITY_GATES_ROUTE,
    source: 'scripts/qa/README.md',
    truthSource: '正式 full / strict runner、门禁回执与执行端 operation',
    status: '分端验证 / Environment-specific verification',
    guardrails: Object.freeze([
      '只运行固定 full / strict 动作 / Fixed actions only',
      '门禁回执是唯一结果真源 / Receipt is the only result truth',
      '一次性数据库与有界清理 / Disposable database and bounded cleanup',
      '不接受命令、路径、凭据或任意目标 / No arbitrary input',
      '不进生产构建 / No prod build',
    ]),
    description: '按改动匹配验证范围，核对本机回执与门禁规则',
  }),
  Object.freeze({
    key: 'ui-design',
    searchKeywords: Object.freeze(['UI 交互设计']),
    englishTitle: 'UI Interaction Design',
    group: '产品设计 / Product Design',
    route: DEV_UI_DESIGN_ROUTE,
    source: 'docs/design/ui-design',
    truthSource: '交互设计目录 / UI design',
    status: '资产预览 / Asset preview',
    guardrails: Object.freeze([
      '只预览资产 / Preview only',
      '不写运行时 / No runtime writes',
      '不进生产构建 / No prod build',
    ]),
    description: '走交互稿，查设计说明与依据',
  }),
  Object.freeze({
    key: 'customer-config',
    englishTitle: 'Customer Config',
    group: '客户治理 / Customer Governance',
    route: DEV_CUSTOMER_CONFIG_ROUTE,
    source: 'config/customers/yoyoosun',
    truthSource: '已登记客户配置包 / Registered customer package',
    status: '预检与发布控制台 / Preflight & release console',
    guardrails: Object.freeze([
      '发布前预检 / Preflight before release',
      '不做真实导入 / No real import',
      '不写核心规则 / No core rules',
    ]),
    description: '配置包预检、差异与发布记录',
  }),
  Object.freeze({
    key: 'database-migration',
    englishTitle: 'Database Migration',
    group: '交付治理 / Delivery',
    route: DEV_DATABASE_MIGRATION_ROUTE,
    source: 'docs/engineering/研发效能工作台设计.md#数据库迁移-__devdatabase-migration',
    truthSource: 'migration / schema 真源、固定目标身份、备份恢复与读回',
    status: '日常只读，本机启动恢复时可办理 / Local recovery only',
    guardrails: Object.freeze([
      '固定 shared-dev / Fixed shared-dev',
      '准备与执行分离 / Prepare then execute',
      '真实备份恢复 / Verified backup restore',
      '无关工作区变化不触发重建',
      '结果未知不重试 / No retry when unknown',
      '禁止任意目标或命令 / No arbitrary target or shell',
      '不进生产构建 / No prod build',
    ]),
    description:
      '备份恢复、升级计划与结果',
  }),
  Object.freeze({
    key: 'version-center',
    englishTitle: 'Release & Deployment',
    group: '交付治理 / Delivery',
    route: DEV_VERSION_CENTER_ROUTE,
    source: 'docs/engineering/研发效能工作台设计.md#版本发布与部署中心-__devversion-center',
    truthSource: 'GitLab 不可变制品、固定目标预检与 operation 回执',
    status: '只读核对 / Read-only evidence',
    guardrails: Object.freeze([
      '固定 GitLab 项目 / Fixed repository',
      '固定登记目标 / Registered targets',
      '只查制品和记录 / Evidence only',
      '不进生产构建 / No prod build',
    ]),
    description: '制品、部署与回滚回执',
  }),
  Object.freeze({
    key: 'drill-recovery',
    englishTitle: 'Security & Recovery',
    group: '交付治理 / Delivery',
    route: DEV_DRILL_RECOVERY_ROUTE,
    source: 'docs/engineering/security/运维安全与勒索恢复.md',
    truthSource: '应用安全合同、固定目标预检与恢复 / operation 回执',
    status: '只读核验 / Read-only catalog',
    guardrails: Object.freeze([
      '复用 operation 真源 / Reuse operation truth',
      '缺少专门运行回执的安全项保持未核验',
      '按风险分级 / Risk-tiered drills',
      '新目标先登记 / Register targets first',
      '故障注入默认关闭 / Fault injection disabled by default',
      '不接受任意目标或命令 / No arbitrary target or shell',
      '不进生产构建 / No prod build',
    ]),
    description:
      '目标安全、备份与恢复证据',
  }),
].map((item) => {
  const navigation = DEV_SECONDARY_NAV_ITEMS.find((entry) => entry.key === item.key)
  return Object.freeze({
    ...item,
    areaKey: navigation.areaKey,
    title: `${navigation.label} / ${item.englishTitle}`,
  })
}).sort((a, b) => DEV_SECONDARY_NAV_ITEMS.findIndex((item) => item.key === a.key) - DEV_SECONDARY_NAV_ITEMS.findIndex((item) => item.key === b.key)))

export function isDevHubEnabled(env = import.meta.env) {
  return env?.DEV === true
}

function normalizeKeyword(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
}

function normalizeFilters(filters = '') {
  if (typeof filters === 'string') {
    return {
      keyword: filters,
      group: DEV_HUB_ALL_GROUP,
    }
  }
  return {
    keyword: filters?.keyword || '',
    group: filters?.group || DEV_HUB_ALL_GROUP,
  }
}

export function getDevHubGroupOptions(items = DEV_HUB_ITEMS) {
  const groups = Array.from(
    new Set(items.map((item) => item.group).filter(Boolean))
  )
  return [
    { label: '全部 / All', value: DEV_HUB_ALL_GROUP },
    ...groups.map((group) => ({ label: group, value: group })),
  ]
}

export function filterDevHubItems(items = DEV_HUB_ITEMS, filters = '') {
  const { keyword, group } = normalizeFilters(filters)
  const normalizedKeyword = normalizeKeyword(keyword)
  const normalizedGroup = String(group || DEV_HUB_ALL_GROUP)

  return items.filter((item) => {
    if (
      normalizedGroup !== DEV_HUB_ALL_GROUP &&
      item.group !== normalizedGroup
    ) {
      return false
    }
    if (!normalizedKeyword) return true

    const haystack = [
      item.title,
      item.label,
      item.group,
      item.route + (item.search || ''),
      item.truthSource,
      item.status,
      item.description,
      ...(item.searchKeywords || []),
      ...(Array.isArray(item.guardrails) ? item.guardrails : []),
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(normalizedKeyword)
  })
}

export function buildDevHubSummary(items = DEV_HUB_ITEMS) {
  const groupSet = new Set(items.map((item) => item.group).filter(Boolean))
  const guardrailSet = new Set(
    items.flatMap((item) =>
      Array.isArray(item.guardrails) ? item.guardrails : []
    )
  )
  return {
    entryCount: items.length,
    groupCount: groupSet.size,
    guardrailCount: guardrailSet.size,
    devOnly: true,
    boundary:
      'DEV-only fixed local orchestration; local operating-system user boundary, not ERP RBAC; no formal menu, production build, arbitrary target, path, shell, SQL or credential input',
  }
}
