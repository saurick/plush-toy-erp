import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'

// 这里只提供短文案。环节、适用方案和回接目标取自任务目录，完整条件由当前方案展示。
const situations = {
  sales_order: [
    ['订单资料或 BOM 缺失', '业务、工程补齐资料', '订单生效且用料通过后采购'],
    ['用料退回', '修订后重提', '审批通过后再采购'],
    ['订单审批拒绝', '取消本次已提交订单', '本次申请结束']
  ],
  customer_advance: [
    ['首款未到账或有差额', '业务跟进，财务核对', '核清到账与余额，另核放行']
  ],
  purchasing: [
    ['采购审批拒绝', '结束本次采购申请', '仍需采购时新建草稿'],
    ['供应商延期或合同不符', '采购按来源单跟进', '核准安排后再登记到货']
  ],
  supplier_advance: [
    ['预付未付或金额有误', '采购或生产核合同，财务核付款', '核清来源和余额，收货另办']
  ],
  purchase_count: [
    ['实收不足', '仓库分批登记实收', '采购跟进未到部分'],
    ['超过可收数量', '阻止超量登记', '核对实际数量和可收余量'],
    ['错料或来源不符', '核对材料、单位和批次', '来源相符再送检，合格后入库']
  ],
  incoming_quality: [
    ['来料未检', '品质按实收行检验', '合格或获准让步后由仓库确认']
  ],
  cutting_issue: [
    ['缺料或批次不可用', '采购、生产跟进', '核对可用批次和数量再发料'],
    ['合同未确认', '核对来源合同', '合同与用料条件齐备再发料']
  ],
  cutting_return: [
    ['回货数量不符', '仓库复点，采购跟进差额', '整批实收一致再送检'],
    ['合同或批次有误', '核实来源与受控批次', '来源无误后登记回货']
  ],
  cutting_quality: [
    ['检验记录有误', '核对下游依赖', '按正式规则纠正判定']
  ],
  sewing_execute: [
    ['排期或交接受阻', '生产核对加工安排', '前道验收后按来源继续'],
    ['委外收发不符', '核合同、发料、回货', '整批实点后交皮套检验']
  ],
  shell_quality: [
    ['返工复检仍不合格', '业务重新提方案', '审批后按新一轮处置']
  ],
  handwork_execute: [
    ['排期或委外准备不足', '生产另核手工安排', '合同、收发就绪后办理'],
    ['工序未完成或回货不足', '核对完成量和回货量', '实际完成或整批回货后交检']
  ],
  finished_quality: [
    ['适用的质量关口未通过', '按冻结路线和订单要求处置', '满足放行条件后入库，报废量终止']
  ],
  finished_inbound: [
    ['数量、来源或批次有误', '仓库核对产出和未入库量', '草稿改正后再确认'],
    ['已入库或重复登记', '先核下游依赖', '按规定取消或冲正']
  ],
  packaging: [
    ['包装版本未确认', '业务核对并确认版本', '前置条件齐备后再开始'],
    ['查货或包装不符', '仓库按确认版本纠正', '核实包装结果后准备发货']
  ],
  shipment: [
    ['财务未放行', '业务、财务核实原因', '重办放行后仍需实际发货'],
    ['库存、质量或包装受阻', '核实并补齐条件', '有效放行后确认发货'],
    ['已发货登记错误', '核对下游依赖', '按规定取消或冲正']
  ],
  financial_settlement: [
    ['逾期或收付不足', '业务、采购跟进余额', '财务核清实收实付再结清'],
    ['审批未通过', '按规则重新申请', '审批后另核实际收付']
  ]
}

const guideLabels = {
  purchase_rejection: '入库前不合格',
  posted_purchase: '入库后纠正',
  production_quality: '检验不合格',
  finance_settlement: '退款与纠正',
  over_issue: '超领材料',
  outsourcing_rejection: '委外回货拒收'
}
const generalLabels = {
  incoming_quality: '来料未检',
  cutting_issue: '缺料与合同',
  cutting_quality: '判定纠正',
  shell_quality: '复检未过',
  finished_quality: '关口未过'
}

const summaries = {
  purchase_rejection: {
    return_to_vendor: ['采购登记退厂范围', '仓库交接，拒收量不入库'],
    replacement: ['采购登记补换']
  },
  posted_purchase: {
    return: ['按原入库记录退货', '核对库存和财务影响'],
    adjust: ['按来源办理调整', '核对库存，保留原入库']
  },
  over_issue: {
    allowance: ['申请超领额度', '批准后另办领料出库']
  },
  outsourcing_rejection: {
    return_to_vendor: ['按批次办理返厂', '正式出库并完成交接']
  },
  finance_settlement: {
    refund: ['财务按原款退款', '核清原款和剩余余额'],
    allocation: ['撤销错误抵扣', '按正确来源重做抵扣'],
    cash_record: ['冲销错误记录', '按真实凭据重新登记']
  },
  production_quality: {
    original_rework: ['原厂或本厂处理', '点数、复检通过后继续'],
    switch_rework: ['交不同厂商处理', '回货点数、复检通过后继续'],
    remake: ['另开新批生产', '原批终止，新批重新检验'],
    scrap: ['批准后执行报废', '原批终止，交付缺口另议'],
    concession: ['审批并执行让步', '后续必检关口仍要办理']
  }
}

export function handlingOptions(step) {
  const guides = step.handling.guides.map((value) => ({ value, label: guideLabels[value] }))
  return [...guides, { value: 'general', label: generalLabels[step.stage] || '其他受阻情况' }]
}

export function handlingRows(step, guide) {
  if (!guide) return situations[step.stage].map(([label, action, result]) => ({ label, action, result }))
  const number = (key) => String(catalog.fulfillment_flow.findIndex((item) => item.stage === key) + 1).padStart(2, '0')
  return guide.plans.map(({ key, label, continuation }) => {
    const [action, summary] = summaries[guide.key][key]
    const result = guide.key === 'purchase_rejection' && continuation.reentry
      ? `回到 ${number(continuation.reentry.stage)} 点数，再到 ${number(step.stage)} 复检`
      : summary
    return { key, label, action, result }
  })
}
