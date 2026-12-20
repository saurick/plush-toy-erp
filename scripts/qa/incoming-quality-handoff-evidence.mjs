import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateBusinessChainReport } from '../../web/src/dev-workbench/config/devBusinessChainAudit.mjs'
import { verifyIncomingHandoff } from './lib/incoming-handoff.mjs'
import { publishReadbackArchive } from './lib/publish-readback-archive.mjs'

assert.equal(process.argv.length, 3, '需要已执行的隔离验收目录')
const root = fileURLToPath(new URL('../..', import.meta.url))
const directory = path.resolve(process.argv[2])
const lifecycle = JSON.parse(await readFile(path.join(directory, 'lifecycle.json')))
const { runID, source, scope, finishedAt, requestLogs, handoffDigest, status, simulatedOnly } = lifecycle
assert.match(runID, /^[a-f0-9]{12}$/u)
assert.ok(scope === 'incoming-quality-handoff' && lifecycle.cleanup?.passed && simulatedOnly && status === 'passed')
assert.match(source.fingerprint, /^[a-f0-9]{64}$/u)
const read = file => readFile(path.join(directory, 'browser/receiving', file))
const raw = await read('report.json')
assert.equal(createHash('sha256').update(raw).digest('hex'), handoffDigest)
assert.doesNotMatch(raw.toString(), /Bearer\s+[a-z0-9._-]+|postgres(?:ql)?:\/\/|"(?:access_token|password|jwt_secret)"\s*:/iu)
const receipt = JSON.parse(raw)
assert.deepEqual(receipt.sourceIdentity, source)
assert.ok(receipt.runID === runID && receipt.status === 'passed' && requestLogs.credentialsAbsent)
assert.equal(requestLogs.matched, receipt.browserRPC.length + receipt.fixtureRPC.length)
verifyIncomingHandoff(receipt)
const { stages, entries, receipt: { no } } = receipt
const { lines: [a, b], txns: [txn], dispositions: [disposition] } = stages.at(-1)
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n')
const readback = { path: 'handoff.json', label: '六次数据库读回、任务入口与请求编号' }
const screenshots = [
  ['pass.png', '品质核对合格行'], ['reject.png', '品质核对短缺行'],
  ['inbound.png', '仓库确认合格行入库'], ['disposed.png', '采购确认退厂'],
].map(([path, label]) => ({ path, label }))
const files = new Map([
  [readback.path, raw],
  ['lifecycle.json', json({ scope, runID, source, finishedAt, status, simulatedOnly, handoffDigest, cleanup: lifecycle.cleanup.passed, matched: requestLogs.matched })],
])
for (const shot of screenshots) files.set(shot.path, await read(shot.path))
const verdict = `合格 ${a.quantity} ${a.unit}，仓库入库 ${txn.quantity} ${a.unit}。拒收 ${b.quantity} ${b.unit}，采购已退厂，拒收批次无库存流水。`
const passed = { status: 'passed', statusLabel: '通过' }
const level = '桌面岗位实操、正式接口与隔离 PostgreSQL'
function step(number, key, label, responsibleRole, observed, image, results) {
  return {
    ...passed, number, key, label, responsibleRole, level, observed,
    fromLabel: no, toLabel: label, actions: [label], preconditions: [no], results,
    facts: [], evidence: [readback, screenshots[image]],
  }
}
function chain(key, label, steps) {
  return { ...passed, key, label, summary: verdict, steps, stepCount: steps.length, scenarios: [], evidence: [readback] }
}
const chains = [
  chain('purchase_to_inventory', '来料质检与入库', [
    step(1, 'purchase_quality:posts_fact:purchase_accepted', '品质判定合格', '品质',
      `质检单 ${a.inspection_no} 合格，仓库任务 ${entries[2].task} 可办。`, 0, ['判定后库存流水 0 笔']),
    step(2, 'purchase_accepted:posts_fact:purchase_lot', '仓库确认合格行入库', '仓库',
      `收货行 ${a.id} · 批次 ${a.lot_id} · 入库流水 ${txn.id}，增加 ${txn.quantity} ${a.unit}。`, 2, ['部分入库后等待采购处置']),
  ]),
  chain('purchase_quality_disposition', '来料拒收与处置', [
    step(1, 'rejected_purchase_quality:creates_fact_draft:purchase_disposition', '按拒收质检创建处置', '采购',
      `质检单 ${b.inspection_no} 拒收，采购任务 ${entries[3].task} 可办。`, 1, [`处置草稿 ${disposition.id}，待办仍保留`]),
    step(2, 'purchase_disposition:returns:vendor_return_result', '采购确认退厂', '采购',
      `收货行 ${b.id} · 批次 ${b.lot_id} · 退厂 ${disposition.quantity} ${b.unit}，库存流水 0 笔。`, 3, ['采购和仓库待办均已完成']),
  ]),
]
const coverageLimits = ['一张合成收货单，覆盖部分入库和拒收退厂。未覆盖补换、财务和客户验收。']
const report = validateBusinessChainReport({
  title: '来料质检与三岗交接', generatedAt: finishedAt, verdict,
  scope: {
    sourceCommit: source.commit, sourceFingerprint: source.fingerprint, customer: '合成岗位',
    data: no, mode: level, terminal: verdict, notIncluded: coverageLimits,
    chainCount: chains.length, stepCount: 4, registeredScenarioCount: 0,
  },
  metrics: { stepStates: { passed: 4 } }, chains, coverageLimits, evidence: [readback, ...screenshots],
  findings: [], createEdit: [], mobileActions: [], pages: [], lineage: [], printing: { templates: [] }, pdfValidation: { templates: [] },
})
files.set('report.json', json(report))
console.log(await publishReadbackArchive(root, scope + '-' + runID, files))
