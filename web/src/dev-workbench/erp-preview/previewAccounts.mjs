import { mobileRoleDefinitions } from '../../erp/config/appRegistry.mjs'
import {
  getNavigationSections,
  getUtilityNavigationSections,
} from '../../erp/config/seedData.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { RpcErrorCode } from '../../common/consts/errorCodes.generated.js'
import { createMockAdminSessionToken } from '../../../scripts/mockAdminSessionToken.mjs'
import { yoyoosunRoleFlowMatrix } from '../../../../config/customers/yoyoosun/roleFlowMatrix.mjs'
import { previewRPCResult } from './offlineTransport.mjs'

const roleKeys = mobileRoleDefinitions.map(({ roleKey }) => roleKey)
const roleMatrix = new Map(
  yoyoosunRoleFlowMatrix.roles.map((role) => [role.roleKey, role])
)
const menus = [
  ...getNavigationSections(),
  ...getUtilityNavigationSections(),
].flatMap(({ items }) => items)
export const previewPassword = 'demo123456'
export const previewPhone = '19900000000'
const previewSMSCode = '123456'
export const previewAccounts = {
  desktop: {
    id: 1,
    username: 'erp-preview',
    name: '演示管理员',
    roles: roleKeys,
    superAdmin: true,
  },
  team: { id: 2, username: 'team-demo', name: '演示多岗位', roles: roleKeys },
  warehouse: {
    id: 3,
    username: 'warehouse-demo',
    name: '演示仓库员',
    roles: ['warehouse'],
    phone: previewPhone,
  },
  unassigned: {
    id: 4,
    username: 'unassigned-demo',
    name: '演示待分配',
    roles: [],
  },
}

export function createPreviewProfile(key) {
  const account = previewAccounts[key]
  const selected = account.roles.map((role) => roleMatrix.get(role))
  const capabilities = account.superAdmin
    ? Object.values(PermissionCode)
    : [...new Set(selected.flatMap(({ capabilityKeys }) => capabilityKeys))]
  const pages = account.superAdmin
    ? menus.map(({ key }) => key)
    : [...new Set(selected.flatMap(({ menuSurfaces }) => menuSurfaces))]
  const workflowScopes = Object.fromEntries(
    capabilities
      .filter((key) => key.startsWith('workflow.task.'))
      .map((key) => [
        key,
        [
          ...new Set(
            selected
              .filter(({ capabilityKeys }) => capabilityKeys.includes(key))
              .flatMap(({ ownerPools }) => ownerPools)
          ),
        ],
      ])
  )
  return {
    id: account.id,
    username: account.username,
    display_name: account.name,
    phone: account.phone ?? '',
    is_super_admin: account.superAdmin === true,
    roles: mobileRoleDefinitions
      .filter(({ roleKey }) => account.roles.includes(roleKey))
      .map(({ roleKey, label }) => ({ role_key: roleKey, name: label })),
    permissions: capabilities,
    menus: menus
      .filter(({ key }) => pages.includes(key))
      .map(({ key, path, label }) => ({ key, path, label })),
    effective_session: {
      customer: { key: 'erp-design-preview', name: '演示工厂' },
      source: 'active_customer_config_revision',
      config_revision: 'erp-design-preview',
      roles: account.roles,
      pages,
      actions: capabilities,
      workflow_visible_owner_role_keys_by_capability: workflowScopes,
    },
  }
}

export function createPreviewLogin(key, profile) {
  return {
    ...profile,
    user_id: profile.id,
    access_token: createMockAdminSessionToken({
      userID: profile.id,
      sessionKey: `erp-preview-${key}`,
    }),
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'Bearer',
  }
}

export async function installPreviewAuth(page, { sms, onLogin, onLogout }) {
  await page.route('**/rpc/auth', async (route) => {
    const { id, method, params = {} } = route.request().postDataJSON()
    const respond = (...args) =>
      route.fulfill({ json: previewRPCResult(id, ...args) })
    switch (method) {
      case 'capabilities':
        return respond({
          sms_login: {
            enabled: sms.enabled,
            mode: sms.enabled ? 'mock' : 'disabled',
            mock_delivery: sms.enabled,
          },
        })
      case 'logout':
        sms.attempt = null
        onLogout()
        return respond()
      case 'admin_login': {
        const key = Object.keys(previewAccounts).find(
          (key) => previewAccounts[key].username === params.username
        )
        if (!key || params.password !== previewPassword) {
          return respond(
            {},
            RpcErrorCode.AUTH_INVALID_PASSWORD,
            '演示账号或密码不正确'
          )
        }
        return respond(await onLogin(key))
      }
      case 'send_sms_code':
      case 'sms_login':
        break
      default:
        return respond(
          {},
          RpcErrorCode.UNKNOWN_METHOD,
          '此登录操作暂未配置演示数据'
        )
    }
    if (!sms.enabled) {
      return respond(
        {},
        RpcErrorCode.AUTH_SMS_LOGIN_DISABLED,
        '当前演示未启用短信登录'
      )
    }
    if (params.phone !== previewPhone || params.scope !== 'admin') {
      return respond(
        {},
        RpcErrorCode.AUTH_PHONE_NOT_BOUND,
        '请使用指定的演示手机号'
      )
    }
    const now = Math.floor(Date.now() / 1000)
    const role = params.mobile_role_key || ''
    if (role && role !== 'warehouse') {
      return respond(
        {},
        RpcErrorCode.AUTH_MOBILE_ROLE_DENIED,
        '该演示手机号仅用于仓库岗位'
      )
    }
    if (method === 'send_sms_code') {
      if (sms.attempt?.resend_after > now) {
        return respond(
          {},
          RpcErrorCode.AUTH_SMS_CODE_TOO_FREQUENT,
          '请稍后再获取演示验证码'
        )
      }
      sms.attempt = { role, expires_at: now + 300, resend_after: now + 60 }
      return respond({
        ...sms.attempt,
        phone: previewPhone,
        mock_delivery: true,
        mock_code: previewSMSCode,
      })
    }
    if (
      !sms.attempt ||
      sms.attempt.role !== role ||
      params.code !== previewSMSCode
    ) {
      return respond(
        {},
        RpcErrorCode.AUTH_INVALID_SMS_CODE,
        '演示验证码无效，请核对后重试'
      )
    }
    if (sms.attempt.expires_at <= now) {
      return respond({}, RpcErrorCode.AUTH_SMS_CODE_EXPIRED, '演示验证码已过期')
    }
    sms.attempt = null
    return respond(await onLogin('warehouse'))
  })
}
