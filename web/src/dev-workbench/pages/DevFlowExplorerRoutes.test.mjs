import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulate } from 'react-dom/test-utils'
import { setup } from '../../../scripts/test/devFlowExplorerRuntime.mjs'
import { WorkflowTaskDiscoveryCatalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { composition, scenes } from '../config/devModelIndex.mjs'
import { modelLibrary } from '../config/devModelLibrary.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import { resolveBusinessScene } from '../config/devBusinessScenes.mjs'
import { directoryUseURL } from '../config/devModelWorkspace.mjs'
import { buildFulfillmentRelations } from '../config/devFulfillmentRelations.mjs'
import { archiveDetail } from '../config/devNodeArchive.mjs'
import { buildDecisionCatalog } from '../config/devDecisionCatalog.mjs'
import { resolveDevFlowExplorerEntry } from './devFlowExplorerNavigation.mjs'
import { approvalDefinitionURL, canonicalizeDevFlowStateSearchParams, decisionRuleURL, stateRuleURL } from './devFlowStateQuery.mjs'

test('L2 每个场景和履约引用都能解析到原登记位置，包括重入和无子流程环节', () => {
  const relations = buildFulfillmentRelations(catalog)
  const kinds = new Set()
  for (const { node, uses } of composition.values()) {
    for (const use of uses) {
      const { pathname, searchParams: params } = new URL(directoryUseURL(use), 'http://localhost')
      assert.equal(pathname, '/__dev/flow-explorer')
      const route = resolveDevFlowExplorerEntry(params, catalog, modelLibrary)
      assert.equal(route.error, undefined, node.id)
      if (use.scene) {
        kinds.add('scene')
        assert.equal(route.scene, true)
        const { scene, section, row } = resolveBusinessScene(scenes, params)
        assert.deepEqual([scene.key, section.key, row.id], [use.scene, use.stage, use.at])
        const source = modelLibrary.byId.get(row.nodeID || `step:${row.stepKey}`)
        assert.equal(source.representedBy || source.id, node.representedBy || node.id)
      } else {
        kinds.add(use.substep ? 'substep' : 'stage')
        assert.equal(route.workspace, 'atlas')
        assert.equal(params.get('flow_stage'), use.fulfillment)
        const relation = relations.find((item) => item.stage.stage === use.fulfillment)
        const action = relation.actions.find((item) => item.key === use.action)
        assert.equal(params.get('flow_substep'), action.substepKey || null)
        assert.equal(params.get('flow_action'), action.substepKey ? action.key : null)
      }
    }
  }
  assert.deepEqual([...kinds].sort(), ['scene', 'stage', 'substep'])
})

test('规则与事实保留 L2 的精确状态、转换、审批节点和决策选择', () => {
  const decisions = buildDecisionCatalog(catalog)
  const check = (href, query) => {
    const url = new URL(href, 'http://localhost')
    assert.equal(url.pathname, '/__dev/business-rules')
    const { changed, searchParams } = canonicalizeDevFlowStateSearchParams(url.searchParams)
    assert.equal(changed, false)
    assert.deepEqual(Object.fromEntries(searchParams), query)
  }
  for (const entry of composition.values()) {
    const { changes, tables, approvals, model } = archiveDetail(catalog, modelLibrary, composition, entry)
    for (const { value: { flow, key } } of changes) {
      check(stateRuleURL(flow.key, { transition: key }), { view: 'states', flow: flow.key, transition: key })
      assert.ok(flow.transitions.some((item) => item.key === key))
    }
    for (const { machineKey, stateKey } of [...model.states.before, ...model.states.after]) {
      check(stateRuleURL(machineKey, { state: stateKey }), { view: 'states', flow: machineKey, state: stateKey })
    }
    for (const { flow, step } of approvals) {
      check(approvalDefinitionURL(flow, step.key), { view: 'processes', process: flow.key, process_node: step.key })
      assert.ok(flow.nodes.includes(step))
    }
    for (const { value } of tables) {
      check(decisionRuleURL(value.key), { view: 'decisions', decision: value.key })
      assert.equal(decisions.find((item) => item.value === value.key)?.label, value.label)
    }
  }
})

test('物料齐套继续在流程图内查看主步骤和调整回接', async (t) => {
  const app = await setup(t)
  const { container } = app.ui
  const hasPreparationButton = () => [...container.querySelectorAll('button')].some(
    (button) => !button.closest('[data-design-node]') && button.textContent.trim() === '物料齐套'
  )

  await app.render()
  assert.equal(hasPreparationButton(), false)

  await app.render('/__dev/flow-explorer?chain=production_to_inventory')
  assert.ok(container.querySelector('[data-design-node] [aria-label="查看节点：物料齐套"]'))
  assert.equal(hasPreparationButton(), false)

  const steps = container.querySelector('input[type="radio"][value="mainline"]')
  assert.ok(steps)
  await app.ui.act(async () => { steps.click() })
  await app.ui.flush()
  assert.equal(container.querySelector('button[data-picker="relations"]'), null)
  assert.equal(container.querySelector('[aria-label="关系图层"]'), null)
  assert.equal(container.querySelector('[aria-label="查看连线：调整数量或换料 → 复查物料齐套"]'), null)
  await app.ui.act(() => container.querySelector('input[value="exception"]').click())
  await app.ui.flush()
  const recheck = container.querySelector('[aria-label="查看连线：调整数量或换料 → 复查物料齐套"]')
  assert.ok(recheck)
  assert.equal(recheck.getAttribute('data-wire-kind'), 'main')
  assert.equal(recheck.getAttribute('data-path-kind'), 'return')
  // 直接调整使用已发布生产单，齐套复查是调整后的读取。
  assert.equal(container.querySelector('[aria-label="查看连线：复查物料齐套 → 调整数量或换料"]') === null, true)
  await app.ui.act(async () => { Simulate.keyDown(recheck, { key: 'Enter' }) })
  await app.ui.flush()
  assert.match(container.textContent, /调整成功后按需读取生产单当前版本的有效用料与可见库存/u)
  assert.match(container.textContent, /齐套结果只用于用料核对。开工按在制批次的工序条件校验/u)
  assert.equal(document.querySelector('[role="dialog"][aria-label="物料齐套"]') === null, true)
})

test('建模主导航只有一排，专题在操作区直接可见', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer')
  const strip = () => app.ui.container.querySelector('[aria-label="业务地图视图"]')
  const initial = strip()
  const views = [...initial.querySelectorAll('[role="tab"]')]
  assert.equal(views.length, 4)
  assert.deepEqual(views.map((view) => view.textContent), [
    'L0 订单履约全景', 'L1 业务链与推演 (11 链)', 'L2 节点契约字典 (285)', '版本对比',
  ])
  assert.equal(app.ui.container.querySelectorAll('[data-fulfillment-chain] [data-graph-node]').length, 17)
  const groups = [
    ['17 环节履约总图', '11 链跨链交接'],
    ['阶段路线', '节点拓扑'],
  ]
  for (const [i, topic] of [[0, '17 环节履约总图'], [1, '阶段路线'], [2, ''], [3, ''], [1, '阶段路线']]) {
    if (i !== 0) {
      await app.ui.act(async () => views[i].click())
      await app.ui.flush()
    }
    assert.ok(strip() === initial)
    assert.equal(app.ui.container.querySelector('[aria-label="公式坐标"]'), null)
    const badges = app.ui.container.querySelectorAll('button[data-model-topic]')
    assert.equal(badges.length, 1)
    assert.equal(badges[0].dataset.modelTopic, ['atlas', 'handoff', 'tuple', 'versions'][i])
    assert.equal(badges[0].closest('[role="dialog"], .erp-diagram-view-controls'), null)
    assert.ok(badges[0].closest(i === 2 ? '[data-selected-node]' : '[data-workbench-area="operations"]'))
    assert.equal(app.ui.container.querySelector('[data-formula-topic]'), null)
    if (i === 0) {
      await app.ui.act(() => badges[0].click())
      const card = document.getElementById(badges[0].getAttribute('aria-controls'))
      assert.match(card.textContent, /ERP = ⋃ Chain\(1\.\.11\).*L0 → L1 → L2/su)
      await app.ui.act(() => badges[0].click())
    }
    if (i === 1) {
      assert.equal(new URLSearchParams(app.location().search).get('scene'), 'production_to_inventory')
    }
    assert.equal(views[i].getAttribute('aria-selected'), 'true')
    const header = strip().closest('.erp-dev-page-header')
    assert.equal(header.querySelectorAll('[role="tablist"]').length, 1)
    assert.equal(header.querySelectorAll('[role="tab"]').length, 4)
    const pickers = app.ui.container.querySelectorAll('[aria-label="建模内容"]')
    assert.equal(pickers.length, topic ? 1 : 0)
    if (topic) {
      const picker = pickers[0]
      assert.equal(header.contains(picker), false)
      assert.ok(picker.closest('[data-workbench-area="operations"]'))
      assert.ok(picker.matches('[role="tablist"].erp-navigation-tabs--boxed'))
      assert.deepEqual([...picker.querySelectorAll('[role="tab"]')].map((el) => el.textContent), groups[i])
      assert.equal(picker.querySelector('[aria-selected="true"]').textContent, topic)
    }
  }
})

test('书签保留原页面和父分段，旧编排入口归位到连线公式，旧目录归位到字典', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  const selected = (name) => app.ui.container.querySelector(`[aria-label="${name}"] [aria-selected="true"]`)
  for (const view of ['process', 'checks', 'receipt', 'cycle', 'batch', 'compose', 'drawing', 'connections']) {
    await app.render(`/__dev/flow-explorer?workspace=${view}`)
    assert.equal(selected('建模内容').textContent, '阶段路线')
    assert.ok(selected('业务地图视图').textContent.startsWith('L1 '))
    assert.equal(app.location().search, `?workspace=${view}`)
    assert.equal(selected('验证与连线规则'), null)
    if (view === 'cycle') {
      await app.click('阶段路线', selected('建模内容').parentElement)
      assert.equal(app.location().search, '?scene=production_to_inventory')
    }
  }
  await app.render('/__dev/flow-explorer?workspace=directory')
  assert.equal(app.location().search, '?library=all')
  assert.equal(selected('建模内容'), null)
  assert.ok(selected('业务地图视图').textContent.startsWith('L2 '))
  assert.ok(app.ui.container.querySelector('table[aria-label="建模清单"]'))
})

test('阶段路线与节点拓扑用方向键连续切换后焦点跟随当前页签', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer?workspace=process')
  const selected = (group) => app.ui.container.querySelector(`[aria-label="${group}"] [role="tab"][aria-selected="true"]`)
  const move = async (group, key, label) => {
    await app.ui.act(() => Simulate.keyDown(document.activeElement, { key }))
    await app.ui.flush()
    assert.equal(selected(group).textContent, label)
    assert.ok(document.activeElement === selected(group), label)
  }
  selected('建模内容').focus()
  await move('建模内容', 'ArrowRight', '节点拓扑')
  assert.equal(app.ui.container.querySelector('[data-map-scope]').dataset.viewMode, 'mainline')
  await move('建模内容', 'ArrowLeft', '阶段路线')
  await move('建模内容', 'ArrowRight', '节点拓扑')
  await move('建模内容', 'ArrowLeft', '阶段路线')
})

test('订单履约总图直接点选所有环节，约定分支与主线共用同一说明栏', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer?workspace=atlas')
  const root = app.ui.container
  assert.equal(root.querySelectorAll('h1').length, 1)
  assert.equal(root.querySelector('.erp-dev-workspace-page > main > .erp-model-page > .erp-dev-page-header h1')?.textContent, '建模工作台')
  const chart = root.querySelector('[data-fulfillment-chain]')
  const flow = WorkflowTaskDiscoveryCatalog.fulfillment_flow
  assert.ok(chart)
  const operations = root.querySelectorAll('[data-workbench-area="operations"]')
  assert.equal(operations.length, 1)
  assert.equal(operations[0].querySelectorAll('[role="tablist"][aria-label="建模内容"]').length, 1)
  assert.equal(root.querySelectorAll('[aria-label^="履约环节："]').length, 0)
  const nodes = [...chart.querySelectorAll('[data-graph-node]')]
  assert.deepEqual(nodes.map((node) => node.dataset.graphNode), flow.map((step) => step.stage))
  assert.equal(chart.querySelector('[aria-pressed="true"][data-graph-node]'), null)
  assert.equal(chart.querySelectorAll('[data-chain-phase]').length, 3)
  for (const [index, node] of nodes.entries()) {
    await app.ui.act(() => Simulate.click(node))
    const panels = root.querySelectorAll('[aria-label="流程详情"]')
    assert.equal(panels.length, 1)
    const [panel] = panels
    assert.equal(root.querySelector('[data-fulfillment-chain]') === chart, true)
    assert.equal(chart.querySelectorAll('[data-graph-node][aria-pressed="true"]').length, 1)
    assert.equal(node.getAttribute('aria-pressed'), 'true')
    assert.equal(panel.querySelector('[data-stage-normal]').dataset.stageNormal, flow[index].stage)
    const title = root.querySelector('.app-panel-title')
    assert.ok(title.textContent.includes(flow[index].role))
    assert.match(title.textContent, /所属阶段/u)
    const links = panel.querySelectorAll('a')
    assert.equal(links.length, 1)
    assert.equal(links[0].getAttribute('aria-label'), '下钻 L1 所属业务链')
    assert.equal(links[0].getAttribute('href'), `/__dev/flow-explorer?scene=${flow[index].business_chain}`)
    assert.equal(panel.querySelectorAll('[aria-label="履约环节详情"] [role=tab]').length, 2)
    assert.ok(panel.textContent.includes(flow[index].result), flow[index].stage)
  }
  assert.equal(new URLSearchParams(app.location().search).get('flow_stage'), flow.at(-1).stage)
  for (const stage of ['sales_order', 'purchasing', 'handwork_execute']) {
    await app.ui.act(() => Simulate.click(root.querySelector(`[data-graph-node="${stage}"]`)))
    await app.ui.act(() => Simulate.click(root.querySelectorAll('[aria-label="履约环节详情"] [role=tab]')[1]))
    assert.equal(root.querySelector('[data-stage-handling]').dataset.stageHandling, stage)
    assert.equal(new URLSearchParams(app.location().search).get('flow_stage'), stage)
    await app.back()
    assert.equal(root.querySelector('[data-stage-normal]').dataset.stageNormal, stage)
  }
  assert.equal(root.querySelector('[aria-label="业务地图视图"] [aria-selected=true]').textContent, 'L0 订单履约全景')
})

test('总图与交接图往返只切换 L0 的操作区视图', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer')
  const root = app.ui.container
  const topics = ['17 环节履约总图', '11 链跨链交接']
  const check = (index) => {
    assert.equal(root.querySelector('.erp-dev-workspace-nav [aria-current="page"]').textContent, '建模工作台')
    const primary = root.querySelectorAll('[aria-label="业务地图视图"] [role="tab"]')
    assert.equal(primary.length, 4)
    assert.equal(primary[0].getAttribute('aria-selected'), 'true')
    const lists = root.querySelectorAll('[data-workbench-area="operations"] [role="tablist"]')
    assert.equal(lists.length, 1)
    const tabs = [...lists[0].querySelectorAll('[role="tab"]')]
    assert.deepEqual(tabs.map((tab) => tab.textContent), topics)
    assert.equal(tabs[index].getAttribute('aria-selected'), 'true')
    return tabs
  }
  let tabs = check(0)
  for (const index of [1, 0, 1]) {
    const target = tabs[index]
    await app.ui.act(async () => target.click())
    await app.ui.flush()
    assert.equal(app.location().pathname, '/__dev/flow-explorer')
    tabs = check(index)
  }
  await app.back()
  check(0)
})

test('生产整单试跑兼容入口没有本机回执仍能在原行查补制入库', async (t) => {
  const app = await setup(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method])
    return Response.json({ runs: [] })
  })
  await app.render('/__dev/flow-explorer?workspace=cycle')
  await app.ui.act(async () => { await import('./modeling/FlowTools.jsx') })
  await app.ui.flush()
  const original = app.location()
  const panel = app.ui.container.querySelector('main')
  assert.match(panel.textContent, /本机近期没有可核对/u)
  assert.doesNotMatch(panel.textContent, /隔离试跑通过|核对整单回执|100 只熊/u)
  const replacement = [...panel.querySelectorAll('tbody tr')].at(14)
  assert.equal(replacement.querySelector('button'), null)
  await app.ui.act(() => replacement.cells[1].click())
  await app.ui.flush()
  assert.equal(replacement.getAttribute('aria-selected'), 'true')
  assert.match(replacement.textContent, /过账成品入库.*输入 · .*条件 · /su)
  assert.equal(app.location(), original)
  assert.deepEqual(calls, [['/__dev/api/qa/testing/flow-proposals/production-cycle', 'GET']])
})

test('清单拒绝与回执遗失分别提示，不自动执行试跑', async (t) => {
  const app = await setup(t)
  const plan = 'a'.repeat(64)
  const run = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method])
    if (calls.length === 1) return Response.json({}, { status: 403 })
    if (calls.length === 2) return Response.json({ runs: [{ plan, run, finishedAt: '2026-12-12T00:00:00Z' }] })
    return Response.json({}, { status: 404 })
  })
  await app.render('/__dev/flow-explorer?workspace=cycle')
  await app.ui.act(async () => { await import('./modeling/FlowTools.jsx') })
  await app.ui.flush()
  const panel = app.ui.container.querySelector('main')
  assert.match(panel.textContent, /仅限本机独立控制台/u)
  await app.click('重新读取', panel)
  await app.click('核对整单回执', panel)
  assert.match(panel.textContent, /未找到匹配的本机方案或完整回执/u)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.at(-1), [`/__dev/api/qa/testing/flow-proposals/${plan}/${run}`, 'GET'])
  await app.click('收起整单回执', panel)
  assert.doesNotMatch(panel.textContent, /未找到匹配的本机方案或完整回执/u)
  const query = new URLSearchParams(app.location().search)
  assert.equal(query.get('workspace'), 'cycle')
  assert.equal(query.has('run'), false)
  assert.equal(query.has('plan'), false)
})

test('动作对应表在批次缺失时保留登记，查看具名用例后按环节返回补制收仓', async (t) => {
  const app = await setup(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.method)
    return Response.json(url.endsWith('production-cycle') ? { runs: [] } : { batches: [] })
  })
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=prepare')
  await app.click('动作对应表')
  await app.ui.act(async () => { await import('../components/flow-state/SceneActionMapping.jsx') })
  await app.ui.flush()
  const table = document.querySelector('[aria-label="场景动作对应关系"]')
  assert.ok(table)
  assert.match(table.querySelector('tr[data-active="true"]').textContent, /GetProductionOrderPreparation/u)
  assert.match(table.textContent, /前置状态.*结果状态.*相同对象的接续动作/su)
  const receipts = [...table.querySelectorAll('tbody tr')].filter((tr) => tr.cells[0].textContent.includes('过账成品入库'))
  assert.equal(receipts.length, 2)
  assert.match(receipts[1].textContent, /返工与复检/u)
  await app.click('显示用例名')
  assert.match(table.textContent, /TestProductionReworkFromCompletionOwnsSourceQuantityAndReversal/u)
  assert.doesNotMatch(table.textContent, /所属步骤 · 通过|隔离试跑通过/u)
  await app.ui.act(() => receipts[1].cells[0].click())
  await app.ui.flush()
  const params = new URLSearchParams(app.location().search)
  assert.equal(params.get('stage'), 'rework')
  assert.equal(params.get('display'), 'route')
  assert.equal(params.get('at'), 'action:wip_batch:posts_fact:production_completion:post')
  assert.deepEqual(calls, ['GET', 'GET'])
})

test('按派发后的任务入口查到审批和分派，任务完成与领域执行分列', async (t) => {
  const app = await setup(t)
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(url.endsWith('production-cycle') ? { runs: [] } : { batches: [] }))
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=exception&display=mapping')
  await app.ui.act(async () => { await import('../components/flow-state/SceneActionMapping.jsx') })
  await app.ui.flush()
  const search = document.querySelector('input[aria-label="搜索动作对应表"]')
  await app.ui.act(() => {
    search.value = 'workflow.complete_task_action'
    Simulate.change(search)
  })
  await app.click('搜索', search.closest('.erp-scene__mapping-tools'))
  const rows = [...document.querySelectorAll('[aria-label="场景动作对应关系"] tbody tr')]
  assert.equal(rows.length, 2)
  assert.match(rows[0].textContent, /老板审核异常申请/u)
  assert.match(rows[1].textContent, /批准后按收仓情况分派/u)
  for (const row of rows) assert.match(row.textContent, /派发后办理任务 · 不代表过账/u)
})

test('旧总纲书签显示 L0 全景，建模工作台只保留四签', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer?workspace=guide')
  const root = app.ui.container
  const views = root.querySelector('[aria-label="业务地图视图"]')
  assert.equal(views.querySelectorAll('[role="tab"]').length, 4)
  assert.match(views.querySelector('[aria-selected="true"]').textContent, /L0/u)
  assert.equal(root.querySelectorAll('[data-fulfillment-chain] [data-graph-node]').length, 17)
})
