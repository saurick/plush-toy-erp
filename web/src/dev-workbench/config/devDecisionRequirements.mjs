// 直接依赖共用表头。矩形上游节点显示决策问题，表头保留它输出的字段名。
export function decisionRequirements(entry, direction) {
  const vertical = direction === 'TB'
  const count = entry.inputs.length
  const width = vertical ? count * 198 : 554
  const height = vertical ? 174 : count * 54 + 4
  const target = {
    key: entry.key,
    label: entry.label,
    symbol: 'decision',
    x: vertical ? width / 2 : 430,
    y: vertical ? 132 : height / 2,
    width: 232,
    height: 68,
  }
  const nodes = entry.inputs.map((item, i) => ({
    key: `input-${i}`,
    label: item.title || item.label,
    decision: item.decision,
    symbol: item.decision ? 'decision' : 'input',
    x: vertical ? 99 + 198 * i : 100,
    y: vertical ? 30 : 29 + 54 * i,
    width: 182,
    height: 44,
  }))
  const edges = nodes.map((node, i) => {
    const offset = (i + 0.5) / count - 0.5
    const d = vertical
      ? `M${node.x} 52L${target.x + 208 * offset} 97`
      : `M191 ${node.y}L313 ${target.y + 60 * offset}`
    return {
      key: `${node.key}>${target.key}`,
      from: node.key,
      to: target.key,
      kind: 'main',
      d,
      accessibleLabel: `${node.label}提供给${target.label}`,
    }
  })
  return { width, height, nodes: [...nodes, target], edges, notation: 'drd' }
}
