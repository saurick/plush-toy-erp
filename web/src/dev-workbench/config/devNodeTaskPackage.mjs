export const levelNames = {
  L1: '静态契约',
  L2: '具名测试符号',
  L3: '流程与配置绑定',
  L4: '链路实跑',
}
export const evidenceLabels = {
  passed: '通过',
  stale: '待复验',
  failed: '失败',
  blocked: '受阻',
  unverified: '未核实',
  not_read: '未读取批次',
  missing: '缺少证据',
  unmapped: '未映射',
}

export function nodeGaps(row) {
  return Object.entries(levelNames).flatMap(([key, label]) => {
    const status = row?.levels?.[key] ?? 'unverified'
    return status === 'passed' ? [] : [`${key} ${label} · ${evidenceLabels[status] ?? '未核实'}`]
  })
}

// Project only registered identifiers and structured observations. Report prose is not an instruction.
export function nodeTaskPackage({ node, binding, row, evidence }) {
  const gaps = nodeGaps(row)
  const changes = row?.changes || []
  const issues = [
    ...gaps,
    ...changes.map(({ file, commit }) => `关联实现变更 · ${file}（${commit}）`),
    ...(row?.config?.differences || []).map(({ key, difference }) => `配置预览 · ${key}（${difference}）`),
    ...(['added', 'changed', 'removed'].includes(row?.definition) ? ['步骤定义已变化'] : []),
  ]
  if (!issues.length) return ''
  return [
    `请核对「${node.chainLabel} / ${node.label}」的证据缺口`,
    `登记节点 ${node.id}`,
    ...binding.goTarget.map((target) => `领域用例 ${target}`),
    ...binding.rbac.map(({ code }) => `权限 ${code}`),
    ...binding.storage.schemas.map(({ table }) => `关联表 ${table}`),
    evidence?.batch ? `基准批次 ${evidence.batch} · ${evidence.commit}` : '未读取批次',
    evidence?.head && `当前提交 ${evidence.head}`,
    evidence?.baselineDirtyWarning && evidence.warning,
    row?.executionStatus && `原步骤结果 ${row.executionStatus}`,
    ...issues,
    '按节点契约核对直接依赖、权限及事实边界。静态绑定不证明执行通过，保留历史失败及未知项。',
    '先用 node scripts/qa/business-map.mjs --erp-parity 核对登记，再按缺口选择对应验证。',
  ].filter(Boolean).join('\n')
}

export function stageMappingTask(stage) {
  if (!stage?.stage || !stage.business_chain) return ''
  return [
    `请核对履约环节「${stage.label}」的映射缺口`,
    `所属链路 ${stage.business_chain} · 环节 ${stage.stage}`,
    '该环节尚未定位到独立登记动作。请核对对应命令、状态转换和具名用例，不继承相邻步骤的通过结果。',
  ].join('\n')
}

export function spotlight(edges, active) {
  if (!active) return null
  const visible = new Set([active])
  for (const [origin, target] of [['from', 'to'], ['to', 'from']]) {
    const pending = new Set([active])
    for (const key of pending) {
      for (const edge of edges) if (edge[origin] === key) pending.add(edge[target])
    }
    for (const key of pending) visible.add(key)
  }
  return visible
}

export function lensSignal(lens, rows) {
  if (lens === 'station') return 'station'
  if (lens === 'config') {
    if (rows.some((row) => row.config?.status === 'changed')) return 'config'
    const same = rows.filter((row) => row.config?.status === 'same').length
    if (!same) return 'unmapped'
    return same === rows.length ? 'same' : 'partial'
  }
  if (lens === 'diff') {
    if (rows.some((row) => ['added', 'changed', 'removed'].includes(row.definition))) return 'definition'
    if (rows.some((row) => row.changes?.length)) return 'implementation'
    return rows.length && rows.every((row) => row.definition === 'unchanged' && row.compared) ? 'same' : 'unverified'
  }
  const states = rows.flatMap((row) => Object.values(row.levels))
  return ['failed', 'blocked', 'missing', 'stale', 'not_read', 'unverified', 'unmapped', 'passed']
    .find((value) => states.includes(value)) || 'unmapped'
}
