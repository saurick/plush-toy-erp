import { isDevTimestamp } from './devTimestamp.mjs'

const CHECKLIST = [
  { key: 'page-goal', label: '页面目标清晰', criterion: '标题与正文一致' },
  { key: 'context', label: '来源与当前上下文', criterion: '保留来源单号与任务' },
  { key: 'permission', label: '前置条件与权限说明', criterion: '可办条件单独展示' },
  { key: 'validation', label: '必填字段与错误反馈', criterion: '就近显示具体原因' },
  { key: 'receipt', label: '提交回执与事实读回', criterion: '回执与业务事实区分' },
  { key: 'retry', label: '失败重试与保留输入', criterion: '失败不清空表单' },
  { key: 'return', label: '返回原页签和筛选', criterion: '返回不丢失上下文' },
  { key: 'mobile', label: '移动端可阅读', criterion: '窄屏图形允许滚动' },
]

export const BUSINESS_USABILITY_REVIEW_TYPE = 'manual_design_review'

export function parseBusinessUsabilityReview(raw) {
  let review
  try {
    review = JSON.parse(raw)
  } catch {
    review = null
  }

  if (!isDevTimestamp(review?.updatedAt) || !Array.isArray(review.checkedKeys)) {
    return { checkedKeys: [], updatedAt: null }
  }

  return {
    checkedKeys: CHECKLIST.map(({ key }) => key).filter((key) => review.checkedKeys.includes(key)),
    updatedAt: review.updatedAt,
  }
}

export function buildBusinessUsabilityReview({ checkedKeys, updatedAt }, baseline) {
  const items = CHECKLIST.map((item) => ({ ...item, checked: checkedKeys.includes(item.key) }))
  const checked = items.filter((item) => item.checked).length
  return {
    recordType: BUSINESS_USABILITY_REVIEW_TYPE,
    baseline,
    updatedAt,
    summary: { total: items.length, checked, pending: items.length - checked },
    items,
  }
}
