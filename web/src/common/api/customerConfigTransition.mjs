const TRANSITION_ACTIONS = new Set(['activate', 'rollback'])

function requiredString(value, label) {
  const normalized = String(value || '').trim()
  if (!normalized) {
    throw new Error(`缺少${label}，无法切换客户配置`)
  }
  return normalized
}

function assertExactKeys(value, allowedKeys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}参数无效`)
  }
  const unexpected = Object.keys(value).filter(
    (key) => !allowedKeys.includes(key)
  )
  if (unexpected.length > 0) {
    throw new Error(`${label}包含未支持参数`)
  }
}

export function buildCustomerConfigMutationPayload(action, params) {
  if (!TRANSITION_ACTIONS.has(action)) {
    throw new Error('当前客户业务设置无法切换，请刷新后重试')
  }
  const revisionKey = action === 'rollback' ? 'target_revision' : 'revision'
  const allowedKeys = [
    'customer_key',
    revisionKey,
    'expected_config_hash',
    'expected_product_version',
    'expected_active_revision',
  ]
  assertExactKeys(params, allowedKeys, '客户配置切换')
  if (!Object.hasOwn(params, 'expected_active_revision')) {
    throw new Error('缺少当前有效配置版本，无法切换客户配置')
  }
  if (typeof params.expected_active_revision !== 'string') {
    throw new Error('当前有效配置版本格式无效')
  }
  return {
    customer_key: requiredString(params.customer_key, '客户标识'),
    [revisionKey]: requiredString(params[revisionKey], '目标配置版本'),
    expected_config_hash: requiredString(
      params.expected_config_hash,
      '配置校验摘要'
    ),
    expected_product_version: requiredString(
      params.expected_product_version,
      '产品版本'
    ),
    expected_active_revision: params.expected_active_revision.trim(),
  }
}
