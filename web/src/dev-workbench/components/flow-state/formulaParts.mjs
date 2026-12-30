import { sum } from './formulaExamples.mjs'

export function exampleReadings({ steps, changes, labels, limits, tracks }) {
  if (steps) return new Map(steps)
  if (limits) return new Map(limits.map(([code, name, value, expression]) => [code, `${name} · ${expression} = ${value}`]))
  if (changes) {
    return new Map(labels.map((label, i) => {
      if (i === changes.length) return [label, `${label}合计 ${sum(changes)}`]
      const before = sum(changes.slice(0, i))
      const change = changes[i]
      return [label, `${before} ${change < 0 ? '−' : '+'} ${Math.abs(change)} = ${before + change}`]
    }))
  }
  return new Map(tracks.flatMap(({ title, segments, totalLabel }) => [
    ...(totalLabel ? [[totalLabel, title]] : []),
    ...segments.map(({ label, value, offset }) =>
      [label, `${title} · ${label} ${value} · 分段累计 ${Number((offset + value).toFixed(6))}`]),
  ]))
}

// 关联键使用算例的业务名称，不能按词序或柱序猜测。例如盘点差异在原式左端、图中间。
const taskStates = {
  待处理: ['ready', 'todo'],
  卡住: ['blocked', 'todo'],
  已完成: ['done', 'history'],
  已退回: ['rejected', 'history'],
  已撤回: ['withdrawn', 'history'],
}
const allocation = { 分配甲: 'Σ分配', 分配乙: 'Σ分配', 抵扣甲: 'Σ抵扣', 抵扣乙: 'Σ抵扣', 剩余: '可用余额' }
const weights = { 首行: ['出货量', 'F21 单位净重'], 次行: ['出货量', 'F21 单位净重'], 整单: '估算克重' }
const parts = {
  F01: { 数量: '数量', 单价: '单价', 行金额: ['行金额', 'Round6'] },
  F02: { 采购数量: '采购数量', 有效已收: ['有效已收', 'Σ有 IN 证据的数量', 'ΣPOSTED 增量', 'ΣPOSTED 减量'], 未决占用: '未入库且未完成拒收处置的占用', 可建余量: '可建余量' },
  F03: { 有效数量: ['有效数量', '原收货量'], 已退: '已过账退货', 还可退: '本次退货' },
  F04: { 入库: 'Σ真实入库行金额', 退货: 'ΣPOSTED 退货金额', 调增: 'Σ增量金额', 调减: 'Σ减量金额', 应付: '采购应付' },
  F05: { 已发: '已发', 剩余可发: '剩余', 净回货: ['已回', '关联返厂'], 剩余可回: '剩余' },
  F06: { 应付总额: ['整行', '工序合同'], 首批: ['本批', '回货量'], 末批: ['末批', '既往有效应付'], 冻结行甲: 'Σ有效冻结行金额', 冻结行乙: 'Σ有效冻结行金额' },
  F07: { 原余额: '原余额', 入库: ['入 +1', '事务数量'], 出库: ['出 −1', '事务数量'], 新余额: '新余额' },
  F08: { 库存余额: '库存余额', 活动预留: 'Σ同粒度 ACTIVE 预留', 可用量: '可用量', 需求量: '需求量', 充足判断: '充足' },
  F09: { F09: ['已承诺', 'ΣACTIVE 预留', 'ΣSHIPPED 出货', '本次预留', '订单数量'], F08: 'F08 可用库存' },
  F10: { 本单预留: 'Σ有效预留', 他单预留: 'Σ有效预留', 待检: '待检', 待包装: '待包装', 自由库存: '自由库存', 消费本单预留: '本行匹配预留', 需占自由库存: '行需求' },
  F11: { 订单数量: '订单数量', 已出货: 'ΣSHIPPED 出货数量', 可出货: '可出货余量' },
  F12: { 合计: '总额', 货款: 'Σ行金额', 另计运费: '另计报价运费', 价外税: ['价外 T', '税率'], 首批: '另计报价运费', 次批: '另计报价运费', 末批: '另计报价运费' },
  F13: { 账面: '账面预期数量', 调整: '盘点调整数量', 实盘: '盘点数量' },
  F14: { 计划数量: '生产计划数量', 单位用量: 'BOM 单位用量', 损耗率: '损耗率', 计划用料: ['计划用料', 'Ceil_unit'] },
  F15: { 有效上限: '有效上限', 计划用料: '计划用料', 批准超领: '活动且已批准超领量', 已领: ['已过账生产领料', '正常批已过账委外发料'], 可领: '剩余' },
  F16: { 来源批: '来源批数量', 此前分配: '已分配数量', 剩余: '分配后剩余', 子批甲: 'Σ本次拆量', 子批乙: 'Σ本次拆量' },
  F17: { 转序来源: '来源量', 整批转序: ['普通转序已转', '本次'], 已分配: '包装已转', 返工: '已返工', 异常净扣: '可分配前扣除异常', 可分配: '本次' },
  F18: { 收仓: '已过账成品入库', 剩余: ['已过账成品入库', '对应已过账返工'], 返工: '对应已过账返工', 有效完工: '有效完工', 异常净出库: '异常处置净出库' },
  F19: { 订单行: ['行金额', '订购量'], 首批: '出货量', 次批: '出货量', 末批: '金额 = Round6' },
  F20: { 合计: '出货总金额', 货款: 'Σ行金额快照', 另计运费: '分摊另计报价运费', 价外税: '仅价外税时的分摊税额', 首批: '分摊另计报价运费', 次批: '分摊另计报价运费', 末批: '分摊另计报价运费' },
  F21: { 'SKU 净重': 'SKU 净重', 单位核对: ['同单位', 'SKU 未配置'], 解析结果: '单位净重' },
  F22: { 首行: ['出货数量', '已解析单位净重'], 次行: ['出货数量', '已解析单位净重'], 整单: '出货总净重（克）' },
  F23: { ...allocation, 结算款: '款项金额', 首款: '已入账首款' },
  F24: { 事实: '事实金额', 分配: ['分配净额', 'ΣPOSTED'], 冲回: 'ΣREVERSED', 调增: '调增净额', 调减: '调减净额', 首抵: '分配净额', 再抵: '分配净额', 未结: '未结金额' },
  F25: { 事实: '按 F24 重算', 分配: '原金额', 冲回: '追加 REVERSED 金额', 调增: '按 F24 重算', 调减: '按 F24 重算', 首抵: '按 F24 重算', 再抵: '按 F24 重算', 未结: '未结' },
  P01: { 合计: '总额', 货款: ['Σ派生行金额', '货款'], 另计运费: 'F12', 价外税: '税额', 首批: 'F12', 次批: 'F12', 末批: 'F12' },
  P02: { F09: ['订单数量', 'F09 已承诺量'], F08: 'F08 当前可用库存' },
  P03: weights,
  P04: { ...allocation, 结算款: '收付款金额', 首款: '已入账首款' },
  W01: { 待处理: ['ready', 'todo'], 卡住: ['blocked', 'todo'] },
  W02: { 已完成: ['done', 'history'], 已退回: ['rejected', 'history'], 已撤回: ['withdrawn', 'history'] },
  W03: { 本岗合计: 'total', ...taskStates, 已超时: 'W04 风险另计', 其余风险: 'W04 风险另计', 待审批: 'W04 审批另计' },
  W04: { 本岗合计: 'total', ...Object.fromEntries(Object.keys(taskStates).map((key) => [key, 'total'])), 已超时: 'overdue', 其余风险: 'risk', 待审批: 'approval' },
  D01: { 可见合计: '总额', 首行手改: ['默认行金额', '数量 × 单价'], 第二行: 'Σ可见金额' },
  D02: { 可见合计: '合计可见格', 首行手改: ['默认行金额', '数量 × 单价'], 第二行: '金额分别' },
}

export function formulaParts(row, readings) {
  const labels = readings.keys()
  const targets = new Map()
  for (const label of labels) {
    const terms = parts[row.code][label]
    if (!terms) throw new Error(`${row.code} 算例缺少关联项 · ${label}`)
    for (const text of [terms].flat()) {
      if (!targets.has(text)) targets.set(text, [])
      targets.get(text).push(label)
    }
  }
  // 原式完整保留。跨公式的附加限制另列，不能拼入正式口径。
  const tokens = [...targets.keys()].sort((a, b) => b.length - a.length)
  const fragments = []
  let start = 0
  for (let i = 0; i < row.expression.length;) {
    const text = tokens.find((term) => row.expression.startsWith(term, i))
    if (!text) {
      i++
      continue
    }
    if (i > start) fragments.push({ text: row.expression.slice(start, i) })
    fragments.push({ text, labels: targets.get(text) })
    i += text.length
    start = i
  }
  if (start < row.expression.length) fragments.push({ text: row.expression.slice(start) })
  const extra = tokens.filter((term) => !fragments.some((part) => part.text === term && part.labels))
  const related = new Set(['F08 可用库存', '可分配前扣除异常', 'W04 风险另计', 'W04 审批另计'])
  if (extra.some((term) => !related.has(term))) throw new Error(`${row.code} 原式关联项与登记不一致`)
  return { fragments, extra: extra.map((text) => ({ text, labels: targets.get(text) })) }
}
