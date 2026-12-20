import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { CI_STRICT_JOB_NAMES } from '../../scripts/qa/ci-quality-shard.mjs'
import { appendChangeEvidence, productChangeHistory } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { createChangeTraceReader, decisionIdentity, decisionTrailer, linkedCommits } from './productChangeTrace.mjs'
import { createDevProductChangeRecordsPlugin } from './devProductChangeRecordsPlugin.mjs'

const event = { type: 'decided', at: '2026-12-17T03:00:00Z', decision: { rule: '审批后办理', scope: '销售' } }
const record = { id: 7, status: 'confirmed', events: [{ type: 'created' }, event] }
const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)
const provider = {
  async listPipelineTimings() {
    return {
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [
        {
          id: 12,
          gitSha: sha,
          workflow: 'ci',
          event: 'push',
          status: 'completed',
          conclusion: 'success',
          jobs: CI_STRICT_JOB_NAMES.map((name, index) => ({
            name,
            id: index + 1,
            status: 'completed',
            conclusion: 'success',
          })),
        },
      ],
    }
  },
  async listVersions() {
    return [sha, other].map((gitSha) => ({ status: 'published', gitSha, version: '1.0.0', completeAssets: true }))
  },
}

test('决定身份固定在原事件，修正、重排字段与后续决定不改变其关联', () => {
  const identity = decisionIdentity(record, 1)
  const next = {
    ...record,
    events: [...record.events, { type: 'corrected' }, { ...event, at: '2026-12-18T01:00:00Z' }],
  }
  assert.equal(decisionIdentity(next, 1), identity)
  assert.notEqual(decisionIdentity(next, 2), identity)
  assert.equal(
    decisionIdentity(
      { ...record, events: [{ type: 'created' }, { ...event, decision: { scope: '销售', rule: '审批后办理' } }] },
      1
    ),
    identity
  )
  assert.throws(() => decisionTrailer(next, 1), { code: 'conflict' })
  assert.throws(() => decisionTrailer({ ...record, status: 'pending' }, 1), { code: 'conflict' })
  assert.throws(() => decisionTrailer(record, 2), { code: 'conflict' })
  assert.throws(() => appendChangeEvidence(record, { action: 'verify', values: {}, revision: 1 }), { code: 'conflict' })
  assert.deepEqual(
    productChangeHistory(next)
      .filter((item) => item.decisionVersion)
      .map((item) => item.decisionVersion),
    [2, 1]
  )
})

test('隔离 Git 历史仅匹配真实尾注，区分发布提交、后续包含和更早的版本', async (t) => {
  const projectRoot = mkdtempSync(path.join(os.tmpdir(), 'plush-decision-'))
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }))
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  for (const key of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).trim().split('\n')) {
    delete env[key]
  }
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: projectRoot, env, encoding: 'utf8' }
    ).trim()
  git('init', '-q')
  const add = (message) => {
    git('commit', '--allow-empty', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  const tag = decisionTrailer(record, 1)
  const before = add(`test: 引用 ${tag}`)
  const exact = add(`test: 实现\n\n${tag}`)
  const later = add('test: 另一个改动')
  assert.deepEqual(
    (await linkedCommits(projectRoot, decisionIdentity(record, 1))).map((item) => item.sha),
    [exact]
  )
  const read = createChangeTraceReader({
    projectRoot,
    provider: {
      ...provider,
      listVersions: async () =>
        [later, exact, before].map((gitSha) => ({ gitSha, status: 'published', completeAssets: true })),
    },
  })
  const result = await read(record, 1)
  assert.deepEqual(
    result.releases.items.map((item) => [item.sha, item.exact]),
    [
      [later, false],
      [exact, true],
    ]
  )
  assert.equal(result.ci.status, 'missing')
  assert.deepEqual(result.deployments.items, [])
  await assert.rejects(read(record, 1, before), { code: 'invalid' })
})

test('只投影同一提交 CI，文档通过、制品、部署和不可读分别判断', async () => {
  const read = (override = {}) =>
    createChangeTraceReader({
      commits: async () => [{ sha }],
      provider,
      receipts: () => [],
      contains: async (a, b) => a === b,
      ...override,
    })(record, 1)
  const calls = []
  const local = await read({
    localOnly: true,
    provider: {
      listPipelineTimings: () => calls.push('pipelines'),
      listVersions: () => calls.push('versions'),
    },
  })
  assert.deepEqual(calls, [])
  assert.equal(local.sha, sha)
  assert.equal('ci' in local || 'releases' in local, false)
  assert.deepEqual(local.deployments.items, [])
  const full = await read()
  assert.equal(full.ci.status, 'passed')
  assert.equal(full.releases.items.length, 1)
  assert.equal(full.deployments.items.length, 0)
  const timings = await provider.listPipelineTimings()
  timings.runs[0].jobs = ['plan', 'quality_docs', 'CI Gate'].map((name, id) => ({
    name,
    id,
    status: 'completed',
    conclusion: 'success',
  }))
  const docs = await read({ provider: { listPipelineTimings: async () => timings } })
  assert.equal(docs.ci.status, 'docs_passed')
  assert.equal(docs.releases.status, 'unavailable')
  const failed = await read({
    provider: {},
    receipts: () => {
      throw new Error('broken')
    },
  })
  assert.equal(failed.ci.status, 'unavailable')
  assert.equal(failed.deployments.status, 'unavailable')
  assert.equal(
    (
      await read({
        commits: async () => {
          throw new Error('no history')
        },
      })
    ).git,
    'unavailable'
  )
})

test('证据入口只接受指定记录、决定版本、完整提交，只读且不返回需求正文', async () => {
  let handle
  createDevProductChangeRecordsPlugin({
    store: { get: async (id) => (id === 7 ? record : undefined) },
    trace: createChangeTraceReader({ commits: async () => [] }),
  }).configureServer({
    middlewares: {
      use(fn) {
        handle = fn
      },
    },
  })
  const request = async (query, method = 'GET') => {
    const response = {
      setHeader() {},
      writeHead(status) {
        this.status = status
      },
      end(body) {
        this.data = JSON.parse(body)
      },
    }
    await handle(
      {
        method,
        url: `/__dev/api/product-change-records/trace?${query}`,
        headers: { host: '127.0.0.1:15202' },
        socket: { remoteAddress: '127.0.0.1' },
      },
      response
    )
    return response
  }
  const base = 'id=7&version=1'
  assert.deepEqual((await request(base)).data, { id: 7, version: 1, git: 'read', commits: [] })
  for (const suffix of ['&id=8', '&sha=HEAD', '&extra=1', '&version=2']) {
    assert.equal((await request(base + suffix)).status, 400)
  }
  assert.equal((await request(base, 'POST')).status, 405)
  assert.equal((await request('id=8&version=1')).status, 404)
})
