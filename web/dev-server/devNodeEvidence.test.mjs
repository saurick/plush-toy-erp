import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDevBusinessChainAuditMiddleware } from './devBusinessChainAuditPlugin.mjs'
import { classifyReferences, nodeFreshness, readNodeEvidence, sourceChanges } from './devNodeEvidence.mjs'
import { DEV_CHAIN_AUDIT_API } from '../src/dev-workbench/config/devBusinessChainAudit.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const source = { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: false }
const node = 'purchase_accepted:posts_fact:purchase_lot'
const direct = 'server/internal/biz/purchase_receipt_access.go'
const shared = 'web/src/erp/router.jsx'

async function get(handler, headers = {}, query = '', method = 'GET', remoteAddress = '127.0.0.1') {
  const response = {
    statusCode: 200,
    setHeader() {},
    end(body) { this.body = JSON.parse(body) },
  }
  await handler({
    method,
    url: `${DEV_CHAIN_AUDIT_API}/node-evidence${query}`,
    headers: { host: 'localhost:5173', 'sec-fetch-site': 'same-origin', ...headers },
    socket: { remoteAddress },
  }, response, () => assert.fail('节点读取路由未匹配'))
  return response
}

test('同源 GET 不创建执行记录或恢复覆盖锁，仅独立本机可以读取源码身份', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'workbench-evidence-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const sentinel = path.join(dir, 'coverage.lock')
  await writeFile(sentinel, 'untouched')
  let reads = 0
  const middleware = (localWorkbench) => createDevBusinessChainAuditMiddleware({
    projectRoot: dir,
    localWorkbench,
    readIdentity: async () => { reads++; throw new Error('身份不可读') },
  })
  const local = middleware(true)
  assert.equal((await get(local, {}, '?file=server')).statusCode, 400)
  assert.equal((await get(local, {}, '?commit=HEAD')).statusCode, 400)
  assert.equal((await get(local, {}, '', 'POST')).statusCode, 405)
  assert.equal((await get(local, { 'sec-fetch-site': 'cross-site' })).statusCode, 403)
  assert.equal((await get(local, { origin: 'https://example.invalid' })).statusCode, 403)
  assert.equal((await get(local, { origin: 'https://localhost:5173' })).statusCode, 403)
  assert.equal((await get(local, { referer: 'http://example.invalid/__dev' })).statusCode, 403)
  assert.equal((await get(local, {}, '', 'GET', '192.0.2.1')).statusCode, 403)
  for (const response of [await get(middleware(false)), await get(local, { 'x-forwarded-for': '127.0.0.1' })]) {
    assert.equal(response.statusCode, 200)
    assert.equal(response.body.sourceDiffAvailable, false)
    assert.equal(response.body.batch, null)
    assert.equal(response.body.nodes, undefined)
  }
  assert.equal(reads, 0)
  assert.match((await get(local)).body.message, /工作区身份/u)
  assert.equal(reads, 1)
  assert.deepEqual(await readdir(dir), ['coverage.lock'])
  assert.equal(await readFile(sentinel, 'utf8'), 'untouched')
  const service = await readFile(new URL('./devNodeEvidence.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(service, /latestOperation|recoverInterruptedOperation|devQaCoveragePlugin|dev-coverage-operation-store/u)
})

test('共享路由、分发器和测试文件不会让采购入库变灰，脏基线保留原始警告和文件证据', async () => {
  const dispatcher = 'server/internal/service/jsonrpc_operational_fact.go'
  const testFile = 'web/src/erp/utils/purchaseInboundFlow.test.mjs'
  const refs = classifyReferences([direct, shared, dispatcher, testFile])
  assert.deepEqual(refs.directImplementationRefs, [direct])
  assert.deepEqual(refs.sharedInfraRefs, [shared, dispatcher])
  assert.deepEqual(refs.verificationRefs, [testFile])
  const key = 'purchase_to_inventory'
  const changes = new Map([[shared, 'worktree-dirty'], [testFile, 'worktree-dirty'], [dispatcher, 'worktree-dirty']])
  const options = {
    root,
    local: true,
    identity: async () => source,
    compare: async () => changes,
    list: async () => ({ batches: [{ id: 'rules', status: 'ready' }, { id: 'run', status: 'ready' }] }),
    read: async (id) => id === 'rules' ? { files: [{ path: 'test-results.json' }] } : {
      source: { ...source, dirty: true },
      execution: { status: 'verified', outcome: 'passed' },
      files: [{ path: 'execution.json' }],
      report: {
        scope: { sourceCommit: source.commit },
        chains: [{
          key,
          steps: [{ key: node, status: 'passed', evidence: [{ path: 'execution.json' }] }],
        }],
      },
      comparison: { chains: [{ key, status: 'unchanged', stepChanges: [] }] },
    },
  }
  const inbound = (result) => result.nodes.find(({ id }) => id === `step:${node}`)
  const baseline = await readNodeEvidence(options)
  assert.equal(baseline.batch, 'run')
  assert.equal(baseline.baselineDirtyWarning, true)
  assert.match(baseline.warning, /基线无法完整还原/u)
  assert.equal(inbound(baseline).nodeFreshness, 'unverified')
  assert.deepEqual(inbound(baseline).changes, [])
  changes.set(direct, 'worktree-dirty')
  const row = inbound(await readNodeEvidence(options))
  assert.equal(row.nodeFreshness, 'stale')
  assert.equal(row.levels.L4, 'stale')
  assert.deepEqual(row.changes, [{ file: direct, commit: 'worktree-dirty' }])
  assert.equal(row.executionStatus, 'passed')
  let calls = 0
  const drift = await readNodeEvidence({ ...options, identity: async () => ({ ...source, dirty: calls++ > 0 }) })
  assert.equal(drift.nodes, undefined)
  assert.equal(drift.sourceDiffAvailable, false)
  assert.match(drift.message, /工作区已变化/u)
  const remote = await readNodeEvidence({ ...options, local: false, identity: () => assert.fail(), compare: () => assert.fail() })
  assert.equal(remote.nodes, undefined)
  assert.equal(remote.chains[0].steps[0].status, 'passed')
})

test('本机节点证据并发合并，完成后缓存十秒，主动刷新和异常不沿用旧结果', async (t) => {
  let now = 100
  t.mock.method(Date, 'now', () => now)
  let reads = 0
  const cache = new Map()
  const options = {
    root,
    cache,
    local: true,
    identity: async () => source,
    list: async () => { reads++; return { batches: [] } },
  }
  const pending = readNodeEvidence(options)
  assert.equal(readNodeEvidence(options), pending)
  now += 12_000
  const result = await pending
  assert.ok(result.nodes.length)
  now += 9_999
  assert.equal(await readNodeEvidence(options), result)
  assert.equal(reads, 1)
  now++
  await readNodeEvidence(options)
  assert.equal(reads, 2)
  const forced = readNodeEvidence({ ...options, refresh: true })
  assert.equal(readNodeEvidence({ ...options, refresh: true }), forced)
  await forced
  assert.equal(reads, 3)
  assert.equal((await readNodeEvidence({ ...options, local: false })).nodes, undefined)
  assert.equal(reads, 4)
  cache.clear()
  const broken = { ...options, identity: async () => null }
  await readNodeEvidence(broken)
  await readNodeEvidence(broken)
  assert.equal(reads, 6)
  assert.equal(cache.size, 0)
  await assert.rejects(readNodeEvidence({ ...options, list: async () => { throw new Error('批次不可读') } }), /批次不可读/u)
  assert.equal(cache.size, 0)
})

test('失败优先，缺失和未读取分开，提交表达式不能交给 Git', async () => {
  const inputs = { batch: {}, direct: true, verified: true, changed: true }
  for (const status of ['failed', 'blocked']) assert.equal(nodeFreshness({ ...inputs, status }), status)
  assert.equal(nodeFreshness(inputs), 'missing')
  assert.equal(nodeFreshness({ direct: true }), 'not_read')
  assert.equal(nodeFreshness({ direct: false }), 'unmapped')
  assert.equal(nodeFreshness({ ...inputs, status: 'passed', mapped: true, sameSource: true, changed: false, definition: 'unchanged' }), 'passed')
  await assert.rejects(sourceChanges(root, 'HEAD~2', source.commit), /提交身份/u)
})
