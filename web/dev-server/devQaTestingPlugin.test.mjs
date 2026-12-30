import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadConfigFromFile } from 'vite'

import { assertRetiredEndpoints } from './evidenceRead.test-support.mjs'
import { DEV_TESTING_ACTIONS } from '../../scripts/qa/dev-testing-operation-store.mjs'
import { DEV_TESTING_AVAILABLE_ACTIONS, normalizeDevTestingPlan, normalizeDevTestingSummary } from '../src/dev-workbench/config/devTestingOperation.mjs'
import {
  buildDevQaTestingCommand,
  DEV_QA_PRESSURE_REPORTS_API_PATH,
  createDevQaTestingMiddleware,
  createDevQaTestingPlugin,
  createDevQaTestingService,
  readDevQaGitHookGovernance,
  validateDevQaTestingAction,
} from './devQaTestingPlugin.mjs'

const ID = '123e4567-e89b-42d3-a456-426614174000'
test('testing action keys stay aligned between the authoritative store and frontend consumers', () => {
  assert.deepEqual(DEV_TESTING_AVAILABLE_ACTIONS.map((action) => action.key).sort(), DEV_TESTING_ACTIONS.filter((action) => !['named-web', 'production-cycle'].includes(action)).sort())
})
test('chain checks accept only registered chain scope and a fixed script with an operation-bound batch', () => {
  const payload = { idempotencyKey: `testing:chain-rules:${ID}`, chainKey: 'production_exception' }
  assert.equal(validateDevQaTestingAction({ action: 'chain-rules', payload }).payload.chainKey, payload.chainKey)
  for (const invalid of [
    { ...payload, chainKey: 'unknown' },
    { ...payload, chainKey: '../shell' },
    { ...payload, command: 'true' },
    { ...payload, projectRoot: '/other' },
  ]) assert.throws(() => validateDevQaTestingAction({ action: 'chain-rules', payload: invalid }))
  const command = buildDevQaTestingCommand({ action: 'chain-rules', chainKey: payload.chainKey, operationId: ID, nodeRuntime: '/runtime/node', projectRoot: '/project' })
  assert.deepEqual(command.args, ['scripts/qa/business-chain-rule-check.mjs', '--chain', payload.chainKey, '--batch', `rules-${ID}`, '--run'])
  assert.equal(command.env.GIT_OPTIONAL_LOCKS, '0')
})
const REPOSITORY = Object.freeze({
  commit: 'a'.repeat(40),
  dirty: true,
  fingerprint: 'b'.repeat(64),
})
const CHANGED_REPOSITORY = Object.freeze({
  ...REPOSITORY,
  fingerprint: 'c'.repeat(64),
})

async function project(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'plush-testing-plugin-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const HOOK_FILES = Object.freeze([
  '.githooks/pre-commit',
  '.githooks/commit-msg',
  '.githooks/pre-push',
  'scripts/git-hooks/pre-commit.sh',
  'scripts/git-hooks/commit-msg.sh',
  'scripts/git-hooks/pre-push.sh',
  'scripts/qa/prepare-push.sh',
])
const HOOK_CHECK_KEYS = Object.freeze([
  'hooks-path',
  'pre-commit-entry',
  'commit-msg-entry',
  'pre-push-entry',
  'pre-commit-runner',
  'commit-msg-runner',
  'pre-push-runner',
  'prepare-push',
])
const READY_HOOKS = Object.freeze({
  status: 'ready',
  expectedHooksPath: '.githooks',
  configuredHooksPath: '.githooks',
  checks: HOOK_CHECK_KEYS.map((key) => ({ key, status: 'ready' })),
})

async function writeExecutableHookFixture(root) {
  for (const sourcePath of HOOK_FILES) {
    const target = path.join(root, sourcePath)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, '#!/bin/sh\nexit 0\n', 'utf8')
    await chmod(target, 0o755)
  }
}

test('testing action contract accepts only fixed allowlisted intent', () => {
  const value = {
    action: 'fast',
    payload: { idempotencyKey: `testing:fast:${ID}` },
  }
  assert.equal(validateDevQaTestingAction(value), value)
  assert.throws(
    () =>
      validateDevQaTestingAction({
        ...value,
        command: 'rm',
      }),
    /unsupported fields/u
  )
  assert.throws(
    () =>
      validateDevQaTestingAction({
        action: 'fast',
        payload: {
          idempotencyKey: `testing:role-access:${ID}`,
        },
      }),
    /payload is invalid/u
  )
})

test('testing command registry maps actions to fixed repository scripts', () => {
  const common = {
    nodeRuntime: '/pinned/node',
    operationId: ID,
    projectRoot: '/repo',
  }
  assert.deepEqual(
    buildDevQaTestingCommand({ ...common, action: 'fast' }).args,
    [
      'scripts/qa/run-gate-with-receipt.mjs',
      '--gate',
      'fast',
      '--out',
      `output/dev-workbench/receipts/fast-oneclick-${ID}.json`,
    ]
  )
  assert.deepEqual(
    buildDevQaTestingCommand({ ...common, action: 'role-access' }).args,
    [
      'scripts/qa/yoyoosun-role-jsonrpc-access.mjs',
      '--report',
      'output/qa/yoyoosun-role-jsonrpc-access/report.json',
    ]
  )
  assert.deepEqual(
    buildDevQaTestingCommand({ ...common, action: 'field-linkage' }).args,
    ['scripts/qa/erp-field-linkage.mjs']
  )
  assert.deepEqual(
    buildDevQaTestingCommand({ ...common, action: 'business-consistency' }).args,
    ['scripts/qa/business-data-consistency.mjs', '--write']
  )
  assert.equal(
    validateDevQaTestingAction({
      action: 'business-consistency',
      payload: { idempotencyKey: `testing:business-consistency:${ID}` },
    }).action,
    'business-consistency'
  )
  for (const payload of [
    { idempotencyKey: `testing:fast:${ID}` },
    { idempotencyKey: `testing:business-consistency:${ID}`, command: 'arbitrary' },
  ]) {
    assert.throws(() => validateDevQaTestingAction({ action: 'business-consistency', payload }))
  }
  const examples = buildDevQaTestingCommand({ ...common, action: 'rpc-examples' })
  assert.deepEqual(examples.args, ['scripts/gen-public-contracts.mjs', '--verify-examples'])
  assert.equal(examples.env.PLUSH_RPC_EXAMPLE_OPERATION_ID, ID)
  assert.equal(
    validateDevQaTestingAction({
      action: 'rpc-examples',
      payload: { idempotencyKey: `testing:rpc-examples:${ID}` },
    }).action,
    'rpc-examples'
  )
  assert.throws(() =>
    validateDevQaTestingAction({
      action: 'rpc-examples',
      payload: {
        idempotencyKey: `testing:rpc-examples:${ID}`,
        command: 'arbitrary',
      },
    })
  )
})

test('testing hook governance reports wiring only and fails closed', async (t) => {
  const root = await project(t)
  await writeExecutableHookFixture(root)

  const ready = await readDevQaGitHookGovernance(root, {
    readConfiguredPath: () => '.githooks',
  })
  assert.equal(ready.status, 'ready')
  assert.equal(ready.configuredHooksPath, '.githooks')
  assert.equal(ready.checks.length, 8)
  assert(ready.checks.every((check) => check.status === 'ready'))

  await chmod(path.join(root, 'scripts/qa/prepare-push.sh'), 0o644)
  const blocked = await readDevQaGitHookGovernance(root, {
    readConfiguredPath: () => '/private/other-hooks',
  })
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.configuredHooksPath, '其他路径')
  assert.equal(blocked.checks[0].status, 'misconfigured')
  assert.equal(blocked.checks.at(-1).status, 'not_executable')
  assert.equal(JSON.stringify(blocked).includes('/private/other-hooks'), false)
})

test('testing plan is read-only, relative and fails closed on identity drift', async (t) => {
  const root = await project(t)
  const affected = {
    changedFiles: ['web/src/example.mjs'],
    affectedScopes: ['T0', 'T3'],
    maxAffectedScope: 'T3',
    localGate: 'focused',
    commands: [
      {
        id: 'web',
        scope: 'T3',
        label: 'Web test',
        bin: 'node',
        args: ['--test', 'web/src/example.test.mjs'],
        cwd: '.',
      },
    ],
    followUps: [{ scope: 'T5', text: '运行真实浏览器回归' }],
    prePushGate: 'bash scripts/qa/prepare-push.sh',
  }
  const service = createDevQaTestingService({
    projectRoot: root,
    readRepositoryState: async () => REPOSITORY,
    collectPlan: async () => affected,
    readHookGovernance: () => READY_HOOKS,
    now: () => new Date('2026-07-30T10:00:00.000Z'),
  })
  const plan = await service.plan()
  assert.equal(plan.kind, 'plush.dev-qa-testing-plan')
  assert.deepEqual(normalizeDevTestingPlan(plan), plan)
  assert.equal(plan.changedCount, 1)
  assert.deepEqual(plan.affectedScopes, ['T0', 'T3'])
  assert.equal(plan.maxAffectedScope, 'T3')
  assert.equal(plan.localGate, 'focused')
  assert.equal(plan.commands[0].command.includes(root), false)
  assert.deepEqual(plan.followUps, [
    { scope: 'T5', text: '运行真实浏览器回归' },
  ])
  assert.deepEqual((await service.summary()).hooks, READY_HOOKS)
  const normalizedSummary = normalizeDevTestingSummary(await service.summary())
  assert.equal(normalizedSummary.kind, 'plush.dev-qa-testing-summary')
  assert.deepEqual(
    normalizedSummary.hooks.checks.map(({ key, status }) => ({ key, status })),
    READY_HOOKS.checks
  )

  let reads = 0
  const drifting = createDevQaTestingService({
    projectRoot: root,
    operationStore: path.join(root, 'drifting-operations'),
    readRepositoryState: async () => {
      reads += 1
      return reads === 1 ? REPOSITORY : CHANGED_REPOSITORY
    },
    collectPlan: async () => affected,
  })
  await assert.rejects(
    () => drifting.plan(),
    (error) => error?.code === 'DEV_QA_REPOSITORY_CHANGED'
  )
})

test('pressure actions map to the isolated lifecycle and cannot supply target or command overrides', () => {
  for (const [action, profile] of [['pressure-quick', 'quick'], ['pressure-capacity', 'capacity']]) {
    const spec = buildDevQaTestingCommand({ action, dataScale: 'growth', nodeRuntime: '/runtime/node', operationId: ID, projectRoot: '/project' })
    assert.deepEqual(spec.args, ['scripts/qa/pressure-isolated-lifecycle.mjs', '--run', '--profile', profile, '--data-scale', 'growth', '--out', `output/qa/pressure/workbench-${ID}/lifecycle.json`])
    assert.equal(validateDevQaTestingAction({ action, payload: { idempotencyKey: `testing:${action}:${ID}`, dataScale: 'growth' } }).action, action)
    assert.throws(() => validateDevQaTestingAction({ action, payload: { idempotencyKey: `testing:${action}:${ID}`, databaseURL: 'shared' } }), /unsupported/u)
  }
})

test('data scale must be an allowlisted value and cannot become arbitrary command arguments', () => {
  for (const dataScale of [undefined, null, '', 10, '__proto__', 'baseline --out /tmp/other']) {
    assert.throws(() => validateDevQaTestingAction({ action: 'pressure-quick', payload: { idempotencyKey: `testing:pressure-quick:${ID}`, dataScale } }))
    assert.throws(() => buildDevQaTestingCommand({ action: 'pressure-quick', dataScale, nodeRuntime: '/runtime/node', operationId: ID, projectRoot: '/project' }))
  }
})

test('pressure report endpoint accepts only a report identifier and preserves no-store reads', async () => {
  const calls = []
  const middleware = createDevQaTestingMiddleware({
    service: {
      async pressureReports(id) {
        calls.push(id)
        return { reports: [] }
      },
    },
  })
  async function request(url) {
    const response = { headers: {}, setHeader(name, value) { this.headers[name] = value }, end(body) { this.body = body } }
    await middleware({ url, method: 'GET', headers: { host: 'localhost:5175' }, socket: { remoteAddress: '127.0.0.1' } }, response, assert.fail)
    return response
  }
  const result = await request(`${DEV_QA_PRESSURE_REPORTS_API_PATH}?id=run-one`)
  assert.equal(result.statusCode, 200)
  assert.equal(result.headers['Cache-Control'], 'no-store')
  assert.deepEqual(calls, ['run-one'])
  assert.equal((await request(`${DEV_QA_PRESSURE_REPORTS_API_PATH}?path=../../private`)).statusCode, 400)
  assert.equal((await request(`${DEV_QA_PRESSURE_REPORTS_API_PATH}?id=one&id=two`)).statusCode, 400)
  assert.equal(calls.length, 1)
})

test('Vite development config bundles and registers the testing plugin', async () => {
  const webRoot = fileURLToPath(new URL('../', import.meta.url))
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    path.join(webRoot, 'vite.config.mjs'),
    webRoot
  )
  assert(loaded)
  assert(
    loaded.config.plugins.some(
      (plugin) => plugin.name === 'plush-dev-qa-testing'
    )
  )
})

test('testing middleware is loopback-only and plugin is serve-only', async () => {
  const middleware = createDevQaTestingMiddleware({
    service: {
      summary: () => ({
        kind: 'plush.dev-qa-testing-summary',
        busy: { active: false, kind: '', profile: '' },
        hooks: {
          status: 'blocked',
          expectedHooksPath: '.githooks',
          configuredHooksPath: '未配置',
          checks: HOOK_CHECK_KEYS.map((key, index) => ({
            key,
            status: index === 0 ? 'misconfigured' : 'missing',
          })),
        },
        operations: {
          fast: null,
          'role-access': null,
          'field-linkage': null,
          'business-consistency': null,
          'rpc-examples': null,
      'chain-rules': null,
          'pressure-quick': null,
          'pressure-capacity': null,
        },
      }),
    },
  })
  const response = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(body) {
      this.body = String(body)
    },
  }
  await middleware(
    {
      method: 'GET',
      url: '/__dev/api/qa/testing',
      headers: { host: '127.0.0.1:5175' },
      socket: { remoteAddress: '10.0.0.2' },
    },
    response,
    assert.fail
  )
  assert.equal(response.statusCode, 403)
  assert.equal(createDevQaTestingPlugin().name, 'plush-dev-qa-testing')
  assert.equal(createDevQaTestingPlugin().apply, 'serve')
})

test('retired endpoints deny even same-origin requests without reading a body', async () => {
  await assertRetiredEndpoints(createDevQaTestingMiddleware, [
    '/__dev/api/qa/testing/session',
    '/__dev/api/qa/testing/actions',
  ])
})
