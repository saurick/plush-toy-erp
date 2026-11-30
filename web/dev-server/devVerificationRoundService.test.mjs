import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createDevVerificationRoundService } from './devVerificationRoundService.mjs'
import { createDevQaTestingMiddleware } from './devQaTestingPlugin.mjs'

const ID = '4e58627d-f0e6-4974-afb5-1cc61cf3b06b'
const PATH = '/__dev/api/qa/testing/rounds'

async function tempRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'plush-round-archive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('an absent archive returns no records and creates no store', async (t) => {
  const root = await tempRoot(t)
  const service = createDevVerificationRoundService({ root, runner: {} })
  assert.deepEqual(service.list(), [])
  assert.throws(() => service.read(ID), { status: 404 })
  assert.deepEqual(await readdir(root), [])
})

test('archive reads existing SQLite candidates and conclusions without rewriting them', async (t) => {
  const root = await tempRoot(t)
  const directory = path.join(root, 'output/dev-workbench')
  await mkdir(directory, { recursive: true })
  const file = path.join(directory, 'verification-rounds.sqlite')
  const database = new DatabaseSync(file)
  database.exec('CREATE TABLE rounds (id TEXT PRIMARY KEY, revision INTEGER, content TEXT)')
  const round = {
    id: ID,
title: '历史验证',
customer: 'fixture',
createdAt: '2026-11-28T00:00:00Z',
    versions: [{ number: 1 }],
attempts: [
      { id: 'stored-result', type: 'audit', receipt: { status: 'failed', note: '保留原失败' } },
      { id: 'missing-result', type: 'runner', version: 1, definition: {} },
    ],
    conclusions: [{ version: 1, checks: [{ attemptId: 'stored-result', status: 'failed' }] }],
  }
  database.prepare('INSERT INTO rounds VALUES (?, ?, ?)').run(ID, 1, JSON.stringify(round))
  database.close()
  const before = await readFile(file)
  const service = createDevVerificationRoundService({ root, runner: { readArchivedAttempt: () => null } })
  t.after(() => service.close())
  assert.equal(service.list().at(0).id, ID)
  assert.deepEqual(service.read(ID), round)
  const evidence = await service.evidence(ID)
  assert.equal(evidence['stored-result'].status, 'failed')
  assert.equal(evidence['missing-result'].status, 'not_proven')
  service.close()
  assert.deepEqual(await readFile(file), before)
  assert.deepEqual(await readdir(directory), ['verification-rounds.sqlite'])
})

test('round archive HTTP keeps the three GET paths and rejects legacy writes', async () => {
  const middleware = createDevQaTestingMiddleware({
    service: {},
    roundService: {
      list: () => [{ id: ID }],
      read: (id) => ({ id }),
      evidence: async () => ({ existing: { status: 'failed' } }),
    },
  })
  async function request(method, url) {
    const headers = {}
    let body
    const response = { setHeader: (name, value) => { headers[name] = value }, end: (text) => { body = JSON.parse(text) } }
    await middleware({ url, method, headers: { host: '127.0.0.1:15202' }, socket: { remoteAddress: '127.0.0.1' } }, response, () => assert.fail('unexpected next handler'))
    return { status: response.statusCode, headers, body }
  }
  assert.deepEqual((await request('GET', PATH)).body.rounds, [{ id: ID }])
  assert.deepEqual((await request('GET', `${PATH}/${ID}`)).body.round, { id: ID })
  assert.equal((await request('GET', `${PATH}/${ID}/evidence`)).body.receipts.existing.status, 'failed')
  for (const [method, url] of [['POST', PATH], ['GET', `${PATH}/${ID}/data`], ['GET', '/__dev/api/qa/testing/round-context']]) {
    const result = await request(method, url)
    assert.equal(result.status, 405)
    assert.equal(result.headers.Allow, 'GET')
  }
})
