import { withIntegrationLegend } from './devIntegrationLegend.mjs'
import { projectGraphEdgeKey } from './devProjectGraph.mjs'
import { layoutProjectGraph } from './devProjectGraphLayout.mjs'
import { wireSegments } from '../../common/components/diagram/wireGeometry.mjs'
import {
  DEV_DEPLOYMENT_TOPOLOGY,
  DEV_SYSTEM_ARCHITECTURE_EXTENSIONS,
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
    graph: summary,
    groups: [{ label: '单客户部署 · 应用与数据', nodeKeys: ['web', 'application', 'postgres', 'attachments'] }],
    sources: ['entry', 'compose', 'workbench'],
  },
  backend: {
    label: '后端分层',
scope: '请求与权限',
title: '后端分层与访问控制',
    description: '沿 server、service、biz 到 data 查一次请求。入口授权与领域校验各有职责。',
    graph: backend,
    sources: ['layers', 'configuration', 'permissions'],
  },
  business: {
    label: '业务边界',
scope: '任务与事实',
title: '业务边界与事实写入',
    description: '任务完成表示协同结束。实际入账须查归属领域动作与正式流水。',
    graph: business,
    sources: ['workflow', 'domain', 'rules'],
  },
  extensions: {
    label: '六层与内外扩展',
    scope: '节点与双扩展',
    title: '六层业务内核、内外双扩展与同源投影',
    description: '合作方已有订单只读合同。外部适配与节点执行尚未实施。只有领域用例可以写账。',
    graph: DEV_SYSTEM_ARCHITECTURE_EXTENSIONS,
    groups: [
      { label: '六层业务内核', nodeKeys: ['access', 'runtime', 'usecase', 'ledgers'] },
      { label: '对内配置漏斗', nodeKeys: ['package', 'variant'] },
      { label: '对外三档防腐接入', nodeKeys: ['partner', 'adapter', 'executor', 'gateway'] },
      { label: 'SSOT 双界面单向投影', nodeKeys: ['catalog', 'docs', 'harness'] },
    ],
    sources: ['integration', 'nodes', 'contracts', 'configuration', 'domain', 'workflow', 'workbench'],
  },
  deployment: {
    label: '部署拓扑',
scope: '应用与存储',
title: '部署拓扑',
    description: '单客户部署设计。实际入口、版本、健康与恢复点按登记目标核对。',
    graph: topology,
    groups: topology.groups,
    sources: ['compose', 'version', 'recovery'],
  },
  delivery: {
    label: '工程交付',
scope: '制品与回执',
title: '工程交付与回读',
    description: '沿 GitLab、固定制品和登记目标查验证、部署及恢复依据。',
    graph: delivery,
    sources: ['delivery', 'version', 'migration', 'recovery'],
  },
}

export const INTEGRATION_SYSTEM_VIEWS = Object.entries(views).map(([value, { label, scope }]) => ({
  value, label, description: scope,
}))

const integrationSystemDiagramKey = (view) => view === 'overview' ? 'system' : `system-${view}`

export function resolveIntegrationSystemView(params) {
  const value = (key) => params.getAll(key).length === 1 ? params.get(key) : ''
  const requested = value('systemView')
  const view = Object.hasOwn(views, requested) ? requested : 'overview'
  const node = value('systemNode')
  const { graph } = views[view]
  return {
    view,
    node: [...graph.nodes, ...(graph.extraNodes || [])].some(({ id }) => id === node) ? node : '',
  }
}

function diagramGroup({ label, nodeKeys }, nodes) {
  const members = nodeKeys.map((id) => nodes[id])
  const left = Math.min(...members.map(({ x, width }) => x - width / 2))
  const right = Math.max(...members.map(({ x, width }) => x + width / 2))
  const top = Math.min(...members.map(({ y, height }) => y - height / 2))
  const bottom = Math.max(...members.map(({ y, height }) => y + height / 2))
  return { label, x: left - 11, y: top - 31, width: right - left + 22, height: bottom - top + 44, tone: 'lane' }
}

// 各组独立排版，避免多路接入把六层主线挤进配置或投影的分区框。
function extensionLayout(graph, groups) {
  const [core, internal, external, projections] = groups.map(({ nodeKeys }) => layoutProjectGraph({
    directed: true,
    nodes: graph.nodes.filter(({ id }) => nodeKeys.includes(id)),
    edges: graph.edges.filter(({ from, to }) => nodeKeys.includes(from) && nodeKeys.includes(to)),
  }, 'architecture', 1050, 'LR'))
  const nodes = {}
  const edges = {}
  let number = 0
  function place(group, dx, dy) {
    for (const [key, node] of Object.entries(group.nodes)) {
      nodes[key] = { ...node, x: node.x + dx, y: node.y + dy }
    }
    for (const [key, { path, label: [x, y], continuation }] of Object.entries(group.edges)) {
      const segments = wireSegments(path, [1, 1, dx, dy])
      const shifted = segments.map(({ start, end }, i) => {
        const move = !i || continuation ? `M ${start.x} ${start.y} ` : ''
        return `${move}L ${end.x} ${end.y}`
      })
      edges[key] = { path: shifted.join(' '), label: [x + dx, y + dy] }
      if (continuation) edges[key].continuation = { number: ++number, ports: [segments[0].end, segments[1].start] }
    }
  }
  const gap = 72
  const middle = projections.height + gap
  const bottom = middle + core.height + gap
  place(core, 0, middle)
  place(internal, core.nodes.access.x - internal.nodes.package.x, projections.height - internal.height)
  place(projections, core.width - projections.width, 0)
  place(external, core.nodes.usecase.x - external.nodes.gateway.x, bottom)
  for (const edge of graph.edges) {
    const key = projectGraphEdgeKey(edge)
    if (edges[key]) continue
    const a = nodes[edge.from]
    const b = nodes[edge.to]
    const sign = Math.sign(b.y - a.y)
    const start = a.y + sign * a.height / 2
    const end = b.y - sign * b.height / 2
    edges[key] = { path: `M ${a.x} ${start} L ${b.x} ${end}`, label: [(a.x + b.x) / 2, (start + end) / 2] }
  }
  return { nodes, edges, width: core.width, height: bottom + external.height }
}

export function buildIntegrationSystemDiagram(view = 'overview') {
  const { title, description, graph, groups = [], sources } = views[view]
  const nodes = [...graph.nodes, ...(graph.extraNodes || [])]
  const geometry = view === 'extensions'
    ? extensionLayout(graph, groups)
    : layoutProjectGraph({ ...graph, nodes, directed: true }, 'architecture', 1050, 'LR')
  const sourcePaths = (keys) => keys.map((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key].path).filter(Boolean)
  const margin = 24
  return withIntegrationLegend({
    key: integrationSystemDiagramKey(view),
    kind: 'system',
    notation: view === 'deployment' ? topology.notation : summary.notation,
    title,
    description,
    width: geometry.width + 2 * margin,
    height: geometry.height + 2 * margin,
    offset: margin,
    groups: groups.map((group) => diagramGroup(group, geometry.nodes)),
    sourceInfo: {
      description: `本图依据${sources.map((key) => DEV_SYSTEM_ARCHITECTURE_SOURCES[key].label).join('、')}。`,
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
      }
    }),
    relations: graph.edges.map((edge) => {
      const key = projectGraphEdgeKey(edge)
      const { path, label: position, continuation } = geometry.edges[key]
      return {
        ...edge,
        key,
        path,
        route: [position],
        continuation,
        dashed: edge.kind === 'reference',
        connectionKind: edge.kind === 'conditional' ? 'condition' : undefined,
        sources: [view === 'business' ? stateBoundary : registration],
      }
    }),
  })
}
