import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEV_COVERAGE_OPERATION_API_PREFIX,
  DEV_COVERAGE_OPERATION_KIND,
  createDevCoverageOperationClient,
  getDevCoverageOperationPresentation,
  normalizeDevCoverageOperation,
  normalizeOptionalDevCoverageOperation,
} from './devCoverageOperation.mjs'

const ID = '123e4567-e89b-42d3-a456-426614174000'
const NOW = '2026-07-29T08:00:00.000Z'

function operation(overrides = {}) {
  const status = overrides.status || 'running'
  const stage = overrides.stage || 'go'
  const terminal = ['completed', 'failed', 'not_proven'].includes(status)
  const message = overrides.message || '正在采集 Go 测试与代码覆盖'
  return {
    kind: DEV_COVERAGE_OPERATION_KIND,
    id: ID,
    profile: 'baseline',
    repository: {
      commit: 'a'.repeat(40),
      dirty: true,
      fingerprint: 'b'.repeat(64),
    },
    status,
    stage,
    outcome: overrides.outcome ?? (status === 'completed' ? 'passed' : null),
    exitCode: overrides.exitCode ?? (status === 'completed' ? 0 : null),
    revision: 2,
    createdAt: NOW,
    updatedAt: NOW,
    finishedAt: terminal ? NOW : null,
    message,
    events: [{ at: NOW, status, stage, message }],
  }
}

function jsonResponse(payload, { ok = true } = {}) {
  return {
    ok,
    async json() {
      return payload
    },
  }
}

test('coverage operation validator accepts only the exact public contract', () => {
  assert.deepEqual(normalizeDevCoverageOperation(operation()).id, ID)
  assert.throws(
    () => normalizeDevCoverageOperation({ ...operation(), command: 'pwd' }),
    /unsupported fields/u
  )
  const inconsistent = operation({
    status: 'completed',
    stage: 'finished',
  })
  inconsistent.outcome = null
  assert.throws(
    () => normalizeDevCoverageOperation(inconsistent),
    /inconsistent/u
  )
  assert.equal(
    normalizeOptionalDevCoverageOperation({ ...operation(), token: 'x' }),
    null
  )
})

test('coverage operation presentation reports bounded baseline progress', () => {
  assert.deepEqual(getDevCoverageOperationPresentation(operation()), {
    active: true,
    terminal: false,
    label: '正在采集',
    tone: 'primary',
    stageLabel: '第 3/11 阶段 · Go 测试与代码覆盖',
    step: 3,
    totalSteps: 11,
    percentage: 27,
  })
  const issues = getDevCoverageOperationPresentation(
    operation({
      status: 'completed',
      stage: 'finished',
      outcome: 'issues',
      exitCode: 2,
    })
  )
  assert.equal(issues.label, '采集完成，有失败或缺失项')
  assert.equal(issues.tone, 'warning')
  assert.equal(issues.percentage, 100)
})

test('覆盖采集记录仅允许按运行编号读取', async () => {
  const client = createDevCoverageOperationClient({
    async fetchImpl(url, options) {
      assert.equal(url, `${DEV_COVERAGE_OPERATION_API_PREFIX}/${ID}`)
      assert.equal(options.method, 'GET')
      assert.equal(options.body, undefined)
      return jsonResponse({ kind: 'plush.dev-qa-coverage-operation-result', operation: operation({ stage: 'web' }) })
    },
  })
  assert.deepEqual(Object.keys(client), ['read'])
  assert.equal((await client.read(ID)).stage, 'web')
})

test('coverage client rejects invalid ids and malformed response contracts', async () => {
  const client = createDevCoverageOperationClient({
    fetchImpl: async () =>
      jsonResponse({
        kind: 'plush.dev-qa-coverage-operation-result',
        operation: { ...operation(), args: ['--strict'] },
      }),
  })
  await assert.rejects(() => client.read('../private'), /任务标识无效/u)
  await assert.rejects(() => client.read(ID), /unsupported fields/u)
})

test('只读采集跟踪拒绝另一次任务的有效回执', async () => {
  const client = createDevCoverageOperationClient({
    fetchImpl: async () => jsonResponse({
      kind: 'plush.dev-qa-coverage-operation-result', operation: operation(),
    }),
  })
  await assert.rejects(client.read('00000000-0000-4000-8000-000000000009'))
})
