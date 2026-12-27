import { DEFAULT_DEV_CUSTOMER_CONFIG_PAGE_KEY } from '../../config/devCustomerConfig.mjs'
import { CUSTOMER_CHAIN_REVIEW_KEYS, customerChainReviewSteps } from '../../config/devCustomerChainReview.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'

import {
  CUSTOMER_CONFIG_REVIEW_TABS, CUSTOMER_EXTENSION_VIEW, REVIEW_TASK, VALIDATION_TASK, RELEASE_TASK,
  REVIEW_FIELDS, REVIEW_DECLARATIONS, REVIEW_FLOW, REVIEW_EXTENSIONS, REVIEW_IMPACT,
} from '../../config/devCustomerConfigRoute.mjs'

export {
  CUSTOMER_CONFIG_REVIEW_TABS, REVIEW_TASK, VALIDATION_TASK, RELEASE_TASK,
  REVIEW_FIELDS, REVIEW_DECLARATIONS, REVIEW_FLOW, REVIEW_EXTENSIONS, REVIEW_IMPACT,
}
const VIEW_PREFLIGHT = 'preflight'
const VIEW_IMPORT = 'import'
export const DETAIL_PREVIEW = 'preview'
export const DETAIL_EVIDENCE = 'evidence'
export const DETAIL_RELATIONS = 'relations'
export const DETAIL_STRATEGY = 'strategy'

const sections = new Map([...CUSTOMER_CONFIG_REVIEW_TABS, CUSTOMER_EXTENSION_VIEW].map((item) => [item.value, item]))
const reviewSections = new Set([REVIEW_FIELDS, REVIEW_DECLARATIONS, REVIEW_FLOW, REVIEW_EXTENSIONS])
const reviewDetails = new Set([DETAIL_PREVIEW, DETAIL_EVIDENCE, DETAIL_STRATEGY])

function single(params, key) {
  const values = params.getAll(key)
  return values.length === 1 ? values[0].trim() : ''
}

export function resolveCustomerConfigLocation(input) {
  const params = new URLSearchParams(input)
  const review = single(params, 'review')
  const requestedView = single(params, 'view')
  const requestedSection = single(params, 'section')
  const requestedAction = single(params, 'action')
  const requestedDetail = single(params, 'detail')
  // 显式发布批次和整包校验深链优先。无参数入口与侧栏统一进入影响分析。
  const legacyImpact = requestedView === VIEW_IMPORT && requestedSection === REVIEW_IMPACT && !requestedAction
  const activeTask = requestedView === VIEW_IMPORT && !legacyImpact
    ? (requestedAction === RELEASE_TASK ? RELEASE_TASK : VALIDATION_TASK)
    : REVIEW_TASK
  const legacyDeclarations = activeTask === REVIEW_TASK && requestedDetail === 'export'
  const fieldLink = ['field', 'fieldQuery', 'fieldScope', 'baseline'].some((key) => params.has(key))
  function resolveSection() {
    if (activeTask !== REVIEW_TASK) return activeTask
    if (legacyDeclarations) return REVIEW_DECLARATIONS
    if (legacyImpact) return REVIEW_IMPACT
    if (requestedView === VIEW_PREFLIGHT && reviewSections.has(requestedSection)) return requestedSection
    if (!requestedView && [REVIEW_IMPACT, REVIEW_EXTENSIONS].includes(review)) return review
    if (requestedView || requestedDetail || fieldLink) return REVIEW_FIELDS
    return REVIEW_IMPACT
  }
  const activeSection = resolveSection()
  const legacyEvidenceLink = requestedView === VIEW_PREFLIGHT &&
    (!params.has('section') || ['package', 'evidence'].includes(requestedSection))
  const legacyDetail = requestedView === 'assets'
    ? DETAIL_PREVIEW
    : legacyEvidenceLink ? DETAIL_EVIDENCE : ''
  const validDetail = reviewDetails.has(requestedDetail) ||
    (activeSection === REVIEW_FLOW && requestedDetail === DETAIL_RELATIONS)
  const activeDetail = activeTask === REVIEW_TASK && !legacyDeclarations
    ? (validDetail ? requestedDetail : legacyDetail)
    : ''
  if (
    !params.has('customer') ||
    (params.getAll('customer').length === 1 && !single(params, 'customer'))
  ) {
    params.set('customer', DEFAULT_DEV_CUSTOMER_CONFIG_PAGE_KEY)
  }
  setSection(params, activeSection)
  setOptional(params, 'detail', activeDetail)
  const requestedReleaseBatch = single(params, 'release')
  const selectedField = single(params, 'field')
  const baselineKey = single(params, 'baseline')
  const fieldQuery = single(params, 'fieldQuery')
  const fieldScope = single(params, 'fieldScope')
  const requestedReviewChain = single(params, 'reviewChain')
  const reviewChain = CUSTOMER_CHAIN_REVIEW_KEYS.includes(requestedReviewChain) ? requestedReviewChain : ''
  const requestedReviewStep = single(params, 'reviewStep')
  const reviewStep = customerChainReviewSteps(DEV_FLOW_STATE_CATALOG, reviewChain).some(({ key }) => key === requestedReviewStep)
    ? requestedReviewStep
    : ''
  setOptional(params, 'release', requestedReleaseBatch)
  setOptional(params, 'field', selectedField)
  setOptional(params, 'baseline', baselineKey)
  setOptional(params, 'fieldQuery', fieldQuery)
  setOptional(params, 'fieldScope', ['all', 'changes'].includes(fieldScope) ? fieldScope : '')
  setOptional(params, 'reviewChain', reviewChain)
  setOptional(params, 'reviewStep', reviewStep)
  return {
    activeTask,
    activeSection,
    activeDetail,
    requestedReleaseBatch,
    selectedField,
    baselineKey,
    fieldQuery,
    fieldScope,
    reviewChain,
    reviewStep,
    canonicalSearch: params.toString(),
  }
}

function setOptional(params, key, value) {
  if (value) params.set(key, value)
  else params.delete(key)
}

function setSection(params, section) {
  const entry = sections.get(section)
  if (!entry) throw new Error('Unknown customer configuration section')
  const target = new URLSearchParams(entry.search)
  for (const key of ['view', 'section', 'action', 'review']) params.delete(key)
  for (const [key, value] of target) params.set(key, value)
}

export function customerConfigTaskSearch(input, task, section = REVIEW_FIELDS) {
  if (![REVIEW_TASK, VALIDATION_TASK, RELEASE_TASK].includes(task)) {
    throw new Error('Unknown customer configuration task')
  }
  const params = new URLSearchParams(input)
  setSection(params, task === REVIEW_TASK ? section : task)
  params.delete('detail')
  return resolveCustomerConfigLocation(params).canonicalSearch
}

export function releaseHistoryForBatch(operations, releaseBatch, deploymentTarget = '') {
  if (!releaseBatch) return null
  return (
    operations.find(
      (item) =>
        item.action === 'release-readiness' &&
        item.result?.releaseBatch === releaseBatch &&
        (!deploymentTarget || item.result?.deploymentTarget === deploymentTarget)
    ) || null
  )
}
