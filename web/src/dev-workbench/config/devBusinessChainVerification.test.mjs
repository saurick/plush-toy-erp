import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import {
  chainScenarioStepAuditLink,
  chainStepAuditURL,
  findChainAcceptanceScenario,
  readChainAuditReport,
  readChainVerificationBatch,
  readChainVerificationBatches,
} from './devBusinessChainVerification.mjs'
import {
  buildChainRuleCheckReport,
  planChainRuleCheck,
} from '../../../../scripts/qa/business-chain-rule-check.mjs'
import { filterChainAuditSteps, findChainAuditScenario } from './devBusinessChainAudit.mjs'
import { chainStateLabels, describeFactBoundary } from './devChainEvidenceLabels.mjs'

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

test('已登记环节均有事实边界和状态名称，未知历史键保留查证线索', () => {
  const stateLabel = chainStateLabels(catalog.flows)
  for (const step of catalog.businessChains.flatMap((entry) => entry.steps)) {
    assert.doesNotMatch(describeFactBoundary(step.factBoundary), /待核对|^[a-z_]+$/u, step.key)
    for (const ref of [...step.preconditionStateRefs, ...step.resultStateRefs]) {
      const key = `${ref.machineKey}：${ref.stateKey}`
      assert.notEqual(stateLabel(key), key)
      assert.doesNotMatch(stateLabel(key), /历史状态名称待核对/u)
    }
  }
  assert.equal(stateLabel('source.sales_order：submitted'), '销售订单为“已提交”')
  assert.equal(describeFactBoundary('shipment_release_not_shipped'), '只办理出货放行，尚未出货')
  assert.match(describeFactBoundary('unknown_ref'), /待核对.*unknown_ref/u)
  assert.match(stateLabel('old.order：closed'), /待核对.*old.order：closed/u)
  assert.equal(stateLabel('核对销售订单'), '核对销售订单')
})

test('历史履约实测只转换已知格式，保留案例、可搜索读数、原证和批次标识', async () => {
  const { envelope } = ruleBatchFixture()
  const { report, batch } = envelope
  const [first] = report.chains
  const [step] = first.steps
  first.steps = [step]
  step.status = 'passed'
  step.statusLabel = '通过'
  first.status = 'passed'
  first.statusLabel = '通过'
  first.stepCount = 1
  report.scope.stepCount = 1
  report.metrics.stepStates = { passed: 1 }
  const raw = '订单到结清：2 条请求关联日志；{"salesOrderID":41,"materialRequestID":3}；质量异常返工到结清：1 条请求关联日志；{"salesOrderID":42,"stock":{"quantity":0}}'
  step.observed = raw
  step.preconditions = ['source.sales_order：draft']
  step.results = ['source.sales_order：submitted']
  step.facts = ['source_document_only']
  report.evidence.push({ path: 'execution.json', label: '原始读回' })
  report.lineage.push({ stage: '出货', record: '测试单', proof: '来源 {"shipmentID":22}；订单 2，出货 2' })
  const read = () => readChainAuditReport({ batch, fetchImpl: async () => ({ ok: true, json: async () => envelope }) })
  const before = JSON.stringify(envelope)
  const shown = await read()
  const [row] = filterChainAuditSteps(shown.report, { keyword: '销售订单 42' })
  assert.equal(row.key, step.key)
  assert.equal(row.status, step.status)
  assert.deepEqual(row.preconditions, ['销售订单为“草稿”'])
  assert.deepEqual(row.results, ['销售订单为“已提交”'])
  assert.deepEqual(row.facts, ['只更新来源单据'])
  assert.equal(row.observed, '订单到结清 · 销售订单 41，工程用料单 3（关联 2 条请求日志）\n质量异常返工到结清 · 销售订单 42，库存 0（关联 1 条请求日志）')
  assert.equal(shown.report.lineage.at(-1).proof, '出货单 22。订单 2，出货 2')
  assert.equal(shown.batch, batch)
  assert.equal(JSON.stringify(envelope), before)
  step.observed = '订单到结清：1 条请求关联日志；{"salesOrderID":'
  assert.match((await read()).report.chains[0].steps.find(({ key }) => key === step.key).observed, /无法识别历史读数/u)
  step.observed = raw
  report.evidence.pop()
  assert.equal((await read()).report.chains[0].steps[0].observed, raw)
  report.evidence.push({ path: 'browser-report.json', label: '采购实测' })
  step.responsibleRole = 'warehouse'
  step.observed = 'warehouse 岗位完成；1 条浏览器请求已关联服务端日志。读回：{"receiptID":5,"stock":{"quantity":0,"transactions":0},"supplier_snapshot":{"name":"保留在原证"}}'
  const purchase = (await read()).report.chains[0].steps[0]
  assert.equal(purchase.responsibleRole, '仓库')
  assert.equal(purchase.observed, '仓库，收货记录 5，库存 0，流水笔数 0（关联 1 条请求日志）')
  assert.match(step.observed, /保留在原证/u)
  step.observed = 'quality 岗位完成；1 条浏览器请求已关联服务端日志。读回：{"inspectionID":4,"status":"PASSED"}'
  assert.match((await read()).report.chains[0].steps[0].observed, /质检记录 4.*已通过/u)
  step.observed = '与原始读回不符'
  assert.equal((await read()).report.chains[0].steps[0].observed, step.observed)
})

test('未提供定义对照仍可查原批次，损坏或重复的定义行不作有效复验范围', async () => {
  const { envelope } = ruleBatchFixture()
  const row = { key: 'sales', status: 'changed', stepChanges: [], unrecordedSteps: [] }
  const read = (chains) => readChainAuditReport({
    batch: envelope.batch,
    fetchImpl: async () => Response.json({ ...envelope, definitionComparison: { status: 'changed', chains } }),
  })
  for (const chains of [{}, [null], [row, row], [{ ...row, status: 'wrong' }], [{ ...row, stepChanges: null }]]) {
    await assert.rejects(read(chains), /业务链定义核对结果不完整/u)
  }
  assert.equal((await read([row])).definitionComparison.chains.length, 1)
})

test('具名规则报告核对工作区指纹和执行计数', async () => {
  const fixture = ruleBatchFixture()
  const read = (envelope, results) => readChainVerificationBatch({
    batch: 'rules-fixture',
chain: fixture.plan.chain,
    fetchImpl: async (url) => ({ ok: true, json: async () => url.includes('/report?') ? envelope : results }),
  })
  const value = await read(fixture.envelope, fixture.results)
  assert.equal(value.ruleResult.current, true)
  const historical = await read({ ...fixture.envelope,
currentRepository: {
    ...fixture.envelope.currentRepository, fingerprint: 'c'.repeat(64),
  } }, fixture.results)
  assert.equal(historical.ruleResult.current, false)
  const invalid = structuredClone(fixture.results)
  invalid.tests.find((test) => test.status === 'passed').counts.executed = 0
  const rejected = await read(fixture.envelope, invalid)
  assert.equal(rejected.ruleResult, null)
  assert.match(rejected.error, /计数不完整/u)
})

test('报告读回核对动作和附件范围', async () => {
  const fixture = ruleBatchFixture()
  const matchedKey = fixture.plan.chain.steps[0].key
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

test('查记录按已核对的环节计数区分通过、未证明和不完整目录', async () => {
  const read = (fields) => readChainVerificationBatches({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ batches: [
        { id: 'receipt', status: 'ready', chainKeys: ['purchase'], generatedAt: '2026-12-12T01:00:00Z', ...fields },
      ] }),
    }),
  })
  const receipt = { stepCount: 4, passedSteps: 4, stepStatus: 'passed' }
  assert.equal((await read(receipt))[0].passedSteps, 4)
  assert.equal((await read({ ...receipt, passedSteps: 0, stepStatus: 'not_proven' }))[0].stepStatus, 'not_proven')
  for (const fields of [{ passedSteps: 3 }, { passedSteps: 5 }, { stepStatus: 'invalid' }, { stepStatus: 'failed' }]) {
    await assert.rejects(read({ ...receipt, ...fields }), /invalid chain report index/u)
  }
})
