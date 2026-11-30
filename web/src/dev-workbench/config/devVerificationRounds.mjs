import { NAMED_WEB_RULE_ACTION } from '../../../../scripts/qa/lib/named-web-rule-contract.mjs'
import { isDevTestingOperationActive } from './devTestingOperation.mjs'

export const ROUND_RESULTS = {
  missing: { label: '待执行' },
  running: { label: '执行中', color: 'processing' },
  passed: { label: '已通过', color: 'success' },
  failed: { label: '未通过', color: 'error' },
  blocked: { label: '受阻', color: 'warning' },
  skipped: { label: '已跳过' },
  stale: { label: '待复验', color: 'warning' },
  not_proven: { label: '结果待核对', color: 'warning' },
}
export function validRoundRepository(repository) {
  return (
    /^[0-9a-f]{40,64}$/u.test(repository?.commit || '') &&
    /^[0-9a-f]{64}$/u.test(repository?.fingerprint || '') &&
    typeof repository?.dirty === 'boolean'
  )
}

export function sameRoundRepository(left, right) {
  return (
    validRoundRepository(left) &&
    validRoundRepository(right) &&
    left.commit === right.commit &&
    left.fingerprint === right.fingerprint &&
    left.dirty === right.dirty
  )
}

export function assessRoundRunner(item, operation, version, named) {
  const { action, chainKey, testId } = item.runner || {}
  if (!operation)
    { return { status: 'not_proven', note: '未找到这次执行的原回执。' } }
  const receipt = {
    operationId: operation.id,
    at: operation.finishedAt || operation.updatedAt,
    repository: operation.repository,
    note: operation.message,
  }
  if (
    operation.action !== action ||
    operation.chainKey !== chainKey ||
    (action === NAMED_WEB_RULE_ACTION && operation.testId !== testId) ||
    !sameRoundRepository(operation.repository, version.repository)
  ) {
    return { ...receipt, status: 'stale', note: '回执的执行范围、时间或源码身份与本次候选不一致。' }
  }
  if (isDevTestingOperationActive(operation)) return { ...receipt, status: 'running' }
  if (operation.status === 'not_proven' || operation.status === 'blocked')
    { return { ...receipt, status: operation.status } }
  if (testId) {
    const test = named?.tests.find((entry) => entry.id === testId)
    if (
      !named?.sourceUnchanged ||
      !sameRoundRepository(named.repositoryBefore, version.repository) ||
      !test ||
      test.status === 'missing' ||
      (action === NAMED_WEB_RULE_ACTION &&
        test.status === 'passed' &&
        operation.status !== 'completed')
    ) {
      return {
        ...receipt,
        status: 'not_proven',
        note: '此具名用例缺少同候选的真实断言，已保留原执行回执。',
      }
    }
    return {
      ...receipt,
      status: test.status,
      counts: test.counts,
      note: `${item.title} · ${ROUND_RESULTS[test.status].label}`,
    }
  }
  return {
    ...receipt,
    status:
      operation.status === 'completed' && operation.outcome === 'passed' && operation.exitCode === 0
        ? 'passed'
        : 'failed',
  }
}
