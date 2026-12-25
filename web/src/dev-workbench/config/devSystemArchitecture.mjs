import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_INTEGRATION_TITLE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
} from './devRoutes.mjs'
import { RpcTransport } from '../../common/consts/rpcMethods.generated.mjs'

export const DEV_SYSTEM_ARCHITECTURE_KEY = 'architecture'

export const FULL_ARCHITECTURE_READING = {
  relation: '调用与数据关系',
  reference: '引用与约束',
}

export const DEV_SYSTEM_ARCHITECTURE_SOURCES = Object.freeze({
  entry: { label: '正式前端入口', path: 'docs/当前真源与交接顺序.md' },
  layers: { label: '后端分层', path: 'server/README.md' },
  rpc: { label: DEV_INTEGRATION_TITLE, route: DEV_INTEGRATION_ROUTE },
  permissions: { label: '权限关系', route: `${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?tab=graph` },
  configuration: { label: '客户配置与权限策略', path: 'docs/architecture/配置与权限策略.md' },
  domain: { label: '主数据、源单据与事实边界', path: 'docs/architecture/主数据源单据事实边界评审.md' },
  capabilities: { label: '产品能力进度台账', path: 'docs/product/产品能力进度台账.md' },
  workflow: { label: '状态、Workflow 与 Fact 边界', path: 'docs/architecture/状态工作流事实边界.md' },
  rules: { label: '业务规则', route: DEV_BUSINESS_RULES_ROUTE },
  compose: { label: '生产部署与附件存储', path: 'server/deploy/compose/prod/README.md' },
  trace: { label: '日志、链路追踪与审计', path: 'docs/engineering/observability/日志链路追踪与审计.md' },
  workbench: { label: '研发控制台设计', path: 'docs/engineering/研发效能工作台设计.md', headingId: 'development-resources' },
  delivery: { label: '持续交付设计', path: 'docs/engineering/持续交付设计.md' },
  migration: { label: '数据库迁移', route: DEV_DATABASE_MIGRATION_ROUTE },
  version: { label: '版本发布与部署中心', route: DEV_VERSION_CENTER_ROUTE },
  recovery: { label: '安全与恢复', route: DEV_DRILL_RECOVERY_ROUTE },
})

const node = (id, label, description, ...sources) => ({ id, label, description, sources })
const edge = (from, to, label, kind) => (kind ? { from, to, label, kind } : { from, to, label })

const desktop = node('desktop', '电脑后台', '电脑端查看完整单据、办理业务及追踪结果。业务请求通过共用 Web 入口提交。', 'entry', 'rpc')
const mobile = node('mobile', '手机岗位端', '手机端查看和办理本岗位任务。任务访问、动作权限与结果由同一业务后端确认。', 'entry', 'rpc')
const database = { ...node('postgres', 'PostgreSQL', '保存主数据、单据、协同记录、领域事实及附件元数据。业务写入经归属用例与事务。', 'layers', 'compose'), shape: 'cylinder' }
const storage = { ...node('attachments', '附件存储', 'SeaweedFS 通过 S3 接口保存图片和业务附件，PostgreSQL 中的对象键关联文件与业务记录。', 'compose'), shape: 'cylinder' }
const workbench = node('workbench', '研发控制台', '从独立工程入口查接口、测试、发布及恢复依据。本地开发与独立部署各有控制台访问规则。', 'workbench', 'delivery')

export const DEV_SYSTEM_ARCHITECTURE_SUMMARY = Object.freeze({
  notation: 'structure',
  name: '系统架构总览',
  direction: 'LR',
  directed: true,
  caption: '实线表示请求与数据访问，圆柱表示数据库和附件存储。研发控制台作为独立工程入口。',
  destinations: [
    DEV_SYSTEM_ARCHITECTURE_SOURCES.rpc,
    DEV_SYSTEM_ARCHITECTURE_SOURCES.rules,
    DEV_SYSTEM_ARCHITECTURE_SOURCES.version,
  ],
  nodes: [
    desktop,
    mobile,
    node('application', 'Go 业务服务', '处理两端请求，检查权限与业务条件，并调用归属领域用例。库存、出货及财务等事实由正式领域动作写入。', 'layers', 'rpc', 'domain'),
    database,
    storage,
    workbench,
  ],
  edges: [
    edge('desktop', 'application', '业务请求'),
    edge('mobile', 'application', '任务请求'),
    edge('application', 'postgres', '业务数据'),
    edge('application', 'attachments', '附件文件'),
  ],
})

export const DEV_SYSTEM_ARCHITECTURE_SECTIONS = Object.freeze([
  {
    id: 'entry',
    name: '使用入口',
    connection: '共用 Web 入口把业务请求交给 Go 服务',
    direction: 'LR',
    nodes: [
      desktop,
      mobile,
      node('web', 'Web 入口', '提供电脑与手机的 React 静态页面，将业务请求代理给 Go。', 'entry', 'compose'),
    ],
    edges: [edge('desktop', 'web', '共用入口'), edge('mobile', 'web', '共用入口')],
  },
  {
    id: 'application',
    name: 'Go 与访问控制',
    connection: 'biz 承载各业务领域的用例',
    direction: 'LR',
    nodes: [
      node('transport', 'HTTP 接入', 'server 接收 HTTP 和 JSON-RPC 请求，记录请求结果与链路标识。', 'layers', 'rpc'),
      node('service', '分发与鉴权', 'service 转换数据、分发 RPC 方法、检查入口级授权并调用归属业务用例。', 'layers', 'rpc'),
      node('biz', '领域用例', 'biz 核对对象、权限、状态与业务条件，组织正式业务动作与事务。', 'layers', 'domain'),
      node('configuration', '客户配置', '选择单客户部署的启用范围、菜单、审批和打印等策略。有效权限继续由后端检查。', 'configuration'),
      node('rbac', '角色与权限', '按身份、有效权限、对象范围及敏感动作条件判断允许查阅和办理的范围。', 'permissions', 'configuration'),
    ],
    edges: [
      edge('transport', 'service', 'RPC 分发'),
      edge('service', 'biz', '调用用例'),
      edge('rbac', 'service', '入口授权', 'reference'),
    ],
  },
  {
    id: 'domains',
    name: '业务领域',
    connection: '所属用例通过 data 层访问存储',
    direction: 'LR',
    nodes: [
      node('master', '主数据', '维护产品、物料、单位、BOM、客户、供应商和仓库等业务共用对象。', 'domain', 'capabilities'),
      node('source', '来源单据', '销售、采购、生产等正式单据提供来源、约定与业务上下文。', 'domain', 'capabilities'),
      node('workflow', '岗位协同', 'Workflow 管岗位任务、处理责任和流转。任务完成记录协同结果，实际入账从归属领域事实核对。', 'workflow', 'rules'),
      node('reporting', '进度与报表', '按权限读取来源、任务进度或正式事实的投影，用于交付、生产、经营统计与账龄等查询。', 'capabilities', 'domain'),
      node('purchase', '采购', '采购用例维护收货、来源退货和调整事实。入库、质检与应付各有正式办理入口。', 'capabilities', 'domain'),
      node('inventory', '库存', '记录收发、调拨、盘点等库存动作，按来源追溯流水、余额、批次和预留。', 'capabilities', 'domain'),
      node('quality', '质检', '保存来料、生产或出货的正式检验记录与结论，相关领域按自己的办理条件读取。', 'capabilities', 'workflow'),
      node('production', '生产与委外', '各自保存领用、完工、返工或回货事实。成品入库由仓库的正式动作确认。', 'capabilities', 'domain'),
      node('shipping', '出货', '以正式出货动作确认实际发货和相关库存出库，通过独立入口办理取消冲正。', 'capabilities', 'workflow'),
      node('finance', '财务', '按正式来源维护应收、应付、发票、收付款和核销，各项入账保留对应事实记录。', 'capabilities', 'domain'),
    ],
    edges: [
      edge('source', 'workflow', '任务上下文'),
      edge('workflow', 'reporting', '可见进度', 'reference'),
      edge('purchase', 'quality', '收货来源'),
      edge('purchase', 'finance', '应付来源'),
      edge('production', 'inventory', '成品入库'),
      edge('shipping', 'inventory', '关联出库'),
      edge('shipping', 'finance', '应收依据'),
    ],
  },
  {
    id: 'storage',
    name: '数据与观测',
    direction: 'LR',
    nodes: [
      node('repository', '数据访问', 'data 层通过 Repository、Ent 等组件访问数据库和外部存储，落实持久化及事务边界。', 'layers', 'domain'),
      database,
      storage,
      node('observability', '日志、Trace 与审计', '请求日志和链路追踪用于技术定位。业务审计依据来自正式事件、状态与已入账事实。', 'trace', 'compose'),
    ],
    edges: [edge('repository', 'postgres', '读写业务数据'), edge('repository', 'attachments', '读写对象')],
  },
  {
    id: 'delivery',
    name: '工程与交付',
    direction: 'TB',
    nodes: [
      workbench,
      node('bridge', '工具 Bridge', '控制台通过受控 Node Bridge 读取 GitLab 证据，并向已确认的目标执行登记操作。', 'workbench', 'delivery'),
      node('gitlab', 'GitLab 与 Runner', 'GitLab 管理提交和流水线。独立 Runner 验证固定提交并构建制品。', 'delivery'),
      node('artifact', '固定制品', 'GitLab Release、Package 和容器镜像对应固定提交并提供校验摘要，供登记目标加载。', 'delivery', 'version'),
      node('mirror', 'GitHub 审查镜像', '接收 GitLab main 单向镜像，用于只读浏览和外部评审。', 'delivery'),
      node('target', '登记部署目标', '按登记的环境与配置加载固定制品，通过正式 Compose 和迁移入口运行。', 'compose', 'version'),
      node('migration', '数据库迁移', 'Atlas 迁移绑定目标与版本，先预检，再通过登记操作应用。', 'migration', 'version'),
      node('readback', '健康与版本回读', '核对实际运行版本、健康和业务入口，结果与目标及操作回执绑定。', 'version', 'delivery'),
      node('backup', '备份与恢复', '按目标范围保存数据库和附件备份，在隔离环境验证可用恢复点。', 'recovery', 'compose'),
    ],
    edges: [
      edge('workbench', 'bridge', '受控工具请求'),
      edge('bridge', 'target', '确认操作', 'reference'),
      edge('gitlab', 'artifact', '验证与构建'),
      edge('gitlab', 'mirror', '单向镜像', 'reference'),
      edge('artifact', 'target', '加载固定制品'),
      edge('target', 'migration', '结构升级', 'reference'),
      edge('target', 'readback', '目标读回', 'reference'),
      edge('target', 'backup', '保护与恢复', 'reference'),
    ],
  },
].map((section) => ({ ...section, notation: 'structure' })))

export const DEV_SYSTEM_ARCHITECTURE_FULL = Object.freeze({
  directed: true,
  nodes: DEV_SYSTEM_ARCHITECTURE_SECTIONS.flatMap((section) => section.nodes),
  edges: [
    ...DEV_SYSTEM_ARCHITECTURE_SECTIONS.flatMap((section) => section.edges),
    edge('web', 'transport', RpcTransport.path),
    edge('configuration', 'desktop', '配置启用范围', 'reference'),
    edge('configuration', 'target', '客户部署配置', 'reference'),
    edge('rbac', 'biz', '约束对象与动作', 'reference'),
    edge('master', 'biz', '校验引用', 'reference'),
    edge('source', 'biz', '来源与状态', 'reference'),
    edge('biz', 'repository', '受控事务'),
    edge('postgres', 'reporting', '授权读取', 'reference'),
    edge('transport', 'observability', '记录请求与结果', 'reference'),
    edge('bridge', 'gitlab', '读取验证与发布证据', 'reference'),
  ],
})

export const DEV_DEPLOYMENT_TOPOLOGY = Object.freeze({
  groups: [
    { label: '使用端', nodeKeys: ['desktop', 'mobile'] },
    { label: '应用目标边界', nodeKeys: ['public', 'web', 'application'] },
    { label: '持久层与恢复', nodeKeys: ['postgres', 'attachments', 'backup'] },
  ],
  nodes: [
    { ...desktop, label: '电脑 ERP' },
    mobile,
    node('public', '公网访问入口', '登记域名经外层反向代理进入所选目标。按该目标分别核对 HTTPS、公网可达性和运行版本。', 'compose', 'delivery'),
    node('web', 'Web 静态制品', '目标内的单一 Web 容器提供电脑与手机页面，并将业务请求代理给 Go 服务。', 'compose', 'entry'),
    DEV_SYSTEM_ARCHITECTURE_SUMMARY.nodes.find(({ id }) => id === 'application'),
    database,
    { ...storage, description: '保存图片和业务附件。Go 按目标配置访问受管或外部 S3 存储，PostgreSQL 记录对象键和业务关联。' },
    DEV_SYSTEM_ARCHITECTURE_FULL.nodes.find(({ id }) => id === 'backup'),
  ],
  edges: [
    edge('desktop', 'public', '查看与办理业务'),
    edge('mobile', 'public', '查看与办理任务'),
    edge('public', 'web', '访问页面'),
    edge('web', 'application', '代理业务请求'),
    edge('application', 'postgres', '业务事务'),
    edge('application', 'attachments', '读取与保存附件'),
    edge('postgres', 'backup', '数据库备份'),
    edge('attachments', 'backup', '附件备份'),
  ],
})
