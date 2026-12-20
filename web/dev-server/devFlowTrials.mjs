import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { normalizeRepositoryIdentity, readRepositoryIdentity, repositoryIdentitiesEqual } from '../../scripts/qa/lib/repository-identity.mjs'
import {
  isDevWorkbenchProxyTransportRequest,
  isLoopbackHostHeader,
  isLoopbackRemoteAddress,
} from './devServerSecurity.mjs'
import { buildBusinessChainDesignLibrary } from '../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { buildBusinessScenes } from '../src/dev-workbench/config/devBusinessScenes.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { CYCLE_ACTION, FLOW_API, fitsProductionCycle } from '../src/dev-workbench/config/devFlowProposal.mjs'

const hash = (value) => createHash('sha256').update(value).digest('hex')
const idPattern = /^[a-f0-9]{64}$/u
const runPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u
export function cycleDirectory(id) {
  assert.ok(runPattern.test(id))
  return `output/qa/production-cycle/${id}`
}

async function readLocal(root, file, max) {
  const full = path.resolve(root, file)
  assert.equal(await realpath(full), full)
  const handle = await open(full, constants.O_RDONLY + constants.O_NOFOLLOW + constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    assert.ok(info.isFile() && info.size > 0 && info.size <= max)
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}
const modelDir = 'output/dev-workbench/flow-proposals'
const scenes = buildBusinessScenes(
  DEV_FLOW_STATE_CATALOG,
  buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
)
export const flowStructureHash = hash(JSON.stringify(scenes))

export async function readModel(root, id, readStructureHash = () => flowStructureHash) {
  assert.ok(idPattern.test(id))
  const content = await readLocal(root, `${modelDir}/${id}.json`, 512 * 1024)
  assert.equal(hash(content), id)
  const model = JSON.parse(content.toString('utf8'))
  return { id, model, current: model.structureHash === await readStructureHash(root) }
}

// An operation may have queued behind another local QA job. Preserve all three
// identities. A different source at admission is readable only as a historical run.
export function cycleSourceState(op, manifest, local) {
  const frozen = normalizeRepositoryIdentity(manifest.source)
  const submitted = normalizeRepositoryIdentity(op.repository)
  const queuedChange = !repositoryIdentitiesEqual(frozen, submitted)
  if (queuedChange) assert.equal(op.status, 'not_proven')
  return {
    queuedChange,
    current: !queuedChange && op.status !== 'not_proven' && manifest.currentSourceMatches === true &&
      repositoryIdentitiesEqual(frozen, manifest.currentSource) && repositoryIdentitiesEqual(frozen, local),
  }
}

export function verifyReviewEvidence(steps, posted) {
  const decision = steps.filter((s) => s.reviewAction)
  assert.deepEqual(decision.map((s) => [s.role, s.reviewAction]), [
    ['pmc', 'submit'], ['production', 'approve'], ['warehouse', 'recheck'],
  ])
  const [submitted, approved, rechecked] = decision
  assert.ok(submitted.sequence < approved.sequence && approved.sequence < rechecked.sequence)
  assert.ok([submitted, approved].every((s) => s.operations.some((c) => c.method === 'adjust_production_order_plan' && c.code === 0)))
  assert.ok(rechecked.operations.some((c) => c.method === 'get_production_order_preparation' && c.code === 0))
  assert.equal(submitted.reviewVersion, approved.reviewVersion)
  assert.equal(approved.reviewVersion + 1, approved.version)
  assert.equal(approved.version, rechecked.version)
  assert.deepEqual([submitted.plan, approved.plan, Number(submitted.ordered), Number(submitted.issued), Number(submitted.remaining), rechecked.gap], [90, 100, 110, 80, 30, 30])
  const handovers = steps.filter((s) => s.operations.some((c) => c.method === 'confirm_production_rework_handover' && c.code === 0))
  assert.equal(handovers.length, 1)
  const [handover] = handovers
  assert.equal(handover.role, 'warehouse')
  assert.ok(handover.handoverBy > 0 && handover.handoverAt > 0 && handover.warehouseID > 0 && handover.lotID > 0)
  assert.equal(handover.reworkID, posted.reworkID)
  assert.ok(handover.sequence < posted.sequence && posted.role === 'production')
  assert.deepEqual([Number(handover.qty), handover.fg.balance, posted.fg.balance], [3, 100, 97])
}

export async function verifyCycle(root, op) {
  assert.equal(op.action, CYCLE_ACTION)
  const dir = cycleDirectory(op.id)
  const manifest = JSON.parse((await readLocal(root, `${dir}/lifecycle.json`, 1024 * 1024)).toString('utf8'))
  assert.ok(
    manifest.scope === CYCLE_ACTION &&
      manifest.simulatedOnly === true &&
      manifest.status === 'passed' &&
      manifest.cleanup?.passed === true
  )
  assert.ok(idPattern.test(op.proposalId) && manifest.proposalId === op.proposalId)
  assert.equal(manifest.outputDir, path.resolve(root, dir))
  assert.ok(
    manifest.postgres.ok &&
      manifest.postgres.pass > 0 &&
      manifest.observability.ok &&
      manifest.requestLogs.credentialsAbsent
  )
  const source = cycleSourceState(op, manifest, await readRepositoryIdentity(root))
  const raw = await readLocal(root, `${dir}/browser/production-cycle/report.json`, 4 * 1024 * 1024)
  assert.equal(hash(raw), manifest.cycleDigest)
  const report = JSON.parse(raw.toString('utf8'))
  assert.equal(report.runID, manifest.runID)
  assert.ok(
    report.simulatedOnly &&
      report.status === 'passed' &&
      report.flows.length === 1 &&
      report.flows[0].key === 'production_cycle' &&
      report.flows[0].passed
  )
  const { steps, browserRPC } = report
  const rpc = new Map(browserRPC.map((item) => [item.requestID, item]))
  const orderID = report.flows[0].productionOrderID
  const order = steps.find((s) => s.orderNo)
  assert.ok(orderID > 0 && order?.orderID === orderID)
  assert.deepEqual(
    [...new Set(steps.flatMap((s) => s.rows))].sort((a, b) => a - b),
    Array.from({ length: 23 }, (_, i) => i + 1)
  )
  assert.deepEqual(
    steps.filter((s) => s.gap != null).map((s) => s.gap),
    [30, 19, 30, 0]
  )
  assert.equal(
    steps.filter(
      (s) =>
        s.blocked &&
        s.role === 'warehouse' &&
        !s.operations.some((r) => r.method === 'execute_production_wip_action')
    ).length,
    1
  )
  assert.equal(
    steps.filter(
      (s) =>
        s.rows[0] === 12 && s.operations.some((r) => r.method === 'adjust_production_order_plan' && r.code !== 0)
    ).length,
    1
  )
  assert.deepEqual(
    steps.filter((s) => s.rows[0] === 23 && s.action === 'TRANSFER_TO_NEXT_OPERATION').map((s) => Number(s.qty)),
    [97, 3]
  )
  const required = new Set(['pmc', 'production', 'warehouse', 'quality', 'sales', 'boss', 'purchase'])
  const seen = new Set()
  for (const [i, step] of steps.entries()) {
    assert.equal(step.sequence, i + 1)
    assert.equal(step.orderID, i + 1 < order.sequence ? undefined : orderID)
    assert.ok(required.has(step.role))
    assert.equal(step.shot, `${String(i + 1).padStart(2, '0')}-${step.role}.png`)
    assert.ok(idPattern.test(step.imageDigest))
    for (const call of step.operations) {
      const entry = rpc.get(call.requestID)
      assert.ok(
        entry &&
          !seen.has(call.requestID) &&
          entry.role === step.role &&
          entry.method === call.method &&
          entry.code === call.code &&
          entry.http === 200
      )
      seen.add(call.requestID)
    }
    assert.equal(step.fg.net, step.fg.balance)
    assert.equal(step.aux.net, step.aux.balance)
  }
  for (const call of browserRPC)
    { if (
      /^(confirm_production_rework_handover$|create_|pass_|submit_|update_|post_|release_|adjust_|complete_|execute_|reject_|start_)/u.test(
        call.method
      )
    )
      { assert.ok(seen.has(call.requestID)) } }
  assert.deepEqual(new Set(steps.map((step) => step.role)), required)
  const last = steps.at(-1)
  assert.equal(last.fg.balance, 100)
  assert.equal(last.aux.balance, 10)
  assert.deepEqual(
    last.lots.map((x) => x.ready),
    [97, 3]
  )
  assert.notEqual(last.lots[0].lotID, last.lots[1].lotID)
  const post = steps.filter(
    (s) =>
      s.operations.some((r) => r.method === 'post_production_fact' && r.code === 0) &&
      [16, 19, 21].includes(s.rows[0])
  )
  assert.deepEqual(
    post.map((s) => s.fg.balance),
    [100, 97, 100]
  )
  const { model } = await readModel(root, op.proposalId)
  if (model.items.some((item) => item.section === 'replan') || steps.some((step) => step.reviewAction)) {
    verifyReviewEvidence(steps, post[1])
  }
  const execution = steps.find((s) =>
    s.operations.some((r) => r.method === 'execute_production_exception_process' && r.code === 0)
  )
  assert.ok(
    post[1].batchID > 0 &&
      post[1].reworkID > 0 &&
      execution.newBatchID > 0 &&
      execution.newBatchID !== execution.batchID
  )
  assert.equal(execution.batchID, post[1].batchID)
  assert.equal(execution.newBatchID, post[2].batchID)
  assert.equal(execution.originReworkID, post[1].reworkID)
  assert.ok(
    steps.some(
      (s) => s.batchID === execution.batchID && s.operations.some((r) => r.method === 'reject_quality_inspection')
    )
  )
  assert.deepEqual(
    steps.filter((s) => s.batchID === execution.newBatchID && s.gate).map((s) => s.gate),
    ['FINISHED_GOODS', 'NEEDLE', 'SAMPLING']
  )
  return {
    runID: report.runID,
    order: order.orderNo,
    orderID,
    ...source,
    fingerprint: manifest.source.fingerprint,
    finishedAt: manifest.finishedAt,
    postgres: manifest.postgres.pass,
    requests: manifest.requestLogs.matched,
    lots: last.lots,
    steps: steps.map((step) => {
      const {
        sequence,
        role,
        label,
        rows,
        operations,
        gate,
        lots,
        version,
        plan,
        need,
        available,
        scope,
        returned,
        blocked,
        imageDigest,
        originReworkID,
        sourceIssue,
        sourceReceiptID,
        orderID,
        batchID,
        newBatchID,
        inspectionID,
        receiptID,
        decisionID,
        factID,
        taskID,
        reworkID,
        reviewAction, reviewVersion, ordered, issued, remaining, handoverBy, handoverAt, warehouseID,
        qty,
        action,
        gap,
        lotID,
        draftID,
      } = step
      return {
        sequence,
        role,
        label,
        rows,
        operations,
        gate,
        lots,
        version,
        plan,
        need,
        available,
        scope,
        returned,
        blocked,
        imageDigest,
        originReworkID,
        sourceIssue,
        sourceReceiptID,
        orderID,
        batchID,
        newBatchID,
        inspectionID,
        receiptID,
        decisionID,
        factID,
        taskID,
        reworkID,
        reviewAction,
        reviewVersion,
        ordered,
        issued,
        remaining,
        handoverBy,
        handoverAt,
        warehouseID,
        qty,
        action,
        gap,
        lotID,
        draftID,
        fg: step.fg.balance,
        aux: step.aux.balance,
      }
    }),
  }
}

export function localFlowRequest(req, localWorkbench) {
  return (
    localWorkbench === true &&
    !isDevWorkbenchProxyTransportRequest(req) &&
    isLoopbackRemoteAddress(req.socket?.remoteAddress) &&
    isLoopbackHostHeader(req.headers?.host) &&
    req.headers['sec-fetch-site'] === 'same-origin'
  )
}

export function createFlowHandler({ root, localWorkbench, testingService, sendJson, readStructureHash }) {
  return async (req, res, url) => {
    const fail = (status, message) => sendJson(res, status, { status: 'failed', message })
    if (!localFlowRequest(req, localWorkbench)) return fail(403, '请在本机独立效能工作台打开')
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      return fail(405, '这里只能查阅已有方案与试跑记录。')
    }
    if (url.search) return fail(400, '请求无效')
    if (url.pathname === `${FLOW_API}/${CYCLE_ACTION}`) {
      try {
        return sendJson(res, 200, { runs: testingService.listCycles() })
      } catch {
        return fail(503, '本机试跑清单暂时无法读取。')
      }
    }
    const parts = url.pathname.slice(FLOW_API.length + 1).split('/')
    if (!idPattern.test(parts[0]) || parts.length > 4) return fail(400, '方案编号无效')
    try {
      const [id, run, mode, sequence] = parts
      const saved = await readModel(root, id, readStructureHash)
      if (parts.length === 1) return sendJson(res, 200, saved)
      assert.ok(runPattern.test(run))
      const op = testingService.readCycle(run, id)
      const receipt =
        ['completed', 'not_proven'].includes(op.status) && op.exitCode === 0 ? await verifyCycle(root, op) : null
      if (parts.length === 2)
        { return sendJson(res, 200, {
          ...saved,
          operation: { id: op.id, status: op.status, message: op.message },
          receipt,
        }) }
      assert.ok(mode === 'image' && /^[1-9][0-9]{0,2}$/u.test(sequence))
      const step = receipt.steps[Number(sequence) - 1]
      const img = await readLocal(
        root,
        `${cycleDirectory(run)}/browser/production-cycle/${sequence.padStart(2, '0')}-${step.role}.png`,
        16 * 1024 * 1024
      )
      assert.equal(hash(img), step.imageDigest)
      assert.ok(img.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(img)
    } catch {
      return fail(404, '找不到匹配的方案或完整回执，不能判定通过。')
    }
  }
}

export async function requireProductionModel(root, id, readStructureHash) {
  const saved = await readModel(root, id, readStructureHash)
  assert.ok(saved.current && fitsProductionCycle(saved.model))
}
