import { DOCUMENT_FIGURES } from './devDocumentFigures.mjs'

// 业务图与绘图位置是多对多的。正式入口、图名和核对方法仍从规范读取，行号由语法树提供。
const chain = 'flow-state/BusinessChainDesigner#BusinessChainDesignCanvas'
const atlas = 'flow-state/FulfillmentChainCanvas#WorkbenchDiagramCanvas'
const documentSite = 'DevDocumentFigure#WorkbenchDiagramCanvas'
const statistics = 'erp/components/business-visualizations/useBusinessStatistics#StatisticsChart'

// 图种描述主要表达方式。阅读任务和引用状态分别保留，不能从标题或绘图组件推断。
export const figureKinds = Object.freeze({
  flow: '流程图',
  decision: '决策图表',
  state: '状态图',
  relations: '关系图',
  architecture: '架构与拓扑图',
  time: '时序与进度图',
  statistics: '统计图表',
  matrix: '矩阵与对照表',
  hierarchy: '层级图',
})

const bindings = {
  业务地图: ['map', chain, figureKinds.relations],
  公式体系: ['formulas', 'flow-state/BusinessFormulaCharts#FormulaDiagram', figureKinds.statistics],
  订单履约总图: ['fulfillment', atlas, figureKinds.relations],
  节点上下游关系图: ['neighbors', 'modeling/NodeReader#NodeRelations', figureKinds.relations],
  采购链路图: ['purchase', chain, figureKinds.flow],
  'ERP 六层职责图': ['erp-layers', documentSite, figureKinds.architecture],
  接口系统关系图: ['system', 'DevIntegrationSystemArchitecture#DevIntegrationDiagram', figureKinds.architecture],
  采购入库节点图: ['purchase-inbound', documentSite, figureKinds.relations],
  'ERD 实体关系图': ['entities', 'DevIntegrationERD#DevIntegrationDiagram', figureKinds.relations],
  数据血缘图: ['lineage', 'DevIntegrationArchitecture#DevIntegrationDiagram', figureKinds.relations],
  请求时序图: ['sequence', 'DevIntegrationSequence#DevIntegrationDiagram', figureKinds.time],
  'DMN 决策表与决策需求图': ['decisions', 'flow-state/DecisionRequirements#WorkbenchDiagramCanvas', figureKinds.decision],
  状态机: ['states', 'flow-state/StateRulesView#BusinessFlowDiagram', figureKinds.state],
  '岗位职责图、责任矩阵': ['roles', 'DevTaskResponsibilityMatrix#DiagramViewer', figureKinds.matrix],
  审批流程图: ['approval', 'flow-state/TaskSwimlanes#WorkbenchDiagramCanvas', figureKinds.flow],
  异常分支与回接图: ['exception', atlas, figureKinds.relations],
  纠正关系图: ['corrections', chain, figureKinds.relations],
  依赖传播图: ['impact', 'customer-config/CustomerConfigImpact#DiagramViewer', figureKinds.relations],
  业务覆盖矩阵: ['coverage', 'DevTestingPage#CoverageSection', figureKinds.matrix],
  执行时间线: ['playback', 'DevBusinessChainAuditPage#DevRecordPlayback', figureKinds.time],
  选测分布: ['scope', 'quality-gates/QualityGateRunView#erp-dev-diagnosis-scopes', figureKinds.statistics],
  发布条件分支图: ['release', 'delivery/version/shared#erp-dev-release-tree', figureKinds.decision],
  发布记录分布条: ['history', 'delivery/version/buildVersionWorkspace#erp-dev-history-distribution', figureKinds.statistics],
  成套备份与隔离恢复核验闭环: ['recovery', 'delivery/recovery/SecurityPanel#WorkbenchTopology', figureKinds.flow],
  网络与存储拓扑图: ['network', 'DevInfrastructurePage#WorkbenchTopology', figureKinds.architecture],
  部署拓扑图: ['deploy', 'DevDeploymentTopology#DiagramViewer', figureKinds.architecture],
  迁移事务与恢复图: ['migration', 'DevDatabaseMigrationFlow#DiagramViewer', figureKinds.flow],
  '树状图、脑图': ['mindmap', 'DevDocsMindmap#DiagramViewer', figureKinds.hierarchy],
  '关系差异图、精确对照表': ['comparison', 'customer-config/CustomerConfigRelations#DiagramViewer', figureKinds.matrix],
}

export function registeredFigureKind(label) {
  return bindings[label]?.[2]
}

export const usageLabels = {
  erp: 'ERP 使用',
  workbench: '控制台使用',
  document: '文档展示',
  demo: '仅演示',
  unused: '未发现引用',
  outside: '目录外使用',
  unknown: '待核对',
}

const reports = [
  ['delivery', '交付订单分布图', '交付汇总', '各组有多少订单已经交齐？', '按当前页比较订单数，点击色块查对应状态的来源订单。'],
  ['receivables', '客户应收账龄图', '应收账龄', '各客户的未结金额集中在哪个账龄？', '同币种按当前页比较未结金额，点击色块查账龄明细。'],
]
const erpProgressFigures = [
  [
    'batch',
    'erp/components/business-visualizations/ProductionInlineProgress#progressbar',
    '批次甘特图',
    '生产进度',
    '/erp/business-dashboard?view=production',
    '哪些批次同时加工、哪批受阻或委外停留？',
    '点工序筛选批次。按实际开工、完工时间画条，同日精确时刻自动展开。菱形表示单个时间点，进行中标至最近更新。点时间条在本行查明细。',
  ],
  [
    'order-milestones',
    'erp/components/business-visualizations/OrderInlineProgress#progressbar',
    '订单履约里程碑进度',
    '订单交付',
    '/erp/business-dashboard?view=orders&scope=active',
    '这张销售订单推进到哪个履约阶段、每段完成了多少？',
    '按 6 阶段里程碑轨道展示各段推进比例与单据血缘，兼容单款、多款同单位与多款混单位明细交齐口径，未知关联不画假 0%。',
  ],
  [
    'progress-list',
    'erp/components/business-visualizations/ProgressCompactContent#progressbar',
    '列表交付进度',
    '订单交付 / 生产进度',
    '/erp/business-dashboard?view=orders',
    '各单当前实发或有效完工进度与在制批次分布如何？',
    '在交付进度主表内对齐展示实际出货/订购或有效完工/计划进度条，生产视图辅以在制、委外、待检、不合格批次分布微标。',
  ],
  [
    'production-stages',
    'erp/components/business-visualizations/BusinessProgressSummary#progressbar',
    '生产阶段进度',
    '生产进度（移动端与关联单）',
    '/erp/business-dashboard?view=production&scope=all',
    '领料、生产与质检各阶段推进情况如何？',
    '在移动端进度详情与订单展开的关联生产单中呈现领料、生产、质检阶段进度条与核对口径。',
  ],
]
const quantityFigures = [
  {
    id: 'workflow-steps',
    site: 'erp/components/workflow/WorkflowProcessStageTrack#workflow-process-stage',
    kind: figureKinds.time,
    label: '流程交接与耗时轨',
    task: '任务追溯',
    workbench: { tool: '任务管理', view: '流程追溯' },
    question: '哪一步耗时最长，现在由谁办理？',
    interaction: '按同一流程最长耗时对比，点选步骤核对审批和交接记录。并行在办环节分别显示。',
    links: [{ name: '任务管理 · 流程追溯', to: '/erp/task-board?view=flow' }],
  },
  {
    id: 'workflow-exceptions',
    site: 'erp/components/workflow/WorkflowExceptionBoard#workflow-exceptions__route',
    kind: figureKinds.flow,
    label: '异常处置闭环链路',
    task: '任务追溯',
    workbench: { tool: '任务管理', view: '异常跟踪' },
    question: '异常在哪个环节，复检后是否需要再次处置？',
    interaction: '点选阶段占比筛选异常，再选异常单核对责任岗位与处理用时。',
    links: [{ name: '任务管理 · 异常跟踪', to: '/erp/task-board?view=exceptions' }],
  },
  {
    id: 'document-topology',
    site: 'common/components/diagram/DocumentTopology#TopologyCanvas',
    kind: figureKinds.relations,
    label: '单据血缘拓扑图',
    task: '进度与数量',
    workbench: { tool: '订单交付', view: '订单详情 · 全部单据' },
    question: '一份收货关联哪些订单，哪些批次退回返工？',
    interaction: '桌面点「全部单据」查看全图。可用加号放大、拖动画布、按图例选线或全屏查看。点单据高亮上下游，原位查状态记录。虚线表示返工、退回或纠正。',
    links: [{ name: '订单交付 · 打开订单查血缘', to: '/erp/business-dashboard?view=orders&scope=all' }],
  },
  {
    id: 'delivery-change',
    site: 'common/components/diagram/DeliveryDumbbell#erp-delivery-dumbbell',
    kind: figureKinds.time,
    label: '交期变化哑铃图',
    task: '进度与数量',
    workbench: { tool: '订单交付', view: '交期与预警' },
    question: '现交期比原承诺提前或延后几天？',
    interaction: '空心为原交期，实心为现交期。向右延期、向左提前，每天 4 像素，超过 12 天看天数。待审申请不改变承诺。',
    links: [{ name: '逐款交付 · 交期对照', to: '/erp/business-dashboard?view=orders&display=lines' }],
  },
  {
    id: 'share',
    site: 'common/components/diagram/PercentageStackBar#erp-percentage-stack',
    label: '百分比堆积条形图',
    task: '经营统计',
    workbench: { tool: '业务汇总', view: '交付汇总 / 应收账龄' },
    question: '每组订单的交付状态或未结金额的账龄各占多少？',
    interaction: '按行合计归一化，零合计不画条。经营统计点分段查来源，异常跟踪点分段筛选处置阶段。',
    links: reports.map(([id, , view]) => ({ name: `${view} · 占比`, to: `/erp/dashboard?summary=statistics&report=${id}&display=chart&scale=share` })),
  },
  {
    id: 'shortage',
    site: 'common/components/diagram/MaterialShortageChart#erp-material-shortage',
    label: '物料缺口图',
    task: '进度与数量',
    workbench: { tool: '生产订单', view: '物料齐套' },
    question: '哪些物料还不够领？',
    interaction: '打开生产订单的物料齐套，按计划需求比较已领、可发与净缺口。无库存查看权限时仅展示计划与已领。',
    links: [{ name: '生产订单 · 物料齐套', to: '/erp/production/orders' }],
  },
]
const progress = {
  BusinessProgressSummary: '生产阶段进度',
  OrderInlineProgress: '订单履约里程碑进度',
  ProductionInlineProgress: '批次甘特图',
  ProgressCompactContent: '列表交付进度',
}

export function buildFigureUsage(entries, inventory) {
  const bySite = Object.groupBy(inventory, ({ site }) => site)
  const claimed = new Set()
  function attach(item, site, status) {
    claimed.add(site)
    const sources = bySite[site] ?? []
    const expectedScope = status === 'erp' ? 'erp' : 'workbench'
    const verified = sources.length && sources.every((row) => row.scope === expectedScope)
    return { ...item, sources, status: verified ? status : 'unknown' }
  }
  const rows = entries.map((entry) => {
    const [id, site] = bindings[entry.label] ?? []
    const doc = DOCUMENT_FIGURES.find(({ key }) => key === id)
    return attach({ ...entry, id, doc }, site, doc ? 'document' : 'workbench')
  })
  for (const [id, label, view, question, interaction] of reports) {
    rows.push(attach({
      id,
      label,
      question,
      interaction,
      task: '经营统计',
      kind: figureKinds.statistics,
      workbench: { tool: '业务汇总', view },
      links: [{ name: `${view} · 图表`, to: `/erp/dashboard?summary=statistics&report=${id}&display=chart` }],
    }, statistics, 'erp'))
  }
  for (const [id, site, label, view, to, question, interaction] of erpProgressFigures) {
    rows.push(attach({
      id,
      label,
      question,
      interaction,
      task: '进度与数量',
      kind: figureKinds.time,
      workbench: { tool: '交付进度', view },
      links: [{ name: `${view} · ${label}`, to }],
    }, site, 'erp'))
  }
  for (const { site, ...item } of quantityFigures) {
    rows.push(attach({ kind: figureKinds.statistics, ...item }, site, 'erp'))
  }
  // 一个组件可能仅提供绘制能力。没有业务绑定的调用留待确认，不推断实际页面或用户访问次数。
  for (const [site, sources] of Object.entries(bySite)) {
    if (claimed.has(site)) continue
    const [path, kind] = site.split('#')
    const name = path.split('/').at(-1)
    const outside = kind === 'progressbar' && path.startsWith('erp/') && sources[0].scope === 'erp'
    const { scope } = sources[0]
    const status = outside ? 'outside' : ['demo', 'unused'].includes(scope) ? scope : 'unknown'
    rows.push({
      id: site,
      label: outside ? progress[name] || name : `${name} · ${kind}`,
      kind: outside ? figureKinds.time : null,
      task: outside ? '进度与数量' : '绘图位置',
      status,
      question: outside ? 'ERP 进度条尚未关联目录条目' : '此调用是否对应独立图形？',
      interaction: outside ? '已定位进度条声明，需核对使用页面和适用范围。' : '可能是共用画布、内部图层或演示。核对调用后再关联正式入口。',
      sources,
      links: [],
    })
  }
  return rows
}

// 热更新可能让新视图读到旧模块保留的索引。缺项须可见，不能当作已确认的空列表。
export function readFigureEvidence(sources) {
  const callers = new Set()
  const scenarios = new Set()
  let missingCallers = false
  let missingScenarios = false
  for (const source of sources) {
    if (Array.isArray(source.callers)) {
      for (const call of source.callers) {
        if (call?.file && Number.isInteger(call.line) && call.line > 0) callers.add(`web/${call.file}:${call.line}`)
        else missingCallers = true
      }
    } else missingCallers = true
    if (Array.isArray(source.scenarios)) {
      for (const name of source.scenarios) {
        if (typeof name === 'string' && name) scenarios.add(name)
        else missingScenarios = true
      }
    } else missingScenarios = true
  }
  return { callers: [...callers], scenarios: [...scenarios], missingCallers, missingScenarios }
}

export function checkFigureBindings(entries, rows) {
  const errors = []
  const ids = new Set()
  const routes = new Set()
  for (const row of rows) {
    if (!row.id || ids.has(row.id)) errors.push(`缺少或重复图形标识：${row.label}`)
    ids.add(row.id)
    if (row.task !== '绘图位置' && !Object.values(figureKinds).includes(row.kind)) errors.push(`未登记图形种类：${row.label}`)
    const { missingCallers, missingScenarios } = readFigureEvidence(row.sources)
    if (missingCallers || missingScenarios) errors.push(`绘图引用索引不完整：${row.label}`)
    if (!row.links.length) continue
    const route = row.links[0].to
    if (routes.has(route)) errors.push(`重复主入口：${route}`)
    routes.add(route)
    if (!row.sources.length || row.status === 'unknown') errors.push(`绘图实现缺失：${row.label}`)
    if (row.doc && new URL(route, 'https://workbench.local').searchParams.get('figure') !== row.id) errors.push(`专题图错联：${row.label}`)
  }
  for (const label of Object.keys(bindings)) {
    if (!entries.some((item) => item.label === label)) errors.push(`目录绑定失效：${label}`)
  }
  return errors
}
