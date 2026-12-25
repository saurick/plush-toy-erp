// 统一维护前端消费侧错误码分组与默认文案；原始码表由生成文件提供。
import { RpcErrorCode } from './errorCodes.generated.js'

export { RpcErrorCode }

export const AUTH_FAILURE_ERROR_CODES = Object.freeze([
  RpcErrorCode.AUTH_EXPIRED,
  RpcErrorCode.AUTH_INVALID,
  RpcErrorCode.AUTH_REQUIRED,
])

export const ADMIN_SESSION_UNAVAILABLE_ERROR_CODES = Object.freeze([
  RpcErrorCode.HTTP_UNAUTHORIZED,
  RpcErrorCode.ADMIN_REQUIRED,
  RpcErrorCode.ADMIN_DISABLED,
  RpcErrorCode.ADMIN_NOT_FOUND,
  RpcErrorCode.AUTH_CURRENT_USER_FAILED,
])

// 仅登录态失效错误会触发登出，权限不足必须保留当前会话。
export function isAuthFailureCode(code) {
  return AUTH_FAILURE_ERROR_CODES.includes(Number(code))
}

export function isAdminSessionUnavailableCode(code) {
  return ADMIN_SESSION_UNAVAILABLE_ERROR_CODES.includes(Number(code))
}

export function isReadAccessDenied(error) {
  const code = Number(error?.code)
  const status = Number(error?.httpStatus)
  return isAuthFailureCode(code) || isAdminSessionUnavailableCode(code) ||
    code === RpcErrorCode.PERMISSION_DENIED || status === 401 || status === 403
}

// 受控业务码保留服务层提供的具体指引；登录安全错误仍使用固定公开文案。
export const CONTEXTUAL_RPC_ERROR_CODES = Object.freeze([
  RpcErrorCode.INVALID_PARAM,
  RpcErrorCode.RESOURCE_NOT_FOUND,
  RpcErrorCode.RESOURCE_CONFLICT,
  RpcErrorCode.BUSINESS_RULE_VIOLATION,
  RpcErrorCode.PERMISSION_DENIED,
  RpcErrorCode.RESOURCE_VERSION_CONFLICT,
  RpcErrorCode.IDEMPOTENCY_CONFLICT,
  RpcErrorCode.PAYLOAD_TOO_LARGE,
])

export const DEFAULT_RPC_ERROR_MESSAGES = Object.freeze({
  [RpcErrorCode.INVALID_PARAM]: '请检查填写内容后重试',
  [RpcErrorCode.RESOURCE_NOT_FOUND]: '记录不存在，请刷新后重新选择',
  [RpcErrorCode.RESOURCE_CONFLICT]: '记录重复或与当前状态冲突，请核对已有记录',
  [RpcErrorCode.BUSINESS_RULE_VIOLATION]: '当前业务条件不满足，请核对后再操作',
  [RpcErrorCode.BOM_USAGE_EXPORT_LIMIT]: '用料明细较多，请缩小筛选范围后重试',
  [RpcErrorCode.SALES_ORDER_EXPORT_LIMIT]: '导出的销售订单较多，请缩小筛选范围后重试',
  [RpcErrorCode.SALES_ORDER_EXPORT_BUSY]: '当前导出人数较多，请稍后重试',
  [RpcErrorCode.SALES_ORDER_EXPORT_TIMEOUT]: '导出超时，请缩小筛选范围后重试',
  [RpcErrorCode.REQUEST_CANCELED]: '请求已取消，请刷新核对处理结果',
  [RpcErrorCode.ADMIN_REQUIRED]: '只有管理员才能操作',
  [RpcErrorCode.AUTH_REQUIRED]: '请先登录',
  [RpcErrorCode.ADMIN_DISABLED]: '账号已停用',
  [RpcErrorCode.PERMISSION_DENIED]: '权限不足',
  [RpcErrorCode.ADMIN_NOT_FOUND]: '账号不存在',
  [RpcErrorCode.AUTH_USER_NOT_FOUND]: '账号不存在',
  [RpcErrorCode.AUTH_INVALID_PASSWORD]: '密码错误',
  [RpcErrorCode.AUTH_USER_DISABLED]: '账号已停用',
  [RpcErrorCode.AUTH_USER_EXISTS]: '用户名已存在',
  [RpcErrorCode.AUTH_EXPIRED]: '登录已过期，请重新登录',
  [RpcErrorCode.AUTH_INVALID]: '登录无效，请重新登录',
  [RpcErrorCode.AUTH_INVALID_PHONE]: '手机号格式不正确',
  [RpcErrorCode.AUTH_INVALID_SMS_CODE]: '验证码错误',
  [RpcErrorCode.AUTH_SMS_CODE_EXPIRED]: '验证码已过期，请重新获取',
  [RpcErrorCode.AUTH_SMS_CODE_TOO_FREQUENT]: '验证码发送过于频繁，请稍后再试',
  [RpcErrorCode.AUTH_SMS_CODE_ATTEMPTS_EXCEEDED]:
    '验证码错误次数过多，请重新获取',
  [RpcErrorCode.AUTH_PHONE_NOT_BOUND]:
    '该手机号暂不能用于登录，请联系系统管理员',
  [RpcErrorCode.AUTH_MOBILE_ROLE_DENIED]:
    '当前账号不能使用手机端待办，请联系系统管理员',
  [RpcErrorCode.AUTH_SMS_LOGIN_DISABLED]: '短信登录暂未开通，请使用密码登录',
  [RpcErrorCode.AUTH_SMS_SERVICE_UNAVAILABLE]:
    '暂时无法发送验证码，请稍后再试或联系系统管理员',
  [RpcErrorCode.AUTH_SMS_SERVICE_QUOTA_EXCEEDED]:
    '暂时无法发送验证码，请联系系统管理员',
  [RpcErrorCode.AUTH_LOGIN_REJECTED]: '登录信息不正确或账号不可用',
  [RpcErrorCode.AUTH_ACCOUNT_REVOKED]: '账号已注销',
  [RpcErrorCode.AUTH_CREDENTIALS_CHANGED]: '账号信息已变更，请重新登录',
  [RpcErrorCode.ADMIN_EXISTS]: '账号已存在',
  [RpcErrorCode.ADMIN_PHONE_EXISTS]: '手机号已绑定其他账号',
  [RpcErrorCode.IDEMPOTENCY_CONFLICT]:
    '本次操作内容与刚才提交的不一致，请刷新页面后重新办理',
  [RpcErrorCode.PROCESS_DOMAIN_COMMAND_RECOVERY_REQUIRED]:
    '此前业务处理结果需要人工核对，当前流程暂时无法继续，请联系管理员',
  [RpcErrorCode.RESOURCE_VERSION_CONFLICT]:
    '记录已被其他操作更新，请刷新后重试',
})
