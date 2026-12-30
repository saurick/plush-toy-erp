import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { assertRetiredEndpoints } from './evidenceRead.test-support.mjs'
import { createDevCustomerConfigMiddleware, listReleaseBatches } from './devCustomerImportDryRunPlugin.mjs'
import { createOrReuseDevCustomerConfigOperation, readDevCustomerConfigOperation, recoverInterruptedDevCustomerConfigOperations, resolveDevCustomerConfigOperationStore, transitionDevCustomerConfigOperation } from '../../scripts/qa/dev-customer-config-operation-store.mjs'

async function temporaryRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'plush-customer-config-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('release batch listing returns only direct date directories, newest first', async (t) => {
  const projectRoot = await temporaryRoot(t)
  const releaseRoot = path.join(
    projectRoot,
    'deployments',
    'yoyoosun',
    'evidence',
    'releases'
  )
  await mkdir(path.join(releaseRoot, '2026-07-03'), { recursive: true })
  await mkdir(path.join(releaseRoot, '2026-07-11'))
  await mkdir(path.join(releaseRoot, 'latest'))
  await writeFile(path.join(releaseRoot, '2026-07-12'), 'not a directory')
  assert.deepEqual(await listReleaseBatches(projectRoot, 'yoyoosun'), [
    '2026-07-11',
    '2026-07-03',
  ])
})

test('operation recovery scans the complete store and oversized results cannot replace the last valid state', async (t) => {
  const root = await temporaryRoot(t)
  const store = resolveDevCustomerConfigOperationStore(root)
  const created = []
  for (let index = 0; index < 101; index += 1) {
    const uuid = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    created.push(
      createOrReuseDevCustomerConfigOperation(store, {
        action: 'dry-run',
        customerKey: 'yoyoosun',
        idempotencyKey: `customer-config:dry-run:yoyoosun:${uuid}`,
        now: new Date(Date.UTC(2026, 8, 25, 1, 0, index)).toISOString(),
      }).operation
    )
  }

  assert.equal(
    recoverInterruptedDevCustomerConfigOperations(
      store,
      '2026-09-25T03:00:00.000Z'
    ).length,
    101
  )
  assert.equal(
    readDevCustomerConfigOperation(store, created[0].id).status,
    'not_proven'
  )
  assert.equal(
    readDevCustomerConfigOperation(store, created.at(-1).id).status,
    'not_proven'
  )

  const oversized = createOrReuseDevCustomerConfigOperation(store, {
    action: 'dry-run',
    customerKey: 'yoyoosun',
    idempotencyKey:
      'customer-config:dry-run:yoyoosun:55555555-5555-4555-8555-555555555555',
    now: '2026-09-25T03:00:01.000Z',
  }).operation
  assert.throws(
    () =>
      transitionDevCustomerConfigOperation(store, oversized.id, {
        status: 'passed',
        message: 'oversized result',
        result: { details: 'x'.repeat(300 * 1024) },
        now: '2026-09-25T03:00:02.000Z',
      }),
    /too large/u
  )
  assert.equal(
    readDevCustomerConfigOperation(store, oversized.id).status,
    'running'
  )
})

async function invoke(handler, { url }) {
  const response = {
    setHeader() { return this },
    end(value) { this.body = JSON.parse(value) },
  }
  await handler({
    url,
    method: 'GET',
    headers: { host: 'localhost:5175' },
    socket: { remoteAddress: '127.0.0.1' },
  }, response, assert.fail)
  return response
}

test('middleware returns registered batches and operation history without raw process output', async () => {
  const middleware = createDevCustomerConfigMiddleware({
    service: {
      async releaseBatches(customerKey) {
        assert.equal(customerKey, 'yoyoosun')
        return ['2026-07-11']
      },
      operations(customerKey) {
        assert.equal(customerKey, 'yoyoosun')
        return [{ id: 'safe-operation' }]
      },
    },
  })
  const batches = await invoke(middleware, {
    url: '/__dev/api/customer-config/release-batches?customerKey=yoyoosun',
  })
  assert.equal(batches.statusCode, 200)
  assert.deepEqual(batches.body.batches, ['2026-07-11'])

  const operations = await invoke(middleware, {
    url: '/__dev/api/customer-config/operations?customerKey=yoyoosun',
  })
  assert.equal(operations.statusCode, 200)
  assert.deepEqual(operations.body.operations, [{ id: 'safe-operation' }])
  assert.equal(JSON.stringify(operations.body).includes('stderr'), false)
  assert.equal(JSON.stringify(operations.body).includes('stdout'), false)
})

test('retired endpoints deny even same-origin requests without reading a body', async () => {
  await assertRetiredEndpoints(createDevCustomerConfigMiddleware, [
    '/__dev/api/customer-import/dry-run',
    '/__dev/api/customer-config/session',
    '/__dev/api/customer-config/drafts',
    '/__dev/api/customer-config/release-readiness',
    '/__dev/api/customer-config/runtime-manifest',
  ])
})
