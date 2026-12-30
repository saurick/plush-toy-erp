import assert from 'node:assert/strict'
import test from 'node:test'
import { modelReadingTarget, workspaceURL } from '../config/devModelWorkspace.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { devFlowExplorerChainURL, devFlowExplorerFocusURL, devFlowExplorerLibraryURL } from '../config/devRoutes.mjs'
import { arrangeBusinessChainMap, projectBusinessChainMap, showBusinessChainWhole } from '../config/devBusinessChainMap.mjs'
import {
  buildBusinessChainDesignLibrary,
  businessChainActionId,
  businessChainCanvasTargets,
  emptyBusinessChainDraft,
} from '../config/devBusinessChainDesign.mjs'
import {
  applyDevFlowExplorerEntry,
  resolveDevFlowExplorerEntry,
} from './devFlowExplorerNavigation.mjs'

test('方案入口仅接受已生成的方案编号及绑定的试跑编号', () => {
  const plan = 'a'.repeat(64)
  const run = '123e4567-e89b-42d3-a456-426614174000'
  const resolve = (params) => resolveDevFlowExplorerEntry(
    new URLSearchParams({ scene: 'production_to_inventory', ...params }), catalog
  )
  assert.ok(resolve({ plan: 'start' }).error)
  assert.ok(resolve({ run }).error)
  assert.ok(resolve({ plan, run: 'missing' }).error)
  assert.equal(resolve({ plan }).scene, true)
  assert.equal(resolve({ plan, run }).scene, true)
})

test('探索入口校验链路、节点归属及重复参数', () => {
  assert.equal(
    resolveDevFlowExplorerEntry(new URLSearchParams(), catalog).entry,
    null
  )
  for (const search of [
    'chain=missing',
    'node=purchase_order',
    'chain=purchase_to_inventory&node=sales_order',
    'chain=purchase_to_inventory&chain=sales_to_production',
    'unregistered=x',
    'new=unknown',
    'new=blank',
    'view=design',
    'new=blank&new=blank',
    'new=blank&chain=purchase_to_inventory',
    'view=design&chain=purchase_to_inventory',
    'chain=sales_to_production&step=unknown',
    'chain=sales_to_production&panel=rules',
    'chain=sales_to_production&batch=rules-20261103',
  ]) {
    assert.ok(
      resolveDevFlowExplorerEntry(new URLSearchParams(search), catalog).error,
      search
    )
  }
  const target = new URL(devFlowExplorerChainURL('purchase_to_inventory', 'purchase_order'), 'http://localhost')
  assert.equal(target.pathname, '/__dev/flow-explorer')
  assert.deepEqual(
    resolveDevFlowExplorerEntry(new URLSearchParams(target.search), catalog)
      .entry,
    { chainKey: 'purchase_to_inventory', nodeKey: 'purchase_order' }
  )
})

test('节点目录兼容全库入口，地图和登记节点定位使用有效的独立范围', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const resolve = (url) => resolveDevFlowExplorerEntry(new URL(url, 'http://localhost').searchParams, catalog, library)
  const nodeId = 'step:purchase_approval:creates_fact_draft:purchase_receipt'
  assert.deepEqual(resolve(devFlowExplorerLibraryURL({ chain: 'purchase_to_inventory', node: nodeId, q: '采购', page: 2 })), {
    entry: null, nodeDirectory: true,
  })
  assert.ok(resolve('/__dev/flow-explorer?library=all&node=a&node=b').error)
  assert.ok(resolve(devFlowExplorerFocusURL('missing')).error)
  const focus = resolve(devFlowExplorerFocusURL(nodeId)).entry
  const draft = applyDevFlowExplorerEntry(emptyBusinessChainDraft(), library, focus)
  assert.equal(draft.map.chainKey, 'purchase_to_inventory')
  assert.equal(draft.map.focusId, nodeId)
  const overview = applyDevFlowExplorerEntry(draft, library, resolve(devFlowExplorerChainURL('all')).entry)
  assert.equal(overview.map.chainKey, 'all')
  assert.equal(overview.presentation.mode, 'overview')
})

test('节点库恢复每页条数和历史清单链接，拒绝无效、重复或跨视图参数', () => {
  const resolve = (search) => resolveDevFlowExplorerEntry(new URLSearchParams(search), catalog)
  for (const size of [50, 100, 200, 300, 500]) {
    assert.ok(resolve(`library=all&page=3&pageSize=${size}`).nodeDirectory)
    assert.ok(resolve(`library=all&list=table&pageSize=${size}`).nodeDirectory)
  }
  for (const size of ['', '0', '12', '24', '48', '50.0', '999', '50&pageSize=100']) {
    assert.ok(resolve(`library=all&pageSize=${size}`).error)
  }
  assert.ok(resolve('chain=all&pageSize=100').error)
  assert.ok(resolve('library=all&list=other').error)
  assert.ok(resolve('library=all&list=table&list=cards').error)
})

test('节点角色只接受节点库中的单值，未指定时保留全库', () => {
  const resolve = (search) => resolveDevFlowExplorerEntry(new URLSearchParams(search), catalog)
  for (const query of ['', '&kind=object', '&kind=flow', '&kind=group', '&kind=rule', '&kind=standard&pane=events', '&kind=reference', '&kind=process', '&kind=direct', '&kind=action&role=warehouse', '&kind=carrier&list=table&page=2']) {
    assert.deepEqual(resolve(`library=all${query}`), { entry: null, nodeDirectory: true })
  }
  for (const kind of ['', 'bad', 'all', 'constructor', 'flow&kind=standard', 'action&kind=carrier', 'action&kind=action']) {
    assert.equal(resolve(`library=all&kind=${kind}`).error, '建模目录入口无效，请重新选择。')
  }
  assert.ok(resolve('chain=all&kind=action').error)
  for (const query of ['canvas&kind=standard', 'groups&kind=group', 'related&kind=reference']) {
    assert.ok(resolve(`library=all&presence=${query}`).nodeDirectory)
  }
  for (const value of ['', 'all', 'constructor', 'unknown', 'groups&presence=canvas']) {
    assert.ok(resolve(`library=all&presence=${value}`).error)
  }
  assert.ok(resolve('chain=all&presence=canvas').error)
})

test('档案的查阅入口限于登记的控制台目的地', () => {
  const target = workspaceURL('process', 'purchase_to_inventory')
  assert.equal(modelReadingTarget(target), target)
  for (const to of ['https://example.org', '//example.org', '/erp/dashboard', '/__dev/api/run', { pathname: '/__dev/other' }]) {
    assert.throws(() => modelReadingTarget(to), /未登记/u)
  }
})

test('建模工具只接受所属范围与已登记的选择，和旧设计入口隔离', () => {
  const resolve = (query) => resolveDevFlowExplorerEntry(new URLSearchParams(query), catalog)
  assert.equal(resolve('').workspace, 'atlas')
  assert.equal(resolve('library=all').nodeDirectory, true)
  for (const old of ['compose', 'drawing']) {
    const landing = resolve(`workspace=${old}&chain=purchase_to_inventory`)
    assert.equal(landing.scope, 'purchase_to_inventory')
    assert.equal(landing.workspace, 'connections')
  }
  assert.deepEqual(resolve('workspace=directory'), resolve('library=all'))
  assert.equal(resolve('workspace=process').scope, 'purchase_to_inventory')
  assert.equal(resolve('workspace=atlas').workspace, 'atlas')
  for (const { key } of catalog.businessChains) {
    const handoffs = resolve(new URL(workspaceURL('handoffs', key), 'http://localhost').search)
    assert.equal(handoffs.workspace, 'handoffs')
    assert.equal(handoffs.scope, key)
  }
  assert.ok(resolve('workspace=handoffs&chain=unknown').error)
  assert.ok(resolve('workspace=handoffs&chain=purchase_to_inventory&chain=production_to_inventory').error)
  assert.ok(resolve('workspace=process&chain=sales_to_production').error)
  for (const pane of ['inputs', 'conditions', 'states', 'facts', 'roles', 'exceptions', 'uses', 'technology']) {
    assert.ok(resolve(`library=all&pane=${pane}`).nodeDirectory)
    assert.ok(resolve(`library=all&pane=${pane}&pane=states`).error)
  }
  assert.equal(resolve('workspace=checks&selection=happy_path').workspace, 'checks')
  assert.equal(resolve('workspace=versions').scope, null)
  assert.ok(resolve('library=all&list=cards&pane=uses').nodeDirectory)
  for (const query of ['workspace=compose&chain=all', 'workspace=directory&node=tmp', 'workspace=checks&selection=other',
    'workspace=versions&workspace=compose', 'workspace=compose&plan=x', 'workspace=unknown', 'library=all&pane=other',
    'library=all&domain=bogus', 'workspace=versions&selection=other', 'workspace=compose&scene=production_to_inventory',
    'workspace=versions&chain=purchase_to_inventory&selection=sales_order_acceptance%2Fapproval_engineering_pmc',
    'workspace=handoffs&chain=purchase_to_inventory&selection=unknown']) {
    assert.ok(resolve(query).error, query)
  }
})

test('来源节点按现有目录展开分支，保留手动位置', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const draft = {
    ...emptyBusinessChainDraft(),
    nodes: [{ id: 'node:sales_order', x: 32, y: 48, manual: true }],
  }
  const sources = library.nodes.filter(
    (node) =>
      node.id.startsWith('node:') && (node.splitInto || node.representedBy)
  )
  assert.ok(sources.length > 0)
  for (const source of sources) {
    const result = applyDevFlowExplorerEntry(draft, library, {
      chainKey: source.chainKey,
      nodeKey: source.source.key,
    })
    assert.ok(result.map.visibleIds.length > 0, source.id)
    assert.deepEqual(
      result.nodes.find((node) => node.id === 'node:sales_order'),
      draft.nodes[0]
    )
    assert.equal(result.map.chainKey, source.chainKey)
  }
})

test('链路地址不再接受动作面板或证据批次', () => {
  const chain = catalog.businessChains.find(({ key }) => key === 'purchase_to_inventory')
  for (const extra of [{ step: chain.steps[0].key }, { panel: 'rules' }, { batch: 'example' }]) {
    const params = new URLSearchParams({ chain: chain.key, ...extra })
    assert.ok(resolveDevFlowExplorerEntry(params, catalog).error)
  }
})

test('异常与纠正的直达入口加载节点明细，直接展示已登记关系', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const draft = { ...emptyBusinessChainDraft(), presentation: { mode: 'overview' } }
  for (const key of ['purchase_quality_disposition', 'purchase_posting_corrections']) {
    const result = applyDevFlowExplorerEntry(draft, library, { chainKey: key })
    assert.equal(result.map.chainKey, key)
    assert.equal(result.presentation.mode, 'all')
    assert.equal(result.presentation.layers, undefined)
    assert.ok(result.map.visibleIds.length)
  }
})

test('单链直达和概览进入采用相同的自动坐标，保留手工位置', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const chainKey = 'production_to_inventory'
  for (const savedLayout of [undefined, 'lanes', 'flow']) {
    const layout = savedLayout ?? 'flow'
    const overview = arrangeBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all'), library, 'overview', layout)
    const draft = { ...overview, presentation: { mode: 'overview', layout: savedLayout } }
    const scoped = showBusinessChainWhole(draft, library, chainKey)
    const expected = arrangeBusinessChainMap(scoped, library, 'all', layout)
    const opened = applyDevFlowExplorerEntry(draft, library, { chainKey })
    assert.deepEqual(opened.nodes, expected.nodes)
    assert.deepEqual(opened.edges, expected.edges)
    assert.deepEqual(opened.presentation, { ...draft.presentation, mode: 'all' })
    const stale = { ...scoped, presentation: { ...draft.presentation, mode: 'all' } }
    const stored = structuredClone(stale)
    const restored = projectBusinessChainMap(stale, library, 'all', { automaticLayout: true })
    assert.deepEqual(restored, projectBusinessChainMap(expected, library, 'all'))
    assert.deepEqual(stale, stored, '读取旧自动坐标不修改已保存内容')
    const id = scoped.map.visibleIds[0]
    const manual = { id, x: 617, y: 193, manual: true }
    const edited = { ...draft, nodes: draft.nodes.map((node) => node.id === id ? manual : node) }
    assert.deepEqual(applyDevFlowExplorerEntry(edited, library, { chainKey }).nodes.find((node) => node.id === id), manual)
  }
})

test('节点直达默认按阶段排布定位，保留已选泳道和方向', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const entry = { chainKey: 'purchase_to_inventory', nodeKey: 'purchase_receipt' }
  const open = (layout) => applyDevFlowExplorerEntry({
    ...emptyBusinessChainDraft(), presentation: { mode: 'overview', layout, direction: 'TB' },
  }, library, entry)
  const draft = open()
  const lanes = open('lanes')
  const stage = open('flow')
  assert.deepEqual(draft.map.focusPositions, stage.map.focusPositions)
  assert.notDeepEqual(draft.map.focusPositions, lanes.map.focusPositions)
  assert.equal(lanes.presentation.layout, 'lanes')
  assert.equal(stage.presentation.layout, 'flow')
  assert.equal(draft.presentation.direction, 'TB')
})

test('每条登记动作定位到可见的办理节点，分组展开后保留具体步骤', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  for (const chain of catalog.businessChains) {
    for (const step of chain.steps) {
      const nodeId = businessChainActionId(step.key)
      const next = applyDevFlowExplorerEntry(emptyBusinessChainDraft(), library, { chainKey: chain.key, nodeId })
      const view = projectBusinessChainMap(next, library, 'all', { automaticLayout: true })
      assert.equal(next.map.chainKey, chain.key)
      const id = next.map.focusId
      assert(view.nodes.some((node) => node.id === (view.visibleId?.get(id) ?? id)), nodeId)
      const source = library.byId.get(nodeId)
      for (const target of businessChainCanvasTargets(library, source)) assert(next.map.visibleIds.includes(target.id), nodeId)
    }
  }
})

test('旧总纲书签回到默认全景，混合参数仍需校验', () => {
  const resolve = (query) => resolveDevFlowExplorerEntry(new URLSearchParams(query), catalog)
  assert.equal(resolve('').workspace, 'atlas')
  assert.deepEqual(resolve('workspace=guide'), resolve(''))
  assert.equal(resolve('workspace=versions').workspace, 'versions')
  assert.equal(resolve('workspace=directory').nodeDirectory, true)
  assert.equal(resolve('scene=production_to_inventory').scene, true)
  assert.ok(resolve('workspace=guide&workspace=guide').error)
  assert.ok(resolve('workspace=guide&chain=all').error)
})

test('单轴粒度参数严格校验，定位驳回和单据自动扩展，旧定位仍打开局部', () => {
  const library = buildBusinessChainDesignLibrary(catalog)
  const chain = 'purchase_to_inventory'
  const resolve = (extra) => resolveDevFlowExplorerEntry(new URLSearchParams(`chain=${chain}&${extra}`), catalog, library)
  assert(resolve('layer=unknown').error)
  assert(resolve('layer=all&layer=mainline').error)
  const open = (extra) => applyDevFlowExplorerEntry(emptyBusinessChainDraft(), library, resolve(extra).entry)
  for (const param of ['mode=mainline', 'mode=all', 'layer=mainline', 'layer=exception', 'layer=all']) {
    const result = resolveDevFlowExplorerEntry(new URLSearchParams(param), catalog, library)
    assert.deepEqual(result.entry, { chainKey: 'all', mode: param.split('=')[1] })
  }
  assert(resolve('mode=unknown').error)
  assert(resolve('mode=all&mode=mainline').error)
  for (const mode of ['mainline', 'exception', 'all']) {
    for (const key of ['mode', 'layer']) {
      const view = open(`${key}=${mode}`)
      assert.deepEqual(view.presentation, { mode })
    }
  }
  assert.equal(open('mode=all&layer=exception').presentation.mode, 'exception')
  assert.equal(open('mode=overview&layer=mainline').presentation.mode, 'overview')
  assert.equal(open('node=purchase_rejected').presentation.mode, 'exception')
  assert.equal(open('node=purchase_receipt&mode=exception').presentation.mode, 'all')
  assert.equal(open('node=purchase_order').map.scope, 'local')
  for (const [node, expected] of [['purchase_rejected', 'exception'], ['purchase_order', 'all']]) {
    const view = open(`node=${node}&layer=mainline`)
    assert.equal(view.presentation.mode, expected)
    assert(view.map.visibleIds.includes(`node:${node}`))
  }
})

test('履约异常面板只接受当前环节登记的专项路径和真实来源', () => {
  const resolve = (query) => resolveDevFlowExplorerEntry(new URLSearchParams(query), catalog)
  const stage = 'flow_stage=incoming_quality&flow_handling=1'
  assert.equal(resolve(stage).workspace, 'atlas')
  assert.equal(resolve(`${stage}&flow_exception=posted_purchase&flow_exception_origin=incoming_quality`).error, undefined)
  for (const query of [
    'flow_handling=1',
    'flow_stage=incoming_quality&flow_handling=other',
    `${stage}&flow_exception=production_quality`,
    `${stage}&flow_exception=purchase_rejection&flow_exception_origin=purchasing`,
    `${stage}&flow_decision=replacement`,
  ]) assert.ok(resolve(query).error, query)
})
