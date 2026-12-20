import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import {
  businessRuleTests,
  businessTestKey,
} from '../../../../scripts/qa/lib/business-rule-catalog.mjs'
import {
  chainScenarioStepAuditLink,
  chainStepAuditURL,
  findChainAcceptanceScenario,
  chainStepRuleRows,
  chainStepEvidenceLayers,
  chainStepSourceAccessFacts,
  chainStepVerificationBatches,
  approvalFromPermissionSnapshot,
  chainStepApprovalSetting,
  readChainVerificationBatch,
  readChainVerificationEvidence,
} from './devBusinessChainVerification.mjs'
import {
  buildChainRuleCheckReport,
  planChainRuleCheck,
} from '../../../../scripts/qa/business-chain-rule-check.mjs'
import { filterChainAuditSteps, findChainAuditScenario } from './devBusinessChainAudit.mjs'
import { describeBusinessChainActionContext } from './devBusinessChainActionContext.mjs'

const chain = catalog.businessChains.find(
  (entry) => entry.key === 'purchase_to_inventory'
)

test('scenario evidence links pin a batch only for its matching chain and step', () => {
  const record = { key: 'stock-step', statusLabel: '通过' }
  const audit = { batch: 'purchase-batch', report: { chains: [{ key: 'purchase', steps: [record] }] } }
  const link = chainScenarioStepAuditLink(audit, 'purchase', record.key)
  assert.equal(link.record, record)
  assert.equal(new URL(link.to, 'http://localhost').searchParams.get('batch'), audit.batch)
  for (const [chainKey, step] of [['sales', record.key], ['purchase', 'other-step']]) {
    const unmatched = chainScenarioStepAuditLink(audit, chainKey, step)
    const params = new URL(unmatched.to, 'http://localhost').searchParams
    assert.equal(params.get('chain'), chainKey)
    assert.equal(params.get('step'), step)
    assert.equal(params.has('batch'), false)
    assert.equal(unmatched.record, undefined)
  }
})

test('每条业务链的动作投影都有输入和产出，精确交接只能指向已登记对象', () => {
  const dictionary = new Map()
  for (const businessChain of catalog.businessChains) {
    for (const step of businessChain.steps) {
      const context = describeBusinessChainActionContext(catalog, businessChain, step)
      assert(context.input.kind && context.output.kind, step.key)
      assert(context.scenarios.length, step.key)
      assert(context.upstream.every(({ step: item }) => item.toNodeKey === step.fromNodeKey))
      assert(context.downstream.every(({ step: item }) => item.fromNodeKey === step.toNodeKey))
      for (const endpoint of [context.input, context.output]) {
        for (const table of endpoint.tables) {
          if (!dictionary.has(table.document)) {
            dictionary.set(table.document, readFileSync(new URL(`../../../../${table.document}`, import.meta.url), 'utf8'))
          }
          assert(dictionary.get(table.document).includes(`id="${table.anchor}"`), table.name)
        }
      }
    }
  }
  const inbound = chain.steps.find(({ toNodeKey }) => toNodeKey === 'purchase_lot')
  const { handoffs } = describeBusinessChainActionContext(catalog, chain, inbound)
  assert(handoffs.some(({ destination }) => destination.chainKey === 'production_to_inventory' &&
    destination.nodeKey === 'production_preparation'))
  assert(handoffs.some(({ layer, destination }) => layer === 'correction' && destination.nodeKey === 'posted_purchase_receipt'))
  assert(handoffs.every(({ edge }) => edge.fromChainKey !== 'inventory_adjustment'))
})

test('同一对象只有状态或登记调度成立才能直接衔接', () => {
  const context = (chainKey, key) => {
    const selectedChain = catalog.businessChains.find((item) => item.key === chainKey)
    return describeBusinessChainActionContext(catalog, selectedChain, selectedChain.steps.find((item) => item.key === key))
  }
  const transfer = context('inventory_adjustment', 'inventory_operation:posts_fact:adjusted_inventory_lot')
  assert.equal(transfer.upstream.length, 2)
  assert(transfer.upstream.every(({ status }) => status === 'incompatible'))
  const submit = context('purchase_to_inventory', 'purchase_order:starts_process:purchase_approval')
  assert.equal(submit.downstream.find(({ step }) => step.toNodeKey === 'purchase_receipt').status, 'incompatible')
  assert.equal(submit.downstream.find(({ step }) => step.toNodeKey === 'purchase_task').status, 'scheduled')
  const receivable = context('delivery_to_settlement', 'shipped:creates_fact_draft:receivable_draft')
  assert.equal(receivable.upstream.find(({ step }) => step.toNodeKey === 'shipped').status, 'compatible')
  const purchasePayable = context('purchase_to_inventory', 'purchase_lot:creates_fact_draft:purchase_payable_draft')
  assert.equal(purchasePayable.upstream.find(({ step }) => step.key === 'purchase_accepted:posts_fact:purchase_lot').status, 'compatible')
})

test('校验已有对象的三条状态相符关系只可引用，不能当成上游产出', () => {
  const dependencies = [
    ['sales_to_production', 'sales_acceptance:requires:effective_bom', 'effective_bom:calls_domain_command:material_request'],
    ['sales_to_production', 'sales_acceptance:requires:effective_bom', 'effective_bom:creates_source:production_order'],
    ['production_to_inventory', 'released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution'],
  ]
  for (const [chainKey, requirementKey, followerKey] of dependencies) {
    const businessChain = catalog.businessChains.find(({ key }) => key === chainKey)
    const requirement = businessChain.steps.find(({ key }) => key === requirementKey)
    const follower = businessChain.steps.find(({ key }) => key === followerKey)
    const outgoing = describeBusinessChainActionContext(catalog, businessChain, requirement).downstream
    const incoming = describeBusinessChainActionContext(catalog, businessChain, follower).upstream
    assert.equal(outgoing.find(({ step }) => step.key === followerKey).status, 'related', followerKey)
    assert.equal(incoming.find(({ step }) => step.key === requirementKey).status, 'related', requirementKey)
  }
})

test('采购审批只展示登记开发库已生效的同一客户政策', () => {
  const item = {
    approval_key: 'purchase_order',
    configured: true,
    enabled: true,
    condition: { mode: 'amount', amount: '10000', currency: 'CNY' },
  }
  const snapshot = {
    source: 'local_development_read_only',
    customer_key: 'demo',
    read_at: '2026-11-30T00:00:00Z',
    approval_settings: {
      source: 'active_customer_config',
      customer_key: 'demo',
      config_revision: 'demo-20261130',
      config_hash: 'a'.repeat(64),
      items: [item],
    },
  }
  const read = (patch) => approvalFromPermissionSnapshot({
    ...snapshot,
    approval_settings: { ...snapshot.approval_settings, ...patch },
  }, 'purchase_order')
  assert.match(read({}).policy, /CNY 10,000 起需审批.*严格低于门槛时免人工审批/u)
  assert.equal(read({}).revision, 'demo-20261130')
  assert.equal(read({ items: [{ ...item, condition: { mode: 'all', amount: '', currency: '' } }] }).policy, '全部人工审批')
  assert.equal(read({ items: [{ ...item, enabled: false }] }).policy, '审批事项已停用，新流程无法启动')
  assert.equal(read({ items: [{ ...item, enabled: false, configured: false }] }).policy, '未发布审批设置，新流程无法启动')
  for (const patch of [
    { partial: true },
    { source: 'approval_settings_preview' },
    { customer_key: 'other' },
    { config_hash: '' },
    { items: [item, item] },
    { items: [{ ...item, condition: undefined }] },
    { items: [{ ...item, condition: { ...item.condition, amount: '0' } }] },
  ]) assert.equal(read(patch), null)
})

test('只有销售、采购与出货财务三个注册流程链接客户审批读回', () => {
  const settings = new Set(catalog.businessChains.flatMap(({ steps }) => steps.map(chainStepApprovalSetting)).filter(Boolean))
  assert.deepEqual(settings, new Set(['sales_order', 'purchase_order', 'shipment_finance']))
  const fixed = catalog.businessChains.filter(({ key }) =>
    ['inventory_adjustment', 'production_exception', 'finance_payment_and_reversal'].includes(key))
  assert(fixed.flatMap(({ steps }) => steps).every((step) => chainStepApprovalSetting(step) === undefined))
})

function ruleBatchFixture() {
  const plan = planChainRuleCheck('production_exception')
  const repository = { commit: 'a'.repeat(40), dirty: true, fingerprint: 'b'.repeat(64) }
  const value = buildChainRuleCheckReport({
    plan,
repositoryBefore: repository,
repositoryAfter: repository,
    generatedAt: '2026-11-03T00:00:00.000Z',
    runs: plan.commands.map((command) => ({
      ...command,
status: 0,
      stdout: plan.tests.filter((test) => test.gate === 'server' && command.args.includes(`./${test.package.slice('server/'.length)}`))
        .flatMap((test) => ['run', 'pass'].map((Action) => JSON.stringify({ Package: test.package, Test: test.name, Action }))).join('\n'),
    })),
  })
  return {
    plan,
results: value.results,
    envelope: { batch: 'rules-fixture',
report: value.report,
      currentRepository: repository,
freshness: 'unverified',
      files: [{ path: 'test-results.json' }] },
  }
}

test('具名规则报告核对工作区指纹，单层通过不提升数据库或链路实测', async () => {
  const fixture = ruleBatchFixture()
  const read = (envelope, results) => readChainVerificationBatch({
    batch: 'rules-fixture',
chain: fixture.plan.chain,
    fetchImpl: async (url) => ({ ok: true, json: async () => url.includes('/report?') ? envelope : results }),
  })
  const value = await read(fixture.envelope, fixture.results)
  assert.equal(value.ruleResult.current, true)
  const step = fixture.plan.chain.steps[5]
  const layers = chainStepEvidenceLayers(step, { ruleResult: value.ruleResult }, value.audit)
  assert.equal(layers.find((layer) => layer.key === 'server').status, 'passed')
  assert.equal(layers.find((layer) => layer.key === 'postgres').status, 'missing')
  assert.equal(layers.find((layer) => layer.key === 'chain').status, 'missing')
  assert.equal(layers.find((layer) => layer.key === 'chain').source, '所选批次未执行链路实测')
  assert.equal(layers.find((layer) => layer.key === 'chain').observed, null)
  const historical = await read({ ...fixture.envelope,
currentRepository: {
    ...fixture.envelope.currentRepository, fingerprint: 'c'.repeat(64),
  } }, fixture.results)
  assert.equal(historical.ruleResult.current, false)
  assert.equal(chainStepEvidenceLayers(step, { ruleResult: historical.ruleResult })[0].status, 'stale')
  const invalid = structuredClone(fixture.results)
  invalid.tests.find((test) => test.status === 'passed').counts.executed = 0
  const rejected = await read(fixture.envelope, invalid)
  assert.equal(rejected.ruleResult, null)
  assert.match(rejected.error, /计数不完整/u)
})

test('本动作只列具名关联批次，报告读回再次核对动作和附件范围', async () => {
  const fixture = ruleBatchFixture()
  const matchedKey = fixture.plan.chain.steps[0].key
  const index = {
    id: 'rules-fixture',
    status: 'ready',
    chainKeys: [fixture.plan.chain.key],
    stepKeysWithEvidence: { [fixture.plan.chain.key]: [matchedKey] },
  }
  const batches = [index, { ...index, id: 'old', stepKeysWithEvidence: undefined }]
  assert.deepEqual(chainStepVerificationBatches(batches, fixture.plan.chain.key, matchedKey), [index])
  assert.deepEqual(chainStepVerificationBatches(batches, fixture.plan.chain.key, 'other-step'), [])
  const read = (stepKey) => readChainVerificationBatch({
    batch: 'rules-fixture',
    chain: fixture.plan.chain,
    stepKey,
    fetchImpl: async (url) => ({ ok: true, json: async () => url.includes('/report?') ? fixture.envelope : fixture.results }),
  })
  assert.equal((await read(matchedKey)).ruleResult.current, true)
  await assert.rejects(() => read('other-step'), /本批次没有此动作的验证证据/u)
})

test('历史记录关联变化仍可阅读原报告，跨链记录不能借相同名称套用', async () => {
  const fixture = ruleBatchFixture()
  const old = structuredClone(fixture.results)
  old.steps[0].testIds = []
  const value = await readChainVerificationBatch({
    batch: 'rules-fixture',
chain: fixture.plan.chain,
    fetchImpl: async (url) => ({ ok: true,
json: async () => url.includes('/report?')
      ? { ...fixture.envelope, freshness: 'historical' } : old }),
  })
  assert(value.audit)
  assert.equal(value.ruleResult, null)
  assert.match(value.warning, /当前目录不同/u)
  await assert.rejects(() => readChainVerificationBatch({
    batch: 'rules-fixture',
chain,
    fetchImpl: async () => ({ ok: true, json: async () => fixture.envelope }),
  }), /范围不匹配/u)
})
const database = (current = true) => ({
  kind: 'plush.integration-evidence',
  current,
  scenarios: [],
  run: {
    status: 'passed',
    cleanupComplete: true,
    receipt: 'output/dev-workbench/database/ci-test.json',
  },
  ruleTests: businessRuleTests('postgres').map((test) => ({
    id: businessTestKey(test),
    status: 'passed',
    counts: { executed: 1, passed: 1, failed: 0, skipped: 0 },
  })),
})

test('采购交接展示同源的来源只读与商业字段要求', () => {
  const receipt = chain.steps.find((step) => step.key === 'purchase_approval:creates_fact_draft:purchase_receipt')
  const payable = chain.steps.find((step) => step.toNodeKey === 'purchase_payable_draft')
  const receiptFacts = chainStepSourceAccessFacts(receipt)
  assert(receiptFacts.some((row) => row.label === '来源只读权限' && row.value === '查看采购'))
  assert(receiptFacts.some((row) => row.label === '采购价格与金额' && row.value.includes('不要求价格权限')))
  assert(chainStepSourceAccessFacts(payable).some((row) => row.label === '采购价格与金额' && row.value.includes('查看采购商业字段')))
  assert.deepEqual(chainStepSourceAccessFacts({}), [])
})

test('采购退货调整及不合格处置的导入入口同源展示权限与规则', () => {
  const steps = catalog.businessChains.flatMap((entry) => entry.steps)
  for (const key of ['receiptReturn', 'receiptAdjustment', 'qualityReturn', 'rejectionDisposition']) {
    const step = steps.find((entry) => entry.sourceActionKeys.includes(key))
    assert(step, key)
    assert(step.verificationRuleIds.includes('purchase-source-permissions'))
    assert(chainStepSourceAccessFacts(step).some((row) => row.label.endsWith('来源只读权限') && row.value.includes('查看采购入库')))
    assert(step.resultStateRefs.some((ref) => ref.stateKey === 'DRAFT'))
    assert(!step.stateTransitionRefs.some((ref) => ref.transitionKey === 'DRAFT->POSTED'))
  }
})

test('采购每个交接均绑定真实规则，质检、入库和应付独立转换', () => {
  for (const step of chain.steps) {
    assert(step.verificationRuleIds.length > 0, step.key)
    assert(
      step.verificationRuleIds.every((id) =>
        BUSINESS_RULES.some((rule) => rule.id === id)
      )
    )
    assert.equal(step.allowsActionExecution, false)
  }
  const quality = chain.steps.find(
    (step) => step.key === 'purchase_quality:posts_fact:purchase_accepted'
  )
  const inbound = chain.steps.find(
    (step) => step.key === 'purchase_accepted:posts_fact:purchase_lot'
  )
  assert.deepEqual(quality.responsibility.ownerPoolKeys, ['quality'])
  assert.deepEqual(
    quality.stateTransitionRefs.map((ref) => ref.machineKey),
    ['fact.quality_inspection']
  )
  assert(!quality.factKeys.includes('inventory_lot'))
  assert.deepEqual(inbound.responsibility.ownerPoolKeys, ['warehouse'])
  assert(
    inbound.preconditionStateRefs.some(
      (ref) =>
        ref.machineKey === 'fact.quality_inspection' &&
        ref.stateKey === 'PASSED'
    )
  )
  assert(
    inbound.stateTransitionRefs.some(
      (ref) => ref.machineKey === 'fact.purchase_receipt'
    )
  )
  const payable = chain.steps.find(
    (step) => step.toNodeKey === 'purchase_payable_draft'
  )
  assert(
    payable.resultStateRefs.some(
      (ref) => ref.machineKey === 'fact.finance' && ref.stateKey === 'DRAFT'
    )
  )
  assert.equal(payable.stateTransitionRefs.length, 0)
})

test('交接证据保留缺失、历史、失败、跳过和清理未证明，零执行不能算通过', () => {
  const step = chain.steps.find(
    (step) => step.toNodeKey === 'purchase_accepted'
  )
  const statuses = (evidence) =>
    chainStepRuleRows(step, { evidence })
      .flatMap((rule) => rule.tests)
      .filter((test) => test.gate === 'postgres')
      .map((test) => test.status)
  assert(statuses(undefined).every((status) => status === 'missing'))
  assert(statuses(database()).every((status) => status === 'passed'))
  assert(statuses(database(false)).every((status) => status === 'stale'))
  for (const status of ['failed', 'skipped']) {
    const evidence = database()
    evidence.ruleTests.forEach((test) => {
      test.status = status
    })
    assert(statuses(evidence).every((value) => value === status))
  }
  const unclean = database()
  unclean.run.cleanupComplete = false
  assert(statuses(unclean).every((status) => status === 'blocked'))
  const empty = database()
  empty.ruleTests.forEach((test) => {
    test.counts.executed = 0
  })
  assert(statuses(empty).every((status) => status === 'missing'))
})

test('报告只读且独立失败；普通证据失败不隐藏有效数据库回执', async () => {
  const requests = []
  const value = await readChainVerificationEvidence({
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      if (url.endsWith('/business-chain-audit')) return { ok: true, status: 200, json: async () => ({ batches: [] }) }
      if (url.endsWith('/coverage'))
        { throw new Error('private diagnostic must not leak') }
      return { ok: true, json: async () => database() }
    },
  })
  assert.deepEqual(value.errors, ['普通测试报告读取失败'])
  assert.equal(value.reportCurrent, false)
  assert.equal(value.reportReadStatus, 'failed')
  assert.equal(value.databaseReadStatus, 'ready')
  assert.equal(value.evidence.current, true)
  assert.equal(requests.length, 3)
  assert(
    requests.every(
      ({ options }) =>
        (!options.method || options.method === 'GET') &&
        options.cache === 'no-store'
    )
  )
  const invalid = await readChainVerificationEvidence({
    fetchImpl: async (url) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.endsWith('/business-chain-audit')
          ? { batches: [] }
          : url.endsWith('/coverage')
          ? { status: 'missing' }
          : { ...database(), ruleTests: [] },
    }),
  })
  assert.equal(invalid.evidence, null)
  assert.equal(invalid.databaseReadStatus, 'failed')
  assert.deepEqual(invalid.errors, ['数据库测试证据读取失败'])
})

test('实测报告按稳定交接标识定位，不用旧合并步骤或相似名称补证据', () => {
  const key = 'purchase_accepted:posts_fact:purchase_lot'
  const url = new URL(chainStepAuditURL(chain.key, key), 'http://localhost')
  assert.equal(url.searchParams.get('chain'), chain.key)
  assert.equal(url.searchParams.get('step'), key)
  const selected = new URL(chainStepAuditURL(chain.key, key, 'rules-20261103'), 'http://localhost')
  assert.equal(selected.searchParams.get('batch'), 'rules-20261103')
  const scenario = findChainAcceptanceScenario(chain.key, 'interruption_recovery')
  const linked = new URL(chainStepAuditURL(chain.key, '', 'rules-20261103', scenario.kind), 'http://localhost')
  assert.equal(linked.searchParams.get('scenario'), scenario.kind)
  assert.equal(linked.searchParams.has('step'), false)
  assert.throws(() => chainStepAuditURL(chain.key, key, '../other'))
  const report = {
    chains: [
      {
        key: chain.key,
        label: chain.label,
        steps: [
          {
            key: 'purchase_quality:posts_fact:purchase_lot',
            label: '入库',
            status: 'passed',
          },
          { key, label: '入库', status: 'not_run' },
        ],
      },
    ],
  }
  assert.deepEqual(
    filterChainAuditSteps(report, { chain: chain.key, stepKey: key }).map(
      (step) => step.status
    ),
    ['not_run']
  )
  assert.equal(
    filterChainAuditSteps(report, { chain: chain.key, stepKey: 'missing' })
      .length,
    0
  )
  assert.deepEqual(
    filterChainAuditSteps(report, { chain: chain.key, scenarioStepKeys: [key] }).map((step) => step.key),
    [key]
  )
})

test('历史实测按冻结场景筛选，未登记的范围不会放宽为整链', () => {
  const current = findChainAcceptanceScenario(chain.key, 'correction')
  const original = chain.steps.find(({ key }) => !current.stepKeys.includes(key))
  const observed = { key: chain.key, label: chain.label, steps: [original, { key: current.stepKeys[0] }], scenarios: [] }
  const scenario = { kind: 'correction', key: current.key, label: '当时的纠正', stepKeys: [original.key] }
  const report = { chains: [observed], definitionSnapshot: { chains: [{ key: chain.key, scenarios: [scenario] }] } }
  const filtered = (batch, kind) => {
    const selected = findChainAuditScenario(batch, chain.key, kind)
    return filterChainAuditSteps(batch, { chain: chain.key, scenarioStepKeys: selected?.stepKeys }).map(({ key }) => key)
  }
  assert.equal(findChainAuditScenario(report, chain.key, 'correction').label, scenario.label)
  assert.deepEqual(filtered(report, 'correction'), [original.key])
  assert.deepEqual(filtered(report, 'unauthorized'), [])
  assert.deepEqual(filtered({ chains: [observed] }, 'correction'), [])
  assert.deepEqual(filtered(report, ''), [original.key, current.stepKeys[0]])
})

test('同单继续入库复用仓库确认，委外处置须先有拒收结论和来源读取权', () => {
  const inbound = chain.steps.find((step) => step.key === 'purchase_accepted:posts_fact:purchase_lot')
  assert.deepEqual(inbound.stateTransitionRefs.map((item) => item.transitionKey), ['DRAFT->POSTED', 'POSTED->POSTED'])
  assert.deepEqual([...new Set(inbound.stateTransitionRefs.map((item) => item.actionKey))], ['post_purchase_receipt'])
  const disposition = catalog.businessChains.find(({ key }) => key === 'outsourcing_quality_disposition').steps[0]
  assert.deepEqual(disposition.preconditionStateRefs.map(({ stateKey }) => stateKey), ['REJECTED'])
  assert.deepEqual(disposition.resultStateRefs.map(({ stateKey }) => stateKey), ['DRAFT'])
  assert.deepEqual(disposition.responsibility.capabilityKeys, ['quality.exception.handle'])
  assert.deepEqual(disposition.actionAccess[0].sourcePermissions, ['quality.inspection.read', 'outsourcing.fact.read'])
})
