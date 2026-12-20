export const FLOW_API = '/__dev/api/qa/testing/flow-proposals'
export const CYCLE_ACTION = 'production-cycle'
export const MODEL_KINDS = Object.freeze({
  action: '业务动作',
  group: '工序组',
  check: '查询判断',
  condition: '分支条件',
  exception: '异常处理',
  data: '数据',
  result: '业务结果',
})

export const MODEL_RULES = Object.freeze([
  ['节点与工序组', '能独立授权、交接或查到办理结果的动作单独登记。一个框有多个岗位或时点，就展开成工序组，像收仓草稿、过账和库存结果。'],
  ['复用或新增', '先对来源单、办理前后状态、岗位和库存方向。同一动作按批次分别引用。只有缺少独立动作时才提请新增，证据不足先标待核对。'],
  ['数据', '数量和单位随来源行、批次保存。先查单位再比较，不能按成品数推算余料。'],
  ['齐套核对', '齐套是只读查询。库存不可见时由仓库核对。'],
  ['任务与事实', '任务记录办理进度，库存变化按原单、批次和过账结果核对。'],
  ['验证', '节点看输入和结果，连接看能否交接，整单按实际岗位核对流水。重复提交、拒绝和恢复分别留证。'],
])

export function matchProposal(scene, proposal) {
  const sections = new Map(scene.sections.map((item) => [item.key, item]))
  return proposal.items.map((item) => {
    const section = sections.get(item.section)
    const row = section?.rows.find((candidate) => candidate.id === item.ref)
    const resolved = section && (!item.ref || row)
    const status = item.invalid
      ? '待确认'
      : item.inProgress && (!resolved || item.section !== 'replan')
        ? '在制变更受限'
        : resolved
          ? row
            ? '复用动作'
            : '复用环节'
          : item.kind === 'condition'
            ? '分支条件'
            : item.kind === 'data'
              ? '保留数据'
              : '待确认'
    return { ...item, target: resolved ? section : null, action: row, status }
  })
}

// This is a registered isolated exercise, not an interpreter for arbitrary configurations.
export function fitsProductionCycle(proposal) {
  if (proposal?.scene !== 'production_to_inventory') return false
  if (proposal.items.some((item) => item.invalid)) return false
  const words = proposal.items.map((item) => item.quote).join(' ')
  const has = (number, unit, meaning) =>
    proposal.quantities.some((q) => q.value === number && unit.test(q.unit) && meaning.test(q.label))
  const sections = new Set(proposal.items.map((item) => item.section))
  return (
    /熊/u.test(words) &&
    /返工/u.test(words) &&
    /余料|退料/u.test(words) &&
    /入库|收仓/u.test(words) &&
    /复检/u.test(words) &&
    ['release', 'prepare', 'make', 'receive', 'return', 'rework'].every((key) => sections.has(key)) &&
    has('100', /^(只|个)$/u, /生产|计划|熊|订单/u) &&
    has('3', /^(只|个)$/u, /返工|退库|复检/u) &&
    has('10', /^米$/u, /布|退料|余料/u) &&
    !proposal.quantities.some(
      (q) => /^(只|个|米)$/u.test(q.unit) && !['100只', '100个', '3只', '3个', '10米'].includes(q.value + q.unit)
    )
  )
}

// One occurrence in the original drawing may refer to several registered ERP actions.
// Keep the diagram order distinct from the execution order of the approved exercise.
export function assembleProposal(scene, model) {
  const matches = matchProposal(scene, model)
  const registered = new Set(matches.filter((item) => item.target).map((item) => item.section))
  const pending = matches.filter((item) => item.status === '待确认' || item.status === '在制变更受限')
  const cycle = fitsProductionCycle(model)
  const groups = scene.sections
    .filter((section) => registered.has(section.key) || cycle)
    .map((section) => {
      const sources = matches.filter((item) => item.target === section)
      const all = cycle || sources.some((item) => !item.action)
      const rows = section.rows.filter((row) => all || sources.some((item) => item.action === row))
      return { ...section, sources, rows }
    })
  return { matches, groups, pending, cycle }
}

const cycleGroups = {
  release: [1, 2],
  prepare: [3, 4],
  short: [5, 6],
  change: [7, 12],
  make: [8, 9, 10],
  hand: [11],
  return: [13, 14, 15],
  receive: [16, 17],
  rework: [18, 19, 20, 21],
  exception: [22],
  pack: [23],
}

export function cycleEvidence(steps, group) {
  return group ? steps.filter((step) => step.reviewAction
    ? group === 'replan'
    : step.rows.some((row) => cycleGroups[group]?.includes(row))) : steps
}
