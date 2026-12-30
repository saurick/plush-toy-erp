import assert from 'node:assert/strict'
import test from 'node:test'
import { PURCHASE_RECEIPT_STEPS } from '../../common/consts/purchaseReceiptSteps.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary } from './devBusinessChainDesign.mjs'
import { businessChainRoleLabel } from './devBusinessChainNodeCatalog.mjs'
import { buildBusinessScenes, resolveBusinessScene, PRODUCTION_SCENE, sceneHandoff, sceneLaneConnections, sceneRoleLanes } from './devBusinessScenes.mjs'
import { RpcInspection } from './rpcInspection.generated.mjs'
import { auditSceneMappings, sceneActionMapping, auditMappingRows } from './devSceneActionMapping.mjs'
import { bindCycleOccurrences, compareDrawing } from './devProductionCycleEvidence.mjs'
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

const exceptionScenes = new Set([
  'production_exception', 'purchase_quality_disposition', 'outsourcing_quality_disposition',
  'purchase_posting_corrections', 'inventory_adjustment',
])

test('普通履约或专项异常链含未登记来源时拒绝构图', () => {
  for (const [chainKey, sourceKey] of [
    ['purchase_to_inventory', 'purchase_lot'],
    ['outsourcing_quality_disposition', 'outsourcing_correction'],
  ]) {
    const businessChains = catalog.businessChains.map((chain) => {
      if (chain.key !== chainKey) return chain
      // 保留合法节点与步骤引用，确保失败来自路线登记而非缺失的输入对象。
      const source = chain.nodes.find((node) => node.key === sourceKey)
      return {
        ...chain,
        nodes: [...chain.nodes, { ...source, key: 'unknown_stage' }],
        steps: chain.steps.map((step) => step.fromNodeKey === sourceKey
          ? { ...step, fromNodeKey: 'unknown_stage' } : step),
      }
    })
    assert.throws(() => buildBusinessScenes({ ...catalog, businessChains }, library), /阶段路线.*unknown_stage/u)
  }
})

test('十一条链核对分支起点与出口，专项纠正链中轴也属于异常路线', () => {
  assert.equal(scenes.length, 11)
  assert.deepEqual(new Set(scenes.map(({ key }) => key)), new Set([
    ...exceptionScenes, PRODUCTION_SCENE, 'sales_to_production', 'purchase_to_inventory',
    'outsourcing_to_inventory', 'delivery_to_settlement', 'finance_payment_and_reversal',
  ]))
  for (const scene of scenes) {
    const routes = new Map(scene.routes.map((section) => [section.key, section]))
    assert.equal(new Set(scene.sections.map(({ key }) => key)).size, scene.sections.length, scene.key)
    assert(routes.size > 0, scene.key)
    for (const { key, branch, routeRole, rows } of scene.sections) {
      const id = `${scene.key}/${key}`
      if (exceptionScenes.has(scene.key)) assert.equal(routeRole, 'exception_route', id)
      if (!branch) {
        // 中轴上的审批关口沿已登记的步骤交接，末端用料审批通过跨链关系交付。
        if (routeRole === 'blocking_branch') {
          const next = scene.routes[scene.routes.indexOf(routes.get(key)) + 1]
          const exits = next?.sources ?? catalog.businessChainOverview.relations
            .filter((edge) => edge.fromChainKey === scene.key).map((edge) => edge.fromNodeKey)
          assert(rows.some((row) => exits.includes(row.target)), id)
        }
        continue
      }
      assert(routes.has(branch.at), id)
      if (branch.next != null) assert(routes.has(branch.next), id)
      if (routeRole === 'blocking_branch') assert.equal(routes.get(branch.next)?.routeRole, 'mainline', id)
      if (routeRole === 'non_blocking_branch') assert.equal(branch.next, undefined, id)
      if (branch.exception) assert.equal(routeRole, 'exception_route', id)
    }
  }
  assert.deepEqual(production.branches.map(({ key, branch }) => [key, branch.next]), [
    ['change', 'prepare'], ['replan', 'prepare'], ['short', 'prepare'],
    ['return', undefined], ['rework', 'pack'], ['exception', 'hand'],
  ])
})

test('专项链逐条覆盖审批终态、执行分派、冲正和跨链回接', () => {
  // 审批结束与执行后去向分开核对。同一执行命令可能有继续和报废两种业务结果。
  const paths = {
    production_exception: [
      ['production_exception_decision_approval', 'reject_production_exception', 'rejected_end'],
      ['production_exception_decision_approval', 'approve_production_exception', 'over_issue_end'],
      ['production_exception_decision_approval', 'approve_production_exception', 'production_exception_execution', 'execute_production_exception', 'end'],
      ['production_exception_decision_approval', 'approve_production_exception', 'warehouse_exception_execution', 'execute_warehouse_production_exception', 'warehouse_exception_end'],
    ],
    inventory_adjustment: [
      ['submit_inventory_adjustment', 'inventory_adjustment_approval', 'reject_inventory_adjustment', 'rejected_end'],
      ['submit_inventory_adjustment', 'inventory_adjustment_approval', 'approve_inventory_adjustment', 'inventory_adjustment_execution', 'post_inventory_adjustment', 'end'],
    ],
  }
  const resumes = []
  for (const key of exceptionScenes) {
    const chain = catalog.businessChains.find((item) => item.key === key)
    const scene = scenes.find((item) => item.key === key)
    const steps = scene.sections.flatMap((section) => section.rows.map((row) => row.stepKey))
    assert.deepEqual(steps.sort(), chain.steps.map((step) => step.key).sort(), key)
    const definitions = new Set(chain.nodes.flatMap((node) => node.processDefinitionKeys))
    assert.equal(definitions.size, paths[key] ? 1 : 0, key)
    for (const id of definitions) {
      const process = catalog.processDefinitions.find((item) => item.key === id)
      assert(process, id)
      assert.deepEqual(
        process.nodes.filter((node) => node.type === 'end').map((node) => node.key).sort(),
        paths[key].map((path) => path.at(-1)).sort(),
        id
      )
      const expected = new Set(paths[key].flatMap((path) => path.slice(1).map((to, i) => `${path[i]}->${to}`)))
      assert.deepEqual(new Set(process.edges.map((edge) => edge.key)), expected, id)
    }
    for (const { branch, rows } of scene.branches) {
      if (branch.next) resumes.push([rows[0].stepKey, branch.next])
    }
  }
  assert.deepEqual(resumes.sort(), [
    ['adjusted_inventory_lot:reverses:inventory_operation', 'source-inventory_operation'],
    ['purchase_adjustment_correction:reverses:posted_purchase_receipt', 'source-posted_purchase_receipt'],
    ['purchase_return_correction:reverses:posted_purchase_receipt', 'source-posted_purchase_receipt'],
  ])
  const returns = catalog.businessChainOverview.relations.filter((edge) => edge.kind === 'returns_to')
  assert.deepEqual(returns.map((edge) => [edge.fromChainKey, edge.fromNodeKey, edge.toChainKey, edge.toNodeKey]).sort(), [
    ['production_exception', 'affected_wip', PRODUCTION_SCENE, 'wip_batch'],
    ['purchase_quality_disposition', 'replacement_receipt', 'purchase_to_inventory', 'purchase_receipt'],
  ])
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
        for (const display of ['route', 'roles', 'model', 'mapping']) assert.equal(resolve({ ...query, display }).row, row)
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

test('动作对应表逐环节复用正式命令、接口调用、规则与具名测试，拆分动作不串权限', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  for (const scene of scenes) {
    const mappings = sceneActionMapping(scene, composition, catalog)
    assert.equal(mappings.size, scene.sections.flatMap((section) => section.rows).length)
    for (const [row, mapping] of mappings) {
      assert.deepEqual(mapping.missingRules, [], row.id)
      assert.ok(mapping.rules.length && mapping.rules.every((rule) => rule.tests.length), row.id)
      assert.ok(mapping.interfaces.every((rpc) => rpc.registered), row.id)
      assert.deepEqual(mapping.issues, [], row.id)
      assert.ok(mapping.commands.length || mapping.interfaces.length || mapping.kind === '结果读回', row.id)
    }
  }
  const mapping = sceneActionMapping(production, composition, catalog)
  const [draft, publish] = get('release').rows
  assert.deepEqual(mapping.get(draft).interfaces.map(({ key }) => key), ['production_order.create_production_order'])
  assert.ok(!mapping.get(draft).permissions.includes('pmc.plan.update'))
  assert.deepEqual(mapping.get(draft).commands, ['ProductionOrderUsecase.CreateDraft'])
  assert.equal(mapping.get(publish).interfaces[0].key, 'production_order.release_production_order')
  const handover = mapping.get(get('rework').rows[1])
  assert.ok(handover.interfaces[0].calls.includes('ProductionFactUsecase.ConfirmProductionReworkHandover'))
  assert.equal(handover.rules[0].id, 'production-rework-receipt')
  const posting = mapping.get(get('rework').rows[2])
  assert.ok(posting.commands.includes('OperationalFactUsecase.PostProductionFact'))
  assert.ok(posting.interfaces[0].calls.includes('ProductionFactUsecase.PostProductionFact'))
  assert.equal(mapping.get(get('short').rows[0]).commands[0], 'update_purchase_order_delivery')
  assert.equal(mapping.get(get('short').rows[0]).rules[0].id, 'purchase-source-order')
  const assignment = mapping.get(get('pack').rows.find((row) => row.id === 'stage:packaging/pack'))
  assert.deepEqual(assignment.commands, ['execute_production_wip_action:ASSIGN_EXECUTION'])
  assert.deepEqual(assignment.steps, [])
  assert.deepEqual(assignment.conditionalReads, [])
  assert.ok(assignment.interfaces[0].sourceReads.some((rule) => rule.condition === 'outsourced_execution'))
  const action = get('rework').rows.at(-2)
  assert.equal(resolve({ scene: production.key, stage: 'rework', at: action.id, display: 'mapping' }).row, action)
})

test('已归档的步骤必须有原证，缺失、不同链路和未执行不推断通过', () => {
  const mapping = sceneActionMapping(production, buildBusinessComposition(catalog, library, scenes), catalog)
  const row = get('prepare').rows[0]
  const [{ chain, key }] = mapping.get(row).steps
  const step = { key, status: 'passed', statusLabel: '通过', observed: '可领 20 条，缺 10 条' }
  const audit = { freshness: 'historical', report: { chains: [{ key: chain, steps: [step] }] } }
  assert.equal(auditMappingRows(audit, mapping, {}).get(row)[0].label, '历史步骤 · 缺少原证')
  const result = auditMappingRows(audit, mapping, { [chain]: [key] })
  assert.equal(result.get(row)[0].detail, step.observed)
  assert.equal(result.has(get('release').rows[0]), false)
  audit.report.chains[0].key = 'other'
  assert.equal(auditMappingRows(audit, mapping, {}).size, 0)
})

test('首次核对与补料后复查按同单入库分开，读权不足、空请求和失败不能证明齐套', () => {
  const read = { rows: [3, 4], orderID: 8, gap: 30, operations: [{ method: 'get_production_order_preparation', code: 0 }] }
  const post = { rows: [6], orderID: 8, operations: [{ method: 'post_purchase_receipt', code: 0 }] }
  const refill = { ...read, gap: 0 }
  const result = bindCycleOccurrences(production.sections, [
    { ...post, orderID: 7 }, read, post, { ...refill, scope: 'NONE' }, refill,
    { ...post, operations: [] }, { ...post, operations: [{ method: 'post_purchase_receipt', code: 1 }] },
  ].map((step, i) => ({ ...step, sequence: i + 1 })))
  assert.equal(result[1].linked.key, 'prepare')
  assert.equal(result[3].status, '无库存读权')
  assert.equal(result[4].linked.key, 'short')
  assert.equal(result[4].row, get('short').rows.at(-1))
  assert.equal(result[6].row, undefined)
  const condition = { kind: 'condition', section: 'short', target: get('short'), ref: result[4].row.id }
  assert.deepEqual(compareDrawing(condition, result).entries.map((item) => item.step.sequence), [5])
  assert.equal(compareDrawing({ ...condition, kind: 'action', ref: '' }, result.slice(5)).entries.length, 0)
})

test('一个委外发料检查点按各自请求关联草稿和过账，不能从单次过账补造草稿', () => {
  const check = (methods) => bindCycleOccurrences(production.sections, [{
    orderID: 8, sequence: 9, rows: [9], operations: methods.map((method) => ({ method, code: 0 })),
  }])
  const draft = 'create_outsourcing_material_issue_from_order'
  const post = 'post_outsourcing_fact'
  const result = check([draft, post])
  assert.equal(result.length, 1)
  assert.deepEqual([...result[0].actions.keys()].map((item) => item.label), ['登记委外发料草稿', '过账委外发料'])
  const item = { target: get('make'), section: 'make', ref: 'action:outsourcing_order:posts_fact:outsourcing_issue:create' }
  assert.equal(compareDrawing(item, result).entries.length, 1)
  assert.equal(compareDrawing(item, check([post])).entries.length, 0)
})

test('全链审计逐个核对分发目标，合法但挪错位置的接口、缺调用和空登记都阻断', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  const [draft, publish] = get('release').rows
  const inspect = (method) => ({
    ...RpcInspection,
    production_order: { ...RpcInspection.production_order, create_production_order: method },
  })
  for (const method of [undefined, { sequence: {} }, RpcInspection.production_order.release_production_order]) {
    const audit = auditSceneMappings(scenes, composition, catalog, inspect(method))
    assert(audit.problems.some((item) => item.stage === 'release' && item.at === draft.id))
    assert(!audit.problems.some((item) => item.at === publish.id))
  }
  const altered = new Map(composition)
  const entry = altered.get(publish.id)
  const [access] = entry.contract.access
  const changed = { ...access, action: 'production_order.create_production_order', anyOf: ['invalid.permission'] }
  altered.set(publish.id, { ...entry, contract: { ...entry.contract, access: [changed] } })
  const { issues } = sceneActionMapping(production, altered, catalog).get(publish)
  assert(issues.some((value) => value.includes('授权入口')))
  assert(issues.some((value) => value.includes('未知权限')))
})

test('共用收付款审批入口仍逐个核对来源步骤授权，引用不拥有独立写权限', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  const id = 'action:payment_order:starts_process:finance_payment_process:submit'
  const definition = composition.get(id)
  const refs = [...composition.values()].filter(({ node }) => node.representedBy === id)
  assert.equal(refs.length, 2)
  assert.ok(refs.every(({ contract }) => !contract.fiveTuple && !contract.access))
  const wrong = { ...definition.contract.access[0], anyOf: ['warehouse.packaging.execute'] }
  composition.set(id, { ...definition, contract: { ...definition.contract, access: [wrong] } })
  const { problems } = auditSceneMappings(scenes, composition, catalog)
  for (const { node } of refs) {
    assert.ok(problems.some((p) => p.at === node.parentId && p.issues.some((s) => s.includes('子动作权限不匹配'))))
  }
})

test('销售先启动再提交，内部审批和自动建单不借用前一动作的接口', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  const { rows } = auditSceneMappings(scenes, composition, catalog)
  const find = (id) => rows.find((item) => item.at === id)
  const keys = (item) => item.interfaces.map(({ key }) => key)
  assert.deepEqual(keys(find('step:sales_order:starts_process:sales_acceptance')), [
    'customer_config.start_sales_order_acceptance_process', 'customer_config.execute_sales_order_acceptance_submit',
  ])
  assert.deepEqual(keys(find('step:purchase_receipt:creates_fact_draft:purchase_quality')), [])
  assert.equal(find('step:material_request:requires:production_order').kind, '条件核对')
  assert.deepEqual(keys(find('step:purchase_task:returns:purchase_rejected')), ['workflow.reject_task_action'])
  const cancel = find('step:adjusted_inventory_lot:reverses:inventory_operation')
  assert.deepEqual(cancel.interfaces[0].targets, ['InventoryOperationUsecase.CancelInventoryOperation'])
  const review = find('step:effective_bom:calls_domain_command:material_request')
  assert.deepEqual(keys(review), ['sales_order.boss_review_engineering_material_request', 'sales_order.finance_review_engineering_material_request'])
  const returnDraft = find('step:posted_purchase_receipt:returns:purchase_return_correction')
  assert.deepEqual(keys(returnDraft), ['purchase.create_purchase_return_from_receipt', 'purchase.create_purchase_return_from_quality_inspection'])
})

test('仓库确认外发裁片按在制开工核对，和登记合同发料的回执分开', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  const mapping = sceneActionMapping(production, composition, catalog)
  const steps = ['create_outsourcing_material_issue_from_order', 'execute_production_wip_action'].map((method, i) => ({
    sequence: i + 1,
    orderID: 9,
    rows: [9],
    role: 'warehouse',
    action: i ? 'START_OPERATION' : '',
    operations: [{ method, code: 0 }],
  }))
  const [issue, start] = bindCycleOccurrences(production.sections, steps)
  assert.equal(issue.row.label, '登记委外发料草稿')
  assert.equal(start.row.label, '确认外发裁片')
  assert.equal(start.row.result, '委外加工中')
  assert.equal(mapping.get(start.row).interfaces[0].key, 'production_wip.execute_production_wip_action')
  assert.equal(mapping.get(issue.row).interfaces[0].key, 'operational_fact.create_outsourcing_material_issue_from_order')
})

test('同一分发函数下仍须核对具体流程、命令和岗位权限', () => {
  const composition = buildBusinessComposition(catalog, library, scenes)
  const { rows } = auditSceneMappings(scenes, composition, catalog)
  const byId = (id) => rows.find((row) => row.at === id)
  const expected = [
    ['step:purchase_order:starts_process:purchase_approval', ['start_material_supply_purchase_order_process', 'execute_material_supply_purchase_order_submit']],
    ['step:shipment_draft:starts_process:shipment_release_process', ['start_finished_goods_delivery_process']],
    ['step:inventory_operation:starts_process:inventory_adjustment_process', ['start_inventory_adjustment_approval_process', 'execute_inventory_adjustment_submit']],
    ['step:inventory_adjustment_process:posts_fact:adjusted_inventory_lot', ['execute_inventory_adjustment_post']],
    ['step:finance_payment_process:calls_domain_command:finance_payment', ['execute_finance_payment_post']],
    ['step:production_exception_execution_task:calls_domain_command:production_exception_execution', ['execute_production_exception_process']],
  ]
  for (const [id, actions] of expected) {
    assert.deepEqual(byId(id).interfaces.map(({ key }) => key), actions.map((name) => `customer_config.${name}`), id)
  }
  const handoff = byId('step:production_exception_process:creates_task:production_exception_task')
  assert.equal(handoff.taskAction, 'workflow.complete_task_action')
  assert.equal(handoff.interfaces.length, 0)
  const missingTask = auditSceneMappings(scenes, composition, catalog, {
    ...RpcInspection,
    workflow: { ...RpcInspection.workflow, complete_task_action: undefined },
  })
  assert.ok(missingTask.problems.some(({ at, issues }) =>
    at === handoff.at && issues.includes('接口未登记：workflow.complete_task_action')))
  const shipment = byId('step:shipment_draft:starts_process:shipment_release_process')
  assert.deepEqual(shipment.permissions, ['shipment.create', 'shipment.read'])
  assert.deepEqual(shipment.processPermissions, ['workflow.task.approve'])
  assert.deepEqual(byId('action:effective_bom:creates_source:production_order:create').permissions, ['pmc.plan.create'])
  assert.deepEqual(byId('action:effective_bom:creates_source:production_order:release').permissions, ['pmc.plan.update', 'pmc.plan.read'])
  assert.deepEqual(byId('step:finance_payment:posts_fact:finance_allocation').interfaces.map(({ key }) => key), [
    'customer_config.execute_finance_payment_post', 'operational_fact.allocate_finance_payment',
  ])
  assert.ok(byId('step:purchase_lot:creates_fact_draft:purchase_payable_draft').permissions.includes('finance.payable.confirm'))
  assert.deepEqual(byId('stage:sewing_execute/internal').permissions, ['production.wip.read', 'production.wip.execute'])
  const outsourced = rows.filter((row) => row.conditionalReads.includes('outsourcing.order.read'))
  assert.deepEqual([...new Set(outsourced.map((row) => row.at))].sort(), [
    'stage:cutting_issue/plan', 'stage:handwork_execute/route', 'stage:sewing_execute/route',
  ])
  assert.deepEqual(byId('transition:fact.production_wip_batch/PLANNED->OUTSOURCED').permissions, ['production.wip.read', 'outsourcing.material_issue.create'])
  assert.deepEqual(byId('action:packaging_confirmation:posts_fact:packaging_execution:start').permissions, ['warehouse.packaging.execute', 'production.wip.read'])
})

test('全部阶段使用四种履约路线，异常链保留原有交接和四种真实出口', () => {
  const roles = new Set(['mainline', 'blocking_branch', 'non_blocking_branch', 'exception_route'])
  for (const scene of scenes) {
    for (const section of scene.sections) {
      assert(roles.has(section.routeRole) && section.routeLabel, section.key)
    }
  }
  assert.deepEqual(production.branches.map((section) => section.routeRole), [
    'blocking_branch', 'blocking_branch', 'blocking_branch', 'non_blocking_branch', 'exception_route', 'exception_route',
  ])
  assert.match(get('short').branch.outcome, /入库过账后重算齐套/u)
  assert.match(get('receive').hint, /手工批已接收/u)
  assert.match(get('pack').hint, /已过账收仓单/u)
  const scene = scenes.find(({ key }) => key === 'production_exception')
  assert(scene.sections.every((item) => item.routeRole === 'exception_route'))
  const { disposition } = get('exception')
  assert.equal(disposition, scene.disposition)
  assert.match(disposition.dispatch, /未收仓.*车间.*已收仓.*仓库/u)
  const exits = disposition.exits.map((exit) => {
    const { row, section } = resolve({ scene: exit.scene, stage: exit.stage })
    if (exit.end || row.target === 'scrapped_wip') assert.equal(section.branch.next, undefined)
    return [row.target, exit.end]
  })
  assert.equal(exits.length, 4)
  assert.deepEqual(Object.fromEntries(exits), {
    production_exception_rejected: 'rejected_end',
    production_exception_over_issue: 'over_issue_end',
    affected_wip: undefined,
    scrapped_wip: undefined,
  })
  const process = catalog.processDefinitions.find((item) => item.processKey === 'production_exception_approval')
  const { nodes } = process
  for (const exit of disposition.exits.filter((item) => item.end)) {
    assert(nodes.some((node) => node.key === exit.end && node.type === 'end'), exit.end)
  }
  const approve = nodes.find((node) => node.key === 'approve_production_exception')
  assert.deepEqual(new Set(approve.ports.outputs.map((output) => output.to)),
    new Set(['production_exception_execution', 'warehouse_exception_execution', 'over_issue_end']))
})
