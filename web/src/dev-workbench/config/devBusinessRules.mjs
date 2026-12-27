import {
  BUSINESS_RULES,
  BUSINESS_RULE_CATEGORIES,
  BUSINESS_RULE_DIAGRAMS,
  businessTestKey,
  businessRuleTests,
} from '../../../../scripts/qa/lib/business-rule-catalog.mjs'
import { validateBusinessConsistencyEvidence } from '../../../../scripts/qa/lib/business-consistency-evidence.mjs'

export { BUSINESS_RULES, BUSINESS_RULE_CATEGORIES, BUSINESS_RULE_DIAGRAMS, businessTestKey }
export const BUSINESS_RULE_GATE_LABELS = Object.freeze({
  server: 'Go 后端单元与合同',
  web: 'Node.js 前端回归',
  postgres: '隔离 PostgreSQL',
})

export function normalizeBusinessRuleEvidence(value) {
  const ids = new Set(businessRuleTests('postgres').map(businessTestKey))
  if (!Array.isArray(value?.ruleTests) || value.ruleTests.length > 2000 ||
    (value.current !== undefined && typeof value.current !== 'boolean') ||
    (value.current !== false && value.ruleTests.length !== ids.size)) {
    throw new Error('关键场景证据不完整')
  }
  const seen = new Set()
  for (const entry of value.ruleTests) {
    if (
      seen.has(entry.id) ||
      !/^server\/internal\/(?:biz|data|service|server):Test[A-Za-z0-9_]+$/u.test(entry.id) ||
      (value.current !== false && !ids.delete(entry.id)) ||
      !['passed', 'failed', 'skipped', 'missing'].includes(entry.status)
    ) {
      throw new Error('关键场景证据无效')
    }
    seen.add(entry.id)
    if (
      entry.status === 'passed' &&
      (!Number.isInteger(entry.counts?.executed) ||
        entry.counts.executed < 1 ||
        entry.counts.passed !== entry.counts.executed ||
        entry.counts.failed !== 0 ||
        entry.counts.skipped !== 0)
    ) {
      throw new Error('关键场景执行数不完整')
    }
  }
  return value
}

export const BUSINESS_RULE_STATUS = Object.freeze({
  passed: ['用例通过', 'green'],
  failed: ['用例失败', 'red'],
  blocked: ['验证受阻', 'gold'],
  skipped: ['已跳过', 'gold'],
  stale: ['历史证据', 'gold'],
  pending: ['待核对', 'default'],
  unavailable: ['读取失败', 'default'],
  missing: ['未验证', 'default'],
})

export function summarizeBusinessRuleStatus(statuses) {
  return (
    ['pending', 'unavailable', 'failed', 'blocked', 'skipped', 'missing', 'stale'].find((status) =>
      statuses.includes(status)
    ) ||
    (statuses.length > 0 && statuses.every((status) => status === 'passed')
      ? 'passed'
      : 'missing')
  )
}

export const CASE_RESULTS = Object.freeze([
  { key: 'passed', label: '当前通过' },
  { key: 'issue', label: '失败或受阻' },
  { key: 'history', label: '仅历史' },
  { key: 'missing', label: '缺少证据' },
  { key: 'pending', label: '读取中' },
  { key: 'unavailable', label: '读取失败' },
])

export function caseResult(status) {
  if (status === 'stale') return 'history'
  if (['failed', 'blocked', 'skipped'].includes(status)) return 'issue'
  return ['passed', 'pending', 'unavailable'].includes(status) ? status : 'missing'
}

// 同一断言可对应多条业务规则。跨组统计按登记键去重，不能把历史通过计入本次。
export function summarizeCaseResults(rows) {
  const unique = new Map(rows.flatMap((row) => row.tests.map((item) => [item.id, caseResult(item.status)])))
  const counts = Object.fromEntries(CASE_RESULTS.map(({ key }) => [key, 0]))
  for (const state of unique.values()) counts[state] += 1
  return { total: unique.size, counts }
}

export function parseBusinessRuleSearch(params) {
  const value = (key) =>
    params.getAll(key).length === 1 ? params.get(key) : ''
  return {
    category: BUSINESS_RULE_CATEGORIES.some(
      (entry) => entry.value === value('ruleCategory')
    )
      ? value('ruleCategory')
      : '',
    query: (value('ruleQuery') || '').trim().slice(0, 120),
    rule: BUSINESS_RULES.some((entry) => entry.id === value('rule'))
      ? value('rule')
      : '',
  }
}

export function buildBusinessRuleRows({
  report,
  reportCurrent = false,
  evidence,
  reportReadStatus = 'ready',
  databaseReadStatus = 'ready',
} = {}) {
  const unitScenarios = (report?.businessCoverage?.domains || []).flatMap(
    (entry) => entry.scenarios || []
  )
  const databaseTests = new Map(
    (evidence?.ruleTests || []).map((entry) => [entry.id, entry])
  )
  let consistency = null
  try {
    consistency = validateBusinessConsistencyEvidence(
      report?.businessConsistency
    )
  } catch {
    /* Unproven evidence remains missing. */
  }
  const consistencyTests = new Map(
    (consistency?.tests || []).map((entry) => [entry.id, entry])
  )
  return BUSINESS_RULES.map((rule) => {
    const tests = rule.tests.map((test) => {
      const readStatus = test.gate === 'postgres' ? databaseReadStatus : reportReadStatus
      const id = businessTestKey(test)
      if (readStatus === 'pending') return { ...test, id, status: 'pending', executionStatus: 'pending', evidenceStatus: 'pending' }
      let status = 'missing'
      let executionStatus = 'missing'
      const fastMatch = consistencyTests.get(id)
      if (test.gate !== 'postgres' && fastMatch) {
        status = fastMatch.status
        executionStatus = status
        if (
          status !== 'missing' &&
          (!reportCurrent || readStatus === 'failed' || consistency.current !== true)
        )
          { status = 'stale' }
        if (status === 'passed' && consistency.status !== 'passed')
          { status = 'blocked' }
      } else if (test.gate === 'server') {
        const match = unitScenarios.find(
          (entry) =>
            entry.package === test.package &&
            entry.matchedTests?.some(
              (name) => name === test.name || name.startsWith(`${test.name}/`)
            )
        )
        if (match) {
          status = BUSINESS_RULE_STATUS[match.status] ? match.status : 'missing'
          executionStatus = status
          if (status !== 'missing' && (!reportCurrent || readStatus === 'failed')) status = 'stale'
        }
      } else if (test.gate === 'postgres') {
        const match = databaseTests.get(id)
        if (match && BUSINESS_RULE_STATUS[match.status]) {
          status = match.status
          if (
            status === 'passed' &&
            (!Number.isInteger(match.counts?.executed) ||
              match.counts.executed < 1 ||
              match.counts.passed !== match.counts.executed ||
              match.counts.failed !== 0 ||
              match.counts.skipped !== 0)
          ) {
            status = 'missing'
          }
          executionStatus = status
          if (status !== 'missing' && (readStatus === 'failed' || evidence.current !== true)) {
            status = 'stale'
          }
          if (
            status === 'passed' &&
            (evidence.run?.cleanupComplete !== true ||
              evidence.run?.status !== 'passed')
          ) {
            status = 'blocked'
          }
        }
      }
      if (readStatus === 'failed' && status === 'missing') return { ...test, id, status: 'unavailable', executionStatus: 'unavailable', evidenceStatus: 'unavailable' }
      const evidenceStatus = status === 'stale' ? 'historical'
        : status === 'missing' ? 'missing'
          : status === 'blocked' && executionStatus === 'passed' ? 'incomplete' : 'current'
      return {
        ...test,
        id,
        status,
        executionStatus: executionStatus === 'stale' ? 'missing' : executionStatus,
        evidenceStatus,
      }
    })
    return {
      ...rule,
      tests,
      status: summarizeBusinessRuleStatus(tests.map((entry) => entry.status)),
    }
  })
}

export function filterBusinessRuleRows(
  rows,
  { category = '', query = '' } = {}
) {
  const keyword = query.trim().toLocaleLowerCase()
  return rows.filter(
    (entry) =>
      (!category || entry.category === category) &&
      (!keyword ||
        [
          entry.id,
          entry.label,
          entry.standard,
          entry.domain,
          ...entry.tests.map((test) => test.name),
        ]
          .join(' ')
          .toLocaleLowerCase()
          .includes(keyword))
  )
}
