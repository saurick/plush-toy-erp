import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appendChangeEvidence,
  applyProductChange,
  productChangeHistory,
} from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { runChangeCommand } from './productChangeCli.mjs'

const sha = 'a'.repeat(40)
const deployment = { id: 'operation-1', target: 'demo-133', sha: 'b'.repeat(40), version: 'v1.2.3' }
const create = {
  key: 'create-change',
  action: 'create',
  values: {
    title: '试算规则',
    area: 'finance',
    type: 'rule',
    summary: '确认试算范围',
    boundary: '内部模拟',
    acceptance: '金额一致',
  },
}
const decide = {
  key: 'confirm-rule',
  action: 'decide',
  id: 7,
  revision: 1,
  values: { reason: '核对', confirmation: '负责人已确认', scope: '试算', rule: '按月', previousRule: '按次' },
}

function fixture() {
  let record
  const writes = []
  const save = (input) => {
    const previous = writes.find((row) => row.requestId === input.requestId)
    if (previous) {
      assert.deepEqual(input, previous)
      return record
    }
    const apply = ['verify', 'accept'].includes(input.action) ? appendChangeEvidence : applyProductChange
    record = { id: 7, ...apply(record, input, '2026-12-17T00:00:00Z') }
    writes.push(input)
    return record
  }
  const store = { get: () => record, list: () => (record ? [record] : []), save, appendEvidence: save }
  const run = (input) =>
    runChangeCommand(input, {
      store,
      trace: async () => ({ sha, deployments: { items: [deployment] } }),
      check: async ({ version }) => ({
        version,
        sha,
        tests: 3,
        passed: false,
        dirty: true,
        fingerprint: '1'.repeat(64),
        label: '模拟验证',
      }),
    })
  return { run, writes, store }
}

test('Codex 先查后登记，同一指令可重放，普通修正不丢原范围', async () => {
  const { run, writes, store } = fixture()
  const find = { action: 'find', query: create.values.title }
  assert.deepEqual(await run(find), [])
  const added = await run(create)
  assert.deepEqual(await run(create), added)
  assert.equal(writes.length, 1)
  assert.equal((await run(find))[0].id, 7)
  await assert.rejects(run({ action: 'trailer', id: 7, version: 1 }), { code: 'conflict' })
  const confirmed = await run(decide)
  assert.deepEqual(await run(decide), confirmed)
  assert.equal(confirmed.version, 1)
  const trailer = await run({ action: 'trailer', id: 7, version: 1 })
  assert.match(trailer, /^Requirement-Decision: [a-f0-9]{64}$/u)
  await run({ id: 7, revision: 2, key: 'title', action: 'correct', values: { title: '试算' } })
  assert.equal(store.get().boundary, create.values.boundary)
  assert.equal(store.get().status, 'confirmed')
  await run({ id: 7, revision: 3, key: 'rule', action: 'correct', values: { boundary: '调整范围' } })
  await assert.rejects(run({ action: 'trailer', id: 7, version: 1 }), { code: 'conflict' })
})

test('验证失败、目标部署和明确验收分别留证，拒绝串单、猜测及过期修订', async () => {
  const { run, store } = fixture()
  await run(create)
  await run(decide)
  const verified = await run({ id: 7, revision: 2, key: 'check', action: 'verify', version: 1 })
  assert.equal(verified.evidence.passed, false)
  const accept = {
    id: 7,
    revision: 3,
    key: 'feedback',
    action: 'accept',
    version: 1,
    sha,
    values: { operation: deployment.id, result: 'failed', role: '项目负责人', reference: '演练反馈 A' },
  }
  await assert.rejects(run({ ...accept, sha: 'c'.repeat(40) }), { code: 'conflict' })
  await assert.rejects(run({ ...accept, revision: 2 }), { code: 'conflict' })
  await assert.rejects(run({ ...accept, values: { ...accept.values, operation: 'other' } }), { code: 'conflict' })
  await assert.rejects(run({ ...accept, values: { ...accept.values, reference: '' } }), { code: 'invalid' })
  await assert.rejects(run({ ...accept, version: 3 }), { code: 'invalid' })
  const result = await run(accept)
  assert.equal(result.version, 1)
  assert.equal(result.status, 'confirmed')
  const events = productChangeHistory(store.get())
  assert.equal(events[0].target, deployment.target)
  assert.equal(events[0].release, deployment.version)
  assert.equal(events[0].implementation, sha)
  assert.equal(events[0].sha, deployment.sha)
  assert.equal(events[0].result, 'failed')
  assert.equal(events[1].type, 'verified')
  assert.equal(events[2].decisionVersion, 1)
  assert.throws(() => applyProductChange(store.get(), { ...accept, revision: 4 }, ''), { code: 'invalid' })
})
