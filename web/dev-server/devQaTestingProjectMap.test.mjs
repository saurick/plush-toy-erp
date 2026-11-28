import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { CI_JOB_GUIDES } from '../../scripts/qa/ci-job-guide.mjs'
import { GATE_PROFILES } from '../../scripts/qa/gate-profiles.mjs'
import { MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS } from '../../scripts/qa/manual-acceptance-dataset.mjs'
import { PRESSURE_LIFECYCLE_PLAN_STEPS } from '../../scripts/qa/pressure-isolated-lifecycle.mjs'
import { BUSINESS_RULES } from '../../scripts/qa/lib/business-rule-catalog.mjs'
import { createDevQaTestSourceIndex } from './devQaTestSources.mjs'
import { readDevQaTestingProcessMap, selectDevQaTestingMap } from './devQaTestingProcessMap.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { QUALITY_GATE_FLOWS, QUALITY_GATE_HOOK_FILES } from '../src/dev-workbench/config/devQualityGateGuide.mjs'

const root = path.resolve(import.meta.dirname, '../..')

test('the process map projects every registered flow, hook action, job step, and business step or scenario', async () => {
  const map = await readDevQaTestingProcessMap(root)
  const byId = new Map(map.groups.flatMap(({ processes }) => processes.map((entry) => [entry.id, entry])))
  const ids = (process) => process.steps.map(({ id }) => id)
  for (const [key, flow] of Object.entries(QUALITY_GATE_FLOWS)) assert.deepEqual(ids(byId.get(`flow-${key}`)), Object.keys(flow.nodes))
  for (const [key, gates] of Object.entries(GATE_PROFILES)) assert.deepEqual(ids(byId.get(`profile-${key}`)), gates)
  assert.deepEqual(ids(byId.get('dataset')), MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS)
  assert.deepEqual(ids(byId.get('pressure-lifecycle')), PRESSURE_LIFECYCLE_PLAN_STEPS.map(({ key }) => key))
  assert.deepEqual(byId.get('hook-files').steps.flatMap(({ actions }) => actions), Object.values(QUALITY_GATE_HOOK_FILES).flatMap(({ steps }) => steps))
  for (const job of CI_JOB_GUIDES) assert.deepEqual(byId.get(job.name).steps.flatMap(({ actions }) => actions), job.diagnostics.steps)
  for (const chain of DEV_FLOW_STATE_CATALOG.businessChains) {
    const process = byId.get(chain.key)
    const keys = [...chain.steps, ...chain.acceptanceScenarios].map(({ key }) => key)
    assert.deepEqual(ids(process), keys)
    assert(process.steps.every((step) => step.targets.every((target) => keys.includes(target))))
  }
  for (const rule of BUSINESS_RULES) assert.deepEqual(byId.get(rule.id).steps.map(({ title }) => title), rule.tests.map(({ name }) => name))
  for (const group of map.groups) {
    assert.equal(new Set(group.processes.map(({ id }) => id)).size, group.processes.length)
    for (const process of group.processes) {
      assert.equal(new Set(ids(process)).size, process.steps.length)
      for (const step of process.steps) {
        assert(step.before.length && step.actions.length && step.expected.length, step.id)
        assert([...step.receipts, ...step.references].every(({ to }) => /^\/__dev\//u.test(to)), step.id)
      }
    }
  }
  const summary = await selectDevQaTestingMap(root, new URLSearchParams())
  assert.equal(summary.groups.length, map.groups.length)
  assert(!summary.groups.some(({ processes }) => processes))
  const search = await selectDevQaTestingMap(root, new URLSearchParams({ q: '真实出货后生成应收' }))
  assert(search.matches.some(({ process }) => process === 'delivery_to_settlement'))
})

test('test source index is scoped to discovered files and rejects a stale location', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'qa-test-source-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  for (const part of ['server/internal/unit', 'web/src', 'scripts/qa']) {
    await mkdir(path.join(directory, part), { recursive: true })
  }
  const go = path.join(directory, 'server/internal/unit/state_test.go')
  const web = path.join(directory, 'web/src/dialog.test.mjs')
  await writeFile(go, 'package unit\n\nfunc TestStatus(t *testing.T) {}\n')
  await writeFile(web, "import { test as check } from 'node:test'\ncheck('focus return', (ctx) => { ctx.test('restore focus', () => {}) })\nconst name = 'runtime'\ncheck(name, () => {})\n")
  await symlink(web, path.join(directory, 'scripts/qa/foreign.test.mjs'))
  const index = createDevQaTestSourceIndex({ projectRoot: directory })
  const lookup = (kind, q) => index.list(new URLSearchParams({ kind, q }))
  const [listed] = (await lookup('go', 'TestStatus')).items
  assert.equal(listed.line, 3)
  const args = new URLSearchParams({ source: listed.source, line: String(listed.line), version: listed.version })
  const source = await index.read(args)
  assert.match(source.rows[2], /^func TestStatus/u)
  assert.equal((await lookup('web', 'restore focus')).items[0].line, 2)
  assert.equal((await lookup('web', 'runtime')).total, 0)
  assert.equal((await lookup('web', 'name')).items[0].dynamic, true)
  assert.equal((await lookup('all', 'foreign')).total, 0)
  await assert.rejects(() => index.read(new URLSearchParams({ source: '../state_test.go' })), { status: 404 })
  await writeFile(go, 'package unit\n\n\nfunc TestStatus(t *testing.T) {}\n')
  await assert.rejects(() => index.read(args), { status: 409 })
  assert.equal((await lookup('go', 'TestStatus')).items[0].line, 4)
  await assert.rejects(() => index.read(args), { status: 409 })
})
