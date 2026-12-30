import {
  ProcessKey,
  ProcessNodeStatus,
  ProcessNodeType,
  ProcessResolution,
  ProcessStatus,
} from '../consts/statuses.generated.mjs'

const APPROVAL_FORM_PROFILE_KEYS = new Set([
  ProcessKey.FINANCE_PAYMENT_APPROVAL,
  ProcessKey.INVENTORY_ADJUSTMENT_APPROVAL,
  ProcessKey.PRODUCTION_EXCEPTION_APPROVAL,
])

const PROCESS_STATUS_KEYS = new Set(Object.values(ProcessStatus))
const PROCESS_RESOLUTION_KEYS = new Set(Object.values(ProcessResolution))
const PROCESS_KEYS = new Set(Object.values(ProcessKey))
const NODE_STATUS_KEYS = new Set(Object.values(ProcessNodeStatus))
const NODE_TYPE_KEYS = new Set([
  ProcessNodeType.HUMAN_TASK,
  ProcessNodeType.APPROVAL,
  ProcessNodeType.DOMAIN_COMMAND,
  ProcessNodeType.WAIT_EVENT,
  ProcessNodeType.END,
])

export const INVALID_PROCESS_CONTEXT = '业务轨迹暂时无法确认，请刷新后重试'

function invalidProcessContext() {
  throw new Error(INVALID_PROCESS_CONTEXT)
}

export function requireWorkflowProcessContext(value) {
  const instance = value?.process_instance
  const source = value?.source
  const nodes = value?.nodes
  const currentNodes = value?.current_nodes
  const completedNodes = value?.completed_nodes
  const currentResponsibilities = value?.current_responsibilities
  const linkedNode = value?.linked_node
  const approvalForm = value?.approval_form
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !source ||
    typeof source.type !== 'string' ||
    !source.type.trim() ||
    !Number.isSafeInteger(source.id) ||
    source.id <= 0 ||
    (source.no != null && typeof source.no !== 'string') ||
    !instance ||
    !Number.isSafeInteger(instance.id) ||
    instance.id <= 0 ||
    !PROCESS_KEYS.has(instance.process_key) ||
    typeof instance.process_version !== 'string' ||
    !instance.process_version.trim() ||
    !PROCESS_STATUS_KEYS.has(instance.status) ||
    !Number.isSafeInteger(instance.started_at) ||
    instance.started_at <= 0 ||
    (instance.resolution_kind != null &&
      (!PROCESS_RESOLUTION_KEYS.has(instance.resolution_kind) ||
        instance.status !== ProcessStatus.COMPLETED)) ||
    (instance.resolution_reason != null &&
      typeof instance.resolution_reason !== 'string') ||
    (instance.resolved_at != null &&
      (!Number.isSafeInteger(instance.resolved_at) ||
        instance.resolved_at <= 0)) ||
    !Array.isArray(nodes) ||
    !Array.isArray(currentNodes) ||
    !Array.isArray(completedNodes) ||
    !Array.isArray(currentResponsibilities)
  ) {
    invalidProcessContext()
  }
  const validateNode = (node) =>
    node &&
    typeof node === 'object' &&
    !Array.isArray(node) &&
    Number.isSafeInteger(node.id) &&
    node.id > 0 &&
    node.process_instance_id === instance.id &&
    typeof node.node_key === 'string' &&
    node.node_key.trim() &&
    NODE_TYPE_KEYS.has(node.node_type) &&
    Number.isSafeInteger(node.attempt) &&
    node.attempt > 0 &&
    Number.isSafeInteger(node.version) &&
    node.version > 0 &&
    NODE_STATUS_KEYS.has(node.status)
  if (!nodes.every(validateNode)) {
    invalidProcessContext()
  }
  const nodeIDs = new Set(nodes.map((node) => node.id))
  const matchesCanonicalNode = (node) => {
    const canonicalNode = nodes.find((candidate) => candidate.id === node.id)
    return (
      canonicalNode &&
      canonicalNode.node_key === node.node_key &&
      canonicalNode.node_type === node.node_type &&
      canonicalNode.attempt === node.attempt &&
      canonicalNode.version === node.version &&
      canonicalNode.status === node.status &&
      canonicalNode.outcome === node.outcome
    )
  }
  if (
    nodeIDs.size !== nodes.length ||
    !currentNodes.every(
      (node) =>
        validateNode(node) &&
        nodeIDs.has(node.id) &&
        matchesCanonicalNode(node) &&
        [ProcessNodeStatus.ACTIVE, ProcessNodeStatus.BLOCKED].includes(node.status)
    ) ||
    !completedNodes.every(
      (node) =>
        validateNode(node) &&
        nodeIDs.has(node.id) &&
        matchesCanonicalNode(node) &&
        node.status === ProcessNodeStatus.COMPLETED
    )
  ) {
    invalidProcessContext()
  }
  const currentNodeByID = new Map(currentNodes.map((node) => [node.id, node]))
  const responsibilityNodeIDs = new Set()
  if (
    !currentResponsibilities.every((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return false
      }
      const keys = Object.keys(item).sort()
      const node = currentNodeByID.get(item.node_instance_id)
      if (
        keys.length !== 2 ||
        keys[0] !== 'node_instance_id' ||
        keys[1] !== 'owner_role_key' ||
        !node ||
        ![ProcessNodeType.HUMAN_TASK, ProcessNodeType.APPROVAL].includes(node.node_type) ||
        responsibilityNodeIDs.has(item.node_instance_id) ||
        typeof item.owner_role_key !== 'string' ||
        !item.owner_role_key.trim() ||
        item.owner_role_key !== item.owner_role_key.trim()
      ) {
        return false
      }
      responsibilityNodeIDs.add(item.node_instance_id)
      return true
    })
  ) {
    invalidProcessContext()
  }
  if (linkedNode != null) {
    if (
      !validateNode(linkedNode) ||
      !nodeIDs.has(linkedNode.id) ||
      !matchesCanonicalNode(linkedNode)
    ) {
      invalidProcessContext()
    }
  }
  if (approvalForm != null) {
    const approvedQuantity = approvalForm.approved_quantity
    if (
      !linkedNode ||
      linkedNode.node_type !== ProcessNodeType.APPROVAL ||
      !APPROVAL_FORM_PROFILE_KEYS.has(approvalForm.profile_key) ||
      approvalForm.profile_key !== linkedNode.form_profile_key ||
      approvalForm.reason_required !== true ||
      (approvedQuantity != null &&
        (approvalForm.profile_key !== 'production_exception_approval' ||
          approvedQuantity.required !== false ||
          approvedQuantity.precision !== 20 ||
          approvedQuantity.scale !== 6)) ||
      (approvalForm.profile_key === 'production_exception_approval' &&
        approvedQuantity == null) ||
      (approvalForm.profile_key !== 'production_exception_approval' &&
        approvedQuantity != null)
    ) {
      invalidProcessContext()
    }
  }
  return value
}
