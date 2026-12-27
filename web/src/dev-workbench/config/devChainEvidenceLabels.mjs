// 这些文案解释报告中登记的影响范围。实际是否生效仍查本批读回，不能按名称推断。
const boundaries = {
  read_only: '只读核对，不写入',
  source_document_only: '只更新来源单据',
  source_document_precondition_only: '只核对来源单据的前置条件',
  masterdata_reference_only: '只引用主数据',
  engineering_material_source_only: '只处理工程用料单',
  approved_purchase_source_only: '只生成已批准的采购单',
  workflow_and_process_only: '只推进任务与流程',
  workflow_and_source_document_only: '只更新任务与来源单据',
  orchestration_only: '只协调流程，不入账',
  rejection_without_fact_posting: '拒绝后不入账',
  stock_reservation_fact: '登记库存预留',
  inventory_operation_approval_only: '只审批库存操作，不记流水',
  inventory_operation_source_only: '只处理库存操作单',
  inventory_txn_and_lot: '记录库存流水和批次变化',
  inventory_reversal: '用反向流水冲销库存影响',
  reversal_audit_and_inventory: '登记冲正并恢复库存影响，保留审计记录',
  purchase_receipt_draft: '生成采购收货草稿，尚未入库',
  purchase_return_draft: '生成采购退货草稿',
  purchase_receipt_adjustment_draft: '生成入库调整草稿',
  purchase_rejection_disposition_draft_only: '只登记拒收处置草稿',
  unposted_receipt_disposition_only: '只处理未入库的拒收项，不扣库存',
  replacement_receipt_draft_only: '只生成补换收货草稿',
  replacement_quality_pending_receipt_not_posted: '补换来料待检，尚未入库',
  quality_inspection_fact: '登记质检结果，入库另行确认',
  quality_correction_creates_new_inspection_original_decision_retained: '另建纠正检验，保留原判定',
  outsourcing_issue_and_inventory: '记录委外发料和库存变化',
  outsourcing_return_receipt: '登记委外回货',
  outsourcing_return_disposition: '登记委外回货处置',
  outsourcing_return_correction: '按处置结果修正委外回货',
  production_order_creation_and_release: '创建并发布生产单',
  production_order_plan_receipt: '记录生产计划调整结果',
  production_plan_review_pending: '生产变更待审批',
  production_plan_review_closed: '结束变更审批，沿用原计划',
  production_material_issue_draft: '登记领料草稿',
  production_material_issue_and_inventory: '记录领料与库存变化',
  production_material_return_draft: '登记余料退仓草稿',
  production_material_return_and_inventory: '记录余料退仓与库存变化',
  production_material_return_inventory_reversal: '冲正余料退仓的库存影响',
  production_rework_draft: '登记返工草稿',
  production_rework_handover: '记录返工实物交接',
  production_rework_and_inventory: '记录返工和库存变化',
  production_wip: '更新在制品记录',
  production_wip_and_packaging_confirmation: '更新在制品并确认包装',
  production_wip_batch_and_event: '记录在制批次与事件',
  production_fact: '登记生产实绩',
  exception_decision_only: '只登记异常处理决定',
  source_document_execution_status_and_wip_effect: '更新异常单执行状态和在制品记录',
  source_document_allowance_only: '只批准额度，领料另行办理',
  later_material_issue_fact_only: '实际领料时再登记领用',
  later_normal_production_fact_only: '后续按正常工序登记生产实绩',
  shipment_release_not_shipped: '只办理出货放行，尚未出货',
  shipment_release_via_domain_usecase: '记录放行结果，实际出货另行确认',
  shipment_and_inventory: '记录实际出货与库存变化',
  shipment_and_inventory_correction: '纠正出货记录和库存影响',
  finance_draft_after_shipped: '实际出货后才能生成财务草稿',
  finance_fact_after_shipped: '实际出货后才能办理财务入账',
  finance_fact_draft: '只生成财务草稿',
  finance_fact_draft_from_posted_source: '按已过账来源生成财务草稿',
  finance_fact_posted: '财务确认入账',
  finance_fact_projection: '更新未结余额，保留原账',
  finance_fact_remains_posted: '原账保持已过账状态',
  finance_payment_source_document: '只处理收付款单',
  finance_payment_post_via_domain_usecase: '由财务确认实际收付',
  finance_payment_and_allocations: '记录收付款和核销',
  order_advance_cash_without_receivable_or_payable: '订单首款独立登记，不生成应收或应付',
  separate_refund_cash_with_original_payment_reference: '单独登记退款，保留原收付关联',
  reverse_allocation_without_cash_movement: '撤销抵扣，不产生新的资金收付',
  reverse_payment_allocations_and_reopen_fact: '冲正收付款和核销，恢复未结余额',
  finance_credit_note: '登记红冲单',
  credit_note_and_fact_balance: '记录红冲并更新余额',
  reverse_credit_note_and_reopen_fact: '反向红冲并恢复余额',
}

export function describeFactBoundary(value) {
  if (Object.hasOwn(boundaries, value)) return boundaries[value]
  return /^[a-z][a-z_]+$/u.test(value) ? `影响范围待核对（${value}）` : value
}

// 只按报告原有的对象和状态键查名称，不套用现行步骤的条件、目标状态或审批路线。
export function chainStateLabels(flows) {
  const labels = new Map()
  for (const flow of flows) {
    for (const state of flow.states) labels.set(`${flow.key}：${state.key}`, `${flow.label}为“${state.label}”`)
  }
  return (value) => labels.get(value) || (/^[a-z_]+\.[a-z_]+：[\w.-]+$/u.test(value) ? `历史状态名称待核对（${value}）` : value)
}
