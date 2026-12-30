// 只约束业务主表。审计的动作、操作人、操作来源属于数据，不能按子串拦截。
const reservedKeys = /^(?:actions|operations?|commands?|(?:row|record|business)(?:actions?|operations?|commands?))$/iu
const actionHeading = /^(?:(?:记录|行内|快捷|更多|批量|业务|相关|可用)?操作(?:栏|区|列|项)?|(?:快捷|立即)?办理(?:入口|操作)?|去向(?:操作|入口)?|.*下一步.*|记录动作|操作按钮|actions?|operations?)$/iu

function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value && typeof value === 'object') return text(value.props?.children)
  return typeof value === 'string' ? value : ''
}

export function isBusinessActionColumn({ key, dataIndex, title }) {
  const label = text(title).replace(/\s/gu, '')
  return actionHeading.test(label) || [key, dataIndex].some((value) => {
    const name = text(value).replace(/[\s_-]/gu, '')
    return reservedKeys.test(name) || (/^action$/iu.test(name) && label !== '动作')
  })
}

export function assertBusinessMainColumn(column) {
  if (isBusinessActionColumn(column)) {
    throw new Error('业务主表不能单设操作列，请将记录动作放入上方选中记录操作区。')
  }
}

// 只认共享字段控件的用途。业务动作标记优先，旁边的数据不能替按钮免责。
const fieldInteractions = new Set(['identity', 'copy', 'preview', 'expand', 'metric-hint', 'task-identity', 'report-drilldown'])

export function isBusinessCommandCell({ controls }) {
  return controls.some(({ interaction, action, label }) =>
    action || !fieldInteractions.has(interaction) ||
    (interaction === 'identity' && /^(?:去|查看|办理)[\p{Script=Han}]{2,}$/u.test(label)))
}
