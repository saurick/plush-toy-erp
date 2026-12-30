export const formulaDomains = {
  orders: '订单与采委',
  inventory: '库存与预留',
  production: '生产与 WIP',
  shipment: '出货与净重',
  finance: '财务核销',
  workflow_print: '任务与打印草稿',
}

const authorities = {
  F: ['Current · Formal', '服务端正式'],
  P: ['Current · Preview', '页面定点预览'],
  W: ['Current · Formal', '服务端正式'],
  D: ['Current · Print Draft', '打印草稿'],
  pending: ['Current implementation · Pending', '现行实现·政策待冻'],
}

export const formulaPrinciples = [
  '状态集合入公式。采购草稿占建单余量，销售实发只计 SHIPPED。',
  '同粒度禁跨借。主体、SKU、仓库、单位和批次必须一致。',
  'Task Done ≠ Fact Posted。审批或放行不能代替业务过账。',
  '派生预览和打印草稿不得覆盖来源单、事实、账本或冻结快照。',
]

const stock = '主体 × SKU × 仓库 × 单位 × 批次'
const role = '同一岗位、同一服务端首屏快照，按任务计数'
const print = '当前打印弹窗可见单元格，数量按单位精度'
// 算例只绑定实际演示的编号。领域相同不代表计算条件或演示数据相同。
const examples = {
  F01: 'line_price',
  F02: 'receipt_capacity',
  F03: 'receipt_capacity',
  F04: 'purchase_payable',
  F05: 'outsourcing_capacity',
  F06: 'outsourcing_payable',
  F07: 'stock_balance',
  F08: 'available',
  F09: 'reservation_limit',
  F10: 'inventory_free',
  F11: 'shipment_remaining',
  F12: 'sales_price',
  F13: 'count_adjustment',
  F14: 'materials',
  F15: 'materials',
  F16: 'batch_split',
  F17: 'transfer',
  F18: 'completion',
  F19: 'shipment_price',
  F20: 'sales_price',
  F21: 'unit_weight',
  F22: 'net_weight',
  F23: 'allocation',
  F24: 'finance_unsettled',
  F25: 'finance_unsettled',
  P01: 'sales_price',
  P02: 'reservation_limit',
  P03: 'net_weight',
  P04: 'allocation',
  D01: 'print_draft',
  D02: 'print_draft',
}

function formula(code, title, domain, expression, granularity, roundingAndBoundary, objects) {
  const [authority, authorityLabel] = authorities[['F06', 'F19'].includes(code) ? 'pending' : code[0]]
  const visualGroup = code.startsWith('W') ? 'task_conservation' : examples[code]
  return { code, title, domain, authority, authorityLabel, expression, granularity, roundingAndBoundary, visualGroup, relatedObjects: objects.split('、') }
}

export const businessFormulas = [
  formula('F01', '行金额', 'orders', '行金额 = Round6(数量 × 单价)', '销售订购、采购或委外订单逐行计算', '单价为空则金额为空，清价同步清额。提交金额须与服务端重算值精确相等。历史缺量或价仅只读回显已存金额。', '销售订单、采购订单、委外订单'),
  formula('F02', '采购收货余量', 'orders', '有效已收 = Σ有 IN 证据的数量 + ΣPOSTED 增量 − ΣPOSTED 减量；可建余量 = 采购数量 − 有效已收 − 未入库且未完成拒收处置的占用', '采购行，排除取消单。草稿和部分入库的未入库行占用，累计拒收处置完成退出，补换行另占。', '页面剩余可生成量取 max(余量, 0)。过账与调整锁来源重验，退货当前不重开容量。', '采购订单、收货行、库存流水、收货调整'),
  formula('F03', '收货行有效数量与退货上限', 'orders', '有效数量 = 原收货量 + ΣPOSTED 增量 − ΣPOSTED 减量；本次退货 + 已过账退货 ≤ 有效数量', '同一收货行及其过账调整、退货', '仓库或批次纠正不改量，减量及取消调整不得使有效量低于已过账退货量。', '采购收货、采购退货、收货调整'),
  formula('F04', '采购应付金额', 'orders', '采购应付 = Σ真实入库行金额 − ΣPOSTED 退货金额 + Σ增量金额 − Σ减量金额；逐项金额 = Round6(数量 × 来源单价)', '各行入库或累计拒收处置完成才生成。仅计真实入库和 POSTED 数量调整，仓库与批次纠正影响为零。', '缺价只认补价回执，不改原快照。仅存金额可按量反推单价，价额冲突拒绝。冻结采购币种，来源缺失、混币或总额非正拒绝。', '收货快照、补价回执、采购应付'),
  formula('F05', '委外剩余可处理量', 'orders', '剩余 = max(计划量 − 对应已处理量, 0)；发料看已发，回货看已回 − 关联返厂', '同一委外行分事实类型，只计已过账', '返厂只释放回货额度，发料与回货不互抵。页面预览，事务重验来源与累计量。', '委外订单、发料、回货、返厂'),
  formula('F06', '委外应付金额', 'orders', '整行 = Round6(委外量 × 单价)；本批 = Round6(整行金额 × 回货量 ÷ 委外量)；末批 = 整行 − 既往有效应付；工序合同 = Σ有效冻结行金额', '普通回货已过账且恰一张有效质检合格或让步接收。工序合同全部有效行足量验收后按合同一笔，无须库存回货。两来源互斥。', '历史仅有行金额可分配。价额皆缺、金额非正、合同币种缺失或冲突拒绝。取消释放额度，重放保留原金额。', '委外回货、质量检验、工序合同、委外应付'),
  formula('F07', '库存余额', 'inventory', '新余额 = 原余额 + 方向（入 +1，出 −1）× 事务数量', stock, '余额是流水投影。普通扣减不得形成非法负库存，产品出库后不得低于活动预留。', '库存事务、库存余额'),
  formula('F08', '库存可用量', 'inventory', '可用量 = 库存余额 − Σ同粒度 ACTIVE 预留；充足 ⇔ 可用量 >= 需求量', stock, '材料活动预留为 0。历史负可用量按原值读取，不夹为零。', '库存余额、库存预留'),
  formula('F09', '订单行预留承诺上限', 'inventory', '已承诺 = ΣACTIVE 预留 + ΣSHIPPED 出货；已承诺 + 本次预留 ≤ 订单数量', '同一销售订单行', '还须满足 F08 同粒度可用量，订单余量不能替代库存。', '销售订单行、预留、出货行'),
  formula('F10', '出货自由库存约束', 'inventory', '自由库存 = 余额 − Σ有效预留 − 待检 − 待包装 ≥ Σ(行需求 − 本行匹配预留)；余额 − 待检 − 待包装 ≥ 批需求', `${stock}，需求先按销售订单行归并`, '不借他单预留，匹配量超需求拒绝，不拆单条预留。既往已出货 + 本次出货 + 未消费预留 ≤ 订单数量。', '出货单、活动预留、查货包装、库存余额'),
  formula('F11', '可出货余量', 'inventory', '可出货余量 = max(订单数量 − ΣSHIPPED 出货数量, 0)', '同一销售订单行，DRAFT、CANCELLED 不占用', '历史超出货返回零并保留禁用原因。', '销售订单、出货单'),
  formula('F12', '销售订单金额', 'orders', '基数 B = Σ行金额 + 另计报价运费；免税 T = 0，价外 T = Round6(B × 税率 ÷ 100)，价内 T = Round6(B × 税率 ÷ (100 + 税率))；总额仅价外为 B + T，其余为 B', '同单同币同税制。另计运费与税额分别按 Round6(该项总额 × 批货款 ÷ 总货款) 分摊，末批结清，取消释放并保留快照。', '草稿缺行或价则税额和总额为空。保存须明确税制、适用税率与运费条件，另计须填非负值，含运费清空另计。超 numeric(20,6) 拒绝。实际运费不回写。', '销售订单、出货表头、应收、发票'),
  formula('F13', '盘点调整数量', 'inventory', '盘点调整数量 = 盘点数量 − 账面预期数量', `${stock}，两项均非负`, '零差异只留完成记录，人工调整禁止零变动。过账锁余额核对预期，重算差异须与草稿一致。', '盘点单、库存流水'),
  formula('F14', '计划用料', 'production', '计划用料 = Ceil_unit(生产计划数量 × BOM 单位用量 × (1 + 损耗率))', '生产订单发布时锁定 BOM 版本，逐用料行冻结物料、单位、单耗和损耗率', '按用料单位精度向上取整，结果须为正。打印快照不反推。', '生产订单、物料清单、用料需求'),
  formula('F15', '领料上限与剩余可领', 'production', '有效上限 = 计划用料 + 活动且已批准超领量；剩余 = 上限 − 已过账生产领料 − 正常批已过账委外发料', '同一需求行，补制批独立核算', '过账事务重算，已领不得超限，取消领料后恢复。', '生产领料、超领审批、委外发料'),
  formula('F16', 'WIP 拆批分配', 'production', '分配后剩余 = 来源批数量 − 已分配数量 − Σ本次拆量', '同一在制来源批，正式拆批原子创建至少两个子批', '每笔拆量为正，总分配不得超量，正式拆批剩余必须为零。', '在制父批、子批'),
  formula('F17', 'WIP 转序与返工上限', 'production', '普通转序已转 = 0 且本次 = 来源量；包装已转 + 本次 ≤ 来源量；已返工 + 本次返工 ≤ 来源量', '同一路线返工只回当前或更早工序。包装绑定同手工批已过账收仓单，排除取消批和已拆父批。', '本次须为正。普通分批先拆批。包装可分次，有效分配 + 返工 + 异常净扣 + 本次 ≤ 收仓量，余量按单跟踪。', '工序批次、查货包装、返工、收仓单'),
  formula('F18', '有效完工数量', 'production', '有效完工 = 已过账成品入库 − 对应已过账返工 − 异常处置净出库', '按来源收仓单归集，异常出库增加扣量，反向流水抵减', '结果不得为负，在制完工、质量放行和任务完成均不能代替入库。', '成品收仓、返工、异常处置、库存流水'),
  formula('F19', '出货金额快照', 'shipment', '单价 = Round6(订单单价，缺时取行金额 ÷ 订购量)；金额 = Round6(行金额 × 出货量 ÷ 订购量，缺金额时取单价 × 出货量)', '正式出货重读订单行并冻结，币种 CNY、USD 或 HKD。累计足量且可定行金额时按明细 ID 升序分配。', '末条 = Round6(行金额 − 既往出货金额 − 本批已分配)。既往金额无效或结余非正拒绝。历史价额冲突目前各优先原字段，政策待定。', '销售订单行、出货明细'),
  formula('F20', '出货总金额', 'shipment', '出货总金额 = Σ行金额快照 + 分摊另计报价运费 + 仅价外税时的分摊税额', 'SHIPPED 后生成应收或发票。每行须有销售来源、金额为正且同币。', '按 F12 分摊结尾差，排除实际运费。行合计核对表头货款后读冻结总额和币种，失败整单拒绝。', '出货表头、应收、发票'),
  formula('F21', '单位净重解析', 'shipment', '单位净重 = 已配置且同单位的 SKU 净重；仅 SKU 未配置时可取同单位产品净重', '出货行单位对照 SKU 基准单位或产品默认单位', 'SKU 已配但单位不匹配返回缺失，不回退、不换算。', '产品、规格、出货行'),
  formula('F22', '出货总净重', 'shipment', '出货总净重（克）= Round6(Σ(出货数量 × 已解析单位净重))', '整单累加未舍入乘积，正式出货冻结可解析行，完整时冻结总重', '仅末尾舍入一次，缺行不返部分重量。自动不完整时保留已有人工值的政策待定。毛重千克 × 1000 须不小于总净重克。', '出货单、行净重快照'),
  formula('F23', '收付款分配守恒', 'finance', '结算 Σ分配 = 款项金额；已入账首款 Σ抵扣 ≤ 可用余额；各笔 ≤ 对应未结金额', '方向、往来方、币种一致，首款限同来源匹配账款', '结算可部分核销账款但款项须全分，手续费独立。预收、预付和退款入账禁止附带分配。', '收付款、首款、核销分配'),
  formula('F24', '未结金额', 'finance', '未结金额 = 事实金额 − 分配净额 + 调增净额 − 调减净额；各净额 = ΣPOSTED − ΣREVERSED', '单笔账款分类型归集，读写实时派生，不另存', '负值拒绝。分配、调减不得超过操作前未结，调增不受此限。', '应收、应付、核销分配、账款调整'),
  formula('F25', '冲回后重算', 'finance', '追加 REVERSED 金额 = 原金额；按 F24 重算，未结 ≠ 0 时重开为 POSTED', '撤销收付款或红字，保留原分配、调整和事实金额', '同幂等键同意图重放原结果，改意图或另起请求重复冲回拒绝。', '冲回记录、收付款、红字、账款'),
  formula('P01', '订单页面汇总预览', 'orders', '数量按单位分别 Σ行数量；金额 = Σ派生行金额；销售另按 F12 预览货款、税额与总额', '当前订单明细按单位分组', '六位定点，历史缺值只读回显，编辑清价清额，保存与流转由服务端重算。', '订单草稿、销售报价'),
  formula('P02', '库存预留建议预览', 'inventory', '建议预留量 = min(max(订单数量 − F09 已承诺量, 0), F08 当前可用库存)', `${stock}及订单行`, '仅作默认建议，创建时服务端重新锁定计算。', '预留表单、库存余额'),
  formula('P03', '出货净重预览', 'shipment', '估算克重 = Round6(Σ(出货量 × F21 单位净重))；人工克重 = 公斤 × 1000', '草稿明细产品、数量和单位有效但估算不全时才可填整单实际值', '完整自动值不作权威提交。人工值切换显示单位保精度，明细签名不变才提交。正式出货重算。', '出货草稿、实际净重'),
  formula('P04', '收付款分配预览', 'finance', '0 < 各笔 ≤ 候选未结；结算 Σ分配 = 收付款金额；已入账首款 Σ抵扣 ≤ 可用余额', '当前候选账款，预收、预付与退款入账不填分配', '定点字符串精确比较，候选可变，以服务端过账事务为准。', '收付款草稿、候选账款'),
  formula('W01', '待办数量守恒', 'workflow_print', 'todo = ready + blocked', role, '待办全部仅含待处理、卡住，不用已加载行数。', '岗位待办、任务状态'),
  formula('W02', '已办数量守恒', 'workflow_print', 'history = done + rejected + withdrawn', role, '终态含完成、人工退回和系统撤回，三者分别计数。', '岗位已办、任务状态'),
  formula('W03', '任务总数守恒', 'workflow_print', 'total = todo + history = ready + blocked + done + rejected + withdrawn', role, '五态互斥，任何负数或不守恒响应均失败关闭。任务变更后重读首屏。', '岗位任务、状态投影'),
  formula('W04', '风险关注面约束', 'workflow_print', 'overdue <= risk；approval、risk、overdue 不参与 total 相加', '按服务端快照时间。具备有效督办权限时 risk_scope=supervised，否则 risk_scope=role。', '关注面可重叠，跨岗风险可大于本岗总数。权限或数量漂移须刷新。', '风险任务、待审批、超时任务'),
  formula('D01', '采购合同打印草稿', 'workflow_print', '默认行金额 = 数量 × 单价；同单位数量 = Σ可见数量；总额 = Σ可见金额', print, '十进制定点，单价最多六位，金额显示两位，手改可覆盖。合并隐藏重复格不计，不写采购或应付。', '采购合同、打印草稿'),
  formula('D02', '加工合同打印草稿', 'workflow_print', '默认行金额 = 数量 × 单价；数量与金额分别合计可见格，混合单位不合计数量', print, '定点金额最多两位不补零。金额空或仍等于旧自动值才随量价重算，手改保留，不写委外、回货或应付。', '加工合同、打印草稿'),
]

export const forbiddenDerivations = [
  { domain: 'production', title: '质量“估算不良比例”', current: '岗位选择比较符并输入百分数（0–100，最多六位小数）。', boundary: '不从不良数与检验数计算，不自动换算退货量，不作良率报表或处置依据。' },
  { domain: 'production', title: '工程打印“总用量含损耗”', current: '读取 BOM 快照或当前打印草稿。', boundary: '不在打印层按单耗与损耗率重算，不反推 F14 或回写生产需求。' },
  { domain: 'orders', title: '进度看板', current: '交付 = 实发 ÷ 订购。同单位剩余逐行 max(订购 − 实发, 0) 后求和，经营待交排除关闭单。完工 = (登记完工 − 登记返工) ÷ 计划。搜索范围分页前汇总，风险可重叠。', boundary: '不同单位禁合。错联、缺值或无权限不造百分比，关闭不代表完成，已领不代表齐套。' },
  { domain: 'finance', title: '折扣、汇率与跨币种换算', current: '销售订单单币种、整单一种计税方式。', boundary: '不得从币种、税率、打印字段或外部汇率推导折扣、换汇、混合税率或会计口径。' },
  { domain: 'finance', title: '成本、毛利、MRP / APS', current: '月度手填试算只在会话内保留。工单管理成本与毛利按实耗、计价和出货归属核对。', boundary: '不拼接 BOM 需求、库存可用量和订单余量推算成本、采购或排程，不自动生成凭证。' },
  { domain: 'shipment', title: '单位换算、毛重与包装自动换算', current: '净重要求基准单位精确匹配。毛重、件箱数、体积与包装人工记录。', boundary: '不跨单位套用产品或 SKU 单重，不从净重、包装或件数推导毛重、体积、包装重量或计费重量。' },
]

export const formulaLayers = [
  { value: 'all', label: '全部', prefixes: 'FPWD' },
  { value: 'formal', label: '服务端正式', prefixes: 'F' },
  { value: 'preview', label: '预览与草稿', prefixes: 'PD' },
  { value: 'task', label: '任务守恒', prefixes: 'W' },
  { value: 'forbidden', label: '禁止推导红线', prefixes: '' },
].map(({ value, label, prefixes }) => {
  const rows = prefixes ? businessFormulas.filter(({ code }) => prefixes.includes(code[0])) : forbiddenDerivations
  return { value, label: `${label} (${rows.length})`, rows }
})

// 正文含重复的公式引用，只对定义标题做双向核对。固定编号范围防止两边同时漏项。
export function auditBusinessFormulasAgainstDoc(markdownSource) {
  const definitions = [...markdownSource.matchAll(/^#{2,6}\s+(.+?)（(?:公式|页面预览|任务数量规则|打印草稿规则)\s+([FPWD]\d{2})）\s*$/gm)]
  const expected = Object.entries({ F: 25, P: 4, W: 4, D: 2 }).flatMap(([prefix, count]) =>
    Array.from({ length: count }, (_, i) => prefix + String(i + 1).padStart(2, '0')))
  const codes = new Set([...expected, ...definitions.map((m) => m[2]), ...businessFormulas.map((row) => row.code)])
  const problems = []
  const verified = []
  for (const code of codes) {
    const doc = definitions.filter((m) => m[2] === code)
    const rows = businessFormulas.filter((row) => row.code === code)
    if (!expected.includes(code) || doc.length !== 1 || rows.length !== 1 || doc[0][1] !== rows[0].title) {
      problems.push(`${code} 编号或名称异常（文档 ${doc.length}，目录 ${rows.length}）`)
    } else {
      verified.push(code)
    }
  }
  const drift = problems.length
  const section = markdownSource.split(/^## 尚未实现或不得推导/m)[1]?.split(/^## /m)[0] || ''
  const names = [...section.matchAll(/^\|\s*([^|]+?)\s*\|/gm)].map((m) => m[1]).slice(2)
  const forbidden = forbiddenDerivations.filter((row) => names.filter((name) => name === row.title).length === 1)
  if (names.length !== 6 || forbiddenDerivations.length !== 6 || new Set(forbidden.map((row) => row.title)).size !== 6) {
    problems.push('禁止推导边界与文档未逐项对应')
  }
  const count = (prefixes) => verified.filter((code) => prefixes.includes(code[0])).length
  return {
    formulasVerified: verified.length,
    formulasTotal: expected.length,
    forbiddenDerivations: forbidden.length,
    formal: count('F'),
    preview: count('PD'),
    task: count('W'),
    drift,
    problems,
  }
}
