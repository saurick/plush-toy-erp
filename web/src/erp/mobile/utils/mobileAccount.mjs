import { isValidMainlandMobilePhone, normalizeMainlandMobilePhone } from '../../utils/contactValidation.mjs'

export function loginPhoneSummary(value) {
  if (value === '') return '未绑定'
  if (typeof value !== 'string' || !isValidMainlandMobilePhone(value)) return '暂未获取'
  const number = normalizeMainlandMobilePhone(value)
  return `${number.slice(0, 3)} **** ${number.slice(-4)}`
}

export function loginCountSummary({ sessions, error, loading }) {
  if (loading) return '正在读取'
  if (error || !sessions?.length) return '暂未获取'
  return sessions.length === 1 ? '仅本次登录' : `${sessions.length} 个登录`
}

export function accountFeedbackText(description, supportText) {
  const text = description.trim()
  return text ? `问题描述\n${text}\n\n${supportText}` : supportText
}
