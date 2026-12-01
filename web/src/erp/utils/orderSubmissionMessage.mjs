export function orderSubmissionSuccessMessage(kind, result) {
  const label = kind === 'sales_order' ? '销售订单' : '采购订单'
  const node = result?.completed_node || result?.started_node
  return node?.outcome === `${kind}.submitted_without_approval`
    ? `${label}已提交，按规则免审并生效`
    : `${label}已提交，已进入审批流程`
}
