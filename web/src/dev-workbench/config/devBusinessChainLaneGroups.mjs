// Relative reading order for groups whose feedback loops span multiple rows.
// A run starts at a column, then follows the listed cards one slot at a time.
// Fractional slots stagger parallel approaches. No edges are derived from proximity.
const laneGroups = {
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
  sales_to_production: [
    [[0, 'sales_order', 'submit_sales_order', 'order_approval', 'activate_sales_order', 'order_review', 'end']],
    [[2, 'reject_sales_order', 'sales_order_rejected_end']],
    [[3.875, 'engineering_data']],
    [[1, 'sales_acceptance:requires:effective_bom', 'effective_bom', 'action:effective_bom:calls_domain_command:material_request:prepare'],
      [6.25, 'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED']],
    [[5, 'material_request']],
    [[0, 'sales_order:posts_fact:stock_reservation', 'stock_reservation']],
    [[4.5, 'material_request:requires:production_order']],
    [[2, 'effective_bom:creates_source:production_order:create', 'effective_bom:creates_source:production_order:release', 'production_order']],
    [[6.25, 'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED']],
    [[5.25, 'material_request:creates_source:generated_purchase_order', 'generated_purchase_order']],
  ],
  delivery_to_settlement: [
    [[0, 'shipment_draft', 'shipment_draft:starts_process:shipment_release_process', 'shipment_finance_approval', 'shipment_finance_release', 'end']],
    [[2, 'shipment_finance_reject', 'shipment_finance_rejected_end']],
    [[2, 'shipment_rejected']],
    [[0, 'shipment_release', 'shipment_release:posts_fact:shipped', 'shipped', 'shipped:reverses:shipment_cancelled', 'shipment_cancelled']],
    [[2, 'shipped:creates_fact_draft:receivable_draft:receivable', 'document:receivable:draft',
      'receivable_draft:posts_fact:receivable:receivable', 'document:receivable:posted']],
    [[2, 'shipped:creates_fact_draft:receivable_draft:invoice', 'document:invoice:draft',
      'receivable_draft:posts_fact:receivable:invoice', 'document:invoice:posted']],
  ],
  production_to_inventory: [
    [[0, 'released_production_order:derives:production_preparation'], [5, 'production_preparation']],
    [[1, 'production_preparation:creates_source:production_plan_adjustment'],
      [4, 'production_plan_adjustment', 'production_plan_adjustment:returns:production_preparation']],
    [[1, 'released_production_order:creates_source:production_plan_request', 'production_plan_request',
      'production_plan_request:calls_domain_command:production_plan_adjustment',
      'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
    [[0, 'released_production_order', 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation',
      'packaging_confirmation:posts_fact:packaging_execution:start', 'packaging_confirmation:posts_fact:packaging_execution:complete'],
      [8, 'packaging_execution']],
    [[1, 'released_production_order:posts_fact:wip_batch', 'wip_batch'],
      [4, 'verified_production_rework:reworks:wip_batch', 'verified_production_rework', 'production_rework',
        'finished_goods_lot:creates_fact_draft:production_rework']],
    [[0, 'production_preparation:creates_fact_draft:production_material_issue', 'production_material_issue'],
      [2.5, 'wip_batch:creates_fact_draft:production_material_return', 'production_material_return',
        'production_material_return:posts_fact:returned_material_stock', 'returned_material_stock',
        'returned_material_stock:reverses:production_material_return', 'production_rework:calls_domain_command:verified_production_rework']],
    [[0, 'issued_material', 'production_material_issue:posts_fact:issued_material'],
      [3, 'wip_batch:posts_fact:production_completion:create', 'wip_batch:posts_fact:production_completion:post', 'production_completion'],
      [7, 'finished_goods_lot', 'finished_goods_lot:requires:packaging_execution']],
    [[2, 'wip_batch:requires:finished_quality'], [4, 'finished_quality'], [6, 'finished_quality:requires:packaging_execution']],
  ],
  finance_payment_and_reversal: [
    [[0, 'payment_order:starts_process:finance_payment_process:create',
      'payment_order:starts_process:finance_payment_process:submit', 'finance_payment_approval', 'approve_finance_payment']],
    [[0, 'payment_order', 'finance_payment:starts_process:finance_payment_process:create', 'reject_finance_payment', 'finance_payment_execution']],
    [[2, 'rejected_end', 'post_finance_payment', 'end']],
    [[0, 'open_finance_fact:starts_process:finance_payment_process:create', 'finance_payment', 'finance_payment:posts_fact:finance_allocation:advance', 'finance_allocation:reverses:finance_payment']],
    [[0.75, 'finance_payment:reverses:open_finance_fact', 'finance_payment:posts_fact:finance_allocation:settlement',
        'finance_allocation', 'settled_finance_fact']],
    [[1, 'open_finance_fact', 'open_finance_fact:posts_fact:finance_credit_note', 'finance_credit_note']],
    [[2, 'finance_credit_note:reverses:open_finance_fact']],
  ],
  production_exception: [
    [[0, 'production_exception_decision', 'production_exception_decision:starts_process:production_exception_process',
      'production_exception_decision_approval', 'approve_production_exception', 'production_exception_execution',
      'execute_production_exception', 'end']],
    [[1, 'reject_production_exception', 'rejected_end'], [4, 'over_issue_end', 'warehouse_exception_end']],
    [[0, 'production_exception_rejected', 'production_exception_over_issue', 'affected_production_fact']],
    [[0, 'node:production_exception_execution', 'affected_wip', 'scrapped_wip']],
    [[3, 'warehouse_exception_execution', 'execute_warehouse_production_exception']],
  ],
  purchase_posting_corrections: [
    [[1, 'purchase_return_correction:reverses:posted_purchase_receipt'],
      [3, 'purchase_adjustment_correction:reverses:posted_purchase_receipt']],
    [[0, 'purchase_return_correction', 'posted_purchase_receipt:returns:purchase_return_correction',
      'posted_purchase_receipt', 'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction', 'purchase_adjustment_correction']],
    [[0, 'purchase_return_correction:posts_fact:corrected_purchase_inventory'], [2, 'corrected_purchase_inventory'],
      [4, 'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory']],
    [[1, 'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance'],
      [3, 'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment']],
    [[1, 'corrected_purchase_finance'], [3, 'purchase_finance_adjustment']],
  ],
}

// Condensing records changes the fan-out of the same actions. Keep return paths
// beside their entries and put the two approval outlets on different rows.
const stepGroups = {
  purchase_to_inventory: [
    [[0, 'submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order', 'end']],
    [[1, 'reject_purchase_order', 'purchase_order_rejected_end']],
    [[1, 'purchase_rejected']],
    [[0, 'purchase_order:creates_fact_draft:purchase_receipt'], [2, 'purchase_approval:creates_fact_draft:purchase_receipt', 'purchase_accepted:posts_fact:purchase_lot']],
    [[1, 'purchase_receipt:creates_fact_draft:purchase_quality', 'purchase_quality:posts_fact:purchase_accepted']],
    [[1, 'purchase_quality:creates_fact_draft:purchase_quality_correction', 'purchase_quality_correction:posts_fact:purchase_accepted']],
    [[2, 'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable']],
  ],
  inventory_adjustment: [
    [[0, 'submit_inventory_adjustment', 'inventory_adjustment_approval', 'approve_inventory_adjustment', 'inventory_adjustment_execution', 'post_inventory_adjustment', 'end']],
    [[1, 'reject_inventory_adjustment', 'rejected_end']],
    [[0, 'inventory_operation:posts_fact:adjusted_inventory_lot'], [4, 'adjusted_inventory_lot:reverses:inventory_operation']],
  ],
  production_exception: [
    [[1, ...laneGroups.production_exception[0][0].slice(2)]],
    ...laneGroups.production_exception.slice(1),
  ],
  production_to_inventory: [
    [[0, 'released_production_order:derives:production_preparation', 'production_preparation:creates_source:production_plan_adjustment'], [4, 'production_plan_adjustment:returns:production_preparation']],
    [[0, 'released_production_order:creates_source:production_plan_request'], [2, 'production_plan_request:calls_domain_command:production_plan_adjustment', 'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
    [[0, 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start', 'packaging_confirmation:posts_fact:packaging_execution:complete']],
    [[1, 'verified_production_rework:reworks:wip_batch', 'released_production_order:posts_fact:wip_batch'], [4, 'finished_goods_lot:creates_fact_draft:production_rework']],
    [[1, 'wip_batch:creates_fact_draft:production_material_return', 'production_material_return:posts_fact:returned_material_stock', 'wip_batch:posts_fact:production_completion:create', 'production_rework:calls_domain_command:verified_production_rework', 'finished_goods_lot:requires:packaging_execution']],
    [[2, 'returned_material_stock:reverses:production_material_return'], [4, 'wip_batch:posts_fact:production_completion:post', 'production_preparation:creates_fact_draft:production_material_issue', 'production_material_issue:posts_fact:issued_material']],
    [[1, 'wip_batch:requires:finished_quality', 'finished_quality:requires:packaging_execution']],
  ],
  finance_payment_and_reversal: [
    [[1, 'approve_finance_payment', 'finance_payment_execution', 'end']],
    [[0, 'payment_order:starts_process:finance_payment_process:create', 'finance_payment:starts_process:finance_payment_process:create', 'finance_allocation:reverses:finance_payment', 'finance_payment:posts_fact:finance_allocation:advance', 'post_finance_payment']],
    [[0, 'finance_payment_approval', 'payment_order:starts_process:finance_payment_process:submit', 'finance_payment:reverses:open_finance_fact', 'open_finance_fact:posts_fact:finance_credit_note', 'finance_credit_note:reverses:open_finance_fact']],
    [[0, 'reject_finance_payment', 'rejected_end'], [3, 'open_finance_fact:starts_process:finance_payment_process:create']],
  ],
  purchase_posting_corrections: [
    [[0, 'purchase_return_correction:reverses:posted_purchase_receipt', 'purchase_adjustment_correction:reverses:posted_purchase_receipt']],
    [[0, 'posted_purchase_receipt:returns:purchase_return_correction', 'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction']],
    [[0, 'purchase_return_correction:posts_fact:corrected_purchase_inventory', 'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory']],
    [[0, 'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance', 'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment']],
  ],
}

// 支线留在主干下方。两条审批路径在复查处汇合，返工沿独立行反向回接。
const stageSteps = {
  finance_payment_and_reversal: stepGroups.finance_payment_and_reversal,
  inventory_adjustment: [
    stepGroups.inventory_adjustment[0],
    [[2, 'inventory_operation:posts_fact:adjusted_inventory_lot']],
    [...stepGroups.inventory_adjustment[1], [4, 'adjusted_inventory_lot:reverses:inventory_operation']],
  ],
  production_exception: [
    stepGroups.production_exception[0],
    [[0, 'production_exception_rejected', 'production_exception_over_issue', 'affected_production_fact',
      'warehouse_exception_execution', 'execute_warehouse_production_exception', 'warehouse_exception_end']],
    [[1, 'reject_production_exception', 'rejected_end', 'over_issue_end']],
    laneGroups.production_exception[3],
  ],
  purchase_posting_corrections: [...stepGroups.purchase_posting_corrections].reverse(),
  production_to_inventory: [
    [[0, 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start', 'packaging_confirmation:posts_fact:packaging_execution:complete'],
      [4, 'production_preparation:creates_fact_draft:production_material_issue', 'production_material_issue:posts_fact:issued_material']],
    [[0, 'released_production_order:derives:production_preparation'], [2, 'released_production_order:posts_fact:wip_batch']],
    [[0, 'finished_quality:requires:packaging_execution', 'wip_batch:requires:finished_quality',
      'wip_batch:creates_fact_draft:production_material_return', 'production_material_return:posts_fact:returned_material_stock',
      'wip_batch:posts_fact:production_completion:create', 'wip_batch:posts_fact:production_completion:post', 'finished_goods_lot:requires:packaging_execution']],
    [[3, 'returned_material_stock:reverses:production_material_return']],
    [[2, 'verified_production_rework:reworks:wip_batch', 'production_rework:calls_domain_command:verified_production_rework', 'finished_goods_lot:creates_fact_draft:production_rework']],
    [[1, 'production_preparation:creates_source:production_plan_adjustment'], [4, 'production_plan_adjustment:returns:production_preparation']],
    [[0, 'released_production_order:creates_source:production_plan_request'], [2, 'production_plan_request:calls_domain_command:production_plan_adjustment']],
    [[0, 'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
  ],
}

// 每一行由若干段组成。资料带与办理带共用列号，切换粒度只收掉空行。
// 同一个业务键拆成多个独立动作或单据时用登记 ID 消歧。
const stageDetails = {
  production_exception: [laneGroups.production_exception[0], ...stageSteps.production_exception.slice(1)],
  purchase_posting_corrections: [...laneGroups.purchase_posting_corrections].reverse(),
  // 审批后折入执行轨，退款和冲正分别从收付款单接出。
  finance_payment_and_reversal: laneGroups.finance_payment_and_reversal,
  purchase_to_inventory: [
    [[0, 'purchase_order'], [3, 'purchase_order:creates_fact_draft:purchase_receipt']],
    [[3, 'purchase_receipt']],
    [[0, 'submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order',
      'purchase_approval:creates_fact_draft:purchase_receipt', 'purchase_receipt:creates_fact_draft:purchase_quality',
      'purchase_quality:posts_fact:purchase_accepted', 'purchase_accepted:posts_fact:purchase_lot',
      'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable']],
    [[1, 'reject_purchase_order', 'end'], [4, 'purchase_quality', 'purchase_accepted', 'purchase_lot', 'purchase_payable_draft', 'purchase_payable']],
    [[1, 'purchase_order_rejected_end', 'purchase_rejected'],
      [4, 'purchase_quality:creates_fact_draft:purchase_quality_correction', 'purchase_quality_correction:posts_fact:purchase_accepted']],
    [[4, 'purchase_quality_correction']],
  ],
  sales_to_production: [
    [[0, 'stock_reservation', 'sales_acceptance:requires:effective_bom', 'effective_bom',
      'action:effective_bom:calls_domain_command:material_request:prepare',
      'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED',
      'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED',
      'material_request:creates_source:generated_purchase_order']],
    [[0, 'sales_order:posts_fact:stock_reservation'], [2, 'effective_bom:creates_source:production_order:create', 'effective_bom:creates_source:production_order:release',
      'material_request:requires:production_order', 'material_request', 'generated_purchase_order']],
    [[0, 'sales_order'], [3, 'production_order'], [5, 'engineering_data']],
    [[0, 'submit_sales_order', 'order_approval', 'activate_sales_order', 'order_review', 'end']],
    [[1, 'reject_sales_order', 'sales_order_rejected_end']],
  ],
  outsourcing_to_inventory: [
    [[0, 'outsourcing_order:posts_fact:outsourcing_issue:submit', 'outsourcing_order:posts_fact:outsourcing_issue:confirm',
      'outsourcing_order:posts_fact:outsourcing_issue:create', 'outsourcing_order:posts_fact:outsourcing_issue:post',
      'outsourcing_issue:returns:outsourcing_return:create', 'outsourcing_issue:returns:outsourcing_return:post']],
    [[0, 'outsourcing_order'], [3, 'outsourcing_issue'], [5, 'outsourcing_return']],
    [[0, 'outsourcing_order:posts_fact:outsourcing_stage:receive', 'outsourcing_order:posts_fact:outsourcing_stage:quality'],
      [5, 'outsourcing_return:creates_fact_draft:outsourcing_quality', 'outsourcing_quality:posts_fact:outsourcing_lot:submit',
        'outsourcing_quality:posts_fact:outsourcing_lot:pass', 'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft', 'outsourcing_payable_draft:posts_fact:outsourcing_payable']],
    [[1, 'outsourcing_stage'], [5, 'outsourcing_quality'], [7, 'outsourcing_lot', 'outsourcing_payable_draft', 'outsourcing_payable']],
    [[8, 'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft']],
  ],
  delivery_to_settlement: [
    [[0, 'shipment_draft'], [2, 'end'], [4, 'document:receivable:draft', 'document:receivable:posted']],
    [[0, 'shipment_draft:starts_process:shipment_release_process', 'shipment_finance_approval', 'shipment_finance_release',
      'shipment_release:posts_fact:shipped', 'shipped:creates_fact_draft:receivable_draft:receivable', 'receivable_draft:posts_fact:receivable:receivable']],
    [[2, 'shipment_release', 'shipped',
      'shipped:creates_fact_draft:receivable_draft:invoice', 'receivable_draft:posts_fact:receivable:invoice']],
    [[1, 'shipment_finance_reject', 'shipment_finance_rejected_end', 'shipped:reverses:shipment_cancelled', 'document:invoice:draft', 'document:invoice:posted']],
    [[1, 'shipment_rejected'], [3, 'shipment_cancelled']],
  ],
  inventory_adjustment: [
    [[0, 'inventory_operation'], [3, 'inventory_operation:posts_fact:adjusted_inventory_lot', 'adjusted_inventory_lot']],
    [[0, 'submit_inventory_adjustment', 'inventory_adjustment_approval', 'approve_inventory_adjustment',
      'inventory_adjustment_execution', 'post_inventory_adjustment', 'end']],
    [[1, 'reject_inventory_adjustment', 'rejected_end'], [5, 'adjusted_inventory_lot:reverses:inventory_operation']],
  ],
  outsourcing_quality_disposition: [
    [[0, 'rejected_outsourcing_quality', 'outsourcing_quarantine_lot']],
    [[0, 'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition', 'outsourcing_disposition:returns:outsourcing_correction']],
    [[0, 'outsourcing_disposition', 'outsourcing_correction']],
  ],
  purchase_quality_disposition: [
    [[1, 'rejected_purchase_quality'], [3, 'replacement_quality']],
    [[0, 'purchase_disposition:returns:vendor_return_result', 'rejected_purchase_quality:creates_fact_draft:purchase_disposition',
      'purchase_disposition:creates_fact_draft:replacement_receipt', 'replacement_receipt:creates_fact_draft:replacement_quality']],
    [[0, 'vendor_return_result', 'purchase_disposition', 'replacement_receipt']],
  ],
  production_to_inventory: [
    [[0, 'production_material_issue', 'issued_material'], [3, 'packaging_confirmation'], [7, 'packaging_execution']],
    [[0, 'production_preparation:creates_fact_draft:production_material_issue', 'production_material_issue:posts_fact:issued_material',
      'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start',
      'packaging_confirmation:posts_fact:packaging_execution:complete'], [7, 'finished_goods_lot:requires:packaging_execution']],
    [[0, 'released_production_order', 'released_production_order:posts_fact:wip_batch', 'wip_batch', 'wip_batch:requires:finished_quality',
      'finished_quality', 'finished_quality:requires:packaging_execution'], [7, 'finished_goods_lot']],
    [[0, 'released_production_order:derives:production_preparation', 'production_preparation'],
      [4, 'wip_batch:posts_fact:production_completion:create', 'wip_batch:posts_fact:production_completion:post', 'production_completion']],
    [[2, 'wip_batch:creates_fact_draft:production_material_return'],
      [5, 'verified_production_rework:reworks:wip_batch']],
    [[0, 'production_preparation:creates_source:production_plan_adjustment'], [2, 'production_material_return'],
      [6, 'verified_production_rework', 'finished_goods_lot:creates_fact_draft:production_rework']],
    [[0, 'production_plan_adjustment', 'production_plan_adjustment:returns:production_preparation',
      'production_material_return:posts_fact:returned_material_stock', 'returned_material_stock'],
      [6, 'production_rework:calls_domain_command:verified_production_rework', 'production_rework']],
    [[0, 'production_plan_request:calls_domain_command:production_plan_adjustment', 'production_plan_request', 'released_production_order:creates_source:production_plan_request',
      'returned_material_stock:reverses:production_material_return'],
      [4, 'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
  ],
}

// 泳道与阶段共用办理列。按实际责任分车道，同一领域内优先压紧空位。
// 复杂汇合按上面的独立泳道配置留出往返通道。
export function groupReadingRuns(graph, library, size, mode, layout) {
  const key = library.byId.get(graph.nodes[0]?.id)?.chainKey
  const steps = mode === 'mainline'
  const stage = layout === 'flow'
  const detail = (stage && stageDetails[key]) || laneGroups[key] || stageDetails[key]
  const stepsLayout = stage ? stageSteps[key] : stepGroups[key]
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
  const stride = size.width + (steps || stage ? 54 : 80)
  // 借用泳道分组的阶段保留跨行走线空间，独立的阶段资料带可排得更紧。
  const stageGap = groups === laneGroups[key] ? 64 : 42
  const rowStride = size.height + (stage && !steps ? stageGap : 76)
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
