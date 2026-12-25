import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { businessPageFlowDefinitions } from '../../erp/config/businessPageLineage.mjs'
import { businessModuleDefinitions } from '../../erp/config/businessModules.mjs'
import { buildRequestSequence, INTEGRATION_SEQUENCE } from './devIntegrationArchitecture.mjs'
import { PURCHASE_CHAIN_KEY } from './devPurchaseChainContracts.mjs'

const purchase = (method) => `purchase.${method}`
const fact = (method) => `operational_fact.${method}`
const config = (method) => `customer_config.${method}`
const inventory = (method) => `inventory.${method}`
const { operational_fact: facts, customer_config: processes, purchase: receipts } = RpcMethod
const corrections = 'purchase_posting_corrections'
const shipment = 'delivery_to_settlement'

// 每项只描述一次领域操作。共享 RPC 的其他用途不继承本场景的写入结论。
export const integrationOperations = [
  {
    chain: PURCHASE_CHAIN_KEY,
    node: 'purchase_inbound',
    label: '采购确认入库',
    rpc: INTEGRATION_SEQUENCE.messages[0].rpc,
    read: ['purchase_receipt_items', 'quality_inspections', 'purchase_order_items'],
    write: ['purchase_receipts', 'inventory_txns'],
    guard: '按仓库范围、质检和采购余量逐行核对。已有有效应付时不能追加入库。',
    result: '本次只为新满足条件的行写库存流水。单头已过账仍可能有待检行，应付另行确认。',
    recover: INTEGRATION_SEQUENCE.messages.at(-1).detail,
    diagram: INTEGRATION_SEQUENCE,
  },
  {
    chain: 'sales_to_production',
    node: 'sales_acceptance',
    label: '销售订单提交审批',
    rpc: config(processes.EXECUTE_SALES_ORDER_ACCEPTANCE_SUBMIT),
    lookup: config(processes.GET_SALES_ORDER_ACCEPTANCE_PROCESS),
    read: ['sales_orders', 'sales_order_items'],
    write: ['sales_orders', 'workflow_tasks'],
    source: 'sales_order_repo.go',
    actor: '销售订单',
    service: '订单受理流程',
    request: '提交受理节点与版本',
    check: '核对节点、权限与原意图',
    guard: '使用已启动的流程、节点身份、版本和幂等键。启动流程本身不会提交订单。',
    effect: '提交订单并推进审批',
    result: '领域命令将订单提交到审批。审批通过后，激活命令另核版本和商业条件，拒绝时关闭未办理行。',
    recover: '读回受理节点和订单状态。重放沿用原意图，过期版本不能覆盖当前节点。',
    outcomes: [['提交成功', '等待审批与激活'], ['版本冲突', '读回当前节点']],
  },
  {
    chain: 'production_to_inventory',
    node: 'production_completion',
    label: '生产完工入库',
    rpc: fact(facts.POST_PRODUCTION_FACT),
    lookup: fact(facts.LIST_PRODUCTION_FACTS),
    read: ['production_orders', 'production_wip_batches'],
    write: ['production_facts', 'inventory_lots', 'inventory_txns'],
    source: 'operational_fact_production_repo.go',
    actor: '仓库完工入库',
    service: '生产事实服务',
    request: '确认成品入库草稿',
    check: '核对在制批与可入数量',
    guard: '仅说明成品入库类型。核对生产订单、行、在制批与可入数量，手工完工不直接增加库存。',
    effect: '登记入库、批次和余额',
    result: '入库流水和库存余额与生产事实过账一起提交。出货可用量还受验收和包装约束。',
    recover: '按原生产事实核对状态及成品批次。数量不符先查关联在制批，不能按完工任务推定过账。',
    outcomes: [['数量可入', '写入成品库存'], ['超过可入量', '停止过账']],
  },
  {
    chain: shipment,
    node: 'shipped',
    label: '确认实际出货',
    rpc: fact(facts.SHIP_SHIPMENT),
    lookup: fact(facts.GET_SHIPMENT),
    read: ['shipment_items', 'stock_reservations', 'production_packaging_confirmations'],
    write: ['shipments', 'inventory_txns'],
    source: 'operational_fact_shipment_repo.go',
    actor: '出货办理',
    service: '出货服务',
    request: '提交出货单',
    check: '核对放行、预留与包装',
    guard: '财务放行后还要核对来源行、可用批次、数量与包装。已有有效出货抽检时须合格或让步。',
    effect: '冻结金额并逐行出库',
    result: '按出货明细扣减库存，写入已出货状态。此后才可另建来源应收草稿。',
    recover: '读回原出货单及库存流水。重复确认同一单不重复扣库存，单有放行记录不能确认发运。',
    outcomes: [['满足条件', '实际出货并扣库'], ['仅有放行', '继续核对就绪条件']],
  },
  {
    chain: shipment,
    node: 'receivable_draft',
    label: '出货生成应收草稿',
    rpc: fact(facts.CREATE_RECEIVABLE_FROM_SHIPMENT),
    lookup: fact(facts.GET_FINANCE_FACT),
    read: ['shipments', 'sales_orders'],
    write: ['finance_facts'],
    source: 'operational_fact_finance_repo.go',
    actor: '应收办理',
    service: '财务事实服务',
    request: '提交出货来源和意图',
    check: '核对已出货与冻结金额',
    guard: '要求实际已出货。读取来源商务快照，调用方不能另传金额或发生日期覆盖。',
    effect: '按出货来源建应收草稿',
    result: '按冻结金额、币种和销售付款条件建立草稿。正式过账另行核对财务权限与版本。',
    recover: '核对原出货来源和幂等意图，按已返回的财务事实编号读回草稿。未发运先回查出货。',
    outcomes: [['已出货', '建立应收草稿'], ['仅放行未发运', '拒绝生成']],
  },
  {
    chain: 'inventory_adjustment',
    node: 'inventory_operation',
    label: '仓间调拨过账',
    rpc: inventory(RpcMethod.inventory.POST_INVENTORY_OPERATION),
    lookup: inventory(RpcMethod.inventory.GET_INVENTORY_OPERATION),
    read: ['inventory_operation_items', 'inventory_balances'],
    write: ['inventory_operations', 'inventory_txns', 'inventory_balances'],
    source: 'inventory_operation_repo.go',
    actor: '库存作业',
    service: '库存作业服务',
    request: '确认调拨作业单',
    check: '核对两仓范围与可用量',
    guard: '仅说明仓间调拨。按作业类型核对状态、来源仓、目标仓和各行可用量。',
    effect: '来源仓出、目标仓入',
    result: '同一事务写两仓流水并更新余额。任一行失败，整笔不提交。',
    recover: '按原作业单核对两仓流水，重复过账不重复转移。仓库范围收窄后读取和重放均须重新授权。',
    outcomes: [['全部满足', '两仓一起提交'], ['任一行失败', '整笔回滚']],
  },
  {
    chain: 'finance_payment_and_reversal',
    node: 'finance_allocation',
    label: '收付款核销',
    rpc: fact(facts.ALLOCATE_FINANCE_PAYMENT),
    lookup: fact(facts.GET_FINANCE_PAYMENT),
    read: ['finance_payments', 'finance_facts'],
    write: ['finance_allocations', 'finance_payments'],
    source: 'finance_payment_balance_repo.go',
    actor: '收付款办理',
    service: '核销服务',
    request: '提交核销明细与版本',
    check: '核对往来方、币种与额度',
    guard: '逐项核对可用金额、目标未结额和往来方。金额按正十进制字符串提交。',
    effect: '登记核销并更新余额',
    result: '同键同意图只核销一次。跨往来方等失败整笔回滚，不保留部分分配。',
    recover: '读回原收付款的版本、余额和分配记录。结果未知沿用原意图，冲突时不得自动改参数重试。',
    outcomes: [['核对一致', '提交核销明细'], ['目标不一致', '回滚并保留余额']],
  },
  {
    chain: corrections,
    node: 'purchase_return_correction',
    label: '采购退货过账',
    rpc: purchase(receipts.POST_PURCHASE_RETURN),
    lookup: purchase(receipts.GET_PURCHASE_RETURN),
    read: ['purchase_receipt_items', 'purchase_return_items'],
    write: ['purchase_returns', 'inventory_txns', 'inventory_balances'],
    source: 'purchase_return_repo.go',
    actor: '采购退货',
    service: '退货服务',
    request: '确认退货单',
    check: '核对原入库行与退货量',
    guard: '沿退货明细核对真实入库来源、可退数量及库存，未完成核对不得出库。',
    effect: '按退货行写出库流水',
    result: '实际退货量减少库存，保留原入库行与流水。已生效的财务影响另行核对。',
    recover: '按退货单和来源行查出库流水。需要撤销已过账退货时走取消流程，不能删除原事实。',
    outcomes: [['允许退货', '按行出库'], ['数量不符', '停止过账']],
  },
  {
    chain: corrections,
    node: 'purchase_adjustment_correction',
    label: '入库调整过账',
    rpc: purchase(receipts.POST_PURCHASE_RECEIPT_ADJUSTMENT),
    lookup: purchase(receipts.GET_PURCHASE_RECEIPT_ADJUSTMENT),
    read: ['purchase_receipt_items', 'purchase_receipt_adjustment_items'],
    write: ['purchase_receipt_adjustments', 'inventory_txns', 'inventory_balances'],
    source: 'purchase_receipt_adjustment_repo.go',
    actor: '入库调整',
    service: '调整服务',
    request: '确认入库调整单',
    check: '核对原行、方向与数量',
    guard: '按原入库行和调整明细确定库存影响，检查来源、状态与可调整数量。',
    effect: '按方向记录库存差额',
    result: '调增与调减分别写库存调整流水，保留原收货记录和历史数量。',
    recover: '沿原调整单核对明细与流水。调整后的应付差额须按财务规则单独处理。',
    outcomes: [['调增', '增加批次余额'], ['调减', '减少批次余额']],
  },
  {
    chain: corrections,
    node: 'corrected_purchase_inventory',
    label: '已过账入库调整冲正',
    rpc: purchase(receipts.CANCEL_PURCHASE_RECEIPT_ADJUSTMENT),
    lookup: purchase(receipts.GET_PURCHASE_RECEIPT_ADJUSTMENT),
    read: ['purchase_receipt_adjustment_items', 'inventory_txns', 'finance_facts'],
    write: ['purchase_receipt_adjustments', 'inventory_txns', 'inventory_balances'],
    source: 'purchase_receipt_adjustment_repo.go',
    actor: '入库调整',
    service: '调整服务',
    request: '取消已过账调整',
    check: '核对财务依赖与原流水',
    guard: '仅说明已过账调整的取消。先核对财务依赖，按调整行定位原流水，缺少依据则停止。',
    effect: '引用原流水追加冲正',
    result: '逐行写反向流水并恢复余额，冲正引用原流水。原调整和原流水继续留存。',
    recover: '按原单核对取消状态、冲正关联和余额。财务依赖阻断时先处理依赖，再根据当前状态办理。',
    outcomes: [['允许取消', '追加反向流水'], ['依赖未解除', '保留原影响']],
  },
]

export const operationByMethod = new Map(integrationOperations.map((operation) => [operation.rpc, operation]))

export function sequenceType(entry) {
  if (operationByMethod.has(entry.key)) return 'business'
  const source = entry.inspection
  return source?.entry?.symbol && source.sequence?.result && source.sequence.result !== 'unresolved' ? 'call' : 'missing'
}

export function operationsForChain(chain) {
  return integrationOperations.filter((item) => item.chain === chain)
}

export function operationSearch(operation, architecture = 'sequence') {
  return {
    view: 'architecture',
    chain: operation.chain,
    architecture,
    ...(architecture === 'sequence' ? { operation: operation.rpc } : {}),
    ...(architecture === 'lineage' ? { lineage: operation.node, locate: 'lineage' } : {}),
    ...(architecture === 'entities' ? { table: operation.write[0], locate: 'table' } : {}),
  }
}

const pageTitles = new Map(businessModuleDefinitions.map(({ key, title }) => [key, title]))
const methodNames = Object.values(RpcMethod).flatMap(Object.values)
export function integrationPageFlows(method) {
  // 页面登记只含短方法名，跨域同名时不推定归属。
  if (methodNames.filter((name) => name === method).length !== 1) return []
  return businessPageFlowDefinitions.filter((flow) => flow.action === method && flow.availability === 'implemented')
    .map(({ flowKey, fromPageKey, toPageKey }) => ({
      key: flowKey, from: pageTitles.get(fromPageKey), to: pageTitles.get(toPageKey),
    }))
}

export function operationDiagram(operation) {
  if (operation.diagram) return operation.diagram
  const { rpc, label, actor, service, request, check, guard, effect, result, recover, lookup, outcomes, source } = operation
  const sources = ['server/docs/api.md', `server/internal/data/${source}`]
  const messages = [
    [0, 1, request, guard, rpc],
    [1, 2, '核对身份与操作权限', '按当前身份、权限和数据范围校验请求，拒绝时停止处理。', rpc],
    [2, 3, '读取原单与关联记录', guard],
    [3, 2, check, guard],
    [2, 3, effect, result],
    [3, 2, '提交成功或回滚', result],
    [2, 1, '返回办理结果', recover, rpc],
    [1, 0, '按原对象核对结果', recover, lookup],
  ]
  return buildRequestSequence(
    `${label}请求时序`,
    [actor, '共享 API / RPC', service, '业务数据库'],
    messages.map(([from, to, name, detail, method]) => ({ label: name, detail, from, to, returned: from > to, rpc: method, sources })),
    outcomes,
  )
}
