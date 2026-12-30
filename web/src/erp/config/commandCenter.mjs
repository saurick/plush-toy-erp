export const commandCenterGroups = Object.freeze([
  {
    title: '工作中心',
    items: [
      {
        key: 'task-board',
        label: '任务管理',
        shortLabel: '任务',
        path: '/erp/task-board',
        description: '按办理状态、负责岗位、截止时间和相关业务查看任务。',
      },
      {
        key: 'business-board',
        label: '交付进度',
        shortLabel: '业务',
        path: '/erp/business-dashboard',
        description: '查看各类业务数量、办理情况和需要关注的事项。',
      },
      {
        key: 'workbench',
        label: '业务汇总',
        shortLabel: '业务汇总',
        path: '/erp/dashboard',
        description: '查看获准的销售订单、材料核对、收付款汇总和经营统计。',
      },
    ],
  },
  {
    title: '运营工具',
    items: [
      {
        key: 'print-center',
        label: '模板打印中心',
        shortLabel: '打印',
        path: '/erp/print-center',
        description: '模板选择、纸面预览和打印窗口入口。',
      },
    ],
  },
])

export const commandCenterViews = Object.freeze(
  commandCenterGroups.flatMap((group) => group.items)
)

export function getCommandCenterView(viewKey) {
  return commandCenterViews.find((item) => item.key === viewKey) || null
}
