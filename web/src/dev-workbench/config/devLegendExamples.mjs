import { connectionType } from '../../common/components/diagram/diagramConnections.mjs'
import { buildBusinessFlowMermaid } from '../../common/components/diagram/mermaidGraph.mjs'
import {
  buildDevFlowStateRuleGraph,
  getDevFlowStateTransitionPresentation,
} from '../pages/devFlowStateRulePresentation.mjs'
import { buildDecisionCatalog } from './devDecisionCatalog.mjs'
import { decisionRequirements } from './devDecisionRequirements.mjs'
import { DEV_FLOW_STATE_CATALOG, getDevFlowStateMachine } from './devFlowStateCatalog.mjs'
import { INTEGRATION_SEQUENCE } from './devIntegrationArchitecture.mjs'
import { notationMarks } from './devChainSymbols.mjs'
import { legendTitle } from './devVisualization.mjs'

export const stateKeys = [
  ['main', '按正常办理顺序流转'],
  ['condition', '前置条件满足后转换'],
  ['exception', '审核退回或异常中止'],
  ['return', '从异常恢复或重新打开'],
  ['correction', '按纠正规则改变状态'],
].map(([kind, hint]) => ({ key: kind, name: connectionType(kind, 'state').name, hint, kind, notation: 'state' }))

// 用完整状态图的路径判断，单独取例时不能丢失异常、混合路径和终点语义。
function stateExample(key) {
  const flow = getDevFlowStateMachine(key)
  const graph = buildDevFlowStateRuleGraph(flow)
  const { edges } = buildBusinessFlowMermaid(graph, { detailed: true }).connections
  return {
    name: flow.label,
    nodes: graph.nodes,
    edges: edges.map((edge) => {
      const transition = flow.transitions.find((t) => t.key === edge.key)
      const action = getDevFlowStateTransitionPresentation(flow, transition)
      return {
        ...edge,
        action: action.actionLabel,
        detail: [transition.guard, action.condition].filter(Boolean).join(' '),
      }
    }),
  }
}

export const materialReview = stateExample('source.engineering_material_request')

export function transitionExample(kind) {
  const [source, key] = {
    condition: ['fact.production', 'DRAFT->POSTED'],
    return: ['fact.finance', 'SETTLED->POSTED'],
    correction: ['source.production_exception_execution', 'APPLIED->REVERSED'],
  }[kind]
  const { nodes, edges, name } = stateExample(source)
  const edge = edges.find((item) => item.key === key && item.kind === kind)
  if (!edge) throw new Error('状态转换示例与登记路径不一致')
  const label = (id) => nodes.find((n) => n.key === id).label
  return { source: name, from: label(edge.from), action: edge.label, to: label(edge.to), detail: edge.detail }
}

export const architectureKeys = [
  ['c4Container', '应用之间如何协作', 'Web 入口', '代理业务请求', 'Go 业务服务'],
  ['topology', '访问经过哪些连接', '厂内网络', '访问', 'ERP 入口'],
  ['c4Deployment', '服务部署与存储去向', '数据库', '备份', '备份存储'],
  ['dependency', '环节之间的依赖', '准备依赖', '提供构建依赖', 'Web 检查'],
  ['structure', '分组与组成', '项目', '组成', '产品能力'],
  ['mindmap', '沿主题逐级查阅', '测试分组', '展开', '测试流程'],
  ['flowchart', '沿箭头读取先后', '读取结果', '核对完整性', '形成快照'],
].map(([notation, hint, from, action, to]) => ({
  key: notation,
  name: legendTitle(notation),
  hint,
  from,
  action,
  to,
  kind: 'main',
  notation,
}))

export function decisionKeys() {
  const decision = buildDecisionCatalog(DEV_FLOW_STATE_CATALOG).find(
    (entry) => entry.key === 'fact.purchase_receipt'
  )
  if (!decision?.check.valid) return []
  const { nodes, edges, notation } = decisionRequirements(decision, 'LR')
  const input = nodes.find((node) => node.symbol === 'input')
  const upstream = nodes.find((node) => node.decision)
  const keys = [input, upstream].map((node) => {
    const edge = edges.find((item) => item.from === node.key)
    return {
      key: node.symbol,
      name: node.decision ? '上游决策' : '输入数据',
      hint: node.decision ? '另一项决策的判断结果' : '决策需要的已知条件',
      notation,
      kind: edge.kind,
      from: node.label,
      to: decision.label,
      action: connectionType(edge.kind, notation).name,
      detail: node.decision
        ? '上游质量判断作为入库决策的一个输入。'
        : '还要核对批次、质量判断和处置情况，单个输入不能决定放行。',
    }
  })
  return [
    ...keys,
    {
      key: 'tree',
      name: legendTitle('tree'),
      hint: '从条件分支查结果',
      notation: 'tree',
      kind: 'main',
      from: '发布条件核对',
      action: '缺少回执',
      to: '暂停并补证',
    },
  ]
}

function relation(diagram, key) {
  const { nodes, labels, edges } = diagram.legend
  const edge = edges.find((item) => item.key === key)
  const label = (id) => nodes.find((node) => node.key === id).label
  return {
    key,
    name: labels[edge.kind],
    kind: edge.kind,
    notation: diagram.key,
    from: label(edge.from),
    to: label(edge.to),
    action: edge.label,
  }
}

export const messageKeys = [
  {
    ...relation(INTEGRATION_SEQUENCE, 'message-1'),
    hint: '由调用方发出请求',
    detail: '请求发出时，尚不能确定是否已过账。',
  },
  {
    ...relation(INTEGRATION_SEQUENCE, 'message-8'),
    hint: '向调用方返回处理结果',
    detail: '按回执重新读取原收货单，另查正式库存入口核对结果。',
  },
]

export function entityKeys(diagram) {
  if (!diagram) return []
  return [
    {
      ...relation(diagram, 'purchase_order_items.purchase_order_id'),
      hint: '数据库登记的关联',
      detail: '每个采购订单行归属一张采购订单。一张采购订单可关联零行或多行。',
    },
    {
      ...relation(diagram, 'finance_facts.source'),
      hint: '按业务字段追溯',
      detail: '采购入库衍生的应付按来源类型和来源编号关联入库单，不构成数据库外键。',
    },
  ]
}

export const symbolKeys = [
  ['user', '人员在系统中办理', '财务审核用料'],
  ['service', '系统自动调用服务', '核算应需数量'],
  ['object', '办理时使用的单据', '工程用料申请'],
  ['store', '跨流程保留的数据', '库存余额'],
  ['annotation', '补充条件与说明', '复核条件说明'],
  ['end', '当前路径到此结束', '本次办理结束'],
  ['group', '标示相关节点的范围', '同批办理步骤'],
].map(([key, hint, example]) => ({ key, name: notationMarks[key].label, hint, example }))

export const associationKeys = [
  {
    key: 'association',
    kind: 'association',
    notation: 'association',
    name: legendTitle('association'),
    hint: '关联不表示先后',
    from: '物料',
    action: '关联',
    to: '计量单位',
  },
  {
    key: 'pending',
    kind: 'pending',
    notation: 'association',
    name: connectionType('pending').name,
    hint: '方向或依据尚未确认',
    from: '到货单',
    action: '待核对',
    to: '采购单',
    detail: connectionType('pending').hint,
  },
]
