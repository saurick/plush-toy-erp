export { DEV_CUSTOMER_CONFIG_ROUTE } from './devRoutes.mjs'

export const REVIEW_IMPACT = 'impact'
export const REVIEW_EXTENSIONS = 'extensions'
export const REVIEW_FIELDS = 'fields'
export const REVIEW_DECLARATIONS = 'declarations'
export const REVIEW_FLOW = 'flow'
export const REVIEW_TASK = 'review'
export const VALIDATION_TASK = 'validation'
export const RELEASE_TASK = 'release'

export const CUSTOMER_IMPACT_VIEW = { value: REVIEW_IMPACT, label: '配置差异与影响', search: '?review=impact' }
export const CUSTOMER_EXTENSION_VIEW = { value: REVIEW_EXTENSIONS, label: '扩展与 SDK 边界', search: '?review=extensions' }
export const CUSTOMER_CONFIG_REVIEW_TABS = Object.freeze([
  { ...CUSTOMER_IMPACT_VIEW, label: '影响分析' },
  { value: REVIEW_FIELDS, label: '配置字段', search: '?view=preflight&section=fields' },
  { value: REVIEW_DECLARATIONS, label: '配置声明', search: '?view=preflight&section=declarations' },
  { value: REVIEW_FLOW, label: '流程与策略', search: '?view=preflight&section=flow' },
  { value: VALIDATION_TASK, label: '整包校验', search: '?view=import' },
  { value: RELEASE_TASK, label: '发布交接', search: '?view=import&action=release' },
])
