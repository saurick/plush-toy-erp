import { CUSTOMER_CHAIN_REVIEW_KEYS } from './devCustomerChainReview.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE } from './devRoutes.mjs'
import { checkBusinessPath } from './devBusinessComposition.mjs'
import { isBusinessChainStep } from './devBusinessChainDesignView.mjs'
import { PRODUCTION_SCENE } from './devBusinessScenes.mjs'
import { PURCHASE_CHAIN_KEY } from './devPurchaseChainContracts.mjs'

export const MAX_MODEL_ACTIONS = 24
const RECEIPT_FROM_APPROVED_ORDER = 'purchase_approval:creates_fact_draft:purchase_receipt'
const PRODUCTION_RECEIPT_ACTIONS = [
  'action:wip_batch:posts_fact:production_completion:create',
  'action:wip_batch:posts_fact:production_completion:post',
]

export function isModelAction(node) {
  // Runtime variants are opened as registered subprocesses with their own branches.
  return Boolean(node && !node.processNode && isBusinessChainStep(node))
}

export function modelAction(library, id) {
  const node = library.byId.get(id)
  return isModelAction(node) ? node : undefined
}

export function modelPathIsKnown(library, path) {
  return Array.isArray(path) && path.length <= MAX_MODEL_ACTIONS &&
    path.every((id) => typeof id === 'string' && modelAction(library, id))
}

export function registeredModelReference(chain, library, scene) {
  if (scene?.key !== chain.key) return null
  let reference
  if (chain.key === PURCHASE_CHAIN_KEY) {
    const normal = scene.checks.find(({ key }) => key === 'happy_path')
    const receipt = normal?.rows.findIndex(({ stepKey }) => stepKey === RECEIPT_FROM_APPROVED_ORDER)
    // Normal coverage includes alternative order origins. Start with the
    // registered receipt action that follows approval of the independent order.
    if (receipt == null || receipt < 0) return null
    reference = {
      source: normal,
      path: normal.rows.slice(receipt).map(({ nodeID }) => nodeID),
      label: '采购到货至应付',
      scope: '从已批准订单的到货实点开始。沿来料检验合格行查看入库，待检及拒收的处理和应付条件另有规则。',
    }
  } else if (chain.key === PRODUCTION_SCENE) {
    const receipt = scene.sections.find(({ key }) => key === 'receive')
    const actions = receipt?.rows.filter(({ nodeID }) => PRODUCTION_RECEIPT_ACTIONS.includes(nodeID))
    if (actions?.length !== PRODUCTION_RECEIPT_ACTIONS.length) return null
    reference = {
      source: receipt,
      path: actions.map(({ nodeID }) => nodeID),
      label: '成品收仓',
      scope: '从入库草稿到仓库过账。手工批质检放行后才能登记收仓，包装移交须核对收仓与质量放行两项结果。',
    }
  }
  return reference && modelPathIsKnown(library, reference.path) ? reference : null
}

export function modelConfigurationURL(chainKey) {
  const params = new URLSearchParams({ view: 'preflight', section: 'flow' })
  if (CUSTOMER_CHAIN_REVIEW_KEYS.includes(chainKey)) params.set('reviewChain', chainKey)
  return `${DEV_CUSTOMER_CONFIG_ROUTE}?${params}`
}

export function modelSubprocesses(chain, library) {
  const keys = new Set(chain.steps.flatMap((step) =>
    step.processNodeRefs.map(({ processDefinitionKey }) => processDefinitionKey)
  ))
  return library.processDefinitions.filter(({ key }) => keys.has(key))
}

export function compareModelPaths(library, before, after, rules) {
  if (!modelPathIsKnown(library, before) || !modelPathIsKnown(library, after)) {
    return { error: '路径含未登记的具体动作，或超出引用数量限制。' }
  }
  const changes = Array.from({ length: Math.max(before.length, after.length) }, (_, i) =>
    before[i] === after[i] ? null : { position: i + 1, before: before[i], after: after[i] }
  ).filter(Boolean)
  return { changes, check: checkBusinessPath(library, after, rules) }
}
