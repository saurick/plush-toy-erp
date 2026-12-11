export const PURCHASE_CHAIN_KEY = 'purchase_to_inventory'

const receiptScope = '一张采购收货单，按收货行核对检验、处置和库存结果。'
const closedReceipt = '仍有待检、待入库或未完成的拒收处置时等待原行处理。缺价由采购补齐。'
const wholeReceiptCommand = '已登记整单命令 inventory.post_inbound，由明确绑定采购收货单的流程实例调用。待检或拒收未处置的行会阻断整单执行，库存流水和命令成功回执均无新增。'

const contracts = {
  purchase_order: ['采购维护订单；独立人工单提交时读取生效审批条件，用料生成单以已批准订单交接。', '一张采购订单及订单行。', '采购订单', '订单批准状态和原采购行。', '审批拒绝结束本次审批，原订单继续保留可查。'],
  purchase_approval: ['审批条件命中时由审批岗位办理；免审按已生效条件由批准命令推进。', '同一采购订单、冻结配置及审批流程实例。', '采购订单或该单审批待办', '采购订单批准或审批拒绝；审批流程在此结案。', '收货、质检、仓库入库和应付分别在所属业务页面办理。'],
  purchase_rejected: ['审批岗位驳回该采购订单后，系统按本次分支收口。', '一张采购订单和本次审批实例。', '采购订单审批待办', '订单和本次审批的拒绝结果可查。', '重新采购按采购订单的正式入口办理。'],
  purchase_receipt: ['仓库实际收到物料后登记实点。', receiptScope, '采购入库单', '收货单及实收行，关联原采购订单行；生成该行的待检记录。', '按采购余量、物料、仓库授权及实收量校验。'],
  purchase_quality: ['品质人员逐行检查，保存正式来料检验判定。', '一条检验记录对应一条收货行。', '来料检验', '保留实际判定；合格或允许让步的行进入仓库可办范围。', '待检继续验收，拒收由正式异常处置闭合；纠正保留原判定并建立新待检。'],
  purchase_quality_correction: ['品质有权人员对允许纠正的来料检验说明原因并登记新检验。', '原检验、新检验与同一收货行。', '来料检验 → 纠正检验', '原判定保留在历史中，新单独立待检。', '已经入库或已有有效拒收处置时受阻。'],
  purchase_accepted: ['质量判定提交后，后端按本单最新逐行条件更新仓库待办。', receiptScope, '仓库「确认材料入库」待办、采购入库单', '可入库行和仓库待办状态。已有流水以单号及收货行查回。', '待检及未处置行留待后续；仓库确认时重新核对。本步仅使符合条件的行可办理。'],
  purchase_lot: ['仓库明确点击确认入库，服务端在事务中检查本次可入库行。', '本单中本次合格且尚未过账的收货行。', '采购入库单 → 确认入库；库存变动记录可回查', '本次实收量写入逐行 IN 流水并更新余额；重复确认读回原结果。', '未办行保留，其他合格行后续可再次确认。'],
  purchase_payable_draft: ['全部收货行闭合、结算条件满足时后端发布财务待办；财务接手后明确生成草稿。', '同一收货单的已入库净额及原采购结算快照。', '财务「核对采购应付」待办', '应付草稿；待办保留为可办，进入核对并过账。', `${closedReceipt} 核对供应商、完整结算快照和正的可结算净额。`],
  purchase_payable: ['财务核对来源资料与应付草稿后明确执行过账。', '一张应付草稿与其绑定的采购收货单。', '财务「核对并过账采购应付」待办、应付列表', '应付事实过账；该来源的财务待办更新为已完成。', '应付草稿通过正式过账校验后才生效。'],
}

const actionContracts = {
  'purchase_order:starts_process:purchase_approval': 'purchase_approval',
  'purchase_approval:creates_fact_draft:purchase_receipt': 'purchase_receipt',
  'purchase_order:creates_fact_draft:purchase_receipt': 'purchase_receipt',
  'purchase_receipt:creates_fact_draft:purchase_quality': ['仓库保存收货实点后，后端按每一条实收行建立待检记录并登记品质待办。', '一个收货行、该行的检验单与品质待办。', '采购入库单、品质来料检验待办', '待检记录及其任务；检验结果由品质人员填写。', '创建来源失败时不产生部分待检记录。'],
  'purchase_quality:posts_fact:purchase_accepted': 'purchase_quality',
  'purchase_quality_correction:posts_fact:purchase_accepted': 'purchase_quality',
  'purchase_accepted:posts_fact:purchase_lot': 'purchase_lot',
  'purchase_lot:creates_fact_draft:purchase_payable_draft': 'purchase_payable_draft',
  'purchase_payable_draft:posts_fact:purchase_payable': 'purchase_payable',
}

const receiptObjects = new Set([
  'purchase_receipt', 'purchase_quality', 'purchase_quality_correction', 'purchase_accepted',
  'purchase_lot', 'purchase_payable_draft', 'purchase_payable',
])

function objectKey(node) {
  return typeof node.source?.fromNodeKey === 'string' ? node.source.toNodeKey : node.source?.key
}

export function purchaseChainReceiptContext(node) {
  return node?.chainKey === PURCHASE_CHAIN_KEY && receiptObjects.has(objectKey(node))
}

export function purchaseChainNodeContract(node) {
  if (node.chainKey !== PURCHASE_CHAIN_KEY) return null
  const action = actionContracts[node.source.key]
  const key = typeof action === 'string' ? action : objectKey(node)
  const values = Array.isArray(action) ? action : contracts[key] || (node.processNode ? contracts.purchase_approval : null)
  if (!values) return null
  const [trigger, scope, entry, result, blocked] = values
  return { trigger, scope, entry, result, blocked, command: key === 'purchase_lot' ? wholeReceiptCommand : '' }
}

export function purchaseChainEdgeContract(library, relation) {
  if (!relation) return null
  const from = library.byId.get(relation.from)
  const to = library.byId.get(relation.to)
  if (from?.chainKey !== PURCHASE_CHAIN_KEY || to?.chainKey !== PURCHASE_CHAIN_KEY) return null
  if (from.processNode && to.processNode) {
    if (to.processNode.nodeKey === 'submit_purchase_order') {
      return {
        type: 'reference',
        kind: '引用待提交的采购订单',
        detail: '采购人员从这张采购订单提交审批，系统按提交时已生效的条件选择审批路径。',
      }
    }
    if (to.type === 'task') {
      return {
        type: 'continuation',
        caption: '激活审批待办',
        kind: '后端创建并激活审批待办',
        detail: '仅人工审批分支按冻结版本建立审批任务并使其可办理。查原订单的流程节点与审批任务记录。',
      }
    }
    return to.type === 'system' ? {
      type: 'continuation',
      caption: '执行审批命令',
      kind: '后端执行审批命令',
      detail: '已选审批分支允许调用批准或驳回命令。查同一订单的命令回执与订单状态。',
    } : {
      type: 'reference',
      kind: '引用流程结果',
      detail: '用已登记命令结果进入本次采购审批的终点。',
    }
  }
  const step = relation.evidence?.step
  const intoAction = to.id.startsWith('step:')
  if (intoAction && step?.fromNodeKey === 'purchase_accepted' && step.toNodeKey === 'purchase_lot') {
    return {
      type: 'handoff',
      caption: '仓库确认入库',
      kind: '满足条件后仓库接手',
      detail: '检验通过后按合格行激活仓库待办；必须由仓库确认才写库存。待检或拒收未闭合时整单命令受阻。',
    }
  }
  if (intoAction && step?.toNodeKey === 'purchase_payable_draft') {
    return {
      type: 'handoff',
      caption: '财务核对',
      kind: '满足条件后财务接手',
      detail: '所有行闭合并满足结算条件时建立或更新财务待办；财务再核对并生成草稿。',
    }
  }
  if (intoAction || !step) {
    return {
      type: 'reference',
      kind: '引用上游对象',
      detail: '沿来源单据或收货行检查前置条件，再由下一岗位或已登记动作办理。',
    }
  }
  if (step.fromNodeKey === 'purchase_receipt' && step.toNodeKey === 'purchase_quality') {
    return {
      type: 'continuation',
      caption: '创建待检与待办',
      kind: '后端创建逐行检验与品质待办',
      detail: '保存收货实点时登记来源行、待检记录及该行的品质任务；实际检验由品质岗位办理。',
    }
  }
  if (step.toNodeKey === 'purchase_accepted') {
    return {
      type: 'continuation',
      caption: '更新仓库待办',
      kind: '后端更新仓库待办',
      detail: '品质明确保存检验判定后，后台按该收货单重查可办理行，并据此使仓库待办进入可办。库存由仓库另行确认。',
    }
  }
  return {
    type: 'continuation',
    ...(step.toNodeKey === 'purchase_lot' && { caption: '写入库存流水' }),
    kind: '正式入口执行后写入结果',
    detail: purchaseChainNodeContract(from)?.result || step.condition || '查看目标节点的登记结果和正式回查入口。',
  }
}
