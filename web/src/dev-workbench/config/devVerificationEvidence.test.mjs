import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDevVerificationEvidence,
  readDevVerificationEvidence,
  selectTargetVerificationOperation,
  targetVerificationState,
} from './devVerificationEvidence.mjs'
import { DEV_DELIVERY_TARGETS } from './devDelivery.mjs'

const SHA = 'a'.repeat(40)
function fixture() {
  const repository = { commit: SHA, dirty: false, fingerprint: 'b'.repeat(64) }
  const operations = Object.fromEntries(
    DEV_DELIVERY_TARGETS.map((target, i) => {
      const id = `operation-${i}`
      return [
        id,
        {
          id,
          target: target.key,
          gitSha: SHA,
          action: 'promote',
          status: 'passed',
          createdAt: '2026-10-24T00:00:00Z',
          gitlabRecord: { status: 'recorded' },
          stages: ['fresh_backup_and_restore_check', 'runtime_verified'].map(
            (id) => ({ id, status: 'passed' })
          ),
          evidence: {
            status: 'passed',
            receiptSha256: 'c'.repeat(64),
            checks: {
              releaseIdentity: true,
              health: true,
              ready: true,
              basicSmoke: true,
              publicEntry: true,
              backupRestore: true,
            },
            migration: {
              required: '20261023044447',
              readback: '20261023044447',
              readbackStatus: 'passed',
            },
            backup: {
              restoreChecked: true,
              sha256: 'd'.repeat(64),
              sizeBytes: 42,
            },
          },
        },
      ]
    })
  )
  return {
    delivery: {
      repository,
      targets: DEV_DELIVERY_TARGETS.map((target) => ({
        key: target.key,
        preflight: {
          status: 'passed',
          remote: {
            runtime: {
              serverSha: SHA,
              webSha: SHA,
              migrationVersion: '20261023044447',
            },
          },
        },
      })),
      operations: Object.values(operations),
    },
    operations,
  }
}

test('target runtime and complete receipts prove independent dimensions', () => {
  const input = fixture()
  input.delivery.documentSync = { total: 3, review: 1, blocked: 0, broken: 0, unverified: 0, ready: false }
  const result = buildDevVerificationEvidence(input)
  assert.deepEqual(result.documentSync, input.delivery.documentSync)
  assert.equal(result.targetsVerified, true)
  assert.equal(result.targets.length, 3)
  assert(
    result.targets.every((target) =>
      Object.values(target.verification).every(Boolean)
    )
  )
})

test('选定环境的状态按当前版本和本环境回执隔离，读取中或错误时不能沿用通过结论', () => {
  const input = fixture()
  const [demo, customer, production] = DEV_DELIVERY_TARGETS
  input.delivery.targets[2].preflight.remote.runtime.webSha = 'f'.repeat(40)
  const evidence = {
    ...buildDevVerificationEvidence(input),
    pending: { targets: [customer.key] },
    failed: { targets: [production.key] },
  }
  assert.equal(evidence.targetsVerified, false)
  assert.equal(targetVerificationState(evidence, demo.key, true, false).verified('migration'), true)
  assert.equal(targetVerificationState(evidence, customer.key, true, false).verified('migration'), false)
  assert.equal(targetVerificationState(evidence, production.key, false, false).failed, true)
  assert.equal(targetVerificationState(evidence, demo.key, false, true).verified('recovery'), false)
  assert.equal(targetVerificationState(evidence, 'unknown', false, false).verified('tests'), false)
  assert.equal(targetVerificationState(null, demo.key, true, false).pending, true)
})

test('live health cannot substitute for absent target receipts', () => {
  const input = fixture()
  input.operations = {}
  const result = buildDevVerificationEvidence(input)
  assert.equal(result.targetsVerified, false)
  assert(
    result.targets.every(
      (target) => !Object.values(target.verification).some(Boolean)
    )
  )
})

test('unavailable or partially verified archives cannot reuse local receipts as complete target proof', async () => {
  for (const archiveStatus of ['partial', 'unavailable']) {
    const input = fixture()
    const result = await readDevVerificationEvidence({
      deliveryClient: {
        summary: async () => input.delivery,
        history: async ({ target }) => ({
          integrity: {
            archiveStatus: target === 'demo-133' ? archiveStatus : 'ready',
          },
          operations: input.delivery.operations.filter(
            (item) => item.target === target
          ),
        }),
        operation: async (id) => input.operations[id],
      },
    })
    assert.equal(result.targets[0].passed, false)
    assert.equal(result.targets[1].passed, true)
    assert.equal(result.failed.targets.includes('demo-133'), true)
  }
})

test('each target dimension fails closed on missing, false, mismatched and historical proof', () => {
  for (const mutate of [
    (x) => {
      x.operations['operation-0'].evidence.checks.basicSmoke = false
    },
    (x) => {
      delete x.operations['operation-0'].evidence.checks.publicEntry
    },
    (x) => {
      x.operations['operation-0'].evidence.backup.restoreChecked = false
    },
    (x) => {
      x.operations['operation-0'].evidence.backup.sha256 = ''
    },
    (x) => {
      x.operations['operation-0'].evidence.migration.readback = '20260101000000'
    },
    (x) => {
      x.operations['operation-0'].evidence.migration.required = null
    },
    (x) => {
      x.operations['operation-0'].gitlabRecord.status = 'unavailable'
    },
    (x) => {
      x.operations['operation-0'].evidence.receiptSha256 = null
    },
    (x) => {
      x.operations['operation-0'].target = 'production-133'
    },
    (x) => {
      x.operations['operation-0'].gitSha = 'f'.repeat(40)
    },
    (x) => {
      x.delivery.targets[0].preflight.status = 'unavailable'
    },
    (x) => {
      x.delivery.targets[0].preflight.remote.runtime.webSha = 'f'.repeat(40)
    },
  ]) {
    const input = fixture()
    mutate(input)
    assert.equal(buildDevVerificationEvidence(input).targets[0].passed, false)
  }
})

test('independent workbench updates preserve proof of the running ERP SHA without claiming the candidate is deployed', () => {
  const input = fixture()
  input.delivery.repository = {
    ...input.delivery.repository,
    commit: 'e'.repeat(40),
  }
  const result = buildDevVerificationEvidence(input)
  assert.equal(result.targetsVerified, false)
  assert(
    result.targets.every(
      (target) => target.passed && !target.current && target.runtimeSha === SHA
    )
  )
  input.delivery.repository.dirty = true
  assert(
    buildDevVerificationEvidence(input).targets.every((target) => target.passed)
  )
})

test('仓库或版本缺失不能覆盖独立回执，预检失败限于对应目标', async () => {
  const input = fixture()
  input.delivery.repository = null
  input.delivery.issues = [{ code: 'gitlab_provider_unavailable' }, { code: 'target_preflight_unavailable_customer_test_133' }]
  input.delivery.targets[1].preflight = null
  const result = await readDevVerificationEvidence({
    deliveryClient: {
      summary: async () => input.delivery,
      history: async ({ target }) => ({ operations: input.delivery.operations.filter((item) => item.target === target) }),
      operation: async (id) => input.operations[id],
    },
  })
  assert.equal(result.repository, null)
  assert.equal(result.versionsUnavailable, true)
  assert.equal(result.targets[0].passed, true)
  assert.equal(result.targets[0].current, false)
  assert.equal(result.targets[0].workspaceComparable, false)
  assert.deepEqual(result.failed.targets, ['customer-test-133'])
  assert.equal(result.targetsVerified, false)
  input.delivery.issues = []
  assert.equal(buildDevVerificationEvidence(input).versionsUnavailable, false)
})

test('a later failed or unknown attempt is never hidden by an older successful receipt', () => {
  const input = fixture()
  input.delivery.operations.push({
    ...input.delivery.operations[0],
    id: 'newer',
    status: 'not_proven',
    createdAt: '2026-10-24T01:00:00Z',
  })
  assert.equal(
    selectTargetVerificationOperation(input.delivery, input.delivery.targets[0])
      .id,
    'newer'
  )
  assert.equal(buildDevVerificationEvidence(input).targets[0].passed, false)
})

test('partial read failures preserve independently available evidence and expose the gap', async () => {
  const input = fixture()
  const result = await readDevVerificationEvidence({
    deliveryClient: {
      summary: async () => input.delivery,
      history: async ({ target }) => ({
        operations: input.delivery.operations.filter(
          (item) => item.target === target
        ),
      }),
      operation: async (id) => {
        if (id === 'operation-0') throw new Error('private error')
        return input.operations[id]
      },
    },
  })
  assert.equal(result.targets[0].passed, false)
  assert.equal(result.targets[1].passed, true)
  assert.equal(result.errors.length, 1)
  assert.doesNotMatch(JSON.stringify(result), /private error|private token/u)
})

test('target-only reads verify receipts without requesting CI', async () => {
  const input = fixture()
  let ciRequests = 0
  const result = await readDevVerificationEvidence({
    qualityClient: {
      summary: async () => {
        ciRequests += 1
        return input.quality
      },
    },
    deliveryClient: {
      summary: async () => input.delivery,
      history: async ({ target }) => ({ operations: input.delivery.operations.filter((item) => item.target === target) }),
      operation: async (id) => input.operations[id],
    },
  })
  assert.equal(ciRequests, 0)
  assert.equal('ci' in result, false)
  assert.equal('ci' in result.pending, false)
  assert(result.targets.every(({ passed }) => passed))
  assert.deepEqual(result.errors, [])
})

test('取消读取后不发布迟到的目标结果', async () => {
  const controller = new AbortController()
  const updates = []
  const pending = readDevVerificationEvidence({
    signal: controller.signal,
    deliveryClient: { summary: async () => fixture().delivery },
    onUpdate: (value) => updates.push(value),
  })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(updates.length, 0)
})

test('a ready target remains available while another target history is delayed', async () => {
  const input = fixture()
  let releaseHistory
  let visible
  const ready = new Promise((resolve) => {
    visible = resolve
  })
  const delayed = new Promise((resolve) => {
    releaseHistory = resolve
  })
  const slow = input.delivery.targets[0].key
  const request = readDevVerificationEvidence({
    deliveryClient: {
      summary: async () => input.delivery,
      history: async ({ target }) => {
        if (target === slow) await delayed
        return {
          operations: input.delivery.operations.filter(
            (item) => item.target === target
          ),
        }
      },
      operation: async (id) => input.operations[id],
    },
    onUpdate: (value) => {
      if (value.targets[1].passed) visible(value)
    },
  })
  const partial = await ready
  assert(partial.pending.targets.includes(slow))
  assert.equal(partial.targets[0].passed, false)
  assert.equal(partial.targets[1].passed, true)
  releaseHistory()
  assert.equal((await request).targetsVerified, true)
})
