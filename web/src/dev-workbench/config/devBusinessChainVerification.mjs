import {
  buildBusinessRuleRows,
  BUSINESS_RULES,
  normalizeBusinessRuleEvidence,
  summarizeBusinessRuleStatus,
} from './devBusinessRules.mjs'
import { readIntegrationEvidence } from './devIntegration.mjs'
import {
  DEV_TESTING_COVERAGE_API_PATH,
  normalizeDevTestingCoverageEnvelope,
} from './devTesting.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_TESTING_ROUTE,
} from './devRoutes.mjs'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'
import { PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import {
  approvalConditionSummary,
  normalizeApprovalCondition,
} from '../../common/utils/approvalCondition.mjs'
import {
  CHAIN_AUDIT_BATCH_PATTERN,
  DEV_CHAIN_AUDIT_API,
  chainAuditArtifactURL,
  chainAuditStepKeysWithEvidence,
  validateBusinessChainReport,
} from './devBusinessChainAudit.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'
import { inspectBusinessChainRuleResults } from '../../../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'

const approvalKeyForProcess = {
  sales_order_acceptance: 'sales_order',
  material_supply: 'purchase_order',
  finished_goods_delivery: 'shipment_finance',
}

export function chainStepApprovalSetting(step) {
  const keys = [...new Set(step.processNodeRefs.map(({ processKey }) => approvalKeyForProcess[processKey]).filter(Boolean))]
  return keys.length === 1 ? keys[0] : undefined
}

export function approvalFromPermissionSnapshot(snapshot, approvalKey) {
  const settings = snapshot?.approval_settings
  if (snapshot?.source !== 'local_development_read_only' ||
    settings?.partial || settings?.source !== 'active_customer_config' ||
    !settings.customer_key || settings.customer_key !== snapshot.customer_key ||
    typeof settings.config_revision !== 'string' || !settings.config_revision.trim() ||
    typeof settings.config_hash !== 'string' || !settings.config_hash.trim() ||
    !Number.isFinite(Date.parse(snapshot.read_at)) || !Array.isArray(settings.items)) {
    return null
  }
  const items = settings.items.filter((item) => item?.approval_key === approvalKey)
  const [item] = items
  if (items.length !== 1 || typeof item.configured !== 'boolean' ||
    typeof item.enabled !== 'boolean' || (!item.configured && item.enabled)) return null
  const readback = {
    customerKey: settings.customer_key,
    revision: settings.config_revision,
    readAt: snapshot.read_at,
  }
  if (!item.configured) return { ...readback, policy: '未发布审批设置，新流程无法启动' }
  if (!item.enabled) return { ...readback, policy: '审批事项已停用，新流程无法启动' }

  const { condition, blocked_reasons: blockedReasons } = item
  if (!['all', 'amount'].includes(condition?.mode) ||
    typeof condition.amount !== 'string' || typeof condition.currency !== 'string') return null
  try {
    const normalized = normalizeApprovalCondition(approvalKey, condition)
    if (normalized.mode !== condition.mode || normalized.amount !== condition.amount ||
      normalized.currency !== condition.currency) return null
    const policy = normalized.mode === 'all' ? '全部人工审批' :
      `${approvalConditionSummary(approvalKey, normalized)}；同币种且严格低于门槛时免人工审批`
    return {
      ...readback,
      policy,
      noEligibleApprover: Array.isArray(blockedReasons) && blockedReasons.includes('no_eligible_approver'),
    }
  } catch {
    return null
  }
}

export function chainStepVerificationBatches(batches, chainKey, stepKey) {
  return batches.filter((batch) =>
    batch.status === 'ready' && batch.chainKeys.includes(chainKey) &&
    Object.hasOwn(batch.stepKeysWithEvidence || {}, chainKey) &&
    batch.stepKeysWithEvidence[chainKey].includes(stepKey)
  )
}

export function chainStepSourceAccessFacts(step) {
  const labels = (keys) => keys.map((key) => PermissionLabel[key]).join('、')
  const alternatives = (step.actionAccess || []).map(({ label, anyOf, required, sourcePermissions, additionalRead, condition }) => ({
    label,
    value: [
      anyOf.length > 1 ? `具备其一：${labels(anyOf)}` : labels(anyOf),
      required.length && `另需${labels(required)}`,
      sourcePermissions.length && `来源只读：${labels(sourcePermissions)}`,
      additionalRead && `${additionalRead.label}另需${PermissionLabel[additionalRead.permission]}`,
      condition,
    ].filter(Boolean).join('。'),
  }))
  const purchase = (step.sourceActionKeys || []).flatMap((key) => {
    const action = PurchaseSourceActions[key]
    const facts = [
      { label: '本岗办理权限', value: PermissionLabel[action.permission] },
      { label: '来源只读权限', value: labels(action.sourcePermissions) },
      ...(action.preparationPermissions.length
        ? [{ label: '带入前资料读取', value: labels(action.preparationPermissions) }] : []),
      { label: '采购价格与金额',
value: action.sensitivePermissions.length
        ? `需另有${labels(action.sensitivePermissions)}；来源数据不能手工绕过。`
        : '此操作不要求价格权限；无权字段由后端移除，数量与来源关联仍可带入。' },
    ]
    return step.sourceActionKeys.length > 1
      ? facts.map((fact) => ({ ...fact, label: `${action.label}：${fact.label}` }))
      : facts
  })
  return [...alternatives, ...purchase]
}

export function chainStepRuleRows(step, evidence = {}) {
  const ids = new Set(step.verificationRuleIds || [])
  const results = new Map((evidence.ruleResult?.tests || []).map((test) => [test.id, test]))
  return buildBusinessRuleRows(evidence).filter((rule) => ids.has(rule.id)).map((rule) => {
    const tests = rule.tests.map((test) => {
      const result = test.gate === 'server' && results.get(test.id)
      return result ? {
        ...test,
        status: result.status === 'missing' || evidence.ruleResult.current
          ? result.status
          : 'stale',
        executionStatus: result.status,
        evidenceStatus: result.status === 'missing' ? 'missing' : evidence.ruleResult.current ? 'current' : 'historical',
      } : test
    })
    return { ...rule, tests, status: summarizeBusinessRuleStatus(tests.map((test) => test.status)) }
  })
}

export function chainStepEvidenceLayers(step, evidence = {}, audit = null) {
  const tests = [...new Map(chainStepRuleRows(step, evidence).flatMap((rule) => rule.tests).map((test) => [test.id, test])).values()]
  const layer = (key, label, gate, source, time) => {
    const selected = tests.filter((test) => test.gate === gate)
    return { key,
label,
status: summarizeBusinessRuleStatus(selected.map((test) => test.status)),
      count: selected.length,
source: selected.length ? source : '本动作尚未登记此层检查',
time }
  }
  const coverageSource = evidence.reportReadStatus === 'failed' ? '覆盖报告读取失败'
    : evidence.reportCurrent ? '当前工作区覆盖报告' : evidence.report ? '历史覆盖报告' : '暂无覆盖报告'
  const layers = [
    layer('server', '后端规则', 'server', evidence.ruleResult ? evidence.ruleResult.current ? '所选批次的后端规则检查' : '历史链路规则检查'
        : coverageSource, evidence.ruleResult?.generatedAt || evidence.report?.generatedAt),
  ]
  if (tests.some((test) => test.gate === 'web')) {
    layers.push(layer('web', '前端合同', 'web', coverageSource, evidence.report?.generatedAt))
  }
  layers.push(layer('postgres', '真实数据库', 'postgres', evidence.evidence?.current ? '匹配受测版本的数据库回执'
      : evidence.evidence?.run ? '历史数据库回执' : evidence.databaseReadStatus === 'failed' ? '数据库回执读取失败' : '暂无数据库回执', evidence.evidence?.run?.finishedAt))
  const observed = audit?.files?.some((file) => file.path === 'test-results.json') ? null :
    audit?.report?.chains.find((chain) => chain.key === audit.chainKey)?.steps.find((row) => row.key === step.key)
  layers.push({
    key: 'chain',
label: '链路实测',
    status: observed && !['not_proven', 'not_run'].includes(observed.status) ? 'stale' : 'missing',
    source: observed ? audit.freshness === 'historical' ? '历史批次，不计入本次' : '批次未证明完整工作区一致'
      : audit?.files?.some((file) => file.path === 'test-results.json') ? '所选批次未执行链路实测' : '暂无所选动作的实测回执',
    time: audit?.report?.generatedAt,
    observed,
  })
  return layers
}

export function findChainAcceptanceScenario(chainKey, kind) {
  return DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === chainKey)
    ?.acceptanceScenarios.find((scenario) => scenario.kind === kind)
}

export function chainStepAuditURL(chainKey, stepKey, batch = '', scenarioKind = '', stepFocus = '') {
  const query = new URLSearchParams({ chain: chainKey })
  if (stepKey) query.set('step', stepKey)
  if (scenarioKind) query.set('scenario', scenarioKind)
  if (stepFocus) query.set('stepFocus', stepFocus)
  if (batch) {
    if (!CHAIN_AUDIT_BATCH_PATTERN.test(batch)) throw new Error('链路批次无效')
    query.set('batch', batch)
  }
  return `${DEV_BUSINESS_CHAIN_AUDIT_ROUTE}?${query}`
}

export function chainScenarioStepAuditLink(audit, chainKey, stepKey, scenarioKind = '') {
  const record = audit?.report.chains.find(({ key }) => key === chainKey)?.steps.find(({ key }) => key === stepKey)
  return { record, to: chainStepAuditURL(chainKey, stepKey, record ? audit.batch : '', scenarioKind) }
}

export function chainRuleTestingURL(ruleId) {
  return `${DEV_TESTING_ROUTE}?${new URLSearchParams({ view: 'coverage', coverage: 'rules', rule: ruleId })}`
}

export async function readChainVerificationBatches({ signal, fetchImpl = globalThis.fetch } = {}) {
  const value = await requestWorkbenchJson(fetchImpl, DEV_CHAIN_AUDIT_API, {
    signal, method: 'GET', headers: { Accept: 'application/json' },
  })
  if (!Array.isArray(value.batches) || value.batches.length > 200 ||
    value.batches.some((batch) => !CHAIN_AUDIT_BATCH_PATTERN.test(batch.id) ||
      !['ready', 'invalid'].includes(batch.status) ||
      (batch.status === 'ready' && (!Array.isArray(batch.chainKeys) || !batch.chainKeys.every((key) => typeof key === 'string') ||
        !Number.isFinite(Date.parse(batch.generatedAt)) || !validChainStepIndex(batch))))) {
    throw new Error('invalid chain report index')
  }
  return value.batches
}

function validChainStepIndex({ stepKeysWithEvidence = {}, chainKeys }) {
  return stepKeysWithEvidence && typeof stepKeysWithEvidence === 'object' &&
    !Array.isArray(stepKeysWithEvidence) &&
    Object.entries(stepKeysWithEvidence).every(([chainKey, stepKeys]) =>
      chainKeys.includes(chainKey) && Array.isArray(stepKeys) &&
      stepKeys.every((key) => typeof key === 'string'))
}

// Reports retain their existing identity and count checks. Reading a step
// never runs a test or promotes a historical result to current evidence.
export async function readChainVerificationEvidence({
  signal,
  fetchImpl = globalThis.fetch,
} = {}) {
  const [coverage, database, audits] = await Promise.allSettled([
    (async () => {
      const response = await fetchImpl(DEV_TESTING_COVERAGE_API_PATH, {
        signal,
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
      const value = normalizeDevTestingCoverageEnvelope(await response.json(), {
        httpStatus: response.status,
      })
      if (value.status === 'failed') throw new Error('coverage unavailable')
      return value
    })(),
    readIntegrationEvidence({ signal, fetchImpl }).then(
      normalizeBusinessRuleEvidence
    ),
    readChainVerificationBatches({ signal, fetchImpl }),
  ])
  return {
    report: coverage.status === 'fulfilled' ? coverage.value.report : null,
    reportCurrent:
      coverage.status === 'fulfilled' && coverage.value.status === 'current',
    reportReadStatus: coverage.status === 'fulfilled' ? 'ready' : 'failed',
    evidence: database.status === 'fulfilled' ? database.value : null,
    databaseReadStatus: database.status === 'fulfilled' ? 'ready' : 'failed',
    batches: audits.status === 'fulfilled' ? audits.value : [],
    batchesLoaded: audits.status === 'fulfilled',
    errors: [
      ...(coverage.status === 'rejected' ? ['普通测试报告读取失败'] : []),
      ...(database.status === 'rejected' ? ['数据库测试证据读取失败'] : []),
      ...(audits.status === 'rejected' ? ['链路报告目录读取失败'] : []),
    ],
  }
}

export async function readChainAuditReport({
  batch, signal, fetchImpl = globalThis.fetch,
}) {
  if (!CHAIN_AUDIT_BATCH_PATTERN.test(batch)) throw new Error('链路批次无效')
  const value = await requestWorkbenchJson(fetchImpl, `${DEV_CHAIN_AUDIT_API}/report?${new URLSearchParams({ batch })}`, {
    signal, method: 'GET', headers: { Accept: 'application/json' },
  })
  validateBusinessChainReport(value.report)
  if (value.batch !== batch ||
    !Array.isArray(value.files) || !['historical', 'unverified', 'unknown'].includes(value.freshness)) {
    throw new Error('链路报告范围不匹配')
  }
  return value
}

export async function readChainVerificationBatch({
  batch, chain, stepKey, signal, fetchImpl = globalThis.fetch,
}) {
  const value = await readChainAuditReport({ batch, signal, fetchImpl })
  if (!value.report.chains.some((row) => row.key === chain.key)) {
    throw new Error('链路报告范围不匹配')
  }
  if (stepKey && !chainAuditStepKeysWithEvidence(value.report, value.files)[chain.key]?.includes(stepKey)) {
    throw new Error('本批次没有此动作的验证证据')
  }
  const result = { audit: { ...value, chainKey: chain.key }, ruleResult: null, error: '' }
  if (value.files.some((file) => file.path === 'test-results.json')) {
    let tests
    try {
      tests = await requestWorkbenchJson(fetchImpl, chainAuditArtifactURL(batch, 'test-results.json'), {
        signal, method: 'GET', headers: { Accept: 'application/json' },
      })
      if (tests.repositoryBefore?.commit !== value.report.scope.sourceCommit) throw new Error('source mismatch')
      result.ruleResult = inspectBusinessChainRuleResults(tests, {
        chain, rules: BUSINESS_RULES, repository: value.currentRepository,
      })
    } catch {
      signal?.throwIfAborted()
      if (/^[a-f0-9]{64}$/u.test(tests?.repositoryBefore?.fingerprint || '') &&
        (value.freshness === 'historical' || tests.repositoryBefore.fingerprint !== value.currentRepository?.fingerprint)) {
        result.warning = '该批次的规则关联与当前目录不同，保留原报告，本次仍需验证'
      } else {
        result.error = '具名规则结果的关联或计数不完整，不能作为本次通过证据'
      }
    }
  }
  return result
}
