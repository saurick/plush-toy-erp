// 每段从指定列起依次排卡。小数列用于错开汇合端口，连线只取登记关系。
// 共用主轴，折叠单据时只调整分支和回接通道。
const financeAxis = [[0, 'payment_order:starts_process:finance_payment_process:create',
  'payment_order:starts_process:finance_payment_process:submit', 'finance_payment_approval', 'approve_finance_payment',
  'finance_payment_execution', 'post_finance_payment', 'end']]
const productionAxis = [[0, 'released_production_order:derives:production_preparation',
  'production_preparation:creates_fact_draft:production_material_issue',
  'production_material_issue:posts_fact:issued_material', 'released_production_order:posts_fact:wip_batch',
  'wip_batch:requires:finished_quality', 'wip_batch:posts_fact:production_completion:create',
  'wip_batch:posts_fact:production_completion:post', 'packaging_confirmation:posts_fact:packaging_execution:start',
  'packaging_confirmation:posts_fact:packaging_execution:complete']]
const salesAxis = [[0, 'submit_sales_order', 'order_approval', 'activate_sales_order', 'order_review', 'end',
  'sales_acceptance:requires:effective_bom']]
const returnAxis = [[0, 'posted_purchase_receipt:returns:purchase_return_correction',
  'purchase_return_correction:posts_fact:corrected_purchase_inventory',
  'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance']]
const adjustmentAxis = [[0, 'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
  'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory',
  'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment']]

// 收付款只有一个领域，两种布局共用办理列。折叠后余额回写直接连向登记入口，
// 单独留出回接轨，避免把审批和执行拆到不同的行。
const financeDetails = [
  [[2, 'reject_finance_payment', 'rejected_end'], [6, 'finance_payment:starts_process:finance_payment_process:create']],
  financeAxis,
  [[0, 'payment_order'], [5, 'finance_payment'], [7, 'finance_allocation:reverses:finance_payment']],
  [[1, 'open_finance_fact:starts_process:finance_payment_process:create'], [5,
    'finance_payment:posts_fact:finance_allocation:settlement', 'finance_payment:posts_fact:finance_allocation:advance']],
  [[1, 'open_finance_fact'], [5, 'finance_payment:reverses:open_finance_fact', 'finance_allocation']],
  [[2, 'open_finance_fact:posts_fact:finance_credit_note'], [6, 'settled_finance_fact']],
  [[2, 'finance_credit_note', 'finance_credit_note:reverses:open_finance_fact']],
]

const laneGroups = {
  finance_payment_and_reversal: financeDetails,
  sales_to_production: [
    [[0, 'sales_order', 'submit_sales_order', 'order_approval', 'activate_sales_order', 'order_review', 'end']],
    [[2, 'reject_sales_order', 'sales_order_rejected_end']],
    [[3.875, 'engineering_data']],
    [[1, 'sales_acceptance:requires:effective_bom', 'effective_bom',
      'action:effective_bom:calls_domain_command:material_request:prepare',
      'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED', 'material_request']],
    [[4, 'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED']],
    [[0, 'sales_order:posts_fact:stock_reservation', 'stock_reservation']],
    [[5, 'material_request:requires:production_order']],
    [[2, 'effective_bom:creates_source:production_order:create'], [4, 'effective_bom:creates_source:production_order:release',
      'production_order']],
    [[6, 'material_request:creates_source:generated_purchase_order', 'generated_purchase_order']],
  ],
  purchase_to_inventory: [
    [[0, 'purchase_order', 'submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order', 'end']],
    [[2, 'reject_purchase_order', 'purchase_order_rejected_end']],
    [[2, 'purchase_rejected']],
    [[0, 'purchase_order:creates_fact_draft:purchase_receipt'], [4, 'purchase_approval:creates_fact_draft:purchase_receipt'], [7, 'purchase_accepted:posts_fact:purchase_lot']],
    [[4, 'purchase_receipt'], [7, 'purchase_lot']],
    [[5, 'purchase_receipt:creates_fact_draft:purchase_quality', 'purchase_quality:posts_fact:purchase_accepted']],
    [[5, 'purchase_quality', 'purchase_accepted']],
    [[5, 'purchase_quality:creates_fact_draft:purchase_quality_correction', 'purchase_quality_correction:posts_fact:purchase_accepted']],
    [[5, 'purchase_quality_correction']],
    [[8, 'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable']],
    [[8, 'purchase_payable_draft', 'purchase_payable']],
  ],
  production_to_inventory: [
    [[0, 'released_production_order:derives:production_preparation', 'production_preparation'],
      [3, 'production_preparation:creates_source:production_plan_adjustment',
      'production_plan_adjustment:returns:production_preparation', 'production_plan_unchanged']],
    [[1, 'released_production_order:creates_source:production_plan_request', 'production_plan_request',
      'production_plan_request:calls_domain_command:production_plan_adjustment', 'production_plan_adjustment',
      'production_plan_request:returns:production_plan_unchanged']],
    [[0, 'released_production_order', 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation',
      'packaging_confirmation:posts_fact:packaging_execution:start',
      'packaging_confirmation:posts_fact:packaging_execution:complete'], [10, 'verified_production_rework:reworks:wip_batch']],
    [[1, 'released_production_order:posts_fact:wip_batch', 'wip_batch'],
      [7, 'finished_goods_lot:creates_fact_draft:production_rework', 'production_rework']],
    [[10, 'verified_production_rework', 'packaging_execution']],
    [[0, 'production_preparation:creates_fact_draft:production_material_issue',
      'production_material_issue:posts_fact:issued_material'], [3, 'wip_batch:creates_fact_draft:production_material_return',
      'production_material_return', 'production_material_return:posts_fact:returned_material_stock', 'production_completion',
      'finished_goods_lot'], [10, 'production_rework:calls_domain_command:verified_production_rework']],
    [[0, 'production_material_issue', 'issued_material'], [3, 'wip_batch:posts_fact:production_completion:create'],
      [5, 'returned_material_stock', 'wip_batch:posts_fact:production_completion:post'], [10, 'finished_goods_lot:requires:packaging_execution']],
    [[5, 'returned_material_stock:reverses:production_material_return']],
    [[2, 'wip_batch:requires:finished_quality'], [6, 'finished_quality:requires:packaging_execution']],
    [[3, 'finished_quality']],
  ],
  // 纵读时五个领域各占一条泳道。两种应付草稿共用同一份单据。
  outsourcing_to_inventory: [
    [[0, 'outsourcing_order', 'outsourcing_order:posts_fact:outsourcing_issue:submit', 'outsourcing_order:posts_fact:outsourcing_issue:confirm'],
      [4, 'outsourcing_issue'], [6, 'outsourcing_return']],
    [[0, 'outsourcing_order:posts_fact:outsourcing_stage:receive', 'outsourcing_stage']],
    [[0.5, 'outsourcing_order:posts_fact:outsourcing_stage:quality'], [6, 'outsourcing_return:creates_fact_draft:outsourcing_quality',
      'outsourcing_quality', 'outsourcing_quality:posts_fact:outsourcing_lot:submit', 'outsourcing_quality:posts_fact:outsourcing_lot:pass']],
    [[3, 'outsourcing_order:posts_fact:outsourcing_issue:create', 'outsourcing_order:posts_fact:outsourcing_issue:post',
      'outsourcing_issue:returns:outsourcing_return:create', 'outsourcing_issue:returns:outsourcing_return:post'], [9, 'outsourcing_lot']],
    [[1, 'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft'],
      [9, 'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft', 'outsourcing_payable_draft',
        'outsourcing_payable_draft:posts_fact:outsourcing_payable', 'outsourcing_payable']],
  ],
  delivery_to_settlement: [
    [[0, 'shipment_draft', 'shipment_draft:starts_process:shipment_release_process', 'shipment_finance_approval',
      'shipment_finance_release', 'end', 'shipment_release', 'shipment_release:posts_fact:shipped', 'shipped', 'shipped:reverses:shipment_cancelled',
      'shipment_cancelled']],
    [[2, 'shipment_finance_reject', 'shipment_finance_rejected_end']],
    [[2, 'shipment_rejected']],
    [[7, 'shipped:creates_fact_draft:receivable_draft:receivable', 'document:receivable:draft',
      'receivable_draft:posts_fact:receivable:receivable', 'document:receivable:posted']],
    [[7, 'shipped:creates_fact_draft:receivable_draft:invoice', 'document:invoice:draft',
      'receivable_draft:posts_fact:receivable:invoice', 'document:invoice:posted']],
  ],
  production_exception: [
    [[0, 'production_exception_decision', 'production_exception_decision:starts_process:production_exception_process',
      'production_exception_decision_approval', 'approve_production_exception',
      'production_exception_execution', 'execute_production_exception', 'end']],
    [[0, 'production_exception_rejected'], [2, 'reject_production_exception', 'rejected_end', 'over_issue_end']],
    [[0, 'node:production_exception_execution', 'affected_wip']],
    [[0, 'scrapped_wip', 'production_exception_over_issue', 'affected_production_fact'], [4, 'warehouse_exception_end']],
    [[3, 'warehouse_exception_execution', 'execute_warehouse_production_exception']],
  ],
  purchase_quality_disposition: [
    [[0, 'rejected_purchase_quality'], [4, 'replacement_receipt:creates_fact_draft:replacement_quality', 'replacement_quality']],
    [[0, 'rejected_purchase_quality:creates_fact_draft:purchase_disposition', 'purchase_disposition',
      'purchase_disposition:returns:vendor_return_result', 'vendor_return_result']],
    [[2, 'purchase_disposition:creates_fact_draft:replacement_receipt', 'replacement_receipt']],
  ],
  purchase_posting_corrections: [
    [[0, 'posted_purchase_receipt:returns:purchase_return_correction'], [2, 'purchase_return_correction']],
    [[0, 'posted_purchase_receipt'], [2, 'purchase_return_correction:reverses:posted_purchase_receipt']],
    [[0, 'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
      'purchase_adjustment_correction:reverses:posted_purchase_receipt']],
    [[1, 'purchase_adjustment_correction']],
    [[2, 'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory',
      'purchase_return_correction:posts_fact:corrected_purchase_inventory']],
    [[3, 'corrected_purchase_inventory']],
    [[4, 'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment',
      'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance']],
    [[4, 'purchase_finance_adjustment']],
    [[5, 'corrected_purchase_finance']],
  ],
}

// 折叠记录后，短路径按可见动作重新对齐。
const stepGroups = {
  sales_to_production: laneGroups.sales_to_production,
  purchase_to_inventory: [
    [[0, 'submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order', 'end']],
    [[1, 'reject_purchase_order', 'purchase_order_rejected_end']],
    [[1, 'purchase_rejected']],
    [[2, 'purchase_order:creates_fact_draft:purchase_receipt', 'purchase_approval:creates_fact_draft:purchase_receipt'],
      [6, 'purchase_accepted:posts_fact:purchase_lot']],
    [[4, 'purchase_receipt:creates_fact_draft:purchase_quality', 'purchase_quality:posts_fact:purchase_accepted']],
    [[4, 'purchase_quality:creates_fact_draft:purchase_quality_correction',
      'purchase_quality_correction:posts_fact:purchase_accepted']],
    [[7, 'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable']],
  ],
  production_to_inventory: [
    [[0, 'released_production_order:creates_source:production_plan_request'],
      [2, 'production_plan_request:calls_domain_command:production_plan_adjustment',
      'production_plan_adjustment:returns:production_preparation']],
    [[0, 'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged',
      'production_preparation:creates_source:production_plan_adjustment']],
    [[0, 'released_production_order:derives:production_preparation'], [3, 'released_production_order:posts_fact:wip_batch'],
      [6, 'finished_goods_lot:creates_fact_draft:production_rework']],
    [[6, 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start',
      'packaging_confirmation:posts_fact:packaging_execution:complete', 'verified_production_rework:reworks:wip_batch']],
    [[1, 'production_preparation:creates_fact_draft:production_material_issue',
      'production_material_issue:posts_fact:issued_material'], [5, 'wip_batch:posts_fact:production_completion:create',
      'wip_batch:posts_fact:production_completion:post', 'finished_goods_lot:requires:packaging_execution',
      'production_rework:calls_domain_command:verified_production_rework']],
    [[3, 'wip_batch:creates_fact_draft:production_material_return',
      'production_material_return:posts_fact:returned_material_stock']],
    [[4, 'wip_batch:requires:finished_quality', 'finished_quality:requires:packaging_execution']],
    [[4, 'returned_material_stock:reverses:production_material_return']],
  ],
  production_exception: [
    [[1, 'reject_production_exception', 'rejected_end', 'over_issue_end']],
    [[0, 'production_exception_decision:starts_process:production_exception_process', 'production_exception_decision_approval',
      'approve_production_exception', 'production_exception_execution', 'execute_production_exception', 'end']],
    [[0, 'scrapped_wip'], [5, 'production_exception_rejected']],
    [[0, 'node:production_exception_execution', 'production_exception_over_issue'], [3, 'warehouse_exception_end']],
    [[0, 'affected_wip', 'affected_production_fact']],
    [[2, 'warehouse_exception_execution', 'execute_warehouse_production_exception']],
  ],
}

// 折叠资料后仍保留并行办理和回接通道。跨领域泳道有单独分组时按泳道分组。
const stageSteps = {
  finance_payment_and_reversal: [
    [[2, 'reject_finance_payment', 'rejected_end'], [6, 'finance_payment:starts_process:finance_payment_process:create']],
    financeAxis,
    [[4, 'finance_credit_note:reverses:open_finance_fact', 'finance_payment:posts_fact:finance_allocation:advance']],
    [[5, 'finance_allocation:reverses:finance_payment']],
    [[1, 'open_finance_fact:starts_process:finance_payment_process:create'],
      [4, 'open_finance_fact:posts_fact:finance_credit_note', 'finance_payment:reverses:open_finance_fact']],
  ],
  production_to_inventory: [
    [[4, 'released_production_order:requires:packaging_confirmation']],
    productionAxis,
    [[4, 'finished_quality:requires:packaging_execution'], [7, 'finished_goods_lot:requires:packaging_execution']],
    [[7, 'finished_goods_lot:creates_fact_draft:production_rework',
      'production_rework:calls_domain_command:verified_production_rework', 'verified_production_rework:reworks:wip_batch']],
    [[3, 'wip_batch:creates_fact_draft:production_material_return',
      'production_material_return:posts_fact:returned_material_stock',
      'returned_material_stock:reverses:production_material_return']],
    [[1, 'production_preparation:creates_source:production_plan_adjustment',
      'production_plan_adjustment:returns:production_preparation']],
    [[0, 'released_production_order:creates_source:production_plan_request',
      'production_plan_request:calls_domain_command:production_plan_adjustment',
      'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
  ],
  purchase_posting_corrections: [
    // 上下两路共用修正后的库存批次，财务出口仍由登记关系决定。
    returnAxis,
    [[0, 'purchase_return_correction:reverses:posted_purchase_receipt']],
    [[0, 'purchase_adjustment_correction:reverses:posted_purchase_receipt']],
    adjustmentAxis,
  ],
  sales_to_production: [
    [[1, 'reject_sales_order', 'sales_order_rejected_end', 'engineering_data'],
      [6, 'effective_bom:creates_source:production_order:create', 'effective_bom:creates_source:production_order:release']],
    salesAxis,
    [[0, 'sales_order:posts_fact:stock_reservation'], [6, 'action:effective_bom:calls_domain_command:material_request:prepare',
      'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED',
      'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED',
      'material_request:creates_source:generated_purchase_order']],
  ],
}

// 主轴按办理顺序定列，单据和记录共用宿主列，分支与并行段独立占行。
const stageDetails = {
  finance_payment_and_reversal: financeDetails,
  sales_to_production: [
    [[1, 'reject_sales_order', 'sales_order_rejected_end'], [6, 'effective_bom:creates_source:production_order:create',
      'effective_bom:creates_source:production_order:release', 'material_request:requires:production_order']],
    [[3, 'engineering_data'], [8, 'production_order']],
    salesAxis,
    [[0, 'sales_order'], [5, 'effective_bom']],
    [[0, 'sales_order:posts_fact:stock_reservation'],
      [6, 'action:effective_bom:calls_domain_command:material_request:prepare',
      'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED',
      'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED',
      'material_request:creates_source:generated_purchase_order']],
    [[0, 'stock_reservation'], [8, 'material_request', 'generated_purchase_order']],
  ],
  purchase_to_inventory: [
    [[0, 'submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order', 'end',
      'purchase_approval:creates_fact_draft:purchase_receipt', 'purchase_receipt:creates_fact_draft:purchase_quality',
      'purchase_quality:posts_fact:purchase_accepted', 'purchase_accepted:posts_fact:purchase_lot',
      'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable']],
    [[0, 'purchase_order'], [4, 'purchase_receipt', 'purchase_quality', 'purchase_accepted', 'purchase_lot',
      'purchase_payable_draft', 'purchase_payable']],
    [[1, 'reject_purchase_order', 'purchase_order_rejected_end', 'purchase_order:creates_fact_draft:purchase_receipt'],
      [5, 'purchase_quality:creates_fact_draft:purchase_quality_correction',
      'purchase_quality_correction:posts_fact:purchase_accepted']],
    [[1, 'purchase_rejected'], [5, 'purchase_quality_correction']],
  ],
  production_to_inventory: [
    // 包材确认与质量放行分居包装主轴两侧，补制回线从底部接回在制批次。
    [[0, 'released_production_order'], [7, 'released_production_order:requires:packaging_confirmation']],
    [[7, 'packaging_confirmation']],
    productionAxis,
    [[0, 'production_preparation', 'production_material_issue', 'issued_material', 'wip_batch', 'finished_quality'],
      [6, 'production_completion'], [8, 'packaging_execution']],
    [[1, 'production_preparation:creates_source:production_plan_adjustment', 'production_plan_adjustment:returns:production_preparation'],
      [6, 'finished_goods_lot',
      'finished_quality:requires:packaging_execution', 'finished_goods_lot:requires:packaging_execution']],
    [[1, 'production_plan_request', 'production_plan_adjustment'],
      [6, 'finished_goods_lot:creates_fact_draft:production_rework',
      'production_rework:calls_domain_command:verified_production_rework']],
    [[0, 'released_production_order:creates_source:production_plan_request',
      'production_plan_request:returns:production_plan_unchanged',
      'production_plan_request:calls_domain_command:production_plan_adjustment'],
      [4, 'wip_batch:creates_fact_draft:production_material_return', 'production_material_return:posts_fact:returned_material_stock',
      'production_rework', 'verified_production_rework']],
    [[1, 'production_plan_unchanged'],
      [4, 'production_material_return', 'returned_material_stock']],
    [[5, 'returned_material_stock:reverses:production_material_return'], [8, 'verified_production_rework:reworks:wip_batch']],
  ],
  outsourcing_to_inventory: [
    [[0, 'outsourcing_order:posts_fact:outsourcing_issue:submit', 'outsourcing_order:posts_fact:outsourcing_issue:confirm',
      'outsourcing_order:posts_fact:outsourcing_issue:create', 'outsourcing_order:posts_fact:outsourcing_issue:post',
      'outsourcing_issue:returns:outsourcing_return:create', 'outsourcing_issue:returns:outsourcing_return:post',
      'outsourcing_return:creates_fact_draft:outsourcing_quality', 'outsourcing_quality:posts_fact:outsourcing_lot:submit',
      'outsourcing_quality:posts_fact:outsourcing_lot:pass', 'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft',
      'outsourcing_payable_draft:posts_fact:outsourcing_payable']],
    [[0, 'outsourcing_order'], [3, 'outsourcing_issue'], [5, 'outsourcing_return', 'outsourcing_quality'], [8, 'outsourcing_lot',
      'outsourcing_payable_draft', 'outsourcing_payable']],
    [[0, 'outsourcing_order:posts_fact:outsourcing_stage:receive', 'outsourcing_order:posts_fact:outsourcing_stage:quality'],
      [9, 'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft']],
    [[1, 'outsourcing_stage']],
  ],
  delivery_to_settlement: [
    [[5, 'shipped:creates_fact_draft:receivable_draft:receivable', 'receivable_draft:posts_fact:receivable:receivable']],
    [[5, 'document:receivable:draft', 'document:receivable:posted']],
    [[0, 'shipment_draft:starts_process:shipment_release_process', 'shipment_finance_approval', 'shipment_finance_release', 'end',
      'shipment_release:posts_fact:shipped']],
    [[0, 'shipment_draft'], [2, 'shipment_release'], [4, 'shipped']],
    [[1, 'shipment_finance_reject', 'shipment_finance_rejected_end'], [5, 'shipped:creates_fact_draft:receivable_draft:invoice',
      'receivable_draft:posts_fact:receivable:invoice']],
    [[1, 'shipment_rejected'], [4, 'shipped:reverses:shipment_cancelled', 'document:invoice:draft', 'document:invoice:posted']],
    [[4, 'shipment_cancelled']],
  ],
  inventory_adjustment: [
    [[0, 'submit_inventory_adjustment', 'inventory_adjustment_approval', 'approve_inventory_adjustment',
      'inventory_adjustment_execution', 'post_inventory_adjustment', 'end']],
    [[0, 'inventory_operation'], [4, 'adjusted_inventory_lot']],
    [[1, 'reject_inventory_adjustment', 'rejected_end', 'inventory_operation:posts_fact:adjusted_inventory_lot'],
      [5, 'adjusted_inventory_lot:reverses:inventory_operation']],
  ],
  production_exception: [
    [[1, 'reject_production_exception', 'rejected_end', 'over_issue_end']],
    [[0, 'production_exception_decision:starts_process:production_exception_process', 'production_exception_decision_approval',
      'approve_production_exception', 'production_exception_execution', 'execute_production_exception', 'end']],
    [[0, 'production_exception_decision', 'production_exception_rejected', 'production_exception_over_issue',
      'warehouse_exception_execution', 'execute_warehouse_production_exception', 'warehouse_exception_end']],
    [[2, 'node:production_exception_execution', 'affected_wip', 'scrapped_wip', 'affected_production_fact']],
  ],
  purchase_quality_disposition: [
    [[0, 'rejected_purchase_quality:creates_fact_draft:purchase_disposition', 'purchase_disposition:returns:vendor_return_result',
      'purchase_disposition:creates_fact_draft:replacement_receipt',
      'replacement_receipt:creates_fact_draft:replacement_quality']],
    [[0, 'rejected_purchase_quality', 'vendor_return_result', 'replacement_receipt', 'replacement_quality']],
    [[0, 'purchase_disposition']],
  ],
  outsourcing_quality_disposition: [
    [[0, 'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition',
      'outsourcing_disposition:returns:outsourcing_correction']],
    [[0, 'outsourcing_disposition', 'outsourcing_correction', 'outsourcing_quarantine_lot']],
    [[0, 'rejected_outsourcing_quality']],
  ],
  purchase_posting_corrections: [
    returnAxis,
    [[0, 'purchase_return_correction', 'purchase_return_correction:reverses:posted_purchase_receipt',
      'corrected_purchase_finance']],
    [[0, 'posted_purchase_receipt', 'corrected_purchase_inventory']],
    adjustmentAxis,
    [[0, 'purchase_adjustment_correction', 'purchase_adjustment_correction:reverses:posted_purchase_receipt',
      'purchase_finance_adjustment']],
  ],
}

// 泳道与阶段共用办理列。按实际责任分车道，同一领域内优先压紧空位。
// 复杂汇合按上面的独立泳道配置留出往返通道。
export function groupReadingRuns(graph, library, size, mode, layout) {
  const key = library.byId.get(graph.nodes[0]?.id)?.chainKey
  const steps = mode === 'mainline'
  const stage = layout === 'flow'
  const detail = (!stage && laneGroups[key]) || stageDetails[key]
  const stepsLayout = (!stage && stepGroups[key]) || stageSteps[key]
  const groups = (steps && stepsLayout) || detail
  if (!groups || graph.nodes.some((node) => node.manual)) return null
  const slots = new Map()
  for (const [row, runs] of groups.entries()) {
    for (const [column, ...members] of runs) {
      members.forEach((member, index) => slots.set(member, { column: column + index, row }))
    }
  }
  const placed = new Map()
  for (const { id } of graph.nodes) {
    const item = library.byId.get(id)
    if (item?.chainKey !== key) return null
    const name = slots.has(id) ? id : item.source.key
    const slot = slots.get(name)
    if (!slot) return null
    slots.delete(name)
    placed.set(id, { ...slot, domain: item.domain })
  }
  if (!steps && slots.size) return null
  // 标注按实际文字另外预留空间。无标注的相邻资料只需让出正交通道。
  const stride = size.width + (steps || stage ? 54 : 72)
  // 步骤档为条件标注对称留白，避免只扩展分支的一侧。
  const stageGap = steps ? 84 : 42
  const rowStride = size.height + (stage ? stageGap : 76)
  const ordered = [...placed.values()].sort((a, b) => a.row - b.row || a.column - b.column)
  const lanes = Map.groupBy(ordered, (slot) => stage ? 'flow' : slot.domain)
  let top = stage ? 72 : 48
  for (const members of lanes.values()) {
    const tracks = []
    for (const run of Map.groupBy(members, (slot) => slot.row).values()) {
      let track = !stage && !laneGroups[key] && tracks.find((other) =>
        run.every(({ column }) => !other.used.has(column)))
      if (!track) {
        track = { used: new Set(), y: top }
        tracks.push(track)
        top += rowStride
      }
      for (const slot of run) {
        track.used.add(slot.column)
        slot.y = track.y
      }
    }
  }
  return graph.nodes.map((node) => {
    const { column, y } = placed.get(node.id)
    return { ...node, x: 32 + column * stride, y }
  })
}
