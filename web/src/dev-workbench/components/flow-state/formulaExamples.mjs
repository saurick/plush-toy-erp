const primary = 'var(--erp-primary)'
const success = 'var(--erp-visual-success-text)'
const warning = 'var(--erp-warning-text)'
const danger = 'var(--erp-visual-danger-text)'
const ink = 'var(--erp-text)'
const colors = [primary, warning, danger, ink, success]

export const sum = (values) => values.reduce((a, b) => a + b, 0)
function track(title, labels, values, max, palette = colors, totalLabel = undefined) {
  let offset = 0
  const segments = values.map((value, index) => {
    const segment = { label: labels[index], value, offset, color: palette[index] }
    offset += value
    return segment
  })
  return { title, segments, max, totalLabel }
}

function inventory(index) {
  const [own, other, check, pack] = [[30, 20, 10, 10], [30, 50, 10, 10], [30, 20, 35, 25]][index]
  const free = 120 - own - other - check - pack
  const need = 70 - own
  return {
    mini: { request: need, limits: [['F10', '自由库存', free]] },
    tracks: [
      track('库存总余额 120', ['本单预留', '他单预留', '待检', '待包装', '自由库存'], [own, other, check, pack, free], 120),
      track('本批出货需求 70', ['消费本单预留', '需占自由库存'], [own, need], 120, [primary, free >= need ? success : danger]),
    ],
    note: `需占自由库存 ${need}，可用 ${free}。${free >= need ? '库存条件满足，可放行。' : `缺 ${need - free}，阻断出货。`} 他单预留不可借，待检和待包装未就绪。示例假设订单承诺未超限。`,
  }
}

function receiptCapacity(_index, code) {
  return {
    tracks: [
      code === 'F02' ? track('采购计划 100 件', ['有效已收', '未决占用', '可建余量'], [60, 25, 15], 100, colors, '采购数量')
        : track('原收货行 60 件', ['已退', '还可退'], [12, 48], 60, colors, '有效数量'),
    ],
    note: '已退 12 件只占退货上限，还可退 48 件。收货容量仍为 100 − 60 − 25 = 15 件。',
  }
}

function printDraft() {
  return {
    tracks: [track('打印草稿 90 元', ['首行手改', '第二行'], [50, 40], 100, colors, '可见合计')],
    note: '纸面首行由 6 × 10 = 60 元改为 50 元。可见行合计 90 元，来源金额仍为 100 元。',
  }
}

function salesPrice(_index, code) {
  const title = { F12: '订单总额', F20: '出货合计', P01: '订单预览' }[code]
  return {
    tracks: [
      track(`${title} 341 元`, ['货款', '另计运费', '价外税'], [300, 10, 31], 341, [primary, warning, success], '合计'),
      track('运费分摊 10 元', ['首批', '次批', '末批'], [3.333333, 3.333333, 3.333334], 10),
    ],
    note: '销售货款 Round6(3 × 100) = 300，税额 Round6((300 + 10) × 10%) = 31。三批等额货款按比例分摊，税额前两批各 10.333333，末批 10.333334，结清尾差。',
  }
}

function materials(index, code) {
  if (code === 'F14') {
    return {
      steps: [['计划数量', '100 只'], ['单位用量', '1 片/只'], ['损耗率', '4.5%'], ['计划用料', '105 片']],
      note: '100 × 1 × (1 + 4.5%) = 104.5，按片向上取整至 105。批准超领只影响领料上限。',
    }
  }
  const limit = index ? 115 : 105
  return {
    tracks: [
      track(`用料上限 ${limit} 片`, ['计划用料', '批准超领'], [105, limit - 105], 120, colors, '有效上限'),
      track('已领与剩余（片）', ['已领', '可领'], [100, limit - 100], 120, [primary, success]),
    ],
    note: `计划用料 Ceil_unit(100 × 1 × 1.045) = 105 片，批准超领 ${limit - 105} 片。`,
  }
}

function batchSplit() {
  return {
    tracks: [track('父批 100 只 · 剩余 0', ['此前分配', '子批甲', '子批乙', '剩余'], [0, 60, 40, 0], 100, colors, '来源批')],
    note: '子批合计等于父批。本次拆分后剩余 100 − 60 − 40 = 0 只。',
  }
}

function completion() {
  return {
    tracks: [
      track('已过账收仓 100 只', ['收仓'], [100], 100),
      track('扣返工后 97 只', ['剩余', '返工'], [97, 3], 100, [primary, danger]),
      track('有效完工 95 只', ['有效完工', '异常净出库'], [95, 2], 100, [success, warning]),
    ],
    note: '有效完工 = 100 − 3 − 2 = 95 只。',
  }
}

function finance(index) {
  const changes = [[1000, -600, 200, 50, -100], [1000, -1000, 1000], [1000, -200, -300]][index]
  return {
    changes,
    labels: [['事实', '分配', '冲回', '调增', '调减', '未结'], ['事实', '分配', '冲回', '未结'], ['事实', '首抵', '再抵', '未结']][index],
    note: `${['已过账分配 600 中等额冲回一笔 200。', '等额追加 REVERSED，保留原记录，账款重开为 POSTED。', '已入账首款 600 分两次抵扣同来源账款，首款剩余 100。'][index]} 未结金额 = ${changes.map((n, i) => i ? `${n < 0 ? ' − ' : ' + '}${Math.abs(n)}` : n).join('')} = ${sum(changes)} 元。`,
  }
}

function tasks(index, code) {
  if (code === 'W01') {
    return {
      tracks: [track('本岗待办 8', ['待处理', '卡住'], [6, 2], 8)],
      note: '待处理 6 项，另有 2 项卡住。两项都计入待办。',
    }
  }
  if (code === 'W02') {
    return {
      tracks: [track('本岗已办 12', ['已完成', '已退回', '已撤回'], [9, 2, 1], 12, [success, danger, ink])],
      note: '9 项完成、2 项退回、1 项撤回，合计 12 项已办。',
    }
  }
  const risk = index ? 26 : 6
  const overdue = index ? 8 : 2
  return {
    tracks: [
      track('本岗 20 = 待办 8 + 已办 12', ['待处理', '卡住', '已完成', '已退回', '已撤回'], [6, 2, 9, 2, 1], 30, [primary, warning, success, danger, ink], '本岗合计'),
      track(`${index ? '跨岗风险' : '本岗风险'} ${risk}`, ['已超时', '其余风险'], [overdue, risk - overdue], 30, [danger, warning]),
      track('独立关注面', ['待审批'], [4], 30),
    ],
    note: `${index ? '跨岗风险 26 可超过本岗总数 20。' : '仅看本岗风险。'} 已超时属于风险集合。风险与待审批可重叠，均不加到任务总数。`,
  }
}

// 仅演示登记公式的输入、边界和结果。数量与金额均为模拟值，不参与业务提交。
function reservation(index) {
  const [active, balance] = [[30, 80], [50, 80], [30, 65]][index]
  const request = 20
  const order = 100 - active - 40
  const stock = balance - 50
  const limit = Math.min(order, stock)
  const reason = order < request ? '订单余量不足' : '库存不足'
  return {
    request,
    limit,
    limits: [
      ['F09', '订单余量', order, `订单数量 100 − 有效预留 ${active} − 已出货 40`],
      ['F08', '可用库存', stock, `库存余额 ${balance} − 同范围有效预留 50`],
    ],
    note: limit < request ? `${reason}，差 ${request - limit} 件` : '两项同时满足',
  }
}

function linePrice(index) {
  const count = index ? 5 : 3
  return {
    steps: [['数量', `${count} 件`], ['单价', '100 元/件'], ['行金额', `销售货款 ${count * 100} 元`]],
    note: `${count} 件 × 100 元/件 = ${count * 100} 元。清空单价时金额同步清空，不能按零元处理。`,
  }
}

function available(index) {
  const held = index ? 80 : 50
  const free = 120 - held
  const need = 60
  const gap = free >= need ? `余 ${free - need} 件` : `缺 ${need - free} 件`
  return {
    mini: { request: need, limits: [['F08', '可用量', free]] },
    steps: [
      ['库存余额', '120 件'],
      ['活动预留', `30 + ${held - 30} = ${held} 件`],
      ['可用量', `120 − ${held} = ${free} 件`],
      ['需求量', `${need} 件`],
      ['充足判断', `${free} ${free >= need ? '≥' : '<'} ${need}，${gap}`],
    ],
    note: `同范围扣除活动预留后剩余 ${free} 件，${gap}。数量判断不代表已预留、已出库或已发货。`,
  }
}

function purchase(index) {
  const changes = [600, -120, 50, index ? -30 : 0]
  return {
    changes,
    labels: ['入库', '退货', '调增', '调减', '应付'],
    note: `同币种、单价 10 元。入库 60 件，已过账退货 12 件、调增 5 件、调减 ${index ? 3 : 0} 件，应付 ${sum(changes)} 元。`,
  }
}

function outsourcing(index) {
  const back = index ? 10 : 0
  return {
    tracks: [
      track('发料计划 100 件', ['已发', '剩余可发'], [70, 30], 100),
      track('回货计划 100 件', ['净回货', '剩余可回'], [60 - back, 40 + back], 100),
    ],
    note: `已回 60 件，关联返厂 ${back} 件。可回货 100 − (60 − ${back}) = ${40 + back} 件。发料额度独立核算。`,
  }
}

function outsourcingPrice(index) {
  return index ? {
    tracks: [track('工序合同应付 500 元', ['冻结行甲', '冻结行乙'], [300, 200], 500, colors, '应付总额')],
    note: '全部有效行足量验收后按合同一次计应付，300 + 200 = 500 元，不叠加回货。',
  } : {
    tracks: [track('整行金额 500 元', ['首批', '末批'], [300, 200], 500, colors, '应付总额')],
    note: '普通回货已过账且质检合格。100 件 × 5 元，首批 60 件分摊 300 元，末批 500 − 300 = 200 元。',
  }
}

function balance(index) {
  return {
    changes: [100, index ? -20 : 20],
    labels: ['原余额', index ? '出库' : '入库', '新余额'],
    note: `同批次、同仓库的同一商品，${index ? '出库 20 件后剩 80 件' : '入库 20 件后共 120 件'}。余额按流水变动。`,
  }
}

function shipment(index) {
  const shipped = index ? 110 : 60
  const left = Math.max(100 - shipped, 0)
  return {
    tracks: [track('订单 100 件', ['订单数量'], [100], 110), track('实发与余量（件）', ['已出货', '可出货'], [shipped, left], 110)],
    note: index ? '历史实发超出订单 10 件，余量为 0，禁止继续出货。' : '仅计已出货，100 − 60 = 40 件。草稿与取消单不占余量。',
  }
}

function countAdjustment(index) {
  const change = [8, -8, 0][index]
  return {
    changes: [100, change],
    labels: ['账面', '调整', '实盘'],
    note: `实盘 ${100 + change} − 账面 100 = ${change} 件。${change ? '过账时重验账面预期。' : '零差异只留完成记录，无须调整。'}`,
  }
}

function unitWeight(index) {
  const choices = [
    ['已配 120 克/只', '与出货单位一致', '取 SKU 净重 120 克/只'],
    ['未配置', '产品单位一致', '取产品净重 100 克/只'],
    ['已配 120 克/只', '出货单位为箱', '净重缺失'],
  ]
  return {
    steps: ['SKU 净重', '单位核对', '解析结果'].map((label, i) => [label, choices[index][i]]),
    note: index === 2 ? 'SKU 已配置，单位不符时不换算，也不改用产品净重。' : '仅在 SKU 未配置时核对产品默认单位。',
  }
}

function netWeight(index, code) {
  if (index) {
    return {
      steps: [['首行', '3 只 × 120 克'], ['次行', '缺单位净重'], ['整单', '无法自动汇总']],
      note: code === 'P03' ? '有效明细估算不全，可录整单实际值。示例 0.6 千克 = 600 克。' : '不能把首行 360 克当作整单净重。',
    }
  }
  return {
    tracks: [track('整单净重 560 克', ['首行', '次行'], [360, 200], 560, colors, '整单')],
    note: '3 × 120 + 2 × 100 = 560 克。各行先累加，整单最后舍入一次。',
  }
}

function allocation(index) {
  return {
    tracks: [track(index ? '已入账首款 600 元' : '结算款 600 元', index ? ['抵扣甲', '抵扣乙', '剩余'] : ['分配甲', '分配乙'], index ? [200, 300, 100] : [200, 400], 600, colors, index ? '首款' : '结算款')],
    note: index ? '同来源首款可分次抵扣，200 + 300 ≤ 600 元，还可抵扣 100 元。' : '两笔未结分别为 300、500 元。分配 200 + 400 = 600 元，结算款须全部分配。',
  }
}

function transfer(index) {
  return {
    tracks: [index ? track('收仓 100 只', ['已分配', '返工', '异常净扣', '可分配'], [70, 5, 5, 20], 100)
      : track('来源 100 只', ['整批转序'], [100], 100, colors, '转序来源')],
    note: index ? '包装本次最多分配 100 − 70 − 5 − 5 = 20 只。' : '普通转序未转过且一次转完 100 只，部分转序需先拆批。',
  }
}

function shipmentPrice() {
  const batches = track('订单行 100 元，分三次出货', ['首批', '次批', '末批'], [33.333333, 33.333333, 33.333334], 100, colors, '订单行')
  return {
    mini: { steps: batches.segments.map(({ label, value }) => [label, `${value} 元`]) },
    tracks: [batches],
    note: '每批出货 1 只，共 3 只。末条金额 = 100 − 33.333333 − 33.333333 = 33.333334 元。',
  }
}

export const formulaExamples = {
  available: ['库存可用量（件）', ['预留 50 件', '预留 80 件'], available],
  line_price: ['行金额（元）', ['订购 3 件', '订购 5 件'], linePrice],
  purchase_payable: ['采购应付（元）', ['仅调增', '调增与调减'], purchase],
  outsourcing_capacity: ['委外发料与回货', ['未返厂', '返厂 10 件'], outsourcing],
  outsourcing_payable: ['委外应付来源', ['普通回货', '工序合同'], outsourcingPrice],
  stock_balance: ['库存流水（件）', ['入库', '出库'], balance],
  reservation_limit: ['本次预留与两项上限', ['均满足', '订单超限', '库存不足'], reservation],
  shipment_remaining: ['订单行可出货余量', ['正常出货', '历史超发'], shipment],
  count_adjustment: ['盘点差异（件）', ['盘盈', '盘亏', '无差异'], countAdjustment],
  transfer: ['转序与包装分配', ['普通转序', '包装分配'], transfer],
  shipment_price: ['出货行金额快照', [], shipmentPrice],
  unit_weight: ['净重来源', ['SKU 已配', 'SKU 未配', '单位不符'], unitWeight],
  net_weight: ['整单净重', ['资料完整', '缺少净重'], netWeight],
  allocation: ['结算与首款分配', ['全额分配', '分次抵扣'], allocation],
  inventory_free: ['库存余额与出货自由容量', ['充足放行', '他单预留不可借用阻断', '待检未包装阻断'], inventory],
  sales_price: ['价外税分批结清尾差', [], salesPrice],
  receipt_capacity: ['采购部分入库与退货容量', [], receiptCapacity],
  print_draft: ['打印草稿仅纸面有效', [], printDraft],
  materials: ['用料取整与批准超领', ['计划用料', '超领审批上限'], materials],
  batch_split: ['在制批次拆分', [], batchSplit],
  completion: ['返工与有效完工', [], completion],
  finance_unsettled: ['账款未结金额与冲回重算', ['部分核销与调差', '冲回等额追加 REVERSED 重开账款', '预收首款分次抵扣'], finance],
  task_conservation: ['岗位任务五态守恒与关注面', ['本岗视角', '跨岗督办视角'], tasks],
}
