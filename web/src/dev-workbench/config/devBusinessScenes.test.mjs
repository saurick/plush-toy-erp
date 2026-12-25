import assert from 'node:assert/strict'
import test from 'node:test'
import { PURCHASE_RECEIPT_STEPS } from '../../common/consts/purchaseReceiptSteps.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'
import { businessChainRoleLabel } from './devBusinessChainNodeCatalog.mjs'
import { buildBusinessScenes, resolveBusinessScene, PRODUCTION_SCENE, sceneHandoff, sceneLaneConnections, sceneRoleLanes } from './devBusinessScenes.mjs'
import { buildBusinessComposition } from './devBusinessComposition.mjs'
import { buildFulfillmentRelations } from './devFulfillmentRelations.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const scenes = buildBusinessScenes(catalog, library)
const production = scenes.find((scene) => scene.key === PRODUCTION_SCENE)
const get = (key) => production.sections.find((section) => section.key === key)
const resolve = (values) => resolveBusinessScene(scenes, new URLSearchParams(values))

test('各链路泳道按动作引用定位，分组前后可达，同名动作不串用', () => {
  for (const scene of scenes) {
    for (const check of scene.checks) {
      assert.equal(resolve({ scene: scene.key, stage: check.key }), null)
    }
    for (const section of scene.sections) {
      const seen = new Set()
      let current = section.rows[0]
      while (current) {
        const { lanes, previous, next, plan } = sceneRoleLanes(section, current)
        assert.equal(previous, section.rows[seen.size - 1])
        const visible = lanes.flatMap((lane) => lane.actions)
        assert.ok(visible.length <= 4 && visible.includes(current))
        for (const { roles, actions } of lanes) {
          assert.ok(roles.length)
          for (const action of actions) {
            assert.ok(roles.every((role) => action.roles.includes(role)))
            if (!plan) assert.deepEqual(roles, action.roles)
            assert.ok(!seen.has(action))
            seen.add(action)
            const selected = resolve({ scene: scene.key, stage: section.key, at: action.id, display: 'roles' })
            assert.equal(selected.row, action)
            assert.ok(sceneRoleLanes(section, action).lanes.some((lane) => lane.actions.includes(action)))
          }
        }
        current = next
      }
      assert.equal(seen.size, section.rows.length)
    }
  }
  const review = get('replan')
  const { lanes, plan } = sceneRoleLanes(review, review.rows[3])
  assert.deepEqual(lanes.map((lane) => lane.roles), [[businessChainRoleLabel(catalog, 'pmc')], ['生产经理'], ['仓库']])
  assert.equal(plan.approved.label, '批准后复查齐套')
  assert.equal(plan.declined.result, '变更结束 · 原计划有效')
})

test('岗位泳道只连接当前组有依据的交接，同次生成、独立检验与条件分支分开', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  function paths(key, index = 0) {
    const section = get(key)
    const group = sceneRoleLanes(section, section.rows[index])
    return sceneLaneConnections(group, composition).map(({ from, to, label }) =>
      [section.rows.indexOf(from) + 1, section.rows.indexOf(to) + 1, label])
  }
  assert.deepEqual(paths('release'), [[1, 2, '草稿'], [2, 3, '自动触发']])
  assert.deepEqual(paths('receive'), [[1, 2, '合格'], [2, 3, '订单要求时']])
  assert.deepEqual(paths('receive', 4), [[5, 6, '同时入账']])
  assert.deepEqual(paths('rework', 4), [[6, 7, '合格'], [7, 8, '订单要求时']])
  assert.deepEqual(paths('make'), [[1, 2, '草稿'], [3, 4, '已确认']])
  assert.deepEqual(paths('pack'), [])
  assert.deepEqual(paths('replan'), [[1, 2, '提交审批'], [1, 4, '申请人撤回'], [2, 4, '驳回'], [2, 3, '批准']])
  for (const section of production.sections) {
    if (section.key === 'replan') continue
    for (let i = 0; i < section.rows.length; i += 4) {
      for (const [from, to] of paths(section.key, i)) {
        assert.equal(to, from + 1, `${section.title} 检查跨列绕行`)
      }
    }
  }
})

test('采购收货帮助的每个动作只对应流程探索中的一个正式步骤', () => {
  for (const step of Object.values(PURCHASE_RECEIPT_STEPS)) {
    const scene = scenes.find(({ key }) => key === step.chain.key)
    const matches = scene.sections.flatMap(({ rows }) => rows).filter(({ stepKey }) => stepKey === step.key)
    assert.equal(matches.length, 1, step.label)
    const [row] = matches
    assert.deepEqual(
      [scene.label, row.label, row.input, row.result, row.condition],
      [step.chain.label, step.label, step.input.label, step.result.label, step.condition]
    )
    assert.deepEqual(
      row.roles,
      step.responsibility.ownerPoolKeys.length
        ? step.responsibility.ownerPoolKeys.map((role) => businessChainRoleLabel(catalog, role))
        : ['系统']
    )
    assert.equal(library.byId.get(row.nodeID).domain, step.domain)
    const section = scene.sections.find(({ rows }) => rows.includes(row))
    assert.equal(resolve({ scene: scene.key, stage: section.key, at: row.id, display: 'model' }).row, row)
  }
})

test('场景按链路登记，路线、岗位分工和全部步骤共用已选动作', () => {
  assert.equal(scenes.length, catalog.businessChains.length)
  assert.equal(resolve({}).scene, production)
  assert.equal(production.routes.length, 6)
  assert.deepEqual(get('replan').rows.slice(0, 2).map((row) => row.roles), [[businessChainRoleLabel(catalog, 'pmc')], ['生产经理']])
  assert.equal(get('replan').branch.next, 'prepare')
  for (const section of production.branches) {
    assert.ok(production.routes.some((row) => row.key === section.branch.at))
    if (section.branch.next) assert.ok(get(section.branch.next))
  }
  for (const scene of scenes) {
    for (const section of scene.sections) {
      assert.ok(section.rows.length > 0)
      for (const row of section.rows) {
        const query = { scene: scene.key, stage: section.key, at: row.id }
        assert.ok(row.input && row.result && row.roles.length)
        for (const display of ['route', 'roles', 'model']) assert.equal(resolve({ ...query, display }).row, row)
        if (row.nodeID) assert.ok(library.byId.has(row.nodeID))
        if (row.stepKey) {
          assert.ok(library.chainDefinitions.get(row.chainKey).steps.some((step) => step.key === row.stepKey))
        }
      }
    }
  }
  for (const query of [
    { scene: 'none' },
    { stage: 'lost' },
    { display: 'lost' },
    { stage: 'pack', at: get('rework').rows[0].id },
  ]) {
    assert.equal(resolve(query), null)
  }
})

test('按量返工、整批处置和余料各自办理，正常批和补制批都须先检后入', () => {
  assert.deepEqual(
    get('rework')
      .rows.slice(0, 3)
      .map((row) => row.label),
    ['发起按量返工', '核对返工实物', '确认返工并建立补制批']
  )
  assert.deepEqual(get('exception').rows[0].roles, ['业务'])
  assert.deepEqual(get('exception').rows[1].roles, ['老板'])
  assert.equal(get('return').branch.next, undefined)
  for (const key of ['receive', 'rework']) {
    const labels = get(key).rows.map((row) => row.label)
    assert.ok(labels.includes('抽检'))
    assert.ok(labels.indexOf('抽检') < labels.indexOf('登记成品入库草稿'))
    assert.ok(labels.indexOf('登记成品入库草稿') < labels.indexOf('过账成品入库'))
  }
  const actions = buildFulfillmentRelations(catalog).flatMap((stage) => stage.actions)
  for (const key of ['cutting_issue', 'sewing_execute', 'handwork_execute']) {
    const assignment = actions.find(
      (item) => item.stageKey === key && ['route', 'plan'].includes(item.substepKey)
    )
    assert.equal(assignment.command, 'execute_production_wip_action:ASSIGN_EXECUTION')
    assert.deepEqual(assignment.transitions, [])
  }
  assert.ok(actions.some((item) => item.command === 'update_purchase_order_delivery'))
})

test('按对象读取其他链路，拒绝不会展示成功过账，重试不会重复写入', () => {
  const scene = scenes.find((item) => item.key === 'purchase_to_inventory')
  assert.equal(
    scene.sections.flatMap((item) => item.rows).length,
    library.chainDefinitions.get(scene.key).steps.length
  )
  for (const key of ['unauthorized', 'wrong_state', 'idempotency']) {
    const check = scene.checks.find((entry) => entry.key === key)
    assert.ok(check.rows.length)
    for (const row of check.rows) assert.match(row.result, key === 'idempotency' ? /不重复/u : /拒绝办理/u)
    assert.equal(resolve({ scene: scene.key, stage: key }), null, '核对情形不能作为实际步骤打开')
  }
})

test('固定路线按实际包装动作出图，完成接收后不再派生包装待检', () => {
  const section = get('pack')
  const options = { scene: production.key, stage: section.key }
  const parent = 'packaging_confirmation:posts_fact:packaging_execution'
  const start = resolve({ ...options, at: `action:${parent}:start` }).row
  const complete = resolve({ ...options, at: `action:${parent}:complete` }).row
  const move = section.rows.find((row) => row.id === 'step:finished_goods_lot:requires:packaging_execution')
  const confirm = section.rows.find((row) => row.id === 'step:released_production_order:requires:packaging_confirmation')
  assert.match(move.condition, /同一手工批的一张已过账成品收仓单/u)
  assert.equal(confirm.label, '确认包材要求')
  assert.match(start.condition, /同一生产行的包材要求和版本已由业务确认/u)
  assert.deepEqual([start.roles, complete.roles], [['仓库'], ['仓库']])
  assert.equal(complete.result, '生产在制批次为“本厂加工中” → 生产在制批次为“已接收”')
  assert.equal(resolve({ ...options, at: `action:${parent}:quality` }), null)
  assert.equal(library.byId.has(`action:${parent}:quality`), false)
})

test('场景按登记动作打开履约泳道，阅读顺序不生成交接，重名动作不跨链命中', () => {
  const stages = new Map(buildFulfillmentRelations(catalog).map((item) => [item.stage.stage, item]))
  const handoff = (name, index) => production.handoffs.get(get(name).rows[index])
  assert.equal(handoff('release', 0).key, 'create')
  assert.equal(handoff('release', 1).key, 'release')
  assert.equal(handoff('release', 1).flow, handoff('release', 0).flow)
  assert.equal(handoff('receive', 0).stage, 'finished_quality')
  assert.equal(handoff('short', 3).stage, 'incoming_quality')
  assert.equal(handoff('prepare', 0), undefined)
  const row = get('short').rows[3]
  assert.equal(sceneHandoff({ ...row, chainKey: 'other' }, stages), null)
  assert.equal(sceneHandoff({ ...row, id: 'action:unknown' }, stages), null)
  const stage = stages.get('incoming_quality')
  const ambiguous = new Map(stages)
  ambiguous.set('incoming_quality', { ...stage, actions: [...stage.actions, ...stage.actions] })
  assert.equal(sceneHandoff(row, ambiguous), null)
  for (const scene of scenes) {
    for (const [action, binding] of scene.handoffs) {
      const declaration = stages.get(binding.stage).stage.subflow
      assert.ok(declaration.nodes.some(({ key }) => key === binding.key), action.id)
      assert.deepEqual(binding.flow.edges, declaration.edges)
      assert.deepEqual(binding.flow.nodes.map((item) => item.key), declaration.nodes.map((item) => item.key))
    }
  }
})
