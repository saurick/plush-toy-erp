import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isLocalWorkbenchRequest } from './devServerSecurity.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../src/dev-workbench/config/devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from '../src/dev-workbench/config/devBusinessChainDesign.mjs'
import { buildBusinessScenes, PRODUCTION_SCENE } from '../src/dev-workbench/config/devBusinessScenes.mjs'
import { filterBusinessChainEntries } from '../src/dev-workbench/config/devBusinessChainNodeCatalog.mjs'
import {
  assembleProposal,
  fitsProductionCycle,
  FLOW_API,
  CYCLE_ACTION,
} from '../src/dev-workbench/config/devFlowProposal.mjs'
import { bindCycleStep, compareDrawing, cycleQuantitySteps, productionCycleExamples, shortageDetail } from '../src/dev-workbench/config/devProductionCycleEvidence.mjs'
import {
  cycleSourceState,
  verifyReviewEvidence,
  readModel,
  requireProductionModel,
  cycleDirectory,
  verifyCycle,
} from './devFlowTrials.mjs'
import { validateDevQaTestingAction, buildDevQaTestingCommand, createDevQaTestingMiddleware } from './devQaTestingPlugin.mjs'
import {
  resolveDevTestingOperationStore,
  createOrReuseDevTestingOperation,
  transitionDevTestingOperation,
} from '../../scripts/qa/dev-testing-operation-store.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const scenes = buildBusinessScenes(catalog, library)
const scene = scenes.find((item) => item.key === PRODUCTION_SCENE)
const sections = ['release', 'prepare', 'make', 'hand', 'receive', 'return', 'rework']
const model = {
  scene: scene.key,
  structureHash: createHash('sha256').update(JSON.stringify(scenes)).digest('hex'),
  title: '模拟工单',
  quantities: [
    { label: '计划生产', value: '100', unit: '只' },
    { label: '布料', value: '10', unit: '米' },
    { label: '返工', value: '3', unit: '只' },
  ],
  questions: [],
  items: sections.map((section, i) => ({
    key: i + 1,
    section,
    ref: '',
    quote: ['生产熊', '查料', '领料加工', '完工', '成品入库', '退料', '返工复检'][i],
    kind: 'group',
    from: i,
    when: '',
    resume: 0,
    why: '原图对应',
  })),
}
const op = randomUUID()
const idempotencyKey = `testing:${CYCLE_ACTION}:${op}`

test('方案接口只读，即使请求来自本机、同源且会话正确也拒绝提交，且不读取请求体', async () => {
  const middleware = createDevQaTestingMiddleware({
    localWorkbench: true,
    csrfToken: 'test-session',
    service: {},
    roundService: {},
  })
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const response = {
      headers: {},
      setHeader(key, value) { this.headers[key] = value },
      end() {},
    }
    const request = {
      url: FLOW_API,
      method,
      headers: {
        host: '127.0.0.1:15202',
        origin: 'http://127.0.0.1:15202',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'x-csrf-token': 'test-session',
      },
      socket: { remoteAddress: '127.0.0.1' },
      [Symbol.asyncIterator]() { throw new Error('不应读取请求体') },
    }
    await middleware(request, response, () => assert.fail('不应转发请求'))
    assert.equal(response.statusCode, 405)
    assert.equal(response.headers.Allow, 'GET')
  }
})

test('查阅既有方案时条件不产生动作，未确认项与在制变更不得自动编排', () => {
  const items = [
    { kind: 'condition', quote: '缺料' },
    { kind: 'action', quote: '未知动作', section: 'missing' },
    { kind: 'exception', quote: '生产中改量', inProgress: true },
  ]
  const data = assembleProposal(scene, { ...model, items })
  assert.equal(data.groups.length, 0)
  assert.deepEqual(data.matches.map((item) => item.status), ['分支条件', '待确认', '在制变更受限'])
})

test('试跑按场景、动作、用途和原单位匹配，复用收仓时不合并两次发生', () => {
  assert.equal(fitsProductionCycle(model), true)
  const data = assembleProposal(scene, model)
  assert.equal(data.groups.length, scene.sections.length)
  assert.equal(
    data.groups.flatMap((group) => group.rows).filter((r) => r.id === 'action:wip_batch:posts_fact:production_completion:post')
      .length,
    2
  )
  for (const patch of [{ value: '2' }, { unit: '米' }, { label: '未到货' }])
    { assert.equal(
      fitsProductionCycle({
        ...model,
        quantities: [...model.quantities.slice(0, 2), { ...model.quantities[2], ...patch }],
      }),
      false
    ) }
  assert.equal(fitsProductionCycle({ ...model, items: model.items.slice(1) }), false)
  const group = scene.sections.find((item) => item.key === 'rework')
  const step = { rows: [21], operations: [{ method: 'create_production_completion_from_order', code: 0 }] }
  assert.equal(bindCycleStep(group, step).row.label, '登记成品入库草稿')
  const posted = { ...step, operations: [{ method: 'post_production_fact', code: 0 }] }
  assert.equal(bindCycleStep(group, posted).row.label, '过账成品入库')
  assert.equal(bindCycleStep(null, posted).status, '地图未关联')
  const original = scene.sections.find((item) => item.key === 'receive')
  const both = [group, original].map((linked) => ({
    linked, step: { ...posted, orderID: 12 }, ...bindCycleStep(linked, posted),
  }))
  const evidence = compareDrawing({ target: group, section: group.key, ref: both[0].row.id }, both)
  assert.equal(evidence.entries.length, 1)
  assert.equal(evidence.entries[0].linked.key, 'rework')
  assert.equal(fitsProductionCycle({ ...model, items: [...model.items, { invalid: true }] }), false)
  assert.equal(bindCycleStep(group, { ...step, operations: [] }).status, '待核对')
})
test('回执按检查顺序显示缺口和成品过账，保留零值和复现的数量，排除拒绝和任务完成', () => {
  const step = (sequence, row, fg, method = 'post_production_fact', code = 0) => ({
    sequence, rows: [row], fg, operations: [{ method, code }],
  })
  const recorded = [
    { ...step(1, 3, 0, 'get_production_order_preparation'), gap: 30 },
    { ...step(2, 7, 0, 'get_production_order_preparation'), gap: 0 },
    step(3, 16, 100), step(4, 19, 100, 'complete_task_action'), step(5, 19, 100, 'post_production_fact', 1),
    step(6, 19, 97), step(7, 15, 97), step(8, 21, 100),
    { ...step(9, 3, 0, 'get_production_order_preparation'), scope: 'NONE', gap: 0 },
  ]
  const { shortages, balances } = cycleQuantitySteps(recorded)
  assert.deepEqual(shortages.map(({ gap }) => gap), [30, 0])
  assert.deepEqual(balances.map(({ sequence, fg }) => [sequence, fg]), [[3, 100], [6, 97], [8, 100]])
})

test('齐套说明仅引用同单、同一批准版本的已领快照，不能由缺口倒算', () => {
  const request = { reviewAction: 'submit', orderID: 17, reviewVersion: 4, issued: '80', sequence: 15 }
  const approved = { reviewAction: 'approve', orderID: 17, reviewVersion: 4, version: 5, sequence: 16 }
  const result = { orderID: 17, version: 5, need: 110, available: 0, gap: 30, sequence: 18 }
  assert.equal(shortageDetail([request, approved], result), '需 110 · 申请时已领 80 · 可领 0')
  assert.equal(shortageDetail([{ ...request, issued: '0' }, approved], result), '需 110 · 申请时已领 0 · 可领 0')
  for (const history of [[], [request], [{ ...request, orderID: 8 }, approved],
    [request, { ...approved, reviewVersion: 3 }], [request, { ...approved, version: 6 }]]) {
    assert.equal(shortageDetail(history, result), '需 110 · 可领 0')
  }
})

test('核对缺料、补到和够领时只认有权的实际读数，不能借用更晚的复查', () => {
  const recorded = [
    ['prepare', 3, 'get_production_order_preparation', 0, 'NONE'],
    ['prepare', 3, 'get_production_order_preparation', 30],
    ['short', 6, 'post_purchase_receipt'],
    ['prepare', 3, 'get_production_order_preparation', 0, 'NONE'],
    ['prepare', 3, 'get_production_order_preparation', 0],
  ].map(([section, row, method, gap, scope], i) => {
    const linked = scene.sections.find((group) => group.key === section)
    const step = { orderID: 1, sequence: i + 1, rows: [row], operations: [{ method, code: 0 }], gap, scope }
    return { step, linked, ...bindCycleStep(linked, step) }
  })
  const match = (section, ref) => compareDrawing({ target: {}, section, kind: 'condition', ref }, recorded)
    .entries.map((e) => e.step.sequence)
  assert.deepEqual(match('short'), [2])
  assert.deepEqual(match('prepare', recorded[0].row.id), [5])
  assert.deepEqual(match('short', recorded[2].row.id), [3, 5])
  recorded.splice(4, 0, { ...recorded[1], step: { ...recorded[1].step, sequence: 4, gap: 2 } })
  assert.deepEqual(match('short', recorded[2].row.id), [])
})

test('补制复检只看返工同一批次的两项放行，原批通过不能补足缺证', () => {
  const linked = scene.sections.find((group) => group.key === 'rework')
  const received = ['FINISHED_GOODS', 'SAMPLING'].map((gate) => {
    const step = { orderID: 1, rows: [20], gate, batchID: 4, operations: [{ method: 'pass_quality_inspection', code: 0 }] }
    return { step, linked, ...bindCycleStep(linked, step) }
  })
  const item = { kind: 'condition', target: linked, section: 'rework', ref: received[0].row.id }
  assert.equal(compareDrawing(item, received).entries.length, 2)
  received[1].step.batchID = 2
  assert.equal(compareDrawing(item, received).entries.length, 0)
  received[1].step.batchID = 4
  received[1].step.operations[0].code = 1
  assert.equal(compareDrawing(item, received).entries.length, 0)
})

test('同一退库俗称保留两条来源，精确匹配排在说明之前', () => {
  const find = (search) =>
    filterBusinessChainEntries(library, { view: 'all', search }).flatMap((entry) => entry.nodes)
  assert.deepEqual(
    new Set(
      find('退库')
        .slice(0, 2)
        .map((node) => node.label)
    ),
    new Set(['确认余料入库', '确认返工并建立补制批'])
  )
  assert.ok(
    find('确认入库')
      .slice(0, 3)
      .some((node) => node.label === '过账成品入库')
  )
  assert.equal(find('step:verified_production_rework:reworks:wip_batch')[0].label, '确认返工并建立补制批')
})
test('方案接口仅独立控制台本机同源开放。运行参数与输出目录固定', () => {
  const req = {
    headers: { host: '127.0.0.1:15202', 'sec-fetch-site': 'same-origin' },
    socket: { remoteAddress: '127.0.0.1' },
  }
  assert.equal(isLocalWorkbenchRequest(req, true), true)
  assert.equal(isLocalWorkbenchRequest(req, false), false)
  assert.equal(isLocalWorkbenchRequest({ ...req, socket: { remoteAddress: '192.168.1.3' } }, true), false)
  assert.equal(isLocalWorkbenchRequest({ ...req, headers: { host: '127.0.0.1' } }, true), false)
  assert.throws(() => cycleDirectory('../'))
  const payload = { idempotencyKey, proposalId: 'a'.repeat(64) }
  assert.ok(validateDevQaTestingAction({ action: CYCLE_ACTION, payload }))
  for (const extra of [{ proposalId: op }, { command: 'custom' }, { idempotencyKey: `testing:fast:${op}` }]) {
    assert.throws(() => validateDevQaTestingAction({ action: CYCLE_ACTION, payload: { ...payload, ...extra } }))
  }
  const spec = buildDevQaTestingCommand({
    action: CYCLE_ACTION,
    nodeRuntime: '/node',
    operationId: op,
    projectRoot: '/repo',
    proposalId: payload.proposalId,
  })
  assert.deepEqual(spec.args, [
    'scripts/qa/transaction-browser-isolated.mjs',
    '--run',
    '--production-cycle',
    '--out',
    cycleDirectory(op),
  ])
  assert.equal(spec.env.PLUSH_QA_PRODUCTION_PROPOSAL, payload.proposalId)
})
test('本地方案按摘要核对，同一次试跑不能换方案，缺回执不能通过', async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'flow-verify-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = path.join(root, 'output/dev-workbench/flow-proposals')
  await mkdir(dir, { recursive: true })
  const raw = JSON.stringify(model)
  const id = createHash('sha256').update(raw).digest('hex')
  await writeFile(path.join(dir, `${id}.json`), raw)
  await requireProductionModel(root, id)
  const store = resolveDevTestingOperationStore(root)
  const item = {
    operationId: op,
    idempotencyKey,
    action: CYCLE_ACTION,
    proposalId: id,
    repository: { fingerprint: 'b'.repeat(64), dirty: true, commit: 'a'.repeat(40) },
  }
  assert.equal((await readModel(root, id, () => '0'.repeat(64))).current, false)
  await assert.rejects(requireProductionModel(root, id, () => '0'.repeat(64)))
  await assert.rejects(readModel(root, id, async () => { throw new Error('unavailable') }))
  const { operation } = createOrReuseDevTestingOperation(store, item)
  assert.equal(createOrReuseDevTestingOperation(store, item).reused, true)
  assert.throws(() => createOrReuseDevTestingOperation(store, { ...item, proposalId: 'c'.repeat(64) }))
  await assert.rejects(verifyCycle(root, operation))
  await writeFile(path.join(dir, `${id}.json`), `${raw} `)
  await assert.rejects(readModel(root, id))
})

test('排队或运行时源码变化仅供回查，禁止标记本版通过', () => {
  const source = { commit: 'a'.repeat(40), dirty: true, fingerprint: 'b'.repeat(64) }
  const next = { ...source, fingerprint: 'c'.repeat(64) }
  const op = { repository: source, status: 'completed' }
  const manifest = { source, currentSource: source, currentSourceMatches: true }
  assert.equal(cycleSourceState(op, manifest, source).current, true)
  assert.equal(cycleSourceState(op, manifest, next).current, false)
  assert.equal(cycleSourceState(op, { ...manifest, currentSource: next }, source).current, false)
  assert.throws(() => cycleSourceState({ ...op, repository: next }, manifest, source))
  assert.deepEqual(cycleSourceState({ repository: next, status: 'not_proven' }, manifest, source),
    { current: false, queuedChange: true })
})

test('一万个合成目录项可跨页定位末端动作，岗位与业务范围交叉筛选仍准确', () => {
  const sample = library.byId.get('step:verified_production_rework:reworks:wip_batch')
  const entries = Array.from({ length: 10000 }, (_, index) => ({
    key: String(index),
    nodes: [{ ...sample, label: `查验批次 ${index}`, id: `item-${index}` }],
  }))
  const filters = { view: 'all', role: sample.roles[0], chain: sample.chainKey, search: '查验批次 9999' }
  const matches = filterBusinessChainEntries({ entries }, filters)
  assert.deepEqual(matches.map((item) => item.key), ['9999'])
  assert.equal(filterBusinessChainEntries({ entries }, { ...filters, role: 'sales' }).length, 0)
  assert.equal(filterBusinessChainEntries({ entries }, { ...filters, chain: 'purchase_to_inventory' }).length, 0)
})

test('在制余量和仓库交接分别绑定成功命令、角色、版本和原返工单', () => {
  const ops = (method) => [{ method, code: 0 }]
  const steps = [
    { role: 'pmc', reviewAction: 'submit', reviewVersion: 4, plan: 90, ordered: '110', issued: '80', remaining: '30', sequence: 1, operations: ops('adjust_production_order_plan') },
    { role: 'production', reviewAction: 'approve', reviewVersion: 4, version: 5, plan: 100, sequence: 2, operations: ops('adjust_production_order_plan') },
    { role: 'warehouse', reviewAction: 'recheck', version: 5, gap: 30, sequence: 3, operations: ops('get_production_order_preparation') },
    { role: 'warehouse', handoverBy: 2, handoverAt: 111, warehouseID: 3, lotID: 4, qty: '3', reworkID: 9, sequence: 4, fg: { balance: 100 }, operations: ops('confirm_production_rework_handover') },
  ]
  const post = { role: 'production', reworkID: 9, sequence: 5, fg: { balance: 97 } }
  verifyReviewEvidence(steps, post)
  for (const [index, diff] of [[1, { role: 'pmc' }], [2, { version: 4 }], [3, { qty: '4' }], [3, { reworkID: 8 }], [3, { fg: { balance: 97 } }]]) {
    assert.throws(() => verifyReviewEvidence(steps.with(index, { ...steps[index], ...diff }), post))
  }
  assert.throws(() => verifyReviewEvidence(steps.slice(0, 3), post))
})

test('整单示例逐项定位到登记动作，原批、补制与缺料回接不串环节', () => {
  const examples = productionCycleExamples(scene)
  assert.ok(examples.every(({ section, row }) => row?.roles.length && section.rows.includes(row)))
  const groups = (key) => examples.filter(({ row }) => row.id === key).map(({ section }) => section.key)
  assert.deepEqual(groups('action:wip_batch:posts_fact:production_completion:post'), ['receive', 'rework'])
  assert.deepEqual(groups('step:released_production_order:derives:production_preparation'), ['prepare', 'short'])
  const handover = examples.findIndex(({ row }) => row.id === 'step:production_rework:calls_domain_command:verified_production_rework')
  assert.match(examples[handover].expected, /仍为 100/u)
  assert.match(examples[handover + 1].expected, /扣回一次.*97/u)
})

test('无库存读权、缺读数和其他生产单的复查均不能证明本次补料齐套', () => {
  const linked = scene.sections.find((s) => s.key === 'prepare')
  const read = { rows: [3], operations: [{ method: 'get_production_order_preparation', code: 0 }] }
  assert.equal(bindCycleStep(linked, read).status, '待核对')
  const hidden = { ...read, orderID: 1, sequence: 2, gap: 0, scope: 'NONE' }
  assert.equal(compareDrawing({ kind: 'data', quote: '够领' }, [{ step: hidden }]).entries.length, 0)
  const short = scene.sections.find((s) => s.key === 'short')
  const post = { orderID: 1, sequence: 1, rows: [6], operations: [{ method: 'post_purchase_receipt', code: 0 }] }
  const row = bindCycleStep(short, post).row
  const result = compareDrawing({ target: short, section: 'short', kind: 'condition', ref: row.id }, [
    { step: post, linked: short, row }, { step: hidden }, { step: { ...read, orderID: 2, sequence: 3, gap: 0 } },
  ])
  assert.equal(result.entries.length, 0)
})

test('本机整单清单只投影可回查的候选标识和时间，不把退出码当成通过', async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'cycle-index-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = resolveDevTestingOperationStore(root)
  const middleware = createDevQaTestingMiddleware({ localWorkbench: true, projectRoot: root, roundService: {} })
  async function request(site = 'same-origin', method = 'GET') {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, end(body) { this.body = JSON.parse(body) } }
    await middleware({
      method, url: `${FLOW_API}/${CYCLE_ACTION}`,
      headers: { host: '127.0.0.1:15202', 'sec-fetch-site': site },
      socket: { remoteAddress: '127.0.0.1' },
    }, res, () => assert.fail('不应转发请求'))
    return res
  }
  assert.deepEqual((await request()).body.runs, [])
  const plan = 'a'.repeat(64)
  const start = (id) => createOrReuseDevTestingOperation(store, {
    operationId: id, idempotencyKey: `testing:${CYCLE_ACTION}:${id}`, action: CYCLE_ACTION,
    proposalId: plan, repository: { fingerprint: 'b'.repeat(64), dirty: true, commit: 'c'.repeat(40) },
  })
  start(op)
  start(randomUUID())
  const failed = randomUUID()
  start(failed)
  const finish = (id, exitCode) => transitionDevTestingOperation(store, id, {
    status: 'not_proven', stage: 'finished', message: '待核对', exitCode,
  })
  const { finishedAt } = finish(op, 0)
  finish(failed, 1)
  const res = await request()
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.deepEqual(res.body.runs, [{ run: op, plan, finishedAt }])
  assert.equal((await request('cross-site')).statusCode, 403)
  assert.equal((await request('same-origin', 'POST')).statusCode, 405)
})
