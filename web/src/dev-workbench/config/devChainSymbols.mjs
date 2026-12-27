// 同一组 20 × 20 路径用于画布、图例和独立 SVG。外框和领域色仍由业务对象决定。
const gear = (x, y) =>
  `M${x - 1} ${y - 5}h2l.5 2 1.5 -.8 1 1.2 -1 1.6 2 .2v1.8l-2 .5 1 1.5 -1.4 1 -1.6 -1v2h-2l-.5 -2 -1.5 1 -1 -1.4 1 -1.6h-2v-2l2 -.5 -1 -1.5 1.4 -1 1.6 1z M${x - 1.4} ${y}a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0z`

export const notationMarks = {
  user: { label: '用户任务', d: 'M7 4a3 3 0 1 0 6 0a3 3 0 1 0 -6 0 M3 18V13Q3 9 10 9T17 13V18Z M6 14V18M14 14V18' },
  service: { label: '服务任务', d: `${gear(6, 6)} ${gear(14, 14)}` },
  annotation: { label: '文本注释', d: 'M8 2H3V18H8 M7 7H17 M7 12H15' },
  object: { label: '数据对象', d: 'M4 1H12L17 6V19H4Z M12 1V6H17' },
  store: { label: '数据存储', d: 'M2 4a8 3 0 1 0 16 0a8 3 0 1 0 -16 0 M2 4V16a8 3 0 0 0 16 0V4 M2 7a8 3 0 0 0 16 0 M2 10a8 3 0 0 0 16 0' },
  group: { label: '分组', d: 'M5 3H15Q19 3 19 7V13Q19 17 15 17H5Q1 17 1 13V7Q1 3 5 3Z', dash: '5 2 1 2' },
  end: { label: '结束事件', d: 'M2.5 10a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0Z', width: 3 },
  decision: { label: '决策表', d: 'M1 2H19V18H1Z M1 7H19 M1 12H19 M6 2V18 M13 2V18' },
  state: { label: '状态转换', d: 'M1 6Q1 4 3 4H6Q8 4 8 6V14Q8 16 6 16H3Q1 16 1 14Z M8 10H18M14 6L18 10 14 14' },
  sequence: { label: '请求时序', d: 'M1 2H7V6H1Z M13 2H19V6H13Z M4 6V19M16 6V19 M4 12H16M12 9L16 12 12 15' },
  erd: { label: '实体关系', d: 'M1 4H6V16H1Z M14 4H19V16H14Z M6 10H14 M14 6L10 10 14 14' },
}

const byType = {
  rule: 'annotation',
  task: 'user',
  system: 'service',
  business_action: 'user',
  document: 'object',
  record: 'object',
  result: 'object',
  master: 'store',
  group: 'group',
}

export function chainMark(type, terminal = false) {
  // 普通业务结果不等于流程结束。接入条件也不一定是分支决策。
  if (!Object.hasOwn(byType, type)) throw new Error('链路节点缺少已登记的图形记法')
  return type === 'result' && terminal ? 'end' : byType[type]
}
