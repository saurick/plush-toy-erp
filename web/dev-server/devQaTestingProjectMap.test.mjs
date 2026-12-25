import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { GATE_PROFILES } from '../../scripts/qa/gate-profiles.mjs'
import { MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS } from '../../scripts/qa/manual-acceptance-dataset.mjs'
import { PRESSURE_LIFECYCLE_PLAN_STEPS } from '../../scripts/qa/pressure-isolated-lifecycle.mjs'
import { BUSINESS_RULES } from '../../scripts/qa/lib/business-rule-catalog.mjs'
import { createDevQaTestingMiddleware, createDevQaTestingPlugin, DEV_QA_TESTING_API_PATH } from './devQaTestingPlugin.mjs'
import { readDevQaTestingProcessMap, selectDevQaTestingMap } from './devQaTestingProcessMap.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { QUALITY_GATE_FLOWS, QUALITY_GATE_HOOK_FILES } from '../src/dev-workbench/config/devQualityGateGuide.mjs'
import { DEV_TESTING_PROJECT_MAP_API } from '../src/dev-workbench/config/devTestingProjectReader.mjs'

const root = path.resolve(import.meta.dirname, '../..')

test('the process map projects every registered flow, hook action, and business step or scenario', async () => {
  const map = await readDevQaTestingProcessMap(root)
  const byId = new Map(map.groups.flatMap(({ processes }) => processes.map((entry) => [entry.id, entry])))
  const ids = (process) => process.steps.map(({ id }) => id)
  for (const [key, flow] of Object.entries(QUALITY_GATE_FLOWS)) assert.deepEqual(ids(byId.get(`flow-${key}`)), Object.keys(flow.nodes))
  for (const [key, gates] of Object.entries(GATE_PROFILES)) assert.deepEqual(ids(byId.get(`profile-${key}`)), gates)
  assert.deepEqual(ids(byId.get('dataset')), MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS)
  assert.deepEqual(ids(byId.get('pressure-lifecycle')), PRESSURE_LIFECYCLE_PLAN_STEPS.map(({ key }) => key))
  assert.deepEqual(byId.get('hook-files').steps.flatMap(({ actions }) => actions), Object.values(QUALITY_GATE_HOOK_FILES).flatMap(({ steps }) => steps))
  assert.equal(map.groups.some(({ id }) => id === 'ci'), false)
  for (const { steps } of byId.values()) {
    for (const step of steps) {
      assert(!step.receipts.some(({ to }) => /view=server(?!&section=targets)/u.test(to)))
    }
  }
  for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
    const process = byId.get(chain.key)
    const keys = [...chain.steps, ...chain.acceptanceScenarios].map(({ key }) => key)
    assert.deepEqual(ids(process), keys)
    assert(process.steps.every((step) => step.targets.every((target) => keys.includes(target))))
  }
  for (const rule of BUSINESS_RULES) {
    const { steps } = byId.get(rule.id)
    assert.deepEqual(steps.map(({ title }) => title), rule.tests.map(({ name }) => name))
    assert.deepEqual(steps.map(({ sources }) => sources), rule.tests.map(({ file }) => [file]))
    for (const step of steps) {
      assert(step.receipts.some(({ to }) => new URL(to, 'http://localhost').searchParams.get('ruleQuery') === step.title))
    }
  }
  for (const group of map.groups) {
    assert.equal(new Set(group.processes.map(({ id }) => id)).size, group.processes.length)
    for (const process of group.processes) {
      assert.equal(new Set(ids(process)).size, process.steps.length)
      for (const step of process.steps) {
        assert(step.before.length && step.actions.length && step.expected.length, step.id)
        assert([...step.receipts, ...step.references].every(({ to }) => /^\/__dev\//u.test(to)), step.id)
        for (const { to } of [...step.receipts, ...step.references]) {
          const query = new URL(to, 'http://localhost').searchParams
          assert(!['test-sources', 'ci'].includes(query.get('view')), step.id)
        }
      }
    }
  }
  const summary = await selectDevQaTestingMap(root, new URLSearchParams())
  assert.equal(summary.groups.length, map.groups.length)
  assert.equal(Object.hasOwn(summary, 'sources'), false)
  assert(!summary.groups.some(({ processes }) => processes))
  const search = await selectDevQaTestingMap(root, new URLSearchParams({ q: '真实出货后生成应收' }))
  assert.equal(search.pageSize, 50)
  const large = await selectDevQaTestingMap(root, new URLSearchParams({ q: '验证', pageSize: '500' }))
  assert.equal(large.pageSize, 500)
  assert.equal(large.matches.length, Math.min(500, large.total))
  for (const invalid of ['0', '501', '50.5', '50&pageSize=100']) {
    await assert.rejects(selectDevQaTestingMap(root, new URLSearchParams(`q=test&pageSize=${invalid}`)), { status: 400 })
  }
  assert(search.matches.some(({ process }) => process === 'delivery_to_settlement'))
})

function testingRequest(middleware) {
  return async (url, method = 'GET') => {
    const response = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value },
      end(body) { this.body = JSON.parse(body) },
    }
    await middleware(
      { url, method, headers: { host: 'localhost:5175' }, socket: { remoteAddress: '127.0.0.1' } },
      response,
      () => assert.fail(`unexpected fallback outside the testing API: ${url}`)
    )
    return response
  }
}

test('Vite serves the current map for counts, topics and search and never reuses a failed load', async () => {
  let middleware
  const loads = []
  createDevQaTestingPlugin({ projectRoot: root, service: {}, roundService: {} }).configureServer({
    middlewares: { use(value) { middleware = value } },
    async ssrLoadModule(file) {
      loads.push(file)
      if (loads.length === 4) throw new Error('unavailable')
      const version = loads.length
      return { selectDevQaTestingMap: async (base, params) => ({ version, base, query: params.toString() }) }
    },
  })
  const request = testingRequest(middleware)
  assert.equal((await request(DEV_TESTING_PROJECT_MAP_API, 'POST')).statusCode, 405)
  assert.equal(loads.length, 0)
  for (const [index, query] of ['', 'group=business', 'q=IQC'].entries()) {
    const response = await request(`${DEV_TESTING_PROJECT_MAP_API}?${query}`)
    assert.deepEqual(response.body, { version: index + 1, base: root, query })
  }
  assert.equal((await request(DEV_TESTING_PROJECT_MAP_API)).statusCode, 503)
  assert.deepEqual(loads, Array(4).fill(path.join(root, 'web/dev-server/devQaTestingProcessMap.mjs')))
})

test('the testing API serves the process map and treats removed source URLs as unregistered', async () => {
  const request = testingRequest(createDevQaTestingMiddleware({ projectRoot: root, service: {}, roundService: {} }))

  const map = await request(DEV_TESTING_PROJECT_MAP_API)
  assert.equal(map.statusCode, 200)
  assert.equal(map.headers['Cache-Control'], 'no-store')
  assert(map.body.groups.some(({ id }) => id === 'rules'))
  assert.equal((await request(DEV_TESTING_PROJECT_MAP_API, 'POST')).statusCode, 405)

  const unregistered = await request(`${DEV_QA_TESTING_API_PATH}/unregistered`)
  assert.equal(unregistered.statusCode, 405)
  for (const endpoint of ['test-sources?kind=go', 'source-lines?source=unused']) {
    const removed = await request(`${DEV_QA_TESTING_API_PATH}/${endpoint}`)
    assert.equal(removed.statusCode, unregistered.statusCode)
    assert.deepEqual(removed.body, unregistered.body)
  }
})
