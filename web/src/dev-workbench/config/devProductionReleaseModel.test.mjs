import assert from 'node:assert/strict'
import test from 'node:test'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from './devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from './devBusinessChainMap.mjs'
import { buildBusinessScenes, PRODUCTION_SCENE } from './devBusinessScenes.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const chain = catalog.businessChains.find(({ key }) => key === PRODUCTION_SCENE)
const scene = buildBusinessScenes(catalog, library).find(({ key }) => key === PRODUCTION_SCENE)
const section = (key) => scene.sections.find((item) => item.key === key)
const step = (key) => chain.steps.find((item) => item.key === key)
const releasedOrder = 'node:released_production_order'
const rootBatch = 'released_production_order:posts_fact:wip_batch'
const preparation = 'released_production_order:derives:production_preparation'
const recheck = 'production_plan_adjustment:returns:production_preparation'
const materialIssue = 'production_preparation:creates_fact_draft:production_material_issue'
const directAdjustment = 'production_preparation:creates_source:production_plan_adjustment'
const fromRelease = (key) => library.byPair.get(JSON.stringify([releasedOrder, `step:${key}`]))

test('人工下达一次，发布事务自动建立同单待执行根批并生成排程任务', () => {
  const release = library.byId.get('action:effective_bom:creates_source:production_order:release')
  assert.deepEqual(release.roles, ['pmc'])
  assert.deepEqual(release.source.stateTransitionRefs.map(({ transitionKey }) => transitionKey), ['DRAFT->RELEASED'])
  assert.match(release.source.condition, /发布事务.*按生产行.*根批.*PMC 排程任务/u)

  const batch = step(rootBatch)
  assert.deepEqual(batch.responsibility, { mode: 'system', ownerPoolKeys: [], capabilityKeys: [] })
  assert.deepEqual(batch.actionAccess, [])
  assert.deepEqual(batch.stateTransitionRefs, [])
  assert.deepEqual(batch.resultStateRefs.map(({ machineKey, stateKey }) => [machineKey, stateKey]), [
    ['fact.production_wip_batch', 'PLANNED'],
  ])
  assert.ok(batch.verificationRuleIds.includes('production-order-readiness'))
  assert.equal(fromRelease(rootBatch).readingLabel, '发布时自动生成')

  const [result] = section('release').rows.filter(({ stepKey }) => stepKey === rootBatch)
  assert.deepEqual(result.roles, ['系统'])
  assert.match(result.label, /发布时.*根批/u)
  assert.equal(result.condition, batch.condition)
  assert.match(result.condition, /同一事务/u)
})

test('齐套和复查按权限读取，开工按在制批次的工序条件校验', () => {
  assert.equal(fromRelease(preparation).readingLabel, '按需查询')
  assert.match(section('prepare').hint, /按需/u)
  assert.equal(section('prepare').rows[0].required, false)
  assert.equal(section('prepare').rows[0].condition, step(preparation).condition)
  assert.match(step(preparation).condition, /库存不可见时，显示未知/u)
  assert.equal(step(preparation).fromNodeKey, step(rootBatch).fromNodeKey)

  for (const key of [preparation, recheck]) {
    const read = step(key)
    assert.equal(read.factBoundary, 'read_only')
    assert.equal(read.toNodeKey, 'production_preparation')
    assert.deepEqual(read.ports.requiredReferences, [])
    assert.deepEqual(read.stateTransitionRefs, [])
    assert.deepEqual(read.resultStateRefs, [])
    assert.deepEqual(read.factKeys, [])
    assert.ok(read.verificationRuleIds.includes('production-material-preparation'))
    assert.match(read.condition, /开工按在制批次/u)
    assert.equal(read.actionAccess.length, 1)
    const [access] = read.actionAccess
    assert.equal(access.action, 'production_order.get_production_order_preparation')
    assert.deepEqual(access.anyOf, [PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ])
    assert.equal(access.additionalRead.permission, PermissionCode.WAREHOUSE_INVENTORY_READ)
  }
})

test('普通领料和直接调计划从已发布生产单接续，各自校验生产行及权限', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.key)
  const graph = projectBusinessChainMap(draft, library, 'all')
  const reaches = (from, key) => graph.edges.some((edge) => edge.from === from && edge.to === `step:${key}`)
  assert.ok(reaches(releasedOrder, preparation))

  for (const [key, sectionKey] of [[materialIssue, 'make'], [directAdjustment, 'change']]) {
    const write = step(key)
    assert.equal(write.fromNodeKey, 'released_production_order')
    assert.equal(write.ports.input.objectKey, 'released_production_order')
    assert.ok(reaches(releasedOrder, key))
    assert.equal(reaches('node:production_preparation', key), false)
    const row = section(sectionKey).rows.find(({ stepKey }) => stepKey === key)
    assert.equal(row.input, '已发布生产订单')
  }
  assert.equal(section('change').branch.at, 'release')
  assert.equal(section('change').branch.next, 'prepare')

  const [issueAccess] = step(materialIssue).actionAccess
  assert.equal(issueAccess.action, 'operational_fact.create_production_material_issue_from_order')
  assert.deepEqual(issueAccess.anyOf, [PermissionCode.PRODUCTION_MATERIAL_ISSUE_CREATE])
  assert.deepEqual(issueAccess.sourcePermissions, [PermissionCode.PMC_PLAN_READ])

  const [adjustAccess] = step(directAdjustment).actionAccess
  assert.equal(adjustAccess.action, 'production_order.adjust_production_order_plan')
  assert.deepEqual(adjustAccess.anyOf, [PermissionCode.PMC_PLAN_UPDATE])
  assert.match(adjustAccess.condition, /换料另需物料读取权限/u)
})

test('发布子动作读取草稿生产单和预期版本，同时要求更新及来源读取权限', () => {
  const releaseId = 'action:effective_bom:creates_source:production_order:release'
  const row = section('release').rows.find(({ id }) => id === releaseId)
  assert.equal(row.input, '生产订单为“草稿”')
  assert.match(row.condition, /草稿生产单 ID、预期版本和幂等键/u)

  const [access] = library.byId.get(releaseId).steps[0].actionAccess
  assert.equal(access.action, 'production_order.release_production_order')
  assert.deepEqual(access.anyOf, [PermissionCode.PMC_PLAN_UPDATE])
  assert.deepEqual(access.sourcePermissions, [PermissionCode.PMC_PLAN_READ])
})
