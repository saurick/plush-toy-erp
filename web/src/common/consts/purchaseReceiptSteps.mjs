const named = (key, label) => Object.freeze({ key, label })

export const PURCHASE_RECEIPT_CHAINS = Object.freeze({
  inbound: named('purchase_to_inventory', '采购下单到入库应付'),
  rejection: named('purchase_quality_disposition', '采购拒收处置'),
})

export const PURCHASE_RECEIPT_NODES = Object.freeze({
  approval: named('purchase_approval', '采购审批流程'),
  receipt: named('purchase_receipt', '分批到货与实点记录'),
  inspection: named('purchase_quality', 'IQC 逐项验收'),
  accepted: named('purchase_accepted', '合格行待入库'),
  inventory: named('purchase_lot', '已入库的合格批次'),
  rejected: named('rejected_purchase_quality', '未入库来料质检拒收'),
  disposition: named('purchase_disposition', '采购拒收处置单'),
})

function action(chain, input, kind, result, label, { domain, ownerRole, condition = '' }) {
  return Object.freeze({
    key: `${input.key}:${kind}:${result.key}`,
    chain,
    input,
    result,
    kind,
    label,
    domain,
    condition,
    responsibility: Object.freeze({
      responsibilityMode: ownerRole ? 'human' : 'system',
      ownerPoolKeys: Object.freeze(ownerRole ? [ownerRole] : []),
    }),
  })
}

const { inbound, rejection } = PURCHASE_RECEIPT_CHAINS
const { approval, receipt, inspection, accepted, inventory, rejected, disposition } = PURCHASE_RECEIPT_NODES

// Read-only action definitions shared by purchase receipt help and the chain catalog.
export const PURCHASE_RECEIPT_STEPS = Object.freeze({
  receive: action(inbound, approval, 'creates_fact_draft', receipt, '登记采购到货实点', {
    domain: 'inventory',
    ownerRole: 'warehouse',
  }),
  inspect: action(inbound, receipt, 'creates_fact_draft', inspection, '自动建立逐行待检 IQC', {
    domain: 'quality',
    condition: '登记到货实点时按收货行生成待检记录。检验结论和仓库入库另行办理。',
  }),
  post: action(inbound, accepted, 'posts_fact', inventory, '仓库确认本次合格行入库', {
    domain: 'inventory',
    ownerRole: 'warehouse',
    condition: '仅过账已检验通过且尚未入库的行。待检与不合格行保留后续处理，后续合格行可继续入库，已入库行重复请求只读回。',
  }),
  reject: action(rejection, rejected, 'creates_fact_draft', disposition, '创建采购拒收处置', {
    domain: 'purchase',
    ownerRole: 'purchase',
  }),
})
