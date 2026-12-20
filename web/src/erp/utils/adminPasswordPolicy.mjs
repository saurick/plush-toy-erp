import { AdminPasswordPolicy } from '../../common/consts/policies.generated.mjs'

export const ADMIN_PASSWORD_MIN_CHARACTERS = AdminPasswordPolicy.minCharacters
export const ADMIN_PASSWORD_MAX_CHARACTERS = AdminPasswordPolicy.maxCharacters
export const ADMIN_PASSWORD_MAX_BYTES = AdminPasswordPolicy.maxBytes

// 只生成待确认的输入值，不能调用会立即改密的服务端重置接口。
export function generateAdminPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(15))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_')
}

export function getAdminPasswordPolicyError(password) {
  const value = typeof password === 'string' ? password : ''
  if (!value) return ''
  if ([...value].length < ADMIN_PASSWORD_MIN_CHARACTERS) {
    return `密码应为 ${ADMIN_PASSWORD_MIN_CHARACTERS} 到 ${ADMIN_PASSWORD_MAX_CHARACTERS} 位`
  }
  if ([...value].length > ADMIN_PASSWORD_MAX_CHARACTERS) {
    return `密码应为 ${ADMIN_PASSWORD_MIN_CHARACTERS} 到 ${ADMIN_PASSWORD_MAX_CHARACTERS} 位`
  }
  if (new TextEncoder().encode(value).byteLength > ADMIN_PASSWORD_MAX_BYTES) {
    return '密码过长，请减少字符后重试'
  }
  return ''
}

export function adminPasswordPolicyRule() {
  return {
    validator: (_, value) => {
      const message = getAdminPasswordPolicyError(value)
      return message ? Promise.reject(new Error(message)) : Promise.resolve()
    },
  }
}
