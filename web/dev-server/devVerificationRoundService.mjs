import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  businessChainRuleBatch,
  inspectBusinessChainRuleResults,
} from '../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { BUSINESS_RULES } from '../../scripts/qa/lib/business-rule-catalog.mjs'
import { planChainRuleCheck } from '../../scripts/qa/business-chain-rule-check.mjs'
import {
  inspectNamedWebRuleReceipt,
  NAMED_WEB_RULE_ACTION,
  namedWebRuleReportPath,
} from '../../scripts/qa/lib/named-web-rule-contract.mjs'
import { readRPCExampleOperationEvidence } from '../../scripts/lib/rpc-contract-review-node.mjs'
import { chainAuditArtifactURL } from '../src/dev-workbench/config/devBusinessChainAudit.mjs'
import { assessRoundRunner, sameRoundRepository } from '../src/dev-workbench/config/devVerificationRounds.mjs'
import { createDevBusinessChainAuditService } from './devBusinessChainAuditPlugin.mjs'
import { createVerificationRoundStore, VerificationRoundError } from './devVerificationRoundStore.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export function createDevVerificationRoundService({ root, runner, store = createVerificationRoundStore(root) }) {
  const audit = createDevBusinessChainAuditService({ projectRoot: root })

  function read(id) {
    const round = UUID.test(id || '') ? store.read(id) : null
    if (!round) throw new VerificationRoundError('未找到此历史验证记录', 404)
    return round
  }

  async function namedRuleReceipt(operation, version) {
    if (!operation?.finishedAt) return null
    if (operation.action === NAMED_WEB_RULE_ACTION) {
      const file = path.join(root, namedWebRuleReportPath(operation.id))
      const value = inspectNamedWebRuleReceipt(
        JSON.parse(await readFile(file, 'utf8')),
        operation.testId,
        operation.id
      )
      return {
        ...value,
        sourceUnchanged: sameRoundRepository(value.repositoryBefore, value.repositoryAfter),
        tests: [value.result],
      }
    }
    if (!operation.chainKey) return null
    const batch = businessChainRuleBatch(operation.id)
    const result = await audit.artifact(batch, 'test-results.json')
    const { chain } = planChainRuleCheck(operation.chainKey)
    return inspectBusinessChainRuleResults(JSON.parse(result.bytes.toString('utf8')), {
      chain,
      rules: BUSINESS_RULES,
      repository: version.repository,
    })
  }

  async function evidence(round) {
    const named = new Map()
    const operations = new Map()
    const receipts = {}
    const rpcAttempts = []
    for (const attempt of round.attempts) {
      if (attempt.type === 'report' || attempt.type === 'audit')
        { receipts[attempt.id] = attempt.receipt }
      if (attempt.type !== 'runner') continue
      const item = attempt.definition
      const version = round.versions.find(({ number }) => number === attempt.version)
      try {
        if (!operations.has(attempt.key))
          { operations.set(
            attempt.key,
            runner.readArchivedAttempt(attempt)
          ) }
        const operation = operations.get(attempt.key)
        let results
        if (operation && item.testId) {
          if (!named.has(attempt.key))
            { named.set(
              attempt.key,
              namedRuleReceipt(operation, version).catch(() => null)
            ) }
          results = await named.get(attempt.key)
        }
        const receipt = assessRoundRunner(item, operation, version, results)
        if (operation?.finishedAt && operation.chainKey) {
          receipt.batch = businessChainRuleBatch(operation.id)
          receipt.link = chainAuditArtifactURL(receipt.batch, 'test-results.json')
        }
        if (operation?.action === 'rpc-examples' && ['passed', 'failed'].includes(receipt.status)) {
          rpcAttempts.push({ attemptId: attempt.id, operation })
        }
        receipts[attempt.id] = receipt
      } catch {
        receipts[attempt.id] = { status: 'not_proven', note: '固定执行回执未能读回，仍需核对。' }
      }
    }
    try {
      const distinct = [...new Map(rpcAttempts.map(({ operation }) => [operation.id, operation])).values()]
      const examples = readRPCExampleOperationEvidence(root, distinct)
      for (const { attemptId, operation } of rpcAttempts) {
        const result = examples.get(operation.id)
        if (result) receipts[attemptId].rpcExamples = result
      }
    } catch {
      // The bound runner result remains available when its detailed report cannot be read.
    }
    return receipts
  }

  return { list: () => store.list(), read, evidence: (id) => evidence(read(id)), close: () => store.close() }
}
