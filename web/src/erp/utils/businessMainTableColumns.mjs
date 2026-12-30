// 只约束业务主表。审计的动作、操作人、操作来源属于数据，不能按子串拦截。
const reservedKeys = /^(?:actions|operations?|commands?|(?:row|record|business)(?:actions?|operations?|commands?))$/iu
const actionHeading = /^(?:(?:记录|行内|快捷|更多|批量|业务|相关|可用)?操作(?:栏|区|列|项)?|办理入口|记录动作|操作按钮|actions?|operations?)$/iu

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

// 数据本身可以是详情入口。独立命令、没有数据的成组按钮不能占用一列。
export function isBusinessCommandCell({ commands, hasData, marked, hasButton }) {
  if (marked) return true
  if (hasData || !commands.length) return false
  return hasButton || commands.length > 1 ||
    /^(?:编辑|办理|处理|移出|提交|删除|撤销|审批|确认|核对|查看|登记|发起|打印|导出|维护|取消|关闭|停用|启用)(?:[\p{Script=Han}]{0,10})$|^用料核对$/u.test(commands[0])
}
