import assert from 'node:assert/strict'
import test from 'node:test'
import { Simulate } from 'react-dom/test-utils'
import { setup } from '../../../scripts/test/devFlowExplorerRuntime.mjs'
import { CHAIN_EXPLORER_READING_KEY as readingKey } from '../components/flow-state/useBusinessChainReading.mjs'

const workingKey = 'plush-workbench:business-chain-design:working'
const previousDraft = {
  nodes: [{ id: 'node:sales_order', x: 96, y: 80, manual: true }],
  edges: [],
  presentation: { mode: 'all' },
}
const recent = JSON.stringify({ draft: previousDraft })

test('流程探索直接读业务地图', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render()
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(app.ui.container.querySelectorAll('[data-design-node^="map:"]').length, 11)
  assert.equal(app.ui.container.querySelector('[aria-label="业务地图视图"] [role="tab"][aria-selected="true"]')?.textContent, 'L1 业务链与推演 (11 链)')
  assert.equal(app.ui.container.querySelector('h1').textContent, '建模工作台')
  assert.equal(
    app.ui.container.querySelectorAll('[aria-label="专项链路内容"]').length,
    0
  )
  const tool = app.ui.container.querySelector('[aria-label="业务梳理工作入口"] a[href="/__dev/flow-explorer"]')
  assert.equal(tool?.textContent, '建模工作台')
  assert.equal(tool.getAttribute('aria-current'), 'page')
  const views = app.ui.container.querySelectorAll('[aria-label="流程探索视图"] a')
  assert.equal(views.length, 0)
  assert.ok(app.ui.container.querySelector('.erp-dev-page-header [aria-label="业务地图视图"]'))
  assert.equal(app.ui.container.querySelectorAll('a[href*="view=tracking"]').length, 0)
  assert.equal(app.ui.container.querySelectorAll('[draggable="true"], .erp-chain-design__port').length, 0)
  assert.doesNotMatch(app.ui.container.textContent, /设计草稿|新建空白视图|撤销|重做/u)
  assert.equal(window.localStorage.getItem(workingKey), recent)
})

test('L1 默认只有主图，点选默认节点才打开详情，关闭保留动作', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory')
  const main = app.ui.container
  const stage = main.querySelector('[data-stage="release"]')
  const detail = () => main.querySelector('[aria-label="当前环节"]')
  const tools = main.querySelector('[data-workbench-area="operations"]')
  assert.equal(main.querySelectorAll('[data-workbench-area="content"]').length, 1)
  assert.equal(Boolean(detail()), false)
  await app.click('逐步试走', tools)
  assert.match(detail().textContent, /按条件试走/u)
  await app.back()
  assert.equal(Boolean(detail()), false)
  assert.match(tools.textContent, /逐步试走/u)
  await app.ui.act(() => stage.focus())
  assert.equal(Boolean(detail()), false)
  await app.ui.act(() => stage.click())
  await app.ui.flush()
  assert.equal(detail().closest('[data-workbench-area="content"]').contains(stage), true)
  await app.click('发布生产订单', detail())
  const selected = app.location().search
  await app.ui.act(() => detail().querySelector('[aria-label="关闭环节详情"]').click())
  assert.equal(Boolean(detail()), false)
  assert.equal(app.location().search, selected)
  assert.doesNotMatch(tools.textContent, /上一步|查看当前环节/u)
  await app.click('逐步试走', tools)
  assert.match(detail().textContent, /上一步/u)
  await app.click('上一步', detail())
  assert.notEqual(app.location().search, selected)
  await app.click('下一步', detail())
  assert.equal(app.location().search, selected)
  await app.click('退出试走', tools)
  assert.doesNotMatch(detail().textContent, /上一步|逐步试走|下一步|在 L2 查阅完整节点契约/u)
  assert.equal(detail().querySelector('.erp-scene__footer'), null)
  assert.equal(detail().querySelector('.erp-scene__list [aria-pressed="true"]').getAttribute('aria-label'), '发布生产订单')
  assert.equal(main.querySelector('[data-stage="release"]') === stage, true)
})

test('业务地图直接查看返工与补制，按原批扣回与补制收仓定位，退出分支后清掉示例', async (t) => {
  const app = await setup(t)
  window.sessionStorage.setItem(workingKey, '{broken')
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=rework')
  const detail = app.ui.container.querySelector('[aria-label="当前环节"]')
  assert.match(detail.textContent, /草稿不扣库存/u)
  await app.click('确认扣回')
  assert.match(detail.textContent, /确认返工并建立补制批.*扣回原批/u)
  assert.equal(new URLSearchParams(app.location().search).get('at'), 'step:verified_production_rework:reworks:wip_batch')
  await app.click('补制入库')
  assert.equal(new URLSearchParams(app.location().search).get('at'), 'action:wip_batch:posts_fact:production_completion:post')
  await app.back()
  assert.match(detail.textContent, /确认返工并建立补制批/u)
  await app.ui.act(() => app.ui.container.querySelector('[data-stage="receive"]').click())
  await app.ui.flush()
  assert.equal(new URLSearchParams(app.location().search).get('stage'), 'receive')
  assert.doesNotMatch(detail.textContent, /100 只熊/u)
  assert.equal(window.sessionStorage.getItem(workingKey), '{broken')
})

test('场景图按登记的条件分流并标出接续位置，换业务后不保留生产路线', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=exception')
  const graph = app.ui.container.querySelector('[aria-label="业务链主线和条件分支"]')
  assert.equal(graph.querySelector('[data-source]').dataset.stage, 'receive')
  assert.equal(graph.querySelector('[data-destination]').dataset.stage, 'hand')
  const step = graph.querySelector('[data-stage="exception"]')
  assert.match(document.getElementById(step.getAttribute('aria-describedby')).textContent, /质检与入库.*重新检验.*手工完工/u)
  assert.equal(app.ui.container.querySelector('.erp-scene__outcome button'), null)
  assert.match(app.ui.container.textContent, /后续环节 · 手工完工/u)
  await app.ui.act(() => graph.querySelector('[data-destination]').click())
  assert.equal(new URLSearchParams(app.location().search).get('stage'), 'hand')
  await app.render('/__dev/flow-explorer?scene=purchase_to_inventory')
  assert.ok(app.ui.container.querySelector('[aria-label="业务链阶段连线"]'))
  assert.ok(app.ui.container.querySelector('[data-stage="source-purchase_order"]'))
  assert.equal(app.ui.container.querySelector('[data-stage="release"]'), null)
  const purchase = app.ui.container.querySelector('[data-stage="source-purchase_accepted"]')
  await app.ui.act(() => purchase.click())
  await app.ui.flush()
  const current = app.ui.container.querySelector('[aria-label="当前环节"]')
  assert.ok(current.textContent.includes('仓库确认本次合格行入库'))
  assert.equal(current.querySelector('a[href*="library=all"]'), null)
  assert.match(current.textContent, /采购分支实测/u)
  const source = app.location().search
  const switchTo = async (level) => {
    const tab = app.ui.container.querySelector(`[aria-label="业务地图视图"] [aria-label^="${level} "]`)
    await app.ui.act(() => tab.click())
    await app.ui.flush()
  }
  await switchTo('L2')
  assert.equal(new URLSearchParams(app.location().search).get('node'), 'step:purchase_accepted:posts_fact:purchase_lot')
  await switchTo('L1')
  assert.equal(app.location().search, source)
  assert.equal(app.ui.container.querySelector('.erp-scene__list [aria-pressed="true"]').getAttribute('aria-label'), '仓库确认本次合格行入库')
})

test('场景和跨链补料环节均不提供按单查询', async (t) => {
  const app = await setup(t)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=rework')
  assert.ok(app.ui.container.querySelector('[aria-label="质检与入库的分支"]'))
  assert.equal(app.ui.container.querySelector('a[href*="view=tracking"]'), null)
  await app.render('/__dev/flow-explorer?scene=production_to_inventory&stage=short')
  assert.equal(app.ui.container.querySelector('a[href*="view=tracking"]'), null)
})

test('生产履约步骤没有单独节点时，按登记的工序规则就地查测试依据', async (t) => {
  const app = await setup(t)
  await import('./modeling/FlowTools.jsx')
  await app.render('/__dev/flow-explorer?workspace=process&chain=production_to_inventory')
  const { container } = app.ui
  const source = app.location()
  const panel = container.querySelector('#flow-review-panel')
  const step = container.querySelector('[data-graph-node="event-7"]')
  await app.ui.act(() => Simulate.click(step))
  await app.click('测试依据', panel)
  assert.match(panel.textContent, /本厂手工与交接/u)
  assert.match(panel.textContent, /TestProductionCompletionFromOrderDerivesSourceAndReplays/u)
  assert.equal(panel.querySelectorAll('tbody tr').length, 7)
  assert.equal(panel.querySelector('a, [href]'), null)
  assert.equal(app.location(), source)
})

test('已取消的入口不读写旧记录，返回业务地图后可直接选择环节', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, '{broken')
  for (const query of ['view=design', 'new=blank']) {
    await app.render(`/__dev/flow-explorer?${query}`)
    await app.click('选择业务场景')
    assert.equal(app.location().search, '')
    assert.ok(app.ui.container.querySelector('.erp-scene__stage'))
    assert.doesNotMatch(app.ui.container.textContent, /建草稿|上次草稿|草稿页签/u)
    assert.equal(window.localStorage.getItem(workingKey), '{broken')
    assert.equal(window.sessionStorage.getItem(workingKey), null)
  }
})

test('订单环节原位给出对应链路，保留环节和筛选', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  const search = '?workspace=atlas&flow_stage=incoming_quality&flow_role=purchase'
  await app.render({ pathname: '/__dev/flow-explorer', search })
  const section = document.querySelector('[aria-label="关联业务链"]')
  assert.equal(section.querySelector('a'), null)
  assert.match(section.textContent, /采购下单到入库应付/u)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  assert.equal(app.location().pathname, '/__dev/flow-explorer')
  assert.equal(app.location().search, search)
})

test('无效节点不改写本地视图，可回业务地图', async (t) => {
  const app = await setup(t)
  window.localStorage.setItem(workingKey, recent)
  await app.render(
    '/__dev/flow-explorer?chain=purchase_to_inventory&node=sales_order'
  )
  assert.match(app.ui.container.textContent, /不属于所选链路/u)
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(window.localStorage.getItem(workingKey), recent)
  await app.click('选择业务场景')
  assert.ok(app.ui.container.querySelector('[aria-label="业务链主线和条件分支"]'))
  assert.equal(window.localStorage.getItem(workingKey), recent)
})

test('仅有历史收藏时直接进入全流程地图，在画布工具栏导出', async (t) => {
  const app = await setup(t)
  const key = 'plush-workbench:business-chain-design'
  const original = JSON.stringify([{ id: 'old-view', name: '11', draft: previousDraft }])
  window.localStorage.setItem(key, original)
  await app.render()
  assert.equal(JSON.parse(window.sessionStorage.getItem(readingKey)).map.chainKey, 'all')
  assert.equal(window.sessionStorage.getItem(workingKey), null)
  assert.equal(!!app.ui.container.querySelector('[aria-label="选择收藏视图"]'), false)
  const header = app.ui.container.querySelector('.erp-chain-design__header')
  const toolbar = app.ui.container.querySelector('[role="group"][aria-label="链路探索工具"]')
  assert.equal(app.ui.container.querySelector('[aria-label="画布视图操作"] [data-diagram-export-action="options"]')?.disabled, false)
  assert.equal(toolbar.querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header.querySelector('button[aria-label="导出当前范围"]'), null)
  assert.equal(header.querySelector('button[aria-label="更多视图操作"]'), null)
  assert.equal(window.localStorage.getItem(key), original)
})

test('关闭节点详情后焦点回到查找结果', async (t) => {
  const app = await setup(t)
  await app.render()
  const search = app.ui.container.querySelector('input[aria-label="搜索链路或业务节点"]')
  await app.ui.act(() => {
    search.value = '销售订单'
    Simulate.change(search)
  })
  await app.click('搜索', search.closest('[aria-label="链路探索工具"]'))
  const original = app.ui.container.querySelector('[aria-label="查看：销售订单"]')
  assert.ok(original)
  await app.click('查看：销售订单')
  await app.click('关闭画布说明')
  assert.equal(document.activeElement === original, true)
})
