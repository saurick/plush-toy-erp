import { BUSINESS_RULES } from './devBusinessRules.mjs'
import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_TESTING_ROUTE,
} from './devRoutes.mjs'
import {
  CHAIN_AUDIT_BATCH_PATTERN,
  CHAIN_AUDIT_STATES,
  CHAIN_DEFINITION_STATES,
  DEV_CHAIN_AUDIT_API,
  chainAuditArtifactURL,
  chainAuditStepKeysWithEvidence,
  validateBusinessChainReport,
} from './devBusinessChainAudit.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'
import { presentChainReport } from './devChainReadback.mjs'
import { chainStateLabels } from './devChainEvidenceLabels.mjs'
import { inspectBusinessChainRuleResults } from '../../../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'

const stateLabel = chainStateLabels(DEV_FLOW_STATE_CATALOG.flows)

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

function validChainStepIndex({ stepKeysWithEvidence = {}, chainKeys, stepStatus, stepCount, passedSteps }) {
  if (stepStatus !== undefined || stepCount !== undefined || passedSteps !== undefined) {
    if (!Object.hasOwn(CHAIN_AUDIT_STATES, stepStatus) ||
      !Number.isSafeInteger(stepCount) || !Number.isSafeInteger(passedSteps) ||
      passedSteps < 0 || passedSteps > stepCount ||
      (stepStatus === 'passed') !== (stepCount > 0 && passedSteps === stepCount)) return false
  }
  return stepKeysWithEvidence && typeof stepKeysWithEvidence === 'object' &&
    !Array.isArray(stepKeysWithEvidence) &&
    Object.entries(stepKeysWithEvidence).every(([chainKey, stepKeys]) =>
      chainKeys.includes(chainKey) && Array.isArray(stepKeys) &&
      stepKeys.every((key) => typeof key === 'string'))
}

export async function readChainAuditReport({
  batch, signal, fetchImpl = globalThis.fetch,
}) {
  if (!CHAIN_AUDIT_BATCH_PATTERN.test(batch)) throw new Error('链路批次无效')
  const value = await requestWorkbenchJson(fetchImpl, `${DEV_CHAIN_AUDIT_API}/report?${new URLSearchParams({ batch })}`, {
    signal, method: 'GET', headers: { Accept: 'application/json' },
  })
  validateBusinessChainReport(value.report)
  const comparison = value.definitionComparison
  if (comparison != null && (
    !['changed', 'unchanged', 'unverified'].includes(comparison.status) ||
    !Array.isArray(comparison.chains) ||
    comparison.chains.some((row) => !row?.key || !Object.hasOwn(CHAIN_DEFINITION_STATES, row.status) ||
      !Array.isArray(row.stepChanges) || !Array.isArray(row.unrecordedSteps)) ||
    new Set(comparison.chains.map((row) => row.key)).size !== comparison.chains.length
  )) throw new Error('业务链定义核对结果不完整')
  if (value.batch !== batch ||
    !Array.isArray(value.files) || !['historical', 'unverified', 'unknown'].includes(value.freshness)) {
    throw new Error('链路报告范围不匹配')
  }
  return { ...value, report: presentChainReport(value.report, stateLabel) }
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
