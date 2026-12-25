// 规范由图源声明。通用关系、示意图和文档图不从标题或节点形状推断标准。
export const diagramNotations = {
  bpmn: {
    badge: 'BPMN 2.0',
    title: '岗位与流程 · BPMN 2.0',
    read: '沿实线实心箭头查看办理顺序。泳道区分责任，网关控制分流和汇合。活动出口的小空心菱形表示有条件，斜线表示默认路径。方框加号表示子流程。',
    scope: '本图使用流程记法。通过和恢复用绿色，条件分支用橙色，退回和拒绝用红色。颜色、选中与模拟高亮属于项目约定。',
    source: 'OMG BPMN 2.0.2 · 流程图形与连接规则',
  },
  state: {
    badge: 'UML 状态机（参考）',
    title: '状态流转 · 参考 UML 状态机',
    read: '节点是同一对象的状态。实线开放箭头从起始状态指向目标状态，线上文字是触发动作。',
    scope: '红色表示退回或异常，绿色表示恢复或重开。状态外框、颜色和编号是项目标记，具体条件和权限以转换规则为准。',
    source: 'OMG UML 2.5.1 · State Machines',
  },
  drd: {
    badge: 'DMN 决策需求图（参考）',
    title: '决策需求图 · 参考 DMN',
    read: '圆角长框是输入数据，矩形是决策。实线箭头从数据或上游决策指向使用它的决策。',
    scope: '这里只画直接依赖。点选上游决策可查它的条件与结果。箭头不表示办理先后。',
    source: 'OMG DMN · Decision Requirements Diagram',
  },
  decision: {
    badge: 'DMN 决策表（参考）',
    title: '决策表 · 参考 DMN',
    read: '按输入匹配规则行，再读输出与依据。U 表示同一组输入至多命中一条规则。',
    scope: '横线表示该列不限制取值。同一行各列同时满足，单格中列出的多个值任选其一。规则定义不证明实际单据已办理。',
    source: 'OMG DMN · 决策表与唯一命中策略',
  },
  entities: {
    badge: 'ERD 实体关系图',
    title: '实体关系 · ERD',
    read: '沿连接查看实体、关联字段和基数。PK 表示主键，FK 标记关联字段，实际约束以表结构为准。',
    scope: '线型区分结构关系和逻辑引用，不表示操作顺序。字段标记和关联依据见本图图例。',
    source: '实体关系模型 · 项目数据库字典',
  },
  sequence: {
    badge: 'UML 时序图（参考）',
    title: '调用时序 · 参考 UML 时序图',
    read: '自上而下读消息。沿箭头核对调用方、接收方和返回结果。',
    scope: '仅说明登记的调用路径。接口返回、事务提交和业务过账要分别核实。',
    source: 'OMG UML 2.5.1 · Interactions',
  },
  lineage: {
    badge: '数据血缘图',
    title: '数据血缘与来源',
    read: '先看数据由谁生成、被谁使用，再按箭头方向核对引用与派生。',
    scope: '引用只说明关联，不能据此认定派生或过账。冲正保留原记录，另查纠正记录。',
    source: '项目数据血缘定义 · 来源与派生概念可对照 W3C PROV-O',
  },
  association: {
    badge: '关联图',
    title: '对象关联',
    read: '沿连线查看相关对象。无向线只表示对象有关联，不能推断执行顺序。',
    scope: '方向、依据与适用范围以所选关系的说明为准。待核对表示信息还不完整。',
    source: '项目《可视化表达规范》· 结构与关联',
  },
  flowchart: {
    badge: '通用流程图',
    title: '通用流程图',
    read: '沿箭头查看方向，按连线文字核对条件和去向。并列节点不自动表示并行办理。',
    scope: '图形按原文绘制。未声明流程标准的关系图不推断执行顺序。',
    source: '图源定义与项目《可视化表达规范》',
  },
  bars: {
    badge: '条形图',
    title: '数值比较 · 条形图',
    read: '在同一组内按条形长度比较数值，准确数值和单位见标注。',
    scope: '不同指标或图表的刻度可以不同。没有样本时不把缺值当作零。',
    source: '项目压测报告 · 统计图表',
  },
  distribution: {
    badge: '环形图与堆叠条形图',
    title: '用例验证分布',
    read: '环形图显示各结果占比。横条按分类显示用例总量，各色分段表示验证结果。',
    scope: '当前筛选决定统计范围。点选验证结果或类别可以查看明细。',
    source: '业务用例与验证记录 · 统计图表',
  },
  tree: {
    badge: '决策树',
    title: '条件与结果 · 决策树',
    read: '从根节点向下核对各分支的条件、动作和下一步。',
    scope: '分支用于说明发布条件，不执行发布，也不代表实际核对结果。',
    source: '项目发布与交付规则',
  },
  topology: {
    badge: '拓扑图',
    title: '节点与连接 · 拓扑图',
    read: '先定位节点，再按连线和标注核对相邻节点与连接方向。',
    scope: '位置和节点颜色用于区分分组与当前状况，不代表执行顺序。',
    source: '项目《可视化表达规范》· 拓扑与依赖',
  },
  dependency: {
    badge: '依赖关系图',
    title: '项目依赖与关联',
    read: '按图例区分依赖、引用和关联。先选对象，再核对相连节点及方向。',
    scope: '关联不等于调用，布局方向也不表示办理顺序。',
    source: '项目《可视化表达规范》· 关系与依赖',
  },
  mindmap: {
    badge: '思维导图',
    title: '主题与分支 · 思维导图',
    read: '从中心主题沿分支逐层查看对应内容。',
    scope: '分支表示分类与归属，不代表先后顺序。',
    source: '项目《可视化表达规范》· 结构与分组',
  },
  structure: {
    badge: '结构图',
    title: '结构与分组',
    read: '从主题或父项向下查看分组和组成，按本图标注区分层级与关联。',
    scope: '分组和位置辅助阅读，不代表业务办理顺序或执行结果。',
    source: '项目《可视化表达规范》· 结构关系',
  },
}

// 只读取图源的类型声明，不用标题、是否存在图例或节点外观猜测用途。
export function mermaidSourceType(chart) {
  const name = chart?.match(/^\s*(?:---\s*\r?\n[\s\S]*?\r?\n---\s*)?(?:(?:%%\{[\s\S]*?\}%%|%%[^\n]*)\s*)*([\w-]+)/u)?.[1]
  return ({ sequenceDiagram: 'sequence', erDiagram: 'er', 'stateDiagram-v2': 'stateDiagram' })[name] ?? name
}

export function resolveDiagramNotation({ notation, diagram, diagramKind, legend, sourceType }) {
  const stated = legend?.notation ?? notation
  if (stated != null) {
    if (!Object.hasOwn(diagramNotations, stated)) throw new Error('图形记法未登记')
    if (notation && notation !== stated) throw new Error('图源与图例记法不一致')
    return stated
  }
  if (sourceType === 'sequence') return 'sequence'
  if (sourceType === 'stateDiagram' || sourceType === 'state') return 'state'
  if (sourceType === 'mindmap' || diagramKind === 'mindmap') return 'mindmap'
  if (sourceType === 'er') return 'entities'
  if (['sequence', 'entities', 'lineage'].includes(diagram?.key)) return diagram.key
  if (diagram?.kind === 'system' || diagramKind === 'illustration') return 'structure'
  if (['flowchart', 'flowchart-v2', 'graph'].includes(sourceType)) return 'flowchart'
  throw new Error('图源缺少已登记的图形记法')
}
