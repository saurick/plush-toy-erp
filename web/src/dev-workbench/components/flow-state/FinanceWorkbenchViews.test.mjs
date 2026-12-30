import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useState } from 'react'
import { Simulate } from 'react-dom/test-utils'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { workbenchAreas } from '../../../../scripts/style-l1/pageLayoutAreas.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

const initialURL =
  '/__dev/business-rules?view=finance_rules'
const button = (root, label) =>
  [...root.querySelectorAll('button')].find(
    (item) => item.textContent === label
  )

async function mountRelationships(t, initialEntry = initialURL) {
  const harness = await createReactTestHarness(t)
  const { default: View } = await import('./FinanceRelationshipsView.jsx')
  const { default: Trace } = await import('./FinanceTraceView.jsx')
  const { DevReadingReturn } = await import('../DevReadingNavigation.jsx')
  const state = {}
  function Page() {
    const [factID, onSelectFact] = useState(null)
    state.location = useLocation()
    state.navigate = useNavigate()
    state.navigation = useNavigationType()
    if (new URLSearchParams(state.location.search).get('view') === 'finance_records') {
      return h('section', null, h(DevReadingReturn), h(Trace, { factID, onSelectFact }))
    }
    return h(View, { catalog })
  }
  await harness.render(
    h(
      MemoryRouter,
      {
        initialEntries: [
          {
            pathname: initialEntry.split('?')[0],
            search: `?${initialEntry.split('?')[1]}`,
            state: { readingContext: 'preserved' },
          },
        ],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      h(Page)
    )
  )
  await harness.flush()
  return { harness, state }
}

test('十二个财务步骤就近解释，点击与关闭均保留总览和当前 URL', async (t) => {
  const { harness, state } = await mountRelationships(t)
  const root = harness.container
  const overview = root.querySelector('[data-finance-overview]')
  const lanes = ['sales', 'purchase', 'outsourcing']
  assert.deepEqual(
    lanes.map((key) =>
      [...overview.querySelectorAll(`[data-finance-lane="${key}"]`)].map(
        (node) => node.getAttribute('aria-label')
      )
    ),
    [
      ['销售订单', '真实出货', '应收／发票', '收款与核销'],
      ['采购订单', '质检与入库', '采购应付', '付款与核销'],
      ['委外合同', '回货／工序验收', '委外应付', '付款与抵扣'],
    ]
  )
  const { location } = state
  for (const node of overview.querySelectorAll('[data-finance-node]')) {
    await harness.act(() => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
    await harness.flush()
    const note = document.getElementById(
      `finance-note-${node.dataset.financeNode}`
    )
    assert(note.querySelector('p').textContent.length > 15)
    assert(note.textContent.includes('关联岗位：'))
    assert.equal(node.getAttribute('aria-expanded'), 'true')
    assert(root.querySelector('[data-finance-overview]') === overview)
    assert(state.location === location)
    await harness.act(() =>
      note.querySelector('[aria-label="关闭步骤说明"]').click()
    )
    assert.equal(node.getAttribute('aria-expanded'), 'false')
    assert(document.activeElement === node)
  }
  const nav = root.querySelector('[role="tablist"][aria-label="财务关联视图"]')
  const tabs = [...nav.querySelectorAll('[role="tab"]')]
  assert.deepEqual(
    tabs.map((tab) => tab.textContent),
    ['总览', '采购差额', '月结对账', '审批凭据']
  )
  assert.equal(root.querySelectorAll('[data-business-flow]').length, 1)
  assert(!root.querySelector('[data-finance-topic]'))
  assert(!root.querySelector('[data-finance-detail]'))
  const titles = ['业务怎样连接财务', '采购退货与数量差额', '月结与期间对账', '审批、权限与凭据']
  for (const [index, tab] of tabs.entries()) {
    await harness.act(() => tab.click())
    await harness.flush()
    const panel = document.getElementById(tab.getAttribute('aria-controls'))
    assert.equal(tab.getAttribute('aria-selected'), 'true')
    assert.equal(panel.hidden, false)
    assert.equal(panel.querySelector('h2').textContent, titles[index])
    assert.equal(root.querySelectorAll('[data-business-flow]').length, 1)
    assert.equal(Boolean(root.querySelector('[data-finance-detail]')), index > 0)
    assert(root.querySelector('[role="tablist"]') === nav)
  }
})

test('采购页签保存情景，说明与采购图同时可见', async (t) => {
  const { harness, state } = await mountRelationships(t)
  const root = harness.container
  await harness.act(() => button(root, '采购差额').click())
  const purchase = root.querySelector('[data-finance-topic="purchase"]')
  const graph = purchase.querySelector('[data-business-flow]')
  const stage = [...purchase.querySelectorAll('[aria-label="应付阶段"] label')]
    .find((option) => option.textContent === '草稿')
  const sourceChoices = [...purchase.querySelectorAll('[aria-label="来源变化"] label')]
  assert.deepEqual(sourceChoices.map((option) => option.textContent), ['采购退货', '数量调增', '移库或批次修正'])
  await harness.act(() => stage.click())
  await harness.act(() => sourceChoices[2].click())
  await harness.flush()
  assert(root.querySelector('[data-finance-detail="purchase"]'))
  assert.match(purchase.querySelector('[data-purchase-scenario-result]').textContent, /草稿 ＋ 移库或批次修正.*先取消应付草稿/)
  assert.equal(purchase.querySelector('[data-finance-node="purchase-1"]').getAttribute('aria-label'), '取消应付草稿')
  await harness.act(() =>
    purchase.querySelector('[data-finance-node="purchase-2"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  )
  await harness.flush()
  const detail = purchase.querySelector('[data-finance-detail="purchase"]')
  assert.equal(state.navigation, 'REPLACE')
  assert.deepEqual(state.location.state, { readingContext: 'preserved' })
  assert(!root.querySelector('[data-finance-overview]'))
  assert(detail.textContent.includes('过账库存修正'))
  assert(detail.textContent.includes('仓库通过采购入库调整修正库存位置或批次'))
  assert.equal(
    new URLSearchParams(state.location.search).get('finance_step'),
    '2'
  )
  const toggle = button(detail, '财务口径')
  await harness.act(() => button(detail, '财务口径').click())
  assert(button(detail, '办理说明') === toggle)
  assert.equal(detail.querySelector('[role="tablist"]'), null)
  assert(purchase.querySelector('[data-business-flow]') === graph)
  assert(detail.querySelector('[data-finance-rules]'))
  assert.equal(detail.querySelector('[aria-label^="财务口径类型"]'), null)
  assert.equal(purchase.querySelectorAll('[aria-label="应付阶段"]').length, 1)
  assert.equal(purchase.querySelectorAll('[aria-label="来源变化"]').length, 1)
  assert.equal(purchase.querySelector('[aria-label="采购差额当前路径"]'), null)
  assert.match(detail.textContent, /100 件 × ¥2.50 = ¥250.00/u)
  await harness.act(() => sourceChoices[1].click())
  assert.match(detail.textContent, /104 件 × ¥2.50 = ¥260.00/u)
  await harness.act(() => sourceChoices[2].click())
  assert.equal(detail.querySelector('a[href]'), null)
  const badge = detail.querySelector('.erp-dev-finance-rules__heading button[data-formula-codes="F04"]')
  assert.equal(badge.textContent, '口径公式')
  await harness.act(() => badge.click())
  assert.match(document.getElementById(badge.getAttribute('aria-controls')).textContent, /F04 采购应付金额/u)
  await harness.act(() => badge.click())
  assert.equal(state.location.pathname, '/__dev/business-rules')
  assert.equal(new URLSearchParams(state.location.search).get('view'), 'finance_rules')
  await harness.act(() => button(root, '总览').click())
  await harness.act(() => button(root, '采购差额').click())
  assert.equal(root.querySelector('[aria-label="应付阶段"] label:has(input:checked)').textContent, '草稿')
  assert.equal(root.querySelector('[aria-label="来源变化"] label:has(input:checked)').textContent, '移库或批次修正')
  assert(root.querySelector('[data-finance-detail="purchase"]'))
})

test('履约采购差额只用一组模拟条件，余额不足与恢复同步到流程图和办理结果', async (t) => {
  const { harness, state } = await mountRelationships(t, `${initialURL}&finance_topic=purchase&finance_balance=short`)
  const root = harness.container
  const choose = (group, text) => harness.act(() => [...root.querySelectorAll(`[aria-label="${group}"] label`)]
    .find((item) => item.textContent === text).click())
  const last = () => root.querySelector('[data-finance-node="purchase-3"]').getAttribute('aria-label')
  assert.equal(last(), '先撤销足额核销')
  assert.match(root.textContent, /余额不足时暂缓财务确认调减/u)
  await harness.act(() => button(root, '财务口径').click())
  assert.equal(root.querySelectorAll('[aria-label="未核销余额"]').length, 1)
  await choose('未核销余额', '足够')
  assert.equal(last(), '财务确认调减')
  assert.equal(new URLSearchParams(state.location.search).get('finance_balance'), 'enough')
  await choose('未核销余额', '不足')
  await choose('来源变化', '数量调增')
  assert.equal(root.querySelector('[aria-label="未核销余额"]'), null)
  assert.equal(new URLSearchParams(state.location.search).has('finance_balance'), false)
  assert.match(root.textContent, /4 件 × ¥2.50 = .¥10.00/u)
  await choose('来源变化', '采购退货')
  assert.equal(last(), '财务确认调减')
  await harness.act(() => button(root, '办理说明').click())
  assert.match(root.textContent, /追加调减记录/u)
  assert.equal(root.querySelector('a[href*="finance_records"]'), null)
})

test('专题深链接定位页内步骤，月结到期日与期间对账分别打开对应口径', async (t) => {
  const { harness, state } = await mountRelationships(
    t,
    `${initialURL}&finance_topic=payments&finance_step=3`
  )
  const root = harness.container
  const payments = root.querySelector('[data-finance-topic="payments"]')
  assert.equal(
    payments
      .querySelector('[data-finance-node="payments-3"]')
      .getAttribute('aria-pressed'),
    'true'
  )
  assert(payments.textContent.includes('恢复余额，不产生实际资金流'))
  await harness.act(() => button(root, '总览').click())
  assert(!root.querySelector('[data-finance-topic="payments"]'))
  assert(root.querySelector('[data-finance-overview]'))
  await harness.act(() => button(root, '月结对账').click())
  const terms = root.querySelector('[data-finance-topic="terms"]')
  await harness.act(() => button(terms, '财务口径').click())
  assert(
    terms
      .querySelector('[data-finance-rules]')
      .textContent.includes('2026-11-30')
  )
  assert.equal(terms.querySelector('[data-finance-node]'), null)
  await harness.act(() => button(terms, '办理说明').click())
  await harness.act(() =>
    terms.querySelector('[data-finance-node="terms-3"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  )
  await harness.act(() => button(terms, '财务口径').click())
  assert(terms.querySelector('[data-finance-rules]').textContent.includes('往来净余额'))
  assert(!root.querySelector('[data-finance-overview]'))
  assert.equal(state.location.pathname, '/__dev/business-rules')
  assert.equal(new URLSearchParams(state.location.search).get('view'), 'finance_rules')
})

test('财务关联不设跳转，账款详情保留焦点且返回时中止后续读取', async (t) => {
  const requests = []
  let pendingSignal
  const { harness, state } = await mountRelationships(t)
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const rpc = JSON.parse(options.body)
    requests.push(rpc.method)
    if (rpc.method === 'get_finance_fact') {
      pendingSignal = options.signal
      return new Promise(() => {})
    }
    assert.equal(rpc.method, 'list_finance_facts')
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          code: 0,
          data: {
            finance_facts: [
              {
                id: 9,
                fact_no: 'AR-9',
                fact_type: 'RECEIVABLE',
                status: 'POSTED',
                amount: '100',
                outstanding_amount: '70',
                currency: 'CNY',
              },
            ],
            total: 1,
          },
        },
      })
    )
  })
  await harness.act(() => button(harness.container, '审批凭据').click())
  const permissions = harness.container.querySelector('[data-finance-topic="permissions"]')
  assert.deepEqual(requests, [])
  assert.equal(button(permissions, '真实记录'), undefined)
  const records = permissions.querySelector('a[href="/__dev/business-rules?view=finance_records"]')
  assert.equal(records, null)
  await harness.act(() => state.navigate('/__dev/business-rules?view=finance_records'))
  await harness.flush()
  const recordRow = [...harness.container.querySelectorAll('tr[data-row-action]')].find((row) => row.textContent.includes('AR-9'))
  assert(recordRow)
  assert.equal(recordRow.querySelectorAll('button').length, 0)
  await harness.act(() => {
    recordRow.focus()
    recordRow.click()
  })
  await harness.flush()
  const detail = harness.container.querySelector('[data-finance-selected-record]')
  assert(detail && !detail.closest('tr'))
  assert(document.activeElement === detail)
  await harness.act(() => button(detail, '关闭详情').click())
  assert(document.activeElement === recordRow)
  await harness.act(() => recordRow.click())
  const refocused = harness.container.querySelector('[data-finance-selected-record]')
  assert(document.activeElement === refocused)
  assert.deepEqual(requests, ['list_finance_facts', 'get_finance_fact', 'get_finance_fact'])
  assert.equal(state.location.pathname, '/__dev/business-rules')
  assert.equal(state.location.search, '?view=finance_records')
  await harness.act(() => state.navigate(-1))
  await harness.flush()
  assert.equal(state.location.pathname, '/__dev/business-rules')
  assert.equal(new URLSearchParams(state.location.search).get('finance_topic'), 'permissions')
  assert.equal(pendingSignal.aborted, true)
  assert(!document.querySelector('[data-finance-trace]'))
})

test('事实目录给出协同和入账边界，点选节点可查约束', async (t) => {
  const harness = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { FactsView } = await import('./FactsView.jsx')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  function Directory() {
    const [key, onSelectFact] = useState(null)
    const fact = catalog.factDefinitions.find((item) => item.factKey === key)
    return h(SidePanelLayout, null, h(FactsView, { catalog, fact, onSelectFact }))
  }
  await harness.render(h(
    MemoryRouter,
    { future: { v7_startTransition: true, v7_relativeSplatPath: true } },
    h(Directory)
  ))
  const switchView = async (name) => {
    const buttons = harness.container.querySelectorAll('[aria-label="业务事实查阅方式"] button')
    await harness.act(() => [...buttons].find((button) => button.textContent.trim() === name).click())
  }
  const table = harness.container.querySelector('.erp-business-data-table-card')
  const section = table.closest('section[aria-label="业务事实目录"]')
  const surfaces = section.querySelectorAll(`${workbenchAreas.operations}, ${workbenchAreas.content}`)
  assert.equal(surfaces.length, 2)
  assert(surfaces[0].matches(workbenchAreas.operations))
  assert.equal(surfaces[1] === table, true, '事实目录的主表直接作为内容区，不能嵌套第二层面板')
  const rows = table.querySelectorAll('tr[data-row-action]')
  const panel = harness.container.querySelector('.app-side-target')
  assert(panel.hidden)
  await harness.act(() => rows[0].click())
  assert(!panel.hidden)
  await harness.act(() => rows[1].click())
  assert(table.isConnected)
  assert.equal(table.querySelector('tr[aria-selected="true"]') === rows[1], true)
  assert.equal(panel.querySelectorAll('[data-selected-fact]').length, 1)
  assert.equal(panel.querySelector('[data-selected-fact]').dataset.selectedFact, catalog.factDefinitions[1].factKey)
  assert(panel.textContent.includes(catalog.factDefinitions[1].voucher))
  await harness.act(() => panel.querySelector('[aria-label="关闭事实规则"]').click())
  assert(panel.hidden)
  assert(table.isConnected)
  assert(!table.querySelector('tr[aria-selected="true"]'))
  await harness.act(() => rows[0].click())
  assert(!harness.container.querySelector('[data-chart="fact-boundary"]'))
  await switchView('入账边界')
  assert(panel.hidden)
  const chart = harness.container.querySelector('[data-chart="fact-boundary"]')
  assert(chart.closest('[data-workbench-area="content"]'))
  assert.equal(chart.querySelectorAll('.erp-diagram-view-controls').length, 1)
  assert.equal(harness.container.querySelectorAll('[data-workbench-area="content"], .erp-business-data-table-card').length, 1)
  assert.equal(chart.querySelectorAll('svg [data-graph-node]').length, 4)
  assert.match(chart.textContent, /数据供给/u)
  assert.doesNotMatch(chart.textContent, /主流程连接/u)
  assert.match(harness.container.textContent, /出货放行也不能替代实际发货/u)
  await harness.act(() => Simulate.keyDown(chart.querySelector('[data-graph-node="ledger"]'), { key: 'Enter' }))
  assert.match(harness.container.textContent, /已过账事实保留原记录/u)
  await switchView('事实目录')
  assert(!harness.container.querySelector('[data-chart="fact-boundary"]'))
  assert(harness.container.querySelector('.erp-business-data-table-card'))
})

test('财务血缘图关联六个专题，专题保留正式规则与可查依据', async (t) => {
  const harness = await createReactTestHarness(t)
  document.fonts ??= new window.EventTarget()
  const { default: Rules } = await import('./FinanceRulesView.jsx')
  const selected = []
  const render = (key) =>
    harness.render(
      h(
        MemoryRouter,
        { future: { v7_startTransition: true, v7_relativeSplatPath: true } },
        h(Rules, {
          ruleKey: key,
          onSelectRule: (value) => selected.push(value),
        })
      )
    )
  await render(null)
  const chart = harness.container.querySelector('[data-chart="finance-lineage"]')
  assert.equal(chart.querySelector('[data-line-kind="supply"]').textContent, '数据供给 4')
  assert.equal(chart.querySelector('[data-line-kind="correction"]').textContent, '过账后纠正 3')
  for (const [edge, source] of [['credit', 'balances'], ['reverse', 'permissions']]) {
    await harness.act(() => Simulate.click(chart.querySelector(`g[data-graph-edge="${edge}"]`)))
    const endpoints = chart.querySelectorAll('[data-graph-node][data-connection-focus="lit"]')
    assert.deepEqual(Array.from(endpoints, (node) => node.dataset.graphNode), [source, 'corrections'])
  }
  assert.deepEqual(selected.splice(0), ['corrections', 'corrections'])
  assert.doesNotMatch(chart.textContent, /主流程连接/u)
  for (const node of chart.querySelectorAll('[data-graph-node]')) {
    await harness.act(() => Simulate.click(node))
  }
  assert.deepEqual(selected.splice(0), ['sources', 'sources', 'statement', 'permissions', 'adjustments', 'terms', 'corrections'])
  const cards = [...harness.container.querySelectorAll('[data-finance-rule-card]')]
  assert.deepEqual(cards.map((card) => card.getAttribute('aria-label')), ['来源与金额', '采购差额', '月结到期日', '期间对账', '取消、冲销与退款', '责任与凭据'])
  await harness.act(() => cards[2].click())
  await render('terms')
  assert(harness.container.textContent.includes('2026-11-30'))
  assert(harness.container.textContent.includes('到期时间以服务端冻结记录为准'))
  const select = harness.container.querySelector('button[aria-label^="财务口径类型："]')
  await harness.act(() => select.click())
  await harness.flush()
  const option = [...document.querySelectorAll('[role="group"][aria-label="财务口径类型"] button')].find(
    (node) => node.textContent === '责任与凭据'
  )
  await harness.act(() => option.click())
  assert.deepEqual(selected, ['terms', 'permissions'])
  await render('permissions')
  const { FINANCE_RULES } = await import('../../config/devFinanceWorkbench.mjs')
  for (const rule of FINANCE_RULES) {
    await render(rule.key)
    assert.equal(harness.container.querySelectorAll('[data-finance-rule-detail] .erp-diagram-view-controls').length, 1, rule.key)
    const detail = harness.container.querySelector(`[data-finance-rule-detail="${rule.key}"] .erp-dev-finance-rules__evidence`)
    assert.equal(Boolean(detail.closest('details, [hidden]')), false)
    for (const [label, value] of rule.facts) {
      assert(detail.textContent.includes(label))
      assert(detail.textContent.includes(value))
    }
    assert.equal(harness.container.querySelector('[data-source-reference]'), null)
    assert(!/Test[A-Z]|规则依据与验证/u.test(harness.container.textContent))
  }
  await render('')
  assert(harness.container.querySelector('[data-finance-rule-overview]'))
  assert(!harness.container.querySelector('.erp-workbench-facts'))
})
