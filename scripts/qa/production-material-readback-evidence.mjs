import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { publishReadbackArchive } from './lib/publish-readback-archive.mjs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { validateBusinessChainReport } from '../../web/src/dev-workbench/config/devBusinessChainAudit.mjs'
import {
  PRODUCTION_GUARD_FILE, PRODUCTION_GUARD_SCOPE, PRODUCTION_GUARDS,
  RELEASE_REPLAY_FILE, RELEASE_REPLAY_SCOPE, verifyReleaseReplay,
} from './transaction-production-guards.mjs'

const PRODUCTION_PROJECT_CHECKS = [
  { key: 'release', title: '下达生产单', audit: { chain: 'sales_to_production', step: 'effective_bom:creates_source:production_order' } },
  { key: 'prepare', title: '查询齐套', audit: { chain: 'production_to_inventory', step: 'production_plan_adjustment:returns:production_preparation' } },
  { key: 'wip', title: '读回计划 WIP', audit: { chain: 'production_to_inventory', step: 'released_production_order:posts_fact:wip_batch' } },
]

const scope = 'production-material-readback'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const releaseMethod = 'release_production_order'
const preparationMethod = 'get_production_order_preparation'
const wipMethod = 'get_production_wip'
const gaps = ['逐笔 HTTP 回包正文', '每次拦截前后的数据库读回']
const json = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`)

export function collectProductionMaterialReadback(lifecycle, raw) {
  assert.equal(lifecycle.scope, scope)
  assert.match(lifecycle.runID, /^[a-f0-9]{12}$/u)
  assert.ok(lifecycle.simulatedOnly === true && lifecycle.status === 'passed' && lifecycle.cleanup?.passed === true)
  assert.ok(lifecycle.postgres?.ok && lifecycle.observability?.ok && lifecycle.requestLogs?.credentialsAbsent === true)
  assert.match(lifecycle.source.commit, /^[a-f0-9]{40}$/u)
  assert.match(lifecycle.source.fingerprint, /^[a-f0-9]{64}$/u)
  assert.equal(digest(raw), lifecycle.cycleDigest, '同单报告摘要与生命周期回执不一致')

  const report = JSON.parse(raw.toString('utf8'))
  assert.equal(report.runID, lifecycle.runID)
  assert.ok(report.simulatedOnly === true && report.status === 'passed' && report.flows.length === 1 && report.flows[0].passed)
  const { steps, browserRPC, fixtureRPC, releaseReadback, planReadback } = report
  const first = releaseReadback.pg
  const last = planReadback.pg
  const orderID = report.flows[0].productionOrderID
  assert.ok(orderID > 0 && first.order.number.startsWith(`SIM-E2E-${report.runID.toUpperCase()}-`))
  assert.deepEqual([first.order.id, last.order.id, last.order.number], [orderID, orderID, first.order.number])
  assert.equal(first.order.status, 'RELEASED')
  assert.equal(last.order.status, first.order.status)
  assert.equal(planReadback.previousOrderVersion, first.order.version)

  const [batchID, itemID, operationID, batchNumber, batchStatus, batchVersion, quantity] = last.batches[0]
  assert.equal(first.batches.length, 1)
  assert.equal(last.batches.length, 1)
  assert.deepEqual(first.batches[0].slice(0, 5), last.batches[0].slice(0, 5))
  assert.equal(batchStatus, 'PLANNED')
  assert.ok(last.items.some(([id, planned]) => id === itemID && planned === quantity))
  assert.ok(last.operations.some(([id, line]) => id === operationID && line === itemID))

  const calls = new Map(browserRPC.map((row) => [row.requestID, row]))
  const sameOrder = steps.filter((step) => step.orderID === orderID)
  function requests(step, method) {
    return step.requests.map((id) => calls.get(id)).filter((row) => row?.method === method && row.role === step.role && row.http === 200 && row.code === 0)
      .map(({ method, requestID, http, code }) => ({ method, requestID, http, code }))
  }
  const release = sameOrder.find((step) => step.role === 'pmc' && step.version === first.order.version && requests(step, releaseMethod).length)
  const submit = sameOrder.find((step) => step.reviewAction === 'submit')
  const approve = sameOrder.find((step) => step.reviewAction === 'approve' && step.version === last.order.version)
  const check = sameOrder.findLast((step) => step.role === 'warehouse' && step.version === last.order.version && Number.isFinite(step.gap) && requests(step, preparationMethod).length)
  const map = sameOrder.find((step) => step.role === 'warehouse' && step.productionOrderID === orderID && step.txnID > 0 && requests(step, preparationMethod).length)
  const gapWithoutAccess = sameOrder.find((step) => step.role === 'pmc' && step.version === last.order.version && step.scope === 'NONE')
  const wip = sameOrder.find((step) => step.role === 'warehouse' && step.wipBatches?.includes(batchID) && requests(step, wipMethod).length)
  assert.ok(release && submit && approve && check && map && wip, '归档没有同一张生产单的三步核对')
  assert.ok(release.sequence < submit.sequence && submit.sequence < approve.sequence && approve.sequence < check.sequence && check.sequence < map.sequence && map.sequence < wip.sequence)
  assert.equal(submit.reviewVersion, approve.reviewVersion)
  assert.equal(check.plan, approve.plan)
  assert.deepEqual([map.available, map.shortage], [check.available, check.gap])
  const refill = sameOrder.find((step) => step.receiptID === map.receiptID && Number.isFinite(step.qty) && requests(step, 'post_purchase_receipt').length)
  assert.ok(refill && refill.sequence < check.sequence)
  const material = { planned: check.need, issued: Number(submit.issued), available: check.available, shortage: check.gap }
  assert.ok(Object.values(material).every((value) => Number.isFinite(value) && value >= 0))
  assert.equal(Number(submit.ordered), material.planned)
  assert.equal(Number(submit.remaining), material.available + material.shortage)
  assert.equal(material.issued + Number(submit.remaining), material.planned)

  const screenshot = (step) => {
    assert.equal(step.shot, `${String(step.sequence).padStart(2, '0')}-${step.role}.png`)
    assert.match(step.imageDigest, /^[a-f0-9]{64}$/u)
    return { path: `screenshots/${step.shot}`, sha256: step.imageDigest, step: step.sequence }
  }
  const guards = [
    { label: '旧版本下达', actor: 'pmc', method: releaseMethod, code: releaseReadback.staleReleaseCode },
    { label: '无权读取 WIP', actor: 'engineering', method: wipMethod, code: releaseReadback.wipDeniedCode },
  ].map(({ label, actor, method, code }) => {
    const request = fixtureRPC.find((row) => row.actor === actor && row.method === method && row.code === code)
    assert.ok(request && Number.isInteger(code) && code > 0)
    return { label, code, requestID: request.requestID }
  })

  return {
    runID: report.runID,
    stepCount: steps.length,
    order: { id: orderID, number: first.order.number },
    release: { version: first.order.version, quantity: first.items.find(([id]) => id === itemID)[1], requests: requests(release, releaseMethod), screenshot: screenshot(release) },
    prepare: {
      version: last.order.version, plan: [first.items.find(([id]) => id === itemID)[1], submit.plan, approve.plan], material,
      refill: { quantity: refill.qty, receiptLineID: map.receiptLineID, lotID: map.lotID, txnID: map.txnID },
      requests: [...requests(check, preparationMethod), ...requests(map, preparationMethod)],
      limitedVisibility: Boolean(gapWithoutAccess), screenshot: screenshot(map),
    },
    wip: { orderVersion: last.order.version, batchVersion, batchNumber, itemID, operationID, quantity, requests: requests(wip, wipMethod), screenshot: screenshot(wip) },
    guards,
    gaps,
  }
}

function buildAuditReport(lifecycle, readback) {
  const { order, release, prepare, wip, guards } = readback
  const terminal = '同一合成生产单的桌面工序进度读回'
  const verdict = '本批下达、齐套复查与计划 WIP 读回通过，两项预期拦截仍缺逐笔原证。'
  const notIncluded = ['后续工序办理', '业务手机端', '目标环境和客户验收']
  const observations = {
    release: `订单 ${order.number} · 已下达 v${release.version} · ${release.quantity} 只`,
    prepare: `订单 v${prepare.version} · 已领 ${prepare.material.issued} 条 · 可领 ${prepare.material.available} 条 · 缺 ${prepare.material.shortage} 条`,
    wip: `${wip.batchNumber} · 待开工 · 订单 v${wip.orderVersion} · 批次 v${wip.batchVersion}`,
  }
  const checks = PRODUCTION_PROJECT_CHECKS.map(({ key, title, audit }, index) => ({
    chain: audit.chain,
    step: {
      key: audit.step, number: index + 1, label: title, fromLabel: order.number, toLabel: observations[key],
      responsibleRole: key === 'release' ? 'PMC' : '仓库', status: 'passed', statusLabel: '通过',
      level: '桌面、正式接口与隔离 PostgreSQL', observed: observations[key],
      preconditions: [], actions: [title], results: [observations[key]], facts: [],
      evidence: [{ path: readback[key].screenshot.path, label: '对应步骤实测图' }],
    },
  }))
  const chains = [...new Set(checks.map(({ chain }) => chain))].map((key) => {
    const steps = checks.filter(({ chain }) => chain === key).map(({ step }) => step)
    return {
      key, label: key === 'sales_to_production' ? '生产单下达核对' : '齐套与计划 WIP 核对',
      summary: '仅本批登记的同单核对步骤', status: 'passed', statusLabel: '通过',
      stepCount: steps.length, steps, scenarios: [], evidence: [],
    }
  })
  return validateBusinessChainReport({
    title: '生产同单联验', generatedAt: lifecycle.finishedAt, verdict,
    scope: {
      sourceCommit: lifecycle.source.commit, sourceFingerprint: lifecycle.source.fingerprint, customer: '合成岗位',
      data: `隔离 PostgreSQL · 合成批次 ${readback.runID}`, mode: '桌面与正式接口', terminal, notIncluded,
      chainCount: chains.length, stepCount: checks.length, registeredScenarioCount: 0,
    },
    metrics: { stepStates: { passed: checks.length } }, chains, coverageLimits: [terminal, ...notIncluded],
    evidence: [], createEdit: [], mobileActions: [], pages: [], lineage: [], printing: { templates: [] }, pdfValidation: { templates: [] },
    findings: guards.map(({ label, code, requestID }) => ({
      id: requestID, title: label, trigger: '预期业务拦截', observed: `RPC ${code} · ${requestID}`,
      impact: '可核对拒绝码，无法逐笔复算数据库变化', cause: gaps.join('、'), recommendation: '补齐逐笔原证',
      kind: 'execution', priority: 'P1', evidence: [],
    })),
    productionMaterialReadback: readback,
  })
}

export async function archiveProductionMaterialReadback(source, root) {
  const lifecyclePath = path.join(source, 'lifecycle.json')
  const browserDir = path.join(source, 'browser', 'production-cycle')
  const lifecycleBytes = await readFile(lifecyclePath)
  const lifecycle = JSON.parse(lifecycleBytes.toString('utf8'))
  const readback = collectProductionMaterialReadback(lifecycle, await readFile(path.join(browserDir, 'report.json')))
  const report = buildAuditReport(lifecycle, readback)
  const files = new Map([['report.json', Buffer.from(`${JSON.stringify(report, null, 2)}\n`)]])
  // Publish the lifecycle facts used by the evidence reader, without local runtime handles.
  const { scope: receiptScope, simulatedOnly, source: frozen, finishedAt, status, cycleDigest } = lifecycle
  files.set('lifecycle.json', Buffer.from(`${JSON.stringify({ scope: receiptScope, simulatedOnly, source: frozen, finishedAt, status, cycleDigest }, null, 2)}\n`))
  for (const { screenshot } of [readback.release, readback.prepare, readback.wip]) {
    const bytes = await readFile(path.join(browserDir, path.basename(screenshot.path)))
    assert.equal(digest(bytes), screenshot.sha256, `截图与批次不一致 ${screenshot.path}`)
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    files.set(screenshot.path, bytes)
  }
  return publishReadbackArchive(root, `${scope}-${readback.runID}`, files)
}

export function collectProductionGuardEvidence(lifecycle, raw) {
  assert.equal(lifecycle.scope, PRODUCTION_GUARD_SCOPE)
  assert.match(lifecycle.runID, /^[a-f0-9]{12}$/u)
  assert.ok(lifecycle.simulatedOnly === true && lifecycle.status === 'passed' && lifecycle.cleanup?.passed === true)
  assert.match(lifecycle.source.commit, /^[a-f0-9]{40}$/u)
  assert.match(lifecycle.source.fingerprint, /^[a-f0-9]{64}$/u)
  assert.equal(digest(raw), lifecycle.guardReadbackDigest, '拦截报告摘要与生命周期回执不一致')
  assert.equal(lifecycle.requestLogs?.credentialsAbsent, true)
  assert.equal(lifecycle.requestLogs.matched, PRODUCTION_GUARDS.length)
  assert.equal(lifecycle.requestLogs.rejected, PRODUCTION_GUARDS.length)

  const receipt = JSON.parse(raw.toString('utf8'))
  assert.equal(receipt.scope, lifecycle.scope)
  assert.equal(receipt.runID, lifecycle.runID)
  assert.ok(receipt.simulatedOnly === true && receipt.status === 'passed')
  assert.ok(receipt.order.id > 0 && receipt.order.number.startsWith(`SIM-E2E-${receipt.runID.toUpperCase()}-`))
  assert.equal(receipt.order.releasedVersion, receipt.order.draftVersion + 1)
  assert.deepEqual(receipt.guards.map(({ key, actor, domain, method, code }) => ({ key, actor, domain, method, code })), PRODUCTION_GUARDS)
  for (const guard of receipt.guards) {
    assert.equal(guard.params.production_order_id, receipt.order.id)
    assert.equal(guard.http.status, 200)
    assert.match(guard.http.contentType, /^application\/json(?:;|$)/iu)
    assert.match(guard.http.requestID, /^[a-f0-9]{32}$/u)
    assert.doesNotMatch(guard.http.body, /Bearer\s+[a-z0-9._-]+|postgres(?:ql)?:\/\/[^\s"']+|"(?:access_token|password|jwt_secret)"\s*:/iu)
    const { result } = JSON.parse(guard.http.body)
    assert.equal(result.code, guard.code)
    assert.ok(result.data == null)
    assert.ok(Date.parse(guard.before.capturedAt) <= Date.parse(guard.after.capturedAt))
    assert.deepEqual(guard.before.rows, guard.after.rows)
    const { order, items, operations, batches } = guard.before.rows
    assert.deepEqual([order.id, order.number, order.status, order.version], [receipt.order.id, receipt.order.number, 'RELEASED', receipt.order.releasedVersion])
    assert.ok(items.length && operations.length && batches.length)
  }
  assert.equal(receipt.guards[0].params.expected_version, receipt.order.draftVersion)
  assert.equal(new Set(receipt.guards.map(({ http }) => http.requestID)).size, PRODUCTION_GUARDS.length)
  return receipt
}

async function archiveProductionGuards(directory, root, lifecycle) {
  const raw = await readFile(path.join(directory, PRODUCTION_GUARD_FILE))
  const receipt = collectProductionGuardEvidence(lifecycle, raw)
  const limits = ['限旧版本下达和无权读取 WIP 两项拦截', '本批使用独立合成生产单', '批次 B 的业务验证和原档保持独立']
  const evidence = [{ path: PRODUCTION_GUARD_FILE, label: '逐笔 HTTP 回包与拦截前后数据库读回' }]
  const labels = ['旧版本下达', '无权读取 WIP']
  const steps = receipt.guards.map(({ key, actor, code, http }, index) => ({
    key, number: index + 1, label: labels[index], fromLabel: receipt.order.number, toLabel: '已拦截',
    responsibleRole: actor === 'pmc' ? 'PMC' : '工程', status: 'passed', statusLabel: '预期拦截通过',
    level: '正式 HTTP 接口与隔离 PostgreSQL', observed: `HTTP ${http.status} · RPC ${code} · 拦截前后读回一致`,
    preconditions: ['同批合成生产单已下达'], actions: [labels[index]], results: [`拒绝码 ${code}`], facts: [], evidence,
  }))
  const report = validateBusinessChainReport({
    title: '生产同单拦截补验', generatedAt: lifecycle.finishedAt, verdict: '两项预期拦截通过，各次前后业务记录一致。',
    scope: {
      sourceCommit: lifecycle.source.commit, sourceFingerprint: lifecycle.source.fingerprint, customer: '合成岗位',
      data: `隔离 PostgreSQL · 合成批次 ${receipt.runID}`, mode: '正式 HTTP 接口和只读数据库核对',
      terminal: '两项请求被拒绝，分别读回拦截前后记录', notIncluded: ['批次 B 下达、齐套和计划 WIP 的剧本'],
      chainCount: 1, stepCount: steps.length, registeredScenarioCount: 0,
    },
    metrics: { stepStates: { passed: steps.length } },
    chains: [{ key: 'production_to_inventory', label: '生产拦截补验', summary: limits[0], status: 'passed', statusLabel: '通过', stepCount: steps.length, steps, scenarios: [], evidence }],
    findings: [], coverageLimits: limits, evidence, createEdit: [], mobileActions: [], pages: [], lineage: [], printing: { templates: [] }, pdfValidation: { templates: [] },
    productionOrderGuards: receipt,
  })
  const { scope: receiptScope, runID, status, simulatedOnly, source, finishedAt, guardReadbackDigest } = lifecycle
  const files = new Map([
    ['report.json', json(report)],
    ['lifecycle.json', json({ scope: receiptScope, runID, status, simulatedOnly, source, finishedAt, guardReadbackDigest })],
    [PRODUCTION_GUARD_FILE, raw],
  ])
  return publishReadbackArchive(root, `${PRODUCTION_GUARD_SCOPE}-${runID}`, files)
}

async function archiveReleaseReplay(directory, root, lifecycle) {
  const { runID, status, simulatedOnly, source, finishedAt, releaseReplayDigest, requestLogs } = lifecycle
  assert.ok(status === 'passed' && simulatedOnly === true && lifecycle.cleanup?.passed === true)
  assert.match(source.fingerprint, /^[a-f0-9]{64}$/u)
  assert.ok(requestLogs.credentialsAbsent && requestLogs.matched === 2 && requestLogs.success === 2)
  const raw = await readFile(path.join(directory, RELEASE_REPLAY_FILE))
  assert.equal(digest(raw), releaseReplayDigest)
  const replay = JSON.parse(raw)
  for (const { http } of replay.calls) {
    assert.doesNotMatch(http.body, /Bearer\s+[a-z0-9._-]+|postgres(?:ql)?:\/\/|"(?:access_token|password|jwt_secret)"\s*:/iu)
  }
  assert.ok(replay.runID === runID && replay.scope === RELEASE_REPLAY_SCOPE && replay.simulatedOnly === true && replay.status === 'passed')
  verifyReleaseReplay(replay)
  const { order, batches, tasks } = replay.calls[1].after.rows
  const evidence = [{ path: RELEASE_REPLAY_FILE, label: '首次下达、同键重试与三次数据库读回' }]
  const verdict = '同键重试返回首次业务结果，未重复建批或生成排程任务。'
  const { audit } = PRODUCTION_PROJECT_CHECKS.find(({ key }) => key === 'release')
  const step = {
    key: audit.step, number: 1, label: '重复下达', fromLabel: order.number, toLabel: '已下达',
    responsibleRole: 'PMC', status: 'passed', statusLabel: '通过', level: '正式 HTTP 接口与隔离 PostgreSQL',
    observed: verdict, preconditions: ['生产单草稿'], actions: ['首次下达', '相同参数与幂等键重试'],
    results: [`订单 v${order.version} · 在制批次 ${batches.length} 个 · 排程任务 ${tasks.length} 条`], facts: [], evidence,
  }
  const report = validateBusinessChainReport({
    title: '生产单重复下达补验', generatedAt: finishedAt, verdict,
    scope: {
      sourceCommit: source.commit, sourceFingerprint: source.fingerprint, customer: '合成岗位',
      data: `隔离 PostgreSQL · 合成批次 ${runID}`, mode: step.level, terminal: verdict,
      notIncluded: ['并发下达、其他业务路径及客户环境'], chainCount: 1, stepCount: 1, registeredScenarioCount: 0,
    },
    metrics: { stepStates: { passed: 1 } },
    chains: [{ key: audit.chain, label: '生产单下达', summary: verdict, status: 'passed', statusLabel: '通过', stepCount: 1, steps: [step], scenarios: [], evidence }],
    findings: [], coverageLimits: ['一张合成单，同一岗位首次下达后顺序重试一次'], evidence,
    createEdit: [], mobileActions: [], pages: [], lineage: [], printing: { templates: [] }, pdfValidation: { templates: [] },
  })
  return publishReadbackArchive(root, `${RELEASE_REPLAY_SCOPE}-${runID}`, new Map([
    ['report.json', json(report)],
    ['lifecycle.json', json({ scope: lifecycle.scope, runID, status, simulatedOnly, source, finishedAt, releaseReplayDigest })],
    [RELEASE_REPLAY_FILE, raw],
  ]))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.equal(process.argv.length, 3, '用法 node scripts/qa/production-material-readback-evidence.mjs <已执行批次的输出目录>')
    const source = path.resolve(process.argv[2])
    const root = fileURLToPath(new URL('../..', import.meta.url))
    const lifecycle = JSON.parse(await readFile(path.join(source, 'lifecycle.json'), 'utf8'))
    const archive = new Map([
      [scope, archiveProductionMaterialReadback],
      [PRODUCTION_GUARD_SCOPE, archiveProductionGuards],
      [RELEASE_REPLAY_SCOPE, archiveReleaseReplay],
    ]).get(lifecycle.scope)
    assert.ok(archive, '不支持的生产单验证范围')
    console.log(await archive(source, root, lifecycle))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
