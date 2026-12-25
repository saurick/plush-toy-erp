import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { databaseDictionaryTable, readDocumentedForeignKeys, readDocumentedTableFields } from './devDatabaseDictionary.mjs'
import { integrationLabelWidth, withIntegrationLayouts } from './devIntegrationDiagramLayout.mjs'

const purchaseReceipt = 'server/internal/data/purchase_receipt_repo.go'
const purchasingService = 'server/internal/service/jsonrpc_purchase_receipt.go'
const financeSource = 'server/internal/data/operational_fact_finance_business_source_repo.go'
const financePosting = 'server/internal/data/operational_fact_finance_repo.go'
const warehouseDoc = 'docs/business/warehouse/仓库与品质业务.md#purchase-receipt-node'
const financeDoc = 'docs/business/finance/财务业务与核销.md'
const receiptRPC = `purchase.${RpcMethod.purchase.POST_PURCHASE_RECEIPT}`
const financeRPC = (method) => `operational_fact.${method}`
const inventoryRPC = (method) => `inventory.${method}`

// 一个接口可能有多个互斥的调用目标。同层按候选集合展示，避免把分支串成一次执行。
export function buildCallSequence(entry) {
  const { entry: source, parameters, sequence } = entry.inspection
  const { checks = [], calls = [], result } = sequence
  const lanes = ['调用方', 'JSON-RPC', '接口处理']
  const names = parameters.map(({ name }) => name).filter((name) => !name.includes('.'))
  const messages = []
  const send = (from, to, label, detail) => messages.push({ from, to, label, detail, returned: from > to })
  const request = [entry.key, entry.description, names.join('、')].filter(Boolean).join(' · ')
  send(0, 1, names.length ? `请求 · ${names.length} 个参数` : '发起请求', request)
  const guard = checks.length === 1 && checks[0] === 'requireAdmin' ? '核对管理员身份' : `分发 · ${checks.length} 项检查`
  const checksDetail = checks.length ? `识别到的检查入口为 ${checks.join('、')}。实际执行取决于请求和分支条件。` : entry.description
  send(1, 2, checks.length ? guard : '分发请求', [source.symbol, checksDetail].filter(Boolean).join(' · '))
  if (calls.length) {
    lanes.push('业务用例')
    const targets = calls.map(({ target }) => target)
    const accesses = calls.flatMap(({ target, access = [] }) => access.map((method) => ({ target, method })))
    const label = (methods, subject) => {
      if (methods.length > 1) return `${methods.length} 个${subject}候选`
      const name = methods[0].split('.').at(-1)
      return name.length <= 30 ? name : `调用${subject}`
    }
    send(2, 3, label(targets, '业务方法'), targets.join('、'))
    if (accesses.length) {
      lanes.push('仓储接口')
      const links = accesses.map(({ target, method }) => `${target} → ${method}`).join('。')
      send(3, 4, label(accesses.map(({ method }) => method), '仓储方法'), links)
    }
  }
  const empty = result === 'null'
  send(2, 1, empty ? '返回空数据' : '组装响应数据', empty ? '成功响应的 result.data 为 null。' : `成功响应的 result.data 类型为 ${result}，字段见「返回结果」。`)
  send(1, 0, '返回调用结果', '按请求 ID 匹配响应，核对结果码与消息。')
  return buildRequestSequence(`${entry.label || entry.method}调用时序`, lanes, messages)
}

export function buildRequestSequence(title, lanes, messages, outcomes) {
  return layoutRequestSequence({
    key: 'sequence',
    title,
    legend: outcomes
      ? '实线：调用消息　虚线：返回消息　窄条：事务处理区间　点消息查看边界'
      : '自动生成 · 实线表示调用，虚线表示成功响应。点消息可查方法。候选按层汇总，实际执行取决于分支。',
    lanes: lanes.map((label) => ({ label })),
    messages: messages.map((message, index) => ({
      ...message, key: `message-${index + 1}`, number: index + 1,
    })),
    outcomes: (outcomes || []).map(([condition, copy]) => ({ title: condition, copy })),
  })
}

// 分栏压缩生命线之间的留白，保持消息、方向、事务和结果与完整图一致。
export function layoutRequestSequence(sequence, compact = false) {
  // 消息和箭头先占位，紧凑视图只压缩剩余空白。
  const business = sequence.outcomes.length > 0
  const centers = business
    ? (compact ? [68, 252, 436, 620] : [125, 380, 640, 915])
    : sequence.lanes.map((_, i) => compact ? 68 + i * 144 : 100 + i * 210)
  const last = centers.at(-1)
  for (const { number, label, from, to } of sequence.messages) {
    const right = Math.max(from, to)
    const needed = integrationLabelWidth(`${number} ${label}`) + 16
    const extra = needed - (centers[right] - centers[Math.min(from, to)])
    if (extra > 0) for (let i = right; i < centers.length; i++) centers[i] += extra
  }
  const extension = centers.at(-1) - last
  const step = compact ? 40 : 55
  const first = compact ? 94 : 108
  const lifeEnd = first + (sequence.messages.length - 1) * step + (compact ? 24 : 36)
  return {
    ...sequence,
    width: business ? (compact ? 780 : 1080) + extension : centers.at(-1) + (compact ? 68 : 100),
    height: lifeEnd + (compact ? 18 : 61),
    laneWidth: compact ? 120 : 164,
    lifeEnd,
    lanes: sequence.lanes.map((lane, index) => ({ ...lane, x: centers[index] })),
    messages: sequence.messages.map((message, index) => ({ ...message, y: first + index * step })),
    activation: business ? { lane: 2, y: first + step * 2 - 37, end: first + step * 6 - 4 } : null,
    outcomes: sequence.outcomes.map((outcome, index) => ({
      ...outcome,
      x: (compact ? 636 : 936) + extension,
      y: compact ? 230 + index * 49 : 303 + index * 59,
    })),
  }
}

const messages = [
  { label: '提交入库确认（入库单 ID）', from: 0, to: 1, detail: 'post_purchase_receipt 接受正整数 id 及可选 customer_key。JSON-RPC id 关联请求和响应，入库去重使用正式入库单和明细的身份。', rpc: receiptRPC, sources: [purchasingService] },
  { label: '核对身份、权限和数据范围', from: 1, to: 2, detail: '服务端核对入库确认权限、模块启用和仓库数据范围，并拒绝无效参数。对象范围还会随事务内的正式入库单再次核对。', rpc: receiptRPC, sources: [purchasingService, 'server/internal/biz/purchase_receipt_access.go'] },
  { label: '开启事务，锁定原入库单', from: 2, to: 3, detail: '在事务中取得入库单锁，再查原收货单、明细和授权范围。库存变化和入库确认在同一次事务内完成。', sources: [purchaseReceipt] },
  { label: '读取状态、质检和已有流水', from: 3, to: 2, returned: true, detail: '逐行判断合格或允许让步、仍待检、拒收以及已写入 IN 流水。已入库行不重复入库，允许继续办理后来满足条件的行。', sources: [purchaseReceipt, warehouseDoc] },
  { label: '仅写入本次可入库行的流水', from: 2, to: 3, detail: '有有效应付时停止追加入库。核对采购余量后，用原入库单与明细身份形成幂等键，写入 IN 流水并更新库存余额。库存采用实际收货数量。', sources: [purchaseReceipt, 'server/internal/biz/purchase_receipt.go'] },
  { label: '提交事务，返回入库结果', from: 3, to: 2, returned: true, detail: '收货单、库存事实、余额及必要交接一起提交。没有可新增行而已有正式入库事实时，重复确认返回已有结果。', sources: [purchaseReceipt] },
  { label: '返回采购收货单及明细', from: 2, to: 1, returned: true, detail: '返回采购收货单及其逐行结果。单头 POSTED 只说明至少一行已入库，不能据此确认全单完成。', rpc: receiptRPC, sources: [purchasingService, 'server/internal/service/jsonrpc_purchase_shared.go'] },
  { label: '收到回执，页面重新读回', from: 1, to: 0, returned: true, detail: '按原收货单查看状态及明细，再按正式库存入口核对结果。响应结果不明确时，先读取原收货单。财务应付需满足自己的门禁和确认。', rpc: `purchase.${RpcMethod.purchase.GET_PURCHASE_RECEIPT}`, sources: [warehouseDoc, financeDoc] },
]

export const INTEGRATION_SEQUENCE = buildRequestSequence(
  '采购入库请求时序',
  ['仓库页面', '共享 API / RPC', '入库领域服务', '事实数据库'],
  messages,
  [['仍有新合格行', '写入本次 IN 流水'], ['无新增且已过账', '读回已有入库结果']],
)

const tables = [
  ['purchase_orders', '采购订单', 'source', 25, 46, ['id', 'purchase_order_no', 'supplier_id', 'lifecycle_status', 'version', 'currency']],
  ['purchase_order_items', '采购订单行', 'source', 485, 46, ['id', 'purchase_order_id', 'line_no', 'material_id', 'purchased_quantity', 'amount']],
  ['purchase_receipt_items', '采购入库行', 'inventory', 945, 46, ['id', 'receipt_id', 'purchase_order_item_id', 'lot_id', 'quantity', 'amount', 'idempotency_key']],
  ['purchase_receipts', '采购入库单', 'inventory', 25, 376, ['id', 'receipt_no', 'supplier_id', 'status', 'received_at', 'posted_at', 'idempotency_key']],
  ['quality_inspections', '质量检验记录', 'quality', 485, 376, ['id', 'purchase_receipt_id', 'purchase_receipt_item_id', 'inventory_lot_id', 'status', 'result', 'check_items']],
  ['inventory_lots', '库存批次', 'inventory', 945, 376, ['id', 'subject_type', 'subject_id', 'lot_no', 'product_sku_id', 'status', 'version']],
  ['finance_facts', '财务事实', 'finance', 25, 706, ['id', 'fact_type', 'status', 'amount', 'source_type', 'source_id', 'source_line_id', 'idempotency_key']],
  ['inventory_txns', '库存流水', 'inventory', 945, 706, ['id', 'lot_id', 'txn_type', 'quantity', 'source_type', 'source_id', 'source_line_id', 'reversal_of_txn_id']],
]

const entityRoutes = {
  'purchase_order_items.purchase_order_id': [[325, 96], [405, 96], [405, 120], [485, 120], [365, 96]],
  'purchase_receipt_items.purchase_order_item_id': [[785, 96], [867, 96], [867, 144], [945, 144], [825, 96]],
  'purchase_receipt_items.receipt_id': [[325, 426], [374, 426], [374, 324], [915, 324], [915, 120], [945, 120], [630, 324]],
  'quality_inspections.purchase_receipt_id': [[325, 450], [485, 450], [367, 450]],
  'quality_inspections.purchase_receipt_item_id': [[945, 96], [906, 96], [906, 334], [855, 334], [855, 474], [785, 474], [906, 216]],
  'purchase_receipt_items.lot_id': [[1245, 426], [1280, 426], [1280, 168], [1245, 168], [1280, 306]],
  'quality_inspections.inventory_lot_id': [[945, 426], [892, 426], [892, 498], [785, 498], [918, 426]],
  'inventory_txns.lot_id': [[1245, 442], [1280, 442], [1280, 780], [1245, 780], [1280, 654]],
  'inventory_txns.reversal_of_txn_id': [[1245, 754], [1310, 754], [1310, 918], [1245, 918], [1285, 850]],
  'finance_facts.source': [[325, 474], [355, 474], [355, 828], [325, 828], [355, 664]],
}

function entityFieldType(field) {
  if (field.entType === 'time.Time') return 'time'
  return field.entType === 'other' || field.entType === 'json.RawMessage' ? field.postgresType : field.entType
}

export function isPurchaseTable(key) {
  return tables.some(([table]) => table === key)
}

export function buildIntegrationERD(sources) {
  const nodes = tables.map(([key, label, tone, x, y, columns]) => {
    const table = databaseDictionaryTable(key)
    const source = sources[table.document] || ''
    const fields = readDocumentedTableFields(source, table)
    const foreignKeys = readDocumentedForeignKeys(source, table)
    if (!fields || !foreignKeys) return null
    const metadata = fields.map((field) => ({
      ...field, type: entityFieldType(field), foreign: foreignKeys.find(({ column }) => column === field.name),
    }))
    const visibleFields = columns.map((name) => metadata.find((field) => field.name === name))
    if (visibleFields.some((field) => !field)) return null
    return {
      key,
label,
tone,
x,
y,
width: 300,
height: 250,
fields: metadata,
visibleFields,
foreignKeys,
      detail: table.purpose,
document: table.document,
anchor: table.anchor,
sourceTitle: table.title,
    }
  })
  if (nodes.some((node) => !node)) return null
  const keys = new Set(nodes.map(({ key }) => key))
  const relations = nodes.flatMap((node) => node.foreignKeys.filter(({ parent }) => keys.has(parent)).map((foreign) => {
    const bridge = `${node.key}.${foreign.column}`
    const cardinality = `${foreign.nullable ? '0..1' : '1'} : ${foreign.unique ? '0..1' : '0..N'}`
    const reversal = bridge === 'inventory_txns.reversal_of_txn_id' ? '冲正流水引用原流水，不能引用同一条记录。' : ''
    return {
      key: bridge,
from: foreign.parent,
to: node.key,
label: cardinality,
tone: 'schema',
      detail: `${node.key}.${foreign.column} 是 Ent 字典登记的关联字段，指向 ${foreign.parent}.id。字段${foreign.nullable ? '可空' : '非空'}，基数按来源端、目标端读取。${reversal}数据库约束由迁移和实库核对。`,
      document: node.document,
anchor: node.anchor,
sourceTitle: node.sourceTitle,
      route: entityRoutes[bridge],
    }
  }))
  const finance = nodes.find(({ key }) => key === 'finance_facts')
  relations.push({
    key: 'finance_facts.source',
from: 'purchase_receipts',
to: finance.key,
label: '逻辑来源引用',
tone: 'finance',
dashed: true,
    detail: '采购入库衍生的应付通过 source_type = PURCHASE_RECEIPT 和 source_id 指向入库单。该来源关联由领域读取，不是该表到采购入库单的外键。',
    document: finance.document,
anchor: finance.anchor,
sourceTitle: finance.sourceTitle,
    sources: [financeSource],
route: entityRoutes['finance_facts.source'],
  })
  if (relations.some(({ route }) => !route)) return null
  return withIntegrationLayouts({
    key: 'entities',
width: 1330,
height: 1019,
    title: '采购、质量、库存与财务 · Ent Schema 关系',
    description: '8 个业务数据实体 · 默认适应全图，切到 100% 可滚动读字段 · 点击字段或关系查依据',
    legend: 'PK：主键　FK：Ent 字典关联字段，数据库约束以迁移和实库为准　?：可空　实线：Schema 关系　虚线：逻辑来源　基数按来源 : 目标表达',
    nodes,
relations,
  }, { verticalRanksep: 60, preserveHorizontal: true })
}

const lineageNodes = [
  { key: 'purchase_order', label: '采购单与采购行', copy: '来源单据 · 数量与单价', tone: 'source', detail: '采购行是材料与数量的正式来源，采购承诺可据此生成收货资料，并提供单价和结算条件。正式入库和财务事实各自由其实际办理产生。', chain: 'purchase_order', rpc: `purchase_order.${RpcMethod.purchase_order.GET_PURCHASE_ORDER}`, sources: ['server/internal/biz/purchase_order.go', 'docs/business/页面来源生成入口规则.md'] },
  { key: 'purchase_receipt', label: '采购入库单与行', copy: '来源单据 · receipt_id', tone: 'source', detail: '入库单聚合记录实际收货。明细通过 receipt_id 归属本单，登记了正式采购来源时使用 purchase_order_item_id。', chain: 'purchase_receipt', rpc: `purchase.${RpcMethod.purchase.GET_PURCHASE_RECEIPT}`, sources: [purchaseReceipt, warehouseDoc] },
  { key: 'purchase_quality', label: '质检与拒收处置', copy: '检查结果 · 合格或让步', tone: 'quality', detail: '合格或允许让步的行可以确认入库。待检、拒收未结等仍待处置，建立应付时再次检查是否有未决行。', chain: 'purchase_quality', sources: [warehouseDoc, purchaseReceipt, financeSource] },
  { key: 'purchase_inbound', label: '正式入库确认', copy: '受控动作 · 按可入库行过账', tone: 'quality', detail: '在锁定入库单的事务内按权限、仓库范围、采购余量和质检逐行核对，只处理本次可入库且尚未过账的行。', chain: 'purchase_accepted', rpc: receiptRPC, sources: [purchaseReceipt, warehouseDoc] },
  { key: 'purchase_lot', label: '不可变库存流水', copy: '库存事实 · source_line_id', tone: 'inventory', detail: '入库写 IN 流水并更新库存余额。source_id / source_line_id 对应原入库单和行，重复确认不产生同一行的第二笔 IN。纠正沿正式反向流水或调整办理。', chain: 'purchase_lot', rpc: inventoryRPC(RpcMethod.inventory.LIST_INVENTORY_TXNS), sources: [purchaseReceipt, 'server/internal/data/model/schema/inventory_txn.go', warehouseDoc] },
  { key: 'inventory_read', label: '库存数量读回', copy: '结果读回 · 仓库与批次', tone: 'finance', detail: '通过库存查询按对象和仓库读库存余额，按适用批次和来源查流水。业务事实采用实际过账的收货数量。', chain: 'purchase_lot', rpc: inventoryRPC(RpcMethod.inventory.LIST_INVENTORY_BALANCES), sources: ['server/internal/service/jsonrpc_inventory.go', warehouseDoc] },
  { key: 'purchase_payable_draft', label: '生成采购应付草稿', copy: '受控动作 · 按净入库额', tone: 'quality', detail: '单头已有真实入库、供应商有效，且各行完成入库或拒收处置后，才从入库单生成应付草稿。金额按实际入库行及有效退货和调整计算。', chain: 'purchase_payable_draft', rpc: financeRPC(RpcMethod.operational_fact.CREATE_PAYABLE_FROM_PURCHASE_RECEIPT), sources: [financeSource, financeDoc] },
  { key: 'payable_posting', label: '财务独立确认过账', copy: '受控动作 · 校验草稿版本', tone: 'quality', detail: '财务核对草稿后经独立过账动作确认。服务端按实体版本、权限和状态检查，生成草稿的动作不会触发财务过账。', chain: 'purchase_payable', rpc: financeRPC(RpcMethod.operational_fact.POST_FINANCE_FACT), sources: [financePosting, financeDoc] },
  { key: 'purchase_payable', label: '财务事实读回', copy: '结果读回 · POSTED', tone: 'finance', detail: '按正式财务读取权限查状态、来源入库单、金额与结算条件。POSTED 表示采购应付已过账，后续付款和核销另有记录。', chain: 'purchase_payable', rpc: financeRPC(RpcMethod.operational_fact.GET_FINANCE_FACT), sources: ['server/internal/service/jsonrpc_operational_fact_finance.go', financeDoc] },
]

const lineageRelations = [
  { from: 'purchase_order', to: 'purchase_receipt', label: '采购行来源', tone: 'schema', detail: '已登记的采购订单明细通过 purchase_order_item_id 关联收货行。', sources: [purchaseReceipt] },
  { from: 'purchase_receipt', to: 'purchase_inbound', label: '单据与行', tone: 'inventory', detail: '入库确认以收货单和逐行明细为输入。', sources: [purchaseReceipt] },
  { from: 'purchase_quality', to: 'purchase_inbound', label: '质量门禁', tone: 'quality', dashed: true, detail: '当前逐行正式质检结果决定本次是否允许入库。', sources: [purchaseReceipt, warehouseDoc] },
  { from: 'purchase_inbound', to: 'purchase_lot', label: '写入库存事实', tone: 'inventory', detail: '仅受控事务中的本次合格实收行写入库存流水。', sources: [purchaseReceipt] },
  { from: 'purchase_lot', to: 'inventory_read', label: '数量核对', tone: 'inventory', detail: '库存流水和余额提供可查的数量依据。', sources: [warehouseDoc] },
  { from: 'purchase_receipt', to: 'purchase_payable_draft', label: '逻辑来源引用', tone: 'finance', dashed: true, detail: '应付通过 source_type 与 source_id 追到原入库单，金额按已入库行及有效差额计算。', sources: [financeSource] },
  { from: 'purchase_inbound', to: 'purchase_payable_draft', label: '至少一行已入库', tone: 'finance', dashed: true, detail: '至少一行真实入库是建应付的必要前提。存在未办结行时继续阻断建草稿。', sources: [financeSource, financeDoc] },
  { from: 'purchase_quality', to: 'purchase_payable_draft', label: '拒收处置完成', tone: 'finance', dashed: true, detail: '拒收行须有已完成的退厂或适用处置证据，不能因有合格行已入库而略过。', sources: [financeSource, financeDoc] },
  { from: 'purchase_payable_draft', to: 'payable_posting', label: '财务核对', tone: 'finance', detail: '应付草稿进入财务核对，由获授权人员独立确认过账。', sources: [financePosting, financeDoc] },
  { from: 'payable_posting', to: 'purchase_payable', label: '显式确认过账', tone: 'finance', detail: '过账动作成功后可读取 POSTED 财务事实及正式来源。', sources: [financePosting, financeDoc] },
].map((edge) => ({ ...edge, key: `${edge.from}:${edge.to}` }))

export const PURCHASE_LINEAGE = {
  stages: [
    { label: '单据与检查结果', columns: [['purchase_order', 'purchase_receipt', 'purchase_quality']] },
    { label: '领域动作与事实', columns: [['purchase_inbound', 'purchase_payable_draft'], ['purchase_lot', 'payable_posting']] },
    { label: '读取结果', columns: [['inventory_read', 'purchase_payable']] },
  ],
  sourceInfo: {
    description: '沿正式采购入库、库存读回和财务独立过账查采购数据血缘。',
    references: [purchaseReceipt, warehouseDoc, financeSource, financePosting, financeDoc],
  },
  nodes: lineageNodes,
  relations: lineageRelations,
}

const previousLineageNodes = {
  purchase_approval: 'purchase_order',
purchase_task: 'purchase_order',
purchase_rejected: 'purchase_order',
  purchase_quality_correction: 'purchase_quality',
purchase_accepted: 'purchase_inbound',
}

export function resolveIntegrationLineageNode(key) {
  return Object.hasOwn(previousLineageNodes, key) ? previousLineageNodes[key] : key
}
