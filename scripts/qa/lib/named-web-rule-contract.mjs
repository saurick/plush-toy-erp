import { businessRuleTests, businessTestKey } from './business-rule-catalog.mjs'

export const NAMED_WEB_RULE_ACTION = 'named-web'

export function validateNamedWebRuleId(testId) {
  if (
    typeof testId !== 'string' ||
    !testId.startsWith('web/src/') ||
    testId.length > 500 ||
    /[\u0000-\u001f\u007f]/u.test(testId)
  ) {
    throw new Error('Web 具名测试标识无效')
  }
  return testId
}

export function requireNamedWebRule(testId) {
  validateNamedWebRuleId(testId)
  const test = businessRuleTests('web').find((entry) => businessTestKey(entry) === testId)
  if (!test) throw new Error('Web 具名测试未登记')
  return test
}

export function namedWebRuleReportPath(operationId) {
  if (!/^[0-9a-f-]{36}$/u.test(operationId || '')) throw new Error('Web 验证操作标识无效')
  return `output/dev-workbench/receipts/named-web-${operationId}.json`
}

export function inspectNamedWebRuleReceipt(value, testId, operationId) {
  const { counts, status } = value?.result || {}
  if (
    value?.kind !== 'plush.named-web-rule-receipt/v1' ||
    value.operationId !== operationId ||
    value.result?.id !== testId ||
    !Number.isFinite(Date.parse(value.finishedAt)) ||
    !['passed', 'failed', 'skipped', 'missing', 'not_proven'].includes(status) ||
    !['executed', 'passed', 'failed', 'skipped'].every(
      (key) => Number.isSafeInteger(counts?.[key]) && counts[key] >= 0
    ) ||
    counts.executed !== counts.passed + counts.failed + counts.skipped ||
    (status === 'passed' && (counts.executed < 1 || counts.passed !== counts.executed))
  ) {
    throw new Error('Web 具名回执身份或断言计数不完整')
  }
  return value
}
