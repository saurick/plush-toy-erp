import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_RPC_ERROR_MESSAGES,
  RpcErrorCode,
} from '../consts/errorCodes.js'
import {
  getActionErrorMessage,
  getPageLoadErrorMessage,
  getUserFacingErrorMessage,
} from './errorMessage.js'

test('page load failures distinguish interface errors from editable validation and retain permission guidance', () => {
  const mismatch = { code: RpcErrorCode.INVALID_PARAM, message: 'list_tasks 不接收参数 include_status_counts' }
  assert.equal(getPageLoadErrorMessage(mismatch, '加载任务失败'), '加载任务失败，请刷新后重试')
  assert.equal(getActionErrorMessage(mismatch, '保存'), '请检查填写内容后重试')
  assert.equal(getPageLoadErrorMessage({ code: RpcErrorCode.INVALID_PARAM, message: '开始日期不能晚于结束日期' }, '加载任务'), '开始日期不能晚于结束日期')
  assert.equal(getPageLoadErrorMessage({ code: RpcErrorCode.PERMISSION_DENIED }, '加载任务'), DEFAULT_RPC_ERROR_MESSAGES[RpcErrorCode.PERMISSION_DENIED])
})

test('errorMessage: 网络错误统一翻译为中文', () => {
  assert.equal(
    getUserFacingErrorMessage(
      { message: 'Network error', isNetworkError: true },
      '登录失败，请稍后重试'
    ),
    '网络错误，请稍后重试'
  )
})

test('errorMessage: 已知错误码优先走现有中文码表', () => {
  assert.equal(
    getUserFacingErrorMessage(
      { message: 'Business error', code: RpcErrorCode.AUTH_REQUIRED },
      '登录失败，请稍后重试'
    ),
    DEFAULT_RPC_ERROR_MESSAGES[RpcErrorCode.AUTH_REQUIRED]
  )
  assert.equal(
    getUserFacingErrorMessage(
      {
        message: 'idempotency key payload conflict',
        code: RpcErrorCode.IDEMPOTENCY_CONFLICT,
      },
      '保存失败，请稍后重试'
    ),
    '本次操作内容与刚才提交的不一致，请刷新页面后重新办理'
  )
  assert.equal(
    getUserFacingErrorMessage(
      {
        message: 'process domain command recovery requires explicit review',
        code: RpcErrorCode.PROCESS_DOMAIN_COMMAND_RECOVERY_REQUIRED,
      },
      '提交失败，请稍后重试'
    ),
    '此前业务处理结果需要人工核对，当前流程暂时无法继续，请联系管理员'
  )
  assert.equal(
    getActionErrorMessage(
      {
        message: '记录已被其他操作更新，请刷新后重试',
        code: RpcErrorCode.RESOURCE_VERSION_CONFLICT,
      },
      '加载单据明细失败'
    ),
    '记录已被其他操作更新，请刷新后重试'
  )
})

test('errorMessage: 业务原因保留处理责任和恢复办法', () => {
  for (const [code, message] of [
    [RpcErrorCode.PERMISSION_DENIED, '人工库存调整必须由另一位有权人员审批'],
    [RpcErrorCode.RESOURCE_VERSION_CONFLICT, '盘点期间账面库存已变化，请刷新后重新盘点'],
    [RpcErrorCode.BUSINESS_RULE_VIOLATION, '图片已用于订单样品记录，不能替换或清空；请保留原图'],
    [RpcErrorCode.RESOURCE_CONFLICT, '该业务来源已生成同类型的有效财务记录'],
    [RpcErrorCode.RESOURCE_NOT_FOUND, '销售订单不存在，请重新选择'],
  ]) {
    assert.equal(getActionErrorMessage({ code, message }, '办理'), message)
  }
})

test('errorMessage: 业务码不能放行技术信息或覆盖登录安全提示', () => {
  for (const code of [
    RpcErrorCode.PERMISSION_DENIED, RpcErrorCode.RESOURCE_VERSION_CONFLICT,
    RpcErrorCode.RESOURCE_NOT_FOUND, RpcErrorCode.RESOURCE_CONFLICT,
    RpcErrorCode.BUSINESS_RULE_VIOLATION, RpcErrorCode.INVALID_PARAM,
  ]) {
    for (const message of ['', 'unexpected exception', '数据库连接异常', '办理失败 /srv/private.go:42']) {
      assert.equal(getActionErrorMessage({ code, message }, '办理'), DEFAULT_RPC_ERROR_MESSAGES[code])
    }
  }
  assert.equal(
    getActionErrorMessage({ code: RpcErrorCode.AUTH_LOGIN_REJECTED, message: '该账号存在，但是密码错误' }, '登录'),
    '登录信息不正确或账号不可用'
  )
  assert.equal(
    getActionErrorMessage({ code: RpcErrorCode.INVALID_PARAM, message: '参数不合法' }, '保存'),
    '请检查填写内容后重试'
  )
})

test('errorMessage: 短信登录错误码显示精确中文提示', () => {
  const cases = [
    [RpcErrorCode.AUTH_SMS_CODE_TOO_FREQUENT, '验证码发送过于频繁，请稍后再试'],
    [
      RpcErrorCode.AUTH_SMS_SERVICE_QUOTA_EXCEEDED,
      '暂时无法发送验证码，请联系系统管理员',
    ],
    [
      RpcErrorCode.AUTH_SMS_SERVICE_UNAVAILABLE,
      '暂时无法发送验证码，请稍后再试或联系系统管理员',
    ],
    [
      RpcErrorCode.AUTH_MOBILE_ROLE_DENIED,
      '当前账号不能使用手机端待办，请联系系统管理员',
    ],
    [
      RpcErrorCode.AUTH_PHONE_NOT_BOUND,
      '该手机号暂不能用于登录，请联系系统管理员',
    ],
    [RpcErrorCode.AUTH_INVALID_SMS_CODE, '验证码错误'],
    [RpcErrorCode.AUTH_SMS_CODE_EXPIRED, '验证码已过期，请重新获取'],
  ]

  for (const [code, message] of cases) {
    assert.equal(
      getActionErrorMessage({ message: 'Business error', code }, '获取验证码'),
      message
    )
  }
})

test('errorMessage: 密码登录错误码显示精确账号状态', () => {
  const cases = [
    [RpcErrorCode.AUTH_USER_NOT_FOUND, '账号不存在'],
    [RpcErrorCode.AUTH_INVALID_PASSWORD, '密码错误'],
    [RpcErrorCode.AUTH_USER_DISABLED, '账号已停用'],
    [RpcErrorCode.AUTH_ACCOUNT_REVOKED, '账号已注销'],
    [RpcErrorCode.AUTH_CREDENTIALS_CHANGED, '账号信息已变更，请重新登录'],
  ]

  for (const [code, message] of cases) {
    assert.equal(
      getActionErrorMessage({ message: 'Business error', code }, '登录'),
      message
    )
  }
})

test('errorMessage: 已是中文的后端文案保持原样', () => {
  assert.equal(
    getUserFacingErrorMessage('用户名已存在', '注册失败，请稍后重试'),
    '用户名已存在'
  )
})

test('errorMessage: 未知英文原文收口到页面 fallback', () => {
  assert.equal(
    getUserFacingErrorMessage(
      { message: 'temporary upstream failure' },
      '加载失败，请稍后重试'
    ),
    '加载失败，请稍后重试'
  )
})

test('errorMessage: 常见服务异常统一为可执行提示', () => {
  for (const message of [
    'invalid json response from server',
    'server error',
    'HTTP error 503',
  ]) {
    assert.equal(
      getUserFacingErrorMessage(message, '加载失败，请稍后重试'),
      '系统暂时不可用，请稍后重试'
    )
  }
})

test('errorMessage: HTTP 429 说明失败动作、恢复方式和处理责任', () => {
  const generic =
    '请求未完成：系统当前处理请求较多。请稍候重试；如持续出现，请联系系统管理员。'
  assert.equal(
    getUserFacingErrorMessage(
      {
        message: 'service unavailable due to rate limit exceeded',
        code: 429,
        httpStatus: 429,
      },
      '请求失败，请稍后重试'
    ),
    generic
  )
  assert.equal(getUserFacingErrorMessage('HTTP error 429'), generic)
  assert.equal(
    getActionErrorMessage(
      {
        message: 'service unavailable due to rate limit exceeded',
        code: 429,
        httpStatus: 429,
      },
      '加载生产领料详情'
    ),
    '加载生产领料详情未完成：系统当前处理请求较多。请稍候重试；如持续出现，请联系系统管理员。'
  )
})

test('errorMessage: 直接传入英文拒绝原因也收口到 fallback', () => {
  assert.equal(
    getUserFacingErrorMessage(
      'owner_role_key mismatch',
      '当前账号不能提交这个任务动作'
    ),
    '当前账号不能提交这个任务动作'
  )
})

test('errorMessage: 中文夹带技术字段也收口到页面 fallback', () => {
  const cases = [
    '当前账号 owner_role_key 不匹配',
    'payload 校验失败，请检查 source_id',
    'task_status_key 不允许从 done 改为 blocked',
    'finance_facts 查询失败，请联系服务端管理员',
    '当前 active revision 未加载',
    'Workflow 状态转换失败',
    '当前账号 roleKey 不匹配',
    '数量 decimal 解析失败',
    '记录仍处于 HOLD，不能变更为 SHIPPED',
    '数据库接口返回了无效响应体',
    '当前业务口径投影上下文不可用',
    '采购入库请求参数无效',
    '业务看板响应无效，请稍后重试',
    '当前浏览器无法生成安全请求标识',
    '请求信息不完整，包含不允许的字段',
    '批次参数无法通过后端运行时校验',
    '服务器返回 schema 校验失败',
    'RBAC payload 校验失败',
  ]

  for (const message of cases) {
    assert.equal(
      getUserFacingErrorMessage(message, '当前账号不能提交这个任务动作'),
      '当前账号不能提交这个任务动作'
    )
  }
})

test('业务提示拒绝夹带的机器响应和异常，保留可操作的中文、零值及正常编号', () => {
  for (const message of [
    '新增失败 {"code":42,"detail":"内部记录"}',
    '保存失败：[{"名称":"内部资料"}]',
    '新增失败\nTypeError: Cannot read properties of undefined',
    '导入失败，token=example-only',
    '新增失败：accessToken=example-only',
    '新增失败：[42,"内部记录"]',
    '保存失败 Bearer fake-credential',
    '加载失败：postgresql://example.invalid',
  ]) {
    assert.equal(getActionErrorMessage({ message }, '新增客户'), '新增客户失败，请稍后重试')
    assert.equal(getActionErrorMessage({ code: RpcErrorCode.INVALID_PARAM, message }, '提交'), DEFAULT_RPC_ERROR_MESSAGES[RpcErrorCode.INVALID_PARAM])
  }
  assert.equal(getActionErrorMessage('客户 A-012 的付款周期不能少于 0 天', '新增客户'), '客户 A-012 的付款周期不能少于 0 天')
  assert.equal(getActionErrorMessage('数量应在 [0, 20] 之间', '保存'), '数量应在 [0, 20] 之间')
})

test('errorMessage: 中文夹带内部路径或栈位置时收口到页面 fallback', () => {
  const cases = [
    '保存失败：/Users/example/projects/plush-toy-erp/server/internal/biz/order.go:88',
    '处理失败：server/internal/service/order.go:42',
    '加载失败：web/src/pages/OrdersPage.jsx',
    '保存失败：order_usecase.go:126',
    '操作失败：at submitOrder (file:///app/web/src/pages/OrdersPage.jsx:72:19)',
    '处理失败：C:\\workspace\\server\\internal\\biz\\order.go:31',
    '执行失败：goroutine 42 [running]:',
    '打开失败：node:internal/modules/cjs/loader:1228:14',
  ]

  for (const message of cases) {
    assert.equal(
      getUserFacingErrorMessage(message, '保存失败，请稍后重试'),
      '保存失败，请稍后重试'
    )
  }
})

test('errorMessage: 普通中文业务原因仍可直接显示', () => {
  for (const message of [
    '库存不足，请调整数量',
    '采购订单当前状态不能取消',
    '该批次已停用，请重新选择',
    '订单 SO-2026-07-15-001 不存在',
    '订单 PO/2026/07/15/001 已关闭',
    '交货日期 2026/07/15 早于下单日期',
    '发货时间 2026-07-15 14:30 已超过约定时间',
    '订单号 JS:20260715-001 已存在',
  ]) {
    assert.equal(
      getUserFacingErrorMessage(message, '操作失败，请稍后重试'),
      message
    )
  }
})

test('errorMessage: 登录态短英文原文收口为中文重新登录提示', () => {
  assert.equal(
    getUserFacingErrorMessage('expired', '登录失败，请稍后重试'),
    '登录已过期，请重新登录'
  )
  assert.equal(
    getUserFacingErrorMessage('token expired', '登录失败，请稍后重试'),
    '登录已过期，请重新登录'
  )
})

test('errorMessage: 动作型 helper 自动补齐标准中文兜底', () => {
  assert.equal(
    getActionErrorMessage({ message: 'temporary upstream failure' }, '登录'),
    '登录失败，请稍后重试'
  )
})

test('errorMessage: 动作型 helper 支持自定义后缀', () => {
  assert.equal(
    getActionErrorMessage({ message: 'temporary upstream failure' }, '登录', {
      suffix: '请检查账号密码',
    }),
    '登录失败，请检查账号密码'
  )
})
