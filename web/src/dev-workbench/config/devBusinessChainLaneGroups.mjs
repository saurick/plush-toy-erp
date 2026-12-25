// Relative reading order for groups whose feedback loops span multiple rows.
// A run starts at a column, then follows the listed cards one slot at a time.
// Fractional slots stagger parallel approaches. No edges are derived from proximity.
const laneGroups = {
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

const stageSteps = {
  production_to_inventory: [
    stepGroups.production_to_inventory[0],
    [[0, 'released_production_order:creates_source:production_plan_request'], [2, 'production_plan_request:calls_domain_command:production_plan_adjustment']],
    [[0, 'production_plan_request:returns:production_plan_unchanged', 'production_plan_unchanged']],
    [[1, 'released_production_order:posts_fact:wip_batch', 'returned_material_stock:reverses:production_material_return', 'wip_batch:posts_fact:production_completion:post', 'finished_goods_lot:requires:packaging_execution']],
    [[0, 'wip_batch:requires:finished_quality', 'wip_batch:creates_fact_draft:production_material_return', 'production_material_return:posts_fact:returned_material_stock', 'wip_batch:posts_fact:production_completion:create', 'production_preparation:creates_fact_draft:production_material_issue', 'production_material_issue:posts_fact:issued_material']],
    [[0, 'finished_quality:requires:packaging_execution', 'verified_production_rework:reworks:wip_batch', 'production_rework:calls_domain_command:verified_production_rework', 'finished_goods_lot:creates_fact_draft:production_rework']],
    [[0, 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start', 'packaging_confirmation:posts_fact:packaging_execution:complete']],
  ],
}

const stageDetails = {
  purchase_quality_disposition: [
    [[0, 'rejected_purchase_quality', 'rejected_purchase_quality:creates_fact_draft:purchase_disposition', 'purchase_disposition', 'purchase_disposition:returns:vendor_return_result', 'vendor_return_result']],
    [[2, 'purchase_disposition:creates_fact_draft:replacement_receipt', 'replacement_receipt', 'replacement_receipt:creates_fact_draft:replacement_quality', 'replacement_quality']],
  ],
}

// Only a complete match can use a group. Partial maps, changed catalogs and
// manual positions continue to use the standard lane layout.
export function groupReadingRuns(graph, library, size, mode, layout) {
  const key = library.byId.get(graph.nodes[0]?.id)?.chainKey
  const steps = mode === 'mainline'
  const stage = layout === 'flow'
  const groups = steps
    ? (stage && stageSteps[key]) || stepGroups[key]
    : (stage && stageDetails[key]) || laneGroups[key]
  if (!groups || graph.nodes.some((node) => node.manual)) return null
  const slots = new Map()
  for (const [row, runs] of groups.entries()) {
    for (const [column, ...members] of runs) {
      members.forEach((member, index) => slots.set(member, { column: column + index, row }))
    }
  }
  if (slots.size !== graph.nodes.length) return null
  const stride = size.width + (steps ? 54 : stage ? 72 : 80)
  // 阶段明细不绘制泳道标题。转为纵向时行距会按卡片宽高比放大，收紧这部分留白。
  const rowStride = size.height + (stage && !steps ? 64 : 76)
  const rows = new Map()
  const placed = []
  for (const node of graph.nodes) {
    const item = library.byId.get(node.id)
    if (item?.chainKey !== key) return null
    // A process action and a source document can share a business key.
    const name = slots.has(node.id) ? node.id : item.source.key
    const slot = slots.get(name)
    if (!slot || (!stage && rows.has(slot.row) && rows.get(slot.row) !== item.domain)) return null
    slots.delete(name)
    rows.set(slot.row, item.domain)
    placed.push({ ...node, x: 32 + slot.column * stride, y: (stage ? 72 : 48) + slot.row * rowStride })
  }
  return placed
}
