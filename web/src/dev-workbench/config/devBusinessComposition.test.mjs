import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import {
  buildBusinessChainDesignLibrary,
  emptyBusinessChainDraft,
} from './devBusinessChainDesign.mjs'
import { buildFulfillmentRelations, fulfillmentStageRuleIds } from './devFulfillmentRelations.mjs'
import { BUSINESS_RULES } from './devBusinessRules.mjs'
import { buildBusinessScenes } from './devBusinessScenes.mjs'
import {
  buildBusinessComposition,
  checkBusinessPath,
  describeBusinessNode,
  inspectConnection,
  nodePortLabels,
} from './devBusinessComposition.mjs'
import {
  projectBusinessChainMap,
  showBusinessChainWhole,
} from './devBusinessChainMap.mjs'
import { CHAIN_READING_LAYERS } from './devBusinessChainReading.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const scenes = buildBusinessScenes(catalog, library)
const entries = buildBusinessComposition(catalog, library, scenes)
const check = (...ids) => checkBusinessPath(library, ids)
const inspect = (a, b) => inspectConnection(library, a, b)
const inbound = 'step:purchase_accepted:posts_fact:purchase_lot'
const passed = 'step:purchase_quality:posts_fact:purchase_accepted'
const payable = 'step:purchase_lot:creates_fact_draft:purchase_payable_draft'
const create = 'action:effective_bom:creates_source:production_order:create'
const release = 'action:effective_bom:creates_source:production_order:release'

test('包装移交、业务确认和仓库开工保留各自权限，包装完成无待检接点', () => {
  const transfer = library.byId.get('step:finished_goods_lot:requires:packaging_execution').steps[0]
  const confirm = library.byId.get('step:released_production_order:requires:packaging_confirmation').steps[0]
  const parent = 'packaging_confirmation:posts_fact:packaging_execution'
  const start = `action:${parent}:start`
  const complete = `action:${parent}:complete`
  const obsolete = `action:${parent}:quality`
  const profile = describeBusinessNode(entries.get(start))
  const rpc = 'production_wip.execute_production_wip_action'
  for (const [access, permission] of [
    [transfer.actionAccess[0], 'warehouse.packaging.execute'],
    [confirm.actionAccess[0], 'production.packaging_material.confirm'],
    [profile.relatedSteps[0].access[0], 'warehouse.packaging.execute'],
  ]) {
    assert.equal(access.action, rpc)
    assert.deepEqual(access.anyOf, [permission])
    assert.deepEqual(access.sourcePermissions, ['production.wip.read'])
  }
  assert.ok(profile.relatedSteps[0].before.some(({ machineKey, stateKey }) =>
    machineKey === 'fact.production_packaging_confirmation' && stateKey === 'CONFIRMED'
  ))
  assert.deepEqual(library.byId.get(complete).steps[0].stateTransitionRefs.map(({ transitionKey }) => transitionKey), ['IN_PROGRESS->ACCEPTED'])
  assert.equal(check(start, complete).matched, true)
  assert.equal(check(complete, obsolete).matched, false)
  assert.equal(check(complete, start).matched, false)
})

test('合格行入库从检验追到应付草稿，绑定仓库权限、领域流水和具名验证', () => {
  assert.equal(check(passed, inbound, payable).matched, true)
  const profile = describeBusinessNode(entries.get(inbound))
  assert.deepEqual(
    profile.uses.map((item) => item.scene || item.fulfillment),
    ['purchase_to_inventory', 'production_to_inventory', 'incoming_quality']
  )
  assert.equal(profile.uses[1].branch.next, 'prepare')
  assert.equal(profile.uses[2].substep, 'inbound')
  assert.equal(profile.relatedSteps[0].boundary, 'inventory_txn_and_lot')
  assert.deepEqual(profile.relatedSteps[0].access[0].anyOf, [
    'warehouse.inbound.confirm',
  ])
  assert(
    profile.rules.some((rule) =>
      rule.tests.some(
        (item) =>
          item.name ===
          'TestPurchaseReceiptMixedQualityPostsOnlyPassedLinesAndSettlesIndependently'
      )
    )
  )
  assert.equal(profile.allowsActionExecution, false)
  assert.equal(inspect(inbound, passed).matched, false)
  assert.equal(
    inspect('node:purchase_accepted', 'node:purchase_lot').kind,
    'blocked'
  )
})

test('拆分动作按登记状态接续，跨链供给、必备依据与同名对象不能自动执行', () => {
  assert.equal(check(create, release).matched, true)
  assert.equal(
    inspect(release, create).kind,
    'unknown',
    '反向没有登记，不能虚构禁止规则或放行'
  )
  assert.equal(check(release, create).matched, false)
  assert.equal(
    inspect(release, 'step:released_production_order:posts_fact:wip_batch')
      .kind,
    'cross'
  )
  assert.equal(
    inspect('node:purchase_lot', 'node:production_preparation').kind,
    'cross'
  )
  assert.equal(
    inspect(
      'step:wip_batch:requires:finished_quality',
      'step:finished_quality:requires:packaging_execution'
    ).kind,
    'dependency'
  )
  assert.equal(
    inspect('node:purchase_lot', 'node:finished_goods_lot').kind,
    'unknown'
  )
  for (const path of [
    [],
    [create],
    [inbound, inbound],
    [passed, 'inventory.receipt.confirm'],
    [passed, inbound, passed],
    ['node:sales_acceptance', release],
  ]) {
    assert.equal(check(...path).matched, false)
  }
  const receipts = entries.get(
    'action:wip_batch:posts_fact:production_completion:post'
  )
  assert.deepEqual(
    receipts.uses.map((item) => item.stage),
    ['receive', 'rework']
  )
  assert.equal(nodePortLabels(entries.get(release))[0], '生产订单为“草稿”')
})

test('核对流程变体、审批与显式执行，严禁跳过执行和不相容的收货状态', () => {
  const base =
    'process:finance_payment_and_reversal:finance_payment_approval/approval_post:'
  const approve = `${base}approve_finance_payment`
  const execute = `${base}finance_payment_execution`
  const post = `${base}post_finance_payment`
  assert.equal(inspect(approve, execute).kind, 'scheduled')
  assert.equal(check(approve, execute, post).matched, true)
  assert.equal(inspect(approve, post).kind, 'blocked')
  assert.equal(
    inspect(
      'process:purchase_to_inventory:material_supply/purchase_order_approval:submit_purchase_order',
      'step:purchase_approval:creates_fact_draft:purchase_receipt'
    ).kind,
    'blocked'
  )
})

test('目录、连线和分层引用可反查，分类只改变地图投影', () => {
  for (const entry of entries.values()) {
    const detail = describeBusinessNode(entry)
    assert(nodePortLabels(entry).every(Boolean), detail.id)
    for (const id of detail.relatedSteps.flatMap((step) => step.ruleIds)) {
      assert(
        detail.rules.some((rule) => rule.id === id),
        id
      )
    }
    for (const edge of entry.outgoing) {
      assert(entries.get(edge.to).incoming.includes(edge))
      assert.equal(
        edge.matched,
        ['scheduled', 'compatible'].includes(edge.kind)
      )
    }
  }
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library)
  const edges = CHAIN_READING_LAYERS.flatMap(({ value, kinds }) => {
    const layer = projectBusinessChainMap(draft, library, 'overview', {
      overviewView: value,
    })
    assert.equal(layer.nodes.length, library.chains.length)
    assert(layer.edges.every((edge) => kinds.includes(edge.overview.kind)))
    return layer.edges.map((edge) => edge.key)
  })
  assert.deepEqual(
    edges.sort(),
    library.overview.relations.map((edge) => edge.key).sort()
  )
})

test('生产场景的六条分支逐条核对正式起点、回接、并行条件和独立终点', () => {
  const scene = scenes.find((item) => item.key === 'production_to_inventory')
  const sections = new Map(
    scene.sections.map((section) => [section.key, section])
  )
  const branches = scene.branches.map(({ key, branch }) => [
    key,
    branch.at,
    branch.next,
  ])
  assert.deepEqual(branches, [
    ['change', 'release', 'prepare'],
    ['replan', 'make', 'prepare'],
    ['short', 'prepare', 'prepare'],
    ['return', 'hand', undefined],
    ['rework', 'receive', 'pack'],
    ['exception', 'receive', 'hand'],
  ])
  const ports = (section) =>
    sections
      .get(section)
      .rows.filter((row) => row.nodeID)
      .map((row) => library.byId.get(row.nodeID).source.ports)
  const cross = (from, to, kind) => {
    const link = catalog.businessChainOverview.relations.find(
      (edge) =>
        edge.fromChainKey === from &&
        edge.toChainKey === to &&
        edge.kind === kind
    )
    assert(link?.fromNodeKey && link.toNodeKey)
    return link
  }
  const [prepare] = ports('prepare')
  const [change, revisit] = ports('change')
  assert.equal(change.input.objectKey, 'released_production_order')
  assert.equal(change.input.objectKey, prepare.input.objectKey)
  assert.equal(revisit.input.objectKey, change.output.objectKey)
  assert.equal(revisit.outcomeKind, 'returns')
  assert.equal(revisit.output.objectKey, prepare.output.objectKey)
  const supply = cross('purchase_to_inventory', scene.key, 'supplies')
  assert.equal(ports('short').at(-2).output.objectKey, supply.fromNodeKey)
  assert.equal(ports('short').at(-1).output.objectKey, supply.toNodeKey)
  assert.equal(supply.toNodeKey, prepare.output.objectKey)
  const [unused, returned, undo] = ports('return')
  assert.equal(returned.outcomeKind, 'posts_fact')
  assert.equal(undo.outcomeKind, 'reverses')
  assert.equal(undo.input.objectKey, returned.output.objectKey)
  const gates = ports('pack').filter(
    (port) =>
      port.outcomeKind === 'requires' &&
      port.output.objectKey === 'packaging_execution'
  )
  assert.deepEqual(gates.map((port) => port.input.objectKey).sort(), [
    'finished_goods_lot',
    'finished_quality',
  ])
  const [rework, handover, resume] = ports('rework')
  assert(
    ports('receive').some(
      (port) => port.output.objectKey === rework.input.objectKey
    )
  )
  assert.equal(rework.output.objectKey, handover.input.objectKey)
  assert.equal(handover.output.objectKey, resume.input.objectKey)
  assert.equal(resume.outcomeKind, 'reworks')
  for (const gate of gates) {
    assert(
      ports('rework').some(
        (port) => port.output.objectKey === gate.input.objectKey
      )
    )
    assert.notEqual(returned.output.objectKey, gate.input.objectKey)
  }
  const start = cross(scene.key, 'production_exception', 'branches_to')
  const back = cross('production_exception', scene.key, 'returns_to')
  assert.equal(start.fromNodeKey, ports('receive')[0].input.objectKey)
  assert.equal(start.toNodeKey, ports('exception')[0].input.objectKey)
  assert.equal(back.fromNodeKey, ports('exception').at(-1).output.objectKey)
  assert.equal(back.toNodeKey, resume.output.objectKey)
  assert.equal(back.toNodeKey, unused.input.objectKey)
  const hand = sections.get('hand').rows[0]
  const schedule = buildFulfillmentRelations(catalog)
    .find((item) => item.stage.stage === hand.stageKey)
    .actions.find((item) => item.substepKey === hand.substepKey)
  assert(schedule.machineKeys.includes('fact.production_wip_batch'))
  assert(
    library.byId
      .get(`node:${back.toNodeKey}`)
      .machineKeys.includes('fact.production_wip_batch')
  )
})

test('采购批准只能经过批准命令接收货，不能从审批任务、退回或提交跳入', () => {
  const prefix = 'process:purchase_to_inventory:material_supply/purchase_order_approval:'
  const receipt = 'step:purchase_approval:creates_fact_draft:purchase_receipt'
  assert.equal(inspect(`${prefix}approve_purchase_order`, receipt).kind, 'compatible')
  for (const invalid of ['purchase_order_approval', 'reject_purchase_order', 'submit_purchase_order']) {
    assert.equal(inspect(prefix + invalid, receipt).matched, false)
  }
  assert.equal(check(`${prefix}approve_purchase_order`, receipt, 'step:purchase_receipt:creates_fact_draft:purchase_quality', passed, inbound, payable).matched, true)
})

test('按量返工需要仓库独立核对，在制变更需要审批后复查', () => {
  const draft = 'step:finished_goods_lot:creates_fact_draft:production_rework'
  const verify = 'step:production_rework:calls_domain_command:verified_production_rework'
  const post = 'step:verified_production_rework:reworks:wip_batch'
  assert.equal(check(draft, verify, post).matched, true)
  assert.equal(check(draft, post).matched, false)
  const submit = 'step:released_production_order:creates_source:production_plan_request'
  const approve = 'step:production_plan_request:calls_domain_command:production_plan_adjustment'
  const recheck = 'step:production_plan_adjustment:returns:production_preparation'
  assert.equal(check(submit, approve, recheck).matched, true)
  assert.equal(check(submit, recheck).matched, false)
  const access = (id) => library.byId.get(id).steps[0].actionAccess
  const unchanged = 'step:production_plan_request:returns:production_plan_unchanged'
  const decisions = [submit, approve, unchanged].flatMap(access)
  assert.deepEqual(decisions.map((a) => [a.roles[0], a.anyOf[0]]), [
    ['pmc', 'production.replan.submit'], ['production', 'production.replan.approve'],
    ['pmc', 'production.replan.submit'], ['production', 'production.replan.approve'],
  ])
  for (const rule of decisions) {
    assert.equal(rule.action, 'production_order.adjust_production_order_plan')
    assert.deepEqual(rule.required, ['pmc.plan.update'])
  }
  const [warehouse] = access(verify)
  assert.equal(warehouse.action, 'operational_fact.confirm_production_rework_handover')
  assert.deepEqual(warehouse.anyOf, ['production.rework.handover'])
  assert.deepEqual(warehouse.required, ['production.fact.read'])
})

test('独立履约工序按办理命令和状态引用具名验证，采购交期与在制工序分开', () => {
  const production = scenes.find((s) => s.key === 'production_to_inventory')
  const separate = production.sections.flatMap((s) => s.rows).filter((row) => row.stageKey && !row.stepKey)
  assert(separate.length > 0)
  for (const row of separate) {
    const ids = fulfillmentStageRuleIds(row)
    const expected = row.stageKey === 'purchasing' ? 'purchase-source-order'
      : row.id === 'stage:cutting_issue/issue' ? 'outsourcing-source-handoff' : 'production-completion'
    assert.deepEqual(ids, [expected], row.id)
    assert(BUSINESS_RULES.find((rule) => rule.id === ids[0]).tests.length > 0)
  }
  const purchasing = BUSINESS_RULES.find((rule) => rule.id === 'purchase-source-order')
  assert(purchasing.tests.some((test) => test.name === 'TestPurchaseOrderDeliveryPreservesMissingPricesAndUsesIndependentReceipt'))
  assert.deepEqual(fulfillmentStageRuleIds({ stageKey: 'incoming_quality', substepKey: 'inspect' }), [])
})
