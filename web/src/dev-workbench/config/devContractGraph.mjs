import { classifyBusinessNodeRole } from './devBusinessComposition.mjs'

export const dimensions = [
  ['input', 'In 输入与前态', '来源单据与前置状态', 'blue'],
  ['guard', 'Guard 岗位·权限·决策表', '准入条件与阻断', 'purple'],
  ['execution', 'Exec 接口与六层落点', '办理命令与实现', 'blue'],
  ['commit', 'Commit 事务·幂等·账本事实', '提交与重放边界', 'orange'],
  ['output', 'Out 产出状态与下游', '办理结果与交接', 'green'],
].map(([key, label, sub, tone]) => ({ key, label, sub, tone }))

// 三个契约维度并列，各自使用独立端口。竖排时保持同一端点顺序。
export function contractGraph(node) {
  const edges = dimensions.slice(1, 4).flatMap(({ key, label }) =>
    [
      ['input', key],
      [key, 'output'],
    ].map(([from, to]) => ({
      key: `${from}-${to}`,
      from,
      to,
      item: key,
      kind: 'main',
      label,
      accessibleLabel: `${dimensions.find((n) => n.key === from).label} → ${dimensions.find((n) => n.key === to).label}`,
    }))
  )
  const LR = {
    width: 746,
    height: 260,
    boxes: [
      [8, 87, 184, 86],
      [248, 8, 250, 68],
      [248, 96, 250, 68],
      [248, 184, 250, 68],
      [554, 87, 184, 86],
    ],
    paths: [
      'M192 106H220V42H248',
      'M498 42H526V106H554',
      'M192 130H248',
      'M498 130H554',
      'M192 154H220V218H248',
      'M498 218H526V154H554',
    ],
  }
  const TB = {
    width: 786,
    height: 326,
    boxes: [
      [261, 8, 264, 68],
      [8, 129, 246, 68],
      [270, 129, 246, 68],
      [532, 129, 246, 68],
      [261, 250, 264, 68],
    ],
    paths: [
      'M300 76V102H131V129',
      'M131 197V224H300V250',
      'M393 76V129',
      'M393 197V250',
      'M486 76V102H655V129',
      'M655 197V224H486V250',
    ],
  }
  return {
    id: `contract:${node.id}`,
    title: `${node.label} · 动作契约`,
    nodes: dimensions,
    edges,
    notation: 'lineage',
    labels: { main: '契约流向' },
    layouts: { LR, TB },
  }
}

// 跨链引用、派生结果和同组对象不构成办理动作。
export function carrierRelations(entry, library) {
  const actions = (ids) =>
    [...new Set(ids)]
      .map((id) => library.byId.get(id))
      .filter((node) => node && classifyBusinessNodeRole(node) === 'action')
  return {
    input: actions(entry.incoming.map((edge) => edge.from)),
    output: actions(entry.outgoing.map((edge) => edge.to)),
  }
}
