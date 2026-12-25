import { DEV_DEVELOPMENT_RESOURCES_ROUTE, DEV_INTEGRATION_ROUTE } from './devRoutes.mjs'
import { projectGraphEdgeKey } from './devProjectGraph.mjs'
import { layoutProjectGraph } from './devProjectGraphLayout.mjs'
import {
  DEV_DEPLOYMENT_TOPOLOGY,
  DEV_SYSTEM_ARCHITECTURE_FULL,
  DEV_SYSTEM_ARCHITECTURE_SECTIONS,
  DEV_SYSTEM_ARCHITECTURE_SOURCES,
  DEV_SYSTEM_ARCHITECTURE_SUMMARY,
} from './devSystemArchitecture.mjs'

const registration = 'web/src/dev-workbench/config/devSystemArchitecture.mjs'
const stateBoundary = DEV_SYSTEM_ARCHITECTURE_SOURCES.workflow.path
const completeGraph = DEV_SYSTEM_ARCHITECTURE_FULL
const topology = DEV_DEPLOYMENT_TOPOLOGY
const findSection = (id) => DEV_SYSTEM_ARCHITECTURE_SECTIONS.find((section) => section.id === id)

function projectArchitecture(nodeIds, extraNodes = [], extraEdges = []) {
  const ids = new Set(nodeIds)
  return {
    nodes: nodeIds.map((id) => completeGraph.nodes.find((node) => node.id === id)),
    edges: completeGraph.edges.filter(({ from, to }) => ids.has(from) && ids.has(to)).concat(extraEdges),
    extraNodes,
  }
}

const summary = DEV_SYSTEM_ARCHITECTURE_SUMMARY
const entry = findSection('entry')
const overview = {
  ...summary,
  nodes: [entry.nodes.find(({ id }) => id === 'web'), ...summary.nodes],
  edges: [
    ...entry.edges,
    topology.edges.find(({ from, to }) => from === 'web' && to === 'application'),
    ...summary.edges.filter(({ from }) => from === 'application'),
  ],
}
const backend = projectArchitecture(['configuration', 'desktop', 'rbac', 'transport', 'service', 'biz', 'repository'])
const business = projectArchitecture(
  ['source', 'workflow', 'reporting', 'master', 'biz', 'purchase', 'quality', 'inventory'],
  [
    {
      id: 'process',
      label: '流程运行时',
      description: 'ProcessRuntime 维护流程实例、节点、分支和等待条件，依节点契约调用白名单领域命令。',
      sources: ['workflow'],
    },
    {
      id: 'fact',
      label: '库存事实',
      description: '负责入库的领域动作在事务内确认过账并写入库存流水。inventory_txns 记录实际库存影响，余额用于查询。',
      sources: ['workflow', 'domain'],
      shape: 'cylinder',
    },
  ],
  [
    { from: 'process', to: 'workflow', label: '登记流程任务', kind: 'reference' },
    { from: 'process', to: 'biz', label: '按条件调用领域命令', kind: 'conditional' },
    { from: 'biz', to: 'inventory', label: '办理库存动作' },
    { from: 'purchase', to: 'inventory', label: '收货行来源', kind: 'reference' },
    { from: 'quality', to: 'inventory', label: '核对检验结论', kind: 'reference' },
    { from: 'inventory', to: 'fact', label: '事务过账' },
  ],
)
const delivery = projectArchitecture(findSection('delivery').nodes.map(({ id }) => id))

const views = {
  overview: {
    label: '系统总览',
scope: '入口与数据',
title: summary.name,
    description: '电脑和手机共用 Web 入口。研发控制台从独立入口查工程依据。',
    legend: '实线表示请求或数据访问，圆柱表示数据库和附件存储。',
    graph: overview,
    groups: [{ label: '单客户部署 · 应用与数据', nodeKeys: ['web', 'application', 'postgres', 'attachments'] }],
    sources: ['entry', 'compose', 'workbench'],
    drilldowns: {
      application: { label: '查看后端分层', view: 'backend', node: 'biz' },
      workbench: { label: '查看工程交付', view: 'delivery', node: 'workbench' },
    },
  },
  backend: {
    label: '后端分层',
scope: '请求与权限',
title: '后端分层与访问控制',
    description: '沿 server、service、biz 到 data 查一次请求。入口授权与领域校验各有职责。',
    legend: '实线表示调用。虚线表示客户配置、权限等约束。',
    graph: backend,
    sources: ['layers', 'configuration', 'permissions'],
    drilldowns: {
      biz: { label: '查看业务边界', view: 'business', node: 'biz' },
      repository: { label: '查看部署拓扑', view: 'deployment', node: 'postgres' },
    },
  },
  business: {
    label: '业务边界',
scope: '任务与事实',
title: '业务边界与事实写入',
    description: '任务完成表示协同结束。实际入账须查归属领域动作与正式流水。',
    legend: '实线表示调用或写入，虚线表示引用。标注「按条件」的箭头遵循流程节点契约。',
    graph: business,
    sources: ['workflow', 'domain', 'rules'],
    purchaseNodes: ['workflow', 'process', 'purchase', 'quality', 'inventory', 'fact'],
  },
  deployment: {
    label: '部署拓扑',
scope: '应用与存储',
title: '部署拓扑',
    description: '单客户部署设计。实际入口、版本、健康与恢复点按登记目标核对。',
    legend: '应用目标内的 Web 容器代理 Go 请求。附件按目标配置使用受管或外部 S3。',
    graph: topology,
    groups: topology.groups,
    sources: ['compose', 'version', 'recovery'],
    evidence: ['version', 'recovery'],
  },
  delivery: {
    label: '工程交付',
scope: '制品与回执',
title: '工程交付与回读',
    description: '沿 GitLab、固定制品和登记目标查验证、部署及恢复依据。',
    legend: '目标的实际运行版本、健康与备份以正式入口的回执为准。',
    graph: delivery,
    sources: ['delivery', 'version', 'migration', 'recovery'],
    evidence: ['version', 'recovery'],
    drilldowns: { target: { label: '查看部署拓扑', view: 'deployment', node: 'application' } },
  },
}

export const INTEGRATION_SYSTEM_VIEWS = Object.entries(views).map(([value, { label, scope }]) => ({
  value, label, description: scope,
}))

export const INTEGRATION_SYSTEM_QUESTIONS = [
  { label: '请求从哪里进来？', view: 'overview', node: 'web' },
  { label: '后端怎样分发并校验请求？', view: 'backend', node: 'service' },
  { label: '任务完成为何未入账？', view: 'business', node: 'workflow' },
  { label: '库存事实在哪里写入？', view: 'business', node: 'fact' },
  { label: '应用和数据部署在哪里？', view: 'deployment', node: 'application' },
  { label: '怎样查版本与交付证据？', view: 'delivery', node: 'readback' },
]

export const INTEGRATION_FULL_ARCHITECTURE = `${DEV_DEVELOPMENT_RESOURCES_ROUTE}?view=relationships&example=architecture&architecture=full`
export const integrationSystemDiagramKey = (view) => view === 'overview' ? 'system' : `system-${view}`

export function resolveIntegrationSystemView(params) {
  const value = (key) => params.getAll(key).length === 1 ? params.get(key) : ''
  const requested = value('systemView')
  const view = Object.hasOwn(views, requested) ? requested : 'overview'
  const node = value('systemNode')
  const { graph } = views[view]
  return {
    view,
    reading: value('systemReading') === 'questions' ? 'questions' : 'layers',
    node: [...graph.nodes, ...(graph.extraNodes || [])].some(({ id }) => id === node) ? node : '',
  }
}

export function integrationSystemHref(search, { view, node }) {
  const params = new URLSearchParams(search)
  params.set('view', 'architecture')
  params.set('architectureTab', 'system')
  for (const [key, value] of [['systemView', view === 'overview' ? '' : view], ['systemNode', node]]) {
    params.delete(key)
    if (value) params.set(key, value)
  }
  return `${DEV_INTEGRATION_ROUTE}?${params}`
}

function diagramGroup({ label, nodeKeys }, nodes) {
  const members = nodeKeys.map((id) => nodes[id])
  const left = Math.min(...members.map(({ x, width }) => x - width / 2))
  const right = Math.max(...members.map(({ x, width }) => x + width / 2))
  const top = Math.min(...members.map(({ y, height }) => y - height / 2))
  const bottom = Math.max(...members.map(({ y, height }) => y + height / 2))
  return { label, x: left - 11, y: top - 31, width: right - left + 22, height: bottom - top + 44, tone: 'lane' }
}

export function buildIntegrationSystemDiagram(view = 'overview') {
  const { title, description, legend, graph, groups = [], sources, drilldowns, purchaseNodes, evidence } = views[view]
  const nodes = [...graph.nodes, ...(graph.extraNodes || [])]
  const geometry = layoutProjectGraph({ ...graph, nodes, directed: true }, 'architecture', 1050, 'LR')
  const sourcePaths = (keys) => keys.map((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key].path).filter(Boolean)
  const margin = 24
  return {
    key: integrationSystemDiagramKey(view),
    kind: 'system',
    title,
    description,
    legend,
    width: geometry.width + 2 * margin,
    height: geometry.height + 2 * margin,
    offset: margin,
    groups: groups.map((group) => diagramGroup(group, geometry.nodes)),
    sourceInfo: {
      description: '由项目架构登记与正式领域文档提供。',
      references: [registration, ...sourcePaths(sources)],
      sourceKeys: sources,
    },
    nodes: nodes.map(({ id, label, shape, description: detail, sources: sourceKeys }) => {
      const { x, y, width, height } = geometry.nodes[id]
      const tone = shape === 'cylinder' ? 'inventory'
        : ['workbench', 'bridge', 'gitlab', 'artifact', 'mirror', 'target', 'migration', 'readback', 'backup'].includes(id) ? 'quality'
          : 'source'
      return {
        key: id,
        label,
        shape,
        width,
        height,
        x: x - width / 2,
        y: y - height / 2,
        detail,
        tone,
        sourceKeys,
        drilldown: drilldowns?.[id],
        purchaseLinks: purchaseNodes?.includes(id),
      }
    }),
    relations: graph.edges.map((edge) => {
      const key = projectGraphEdgeKey(edge)
      const { path, label: position } = geometry.edges[key]
      return {
        ...edge,
        key,
        path,
        route: [position],
        dashed: edge.kind === 'reference',
        tone: edge.kind === 'conditional' ? 'finance' : 'source',
        sources: [view === 'business' ? stateBoundary : registration],
      }
    }),
    evidence,
    purchaseLinks: Boolean(purchaseNodes),
  }
}
