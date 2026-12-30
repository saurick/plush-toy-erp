import { DEV_DEPLOYMENT_TOPOLOGY } from './devSystemArchitecture.mjs'

const deployment = new Map(DEV_DEPLOYMENT_TOPOLOGY.nodes.map((node) => [node.id, node]))
const node = (label, detail, group, description) => ({ label, detail, group, description })
const deployed = (id, detail, group) => {
  const { label, description } = deployment.get(id)
  return node(label, detail, group, description)
}

// The proposed access paths are independent of observed deployment evidence.
export const infrastructureNodes = {
  remote: node('外出员工', '手机或电脑', 'external', '外出办公先验证远程访问资格，进入 ERP 后仍按业务账号授权。'),
  gateway: node('身份网关', '多因素认证', 'external', '拒绝不符合条件的请求。通过网关后仍须登录 ERP。'),
  tunnel: node('加密隧道', '转发已准入请求', 'external', '隧道负责连接网关和 Web 入口，访问资格由网关核验。'),
  sms: node('短信服务', '阿里云 PNVS', 'provider', '发码与验码均依赖外部服务。密码登录不依赖短信。'),
  staff: node('厂内员工', '手机或电脑', 'app', '在办公网打开统一入口，按账号和岗位办理业务。'),
  lan: node('厂内网络', '内网解析', 'app', '内网解析和本地服务可用时，厂内访问无需经过远程隧道。'),
  web: node('ERP 入口', '统一 HTTPS', 'app', deployment.get('web').description),
  application: node('业务服务', 'Go · 权限校验', 'app', deployment.get('application').description),
  operator: node('运维人员', '授权终端', 'admin', '运维身份单独授权，员工账号不授予服务器权限。'),
  vpn: node('运维 VPN', '设备与身份', 'admin', '仅允许获准设备访问指定管理服务。'),
  management: node('管理入口', '独立授权', 'admin', '管理流量与业务流量隔离。运维授权不等于业务授权。'),
  data: node('数据与附件', '内网存储', 'app', '数据库记录对象键和业务关联，文件内容保存在对象存储。'),
  postgres: deployed('postgres', '业务及元数据', 'app'),
  attachments: deployed('attachments', 'S3 对象', 'external'),
  dump: node('数据库备份', '数据与结构', 'app', '核对数据库备份编号、校验结果和配套附件清单。'),
  files: node('附件备份', '逐对象清单', 'external', '按清单逐个校验对象与关联，文件总数相同不能证明内容一致。'),
  backup: deployed('backup', '同一备份编号', 'admin'),
  restore: node('隔离恢复', '数据与附件', 'admin', '在隔离目标读回业务与附件，核对两者的关联和恢复回执。'),
  client: node('员工终端', '电脑与手机', 'external', '电脑与手机共用 Web 入口。'),
  access: node('访问路径', '厂内或授权外网', 'external', '厂内直连，外网准入后走加密隧道，运维走独立通道。'),
}

export const infrastructureGraphs = {
  network: {
    title: '授权外网与厂内直连',
    nodes: ['remote', 'gateway', 'tunnel', 'sms', 'staff', 'lan', 'web', 'application', 'operator', 'vpn', 'management', 'data'],
    edges: [
      ['remote', 'gateway', '认证'], ['gateway', 'tunnel', '通过'], ['tunnel', 'web', '转发'],
      ['staff', 'lan', '接入'], ['lan', 'web', '直连'], ['web', 'application', '请求'],
      ['application', 'sms', '短信'], ['application', 'data', '读写'],
      ['operator', 'vpn', '授权'], ['vpn', 'management', '管理'],
    ],
    selected: 'gateway',
  },
  storage: {
    title: '业务数据与附件如何成套恢复',
    nodes: ['application', 'postgres', 'dump', 'backup', 'web', 'attachments', 'files', 'restore'],
    edges: [
      ['web', 'application', '请求'], ['application', 'postgres', '事务'], ['application', 'attachments', '附件'],
      ['postgres', 'dump', '备份'], ['attachments', 'files', '备份'],
      ['dump', 'backup', '配套'], ['files', 'backup', '配套'], ['backup', 'restore', '验证'],
    ],
    selected: 'attachments',
  },
  overview: {
    title: '基础设施总览',
    nodes: ['client', 'access', 'web', 'application', 'restore', 'backup', 'data', 'sms'],
    edges: [
      ['client', 'access', '访问'], ['access', 'web', '准入'], ['web', 'application', '代理'],
      ['application', 'sms', '短信'], ['application', 'data', '读写'], ['data', 'backup', '备份'], ['backup', 'restore', '验证'],
    ],
    selected: 'access',
  },
}

export const impactLabels = ['厂内 ERP', '外网 ERP', '短信登录', '附件访问']
export const infrastructureCases = [
  { value: 'normal', label: '正常访问', effects: ['可用', '可用', '可用', '可用'], summary: '厂内与获准的外网用户都可登录，运维入口单独授权。' },
  { value: 'gateway', label: '外网准入被拒', effects: ['可用', '准入拒绝', '仅厂内', '仅厂内'], summary: '被拒的请求止于身份网关，不能进入 ERP。' },
  { value: 'tunnel', label: '加密隧道中断', effects: ['可用', '不可达', '仅厂内', '仅厂内'], summary: '外网访问中断。厂内仍可办理业务，运维 VPN 独立。' },
  { value: 'sms', label: '短信服务中断', effects: ['可用', '可用', '不可用', '可用'], summary: '无法发送、核验验证码。通过准入后仍可使用密码登录。' },
  { value: 'attachments', label: '附件存储中断', effects: ['部分受限', '部分受限', '可用', '不可用'], summary: '登录可用，上传和下载受阻，需暂停依赖附件的操作。' },
  { value: 'postgres', label: '主数据库中断', effects: ['不可用', '不可用', '无法登录', '不可用'], summary: '无法建立业务会话。即使文件仍在，也不能通过 ERP 读取。' },
]

export function resolveInfrastructure(params) {
  const requested = params.get('view')
  const view = requested === 'recovery' ? 'backup'
    : ['overview', 'storage', 'security', 'backup'].includes(requested) ? requested : 'network'
  const scenario = infrastructureCases.find(({ value }) => value === params.get('case')) ?? infrastructureCases[0]
  const graph = infrastructureGraphs[view]
  if (!graph) return { view, scenario }
  const { value } = scenario
  let affected = graph.nodes.includes(value) ? value : null
  if (graph.nodes.includes('data') && ['attachments', 'postgres'].includes(value)) affected = 'data'
  if (view === 'overview' && ['gateway', 'tunnel'].includes(value)) affected = 'access'
  const selected = graph.nodes.includes(params.get('node')) ? params.get('node') : affected ?? graph.selected
  const edges = graph.edges.map(([from, to, action]) => {
    const partial = to === 'access' && affected === 'access'
    const failed = !partial && to === affected
    const stopped = (from === 'tunnel' && ['gateway', 'tunnel'].includes(value)) ||
      (from === 'gateway' && value === 'gateway') ||
      (view === 'storage' && ['postgres', 'attachments'].includes(value) &&
        [affected, value === 'postgres' ? 'dump' : 'files', 'backup'].includes(from))
    const label = partial ? '仅厂内' : failed ? (value === 'gateway' ? '拒绝' : to === 'data' ? '受限' : '中断') : stopped ? '停止' : action
    return { from, to, label, failed, stopped }
  })
  return { view, scenario, graph, selected, affected, edges }
}
