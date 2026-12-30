import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { getBusinessUsabilityEntry } from '../../config/businessUsabilityCatalog.mjs'

test('空态按筛选切换，引导入口按页面权限和手机边界裁剪，父页签只触发本地操作', async (t) => {
  const ui = await createReactTestHarness(t)
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessPageContext } = await import('../../hooks/useBusinessPageContext.js')
  const { useBusinessLineage, BusinessLineageEmptyState } = await import('./BusinessLineage.jsx')
  const { default: BusinessSourceDocument } = await import('../business-list/BusinessSourceDocument.jsx')
  const pageKey = 'accessories-purchase'
  const entry = getBusinessUsabilityEntry(pageKey, 'followup')
  const desktop = entry.path
  const inbound = getBusinessUsabilityEntry('inbound').path
  let cleared = 0
  let switched = 0
  function Source({ viewKey }) {
    const { button, panel } = useBusinessLineage({ pageKey, viewKey, onParent: () => switched++ })
    return h('div', { id: 'source' }, button, panel)
  }
  const render = (path, filtered, allowed = true, viewKey = 'followup') => {
    const value = {
      adminProfile: {
        permissions: ['purchase.receipt.read'],
        effective_session: {
          pages: allowed ? [pageKey, 'inbound'] : [],
          actions: ['purchase.receipt.read'],
        },
      },
      allowedMenuPaths: [desktop, inbound],
    }
    return ui.render(h(
      MemoryRouter,
      { key: path, initialEntries: [path] },
      h(
        BusinessPageContext.Provider,
        { value },
        h(Source, { viewKey }),
        h('section', { id: 'empty' }, h(BusinessLineageEmptyState, {
          pageKey, viewKey: 'followup', filtered, onClear: () => cleared++, onParent: () => switched++,
        })),
        h('section', { id: 'row' }, h(BusinessSourceDocument, {
          type: 'PURCHASE_RECEIPT', id: 12, number: 'PR-12', label: '收货单', source: 'inventory-ledger',
        }))
      )
    ))
  }
  const find = (selector) => ui.container.querySelector(selector)
  const toggle = () => ui.act(async () => find('#source button').click())
  await render(desktop, false)
  assert.equal(find('.erp-lineage-panel'), null)
  assert.equal(find('#source button').textContent, '数据来源')
  await toggle()
  assert.equal(find('#source button').getAttribute('aria-expanded'), 'true')
  assert.equal(find('#source button').getAttribute('aria-controls'), find('.erp-lineage-panel').id)
  assert.equal(find('[aria-current="step"]').textContent.includes('采购明细'), true)
  assert.equal(find('.erp-lineage-panel a').getAttribute('href'), inbound)
  assert.match(find('.erp-lineage-panel').textContent, /来源.*订单列表.*自动汇总/u)
  await ui.act(async () => find('.erp-lineage-panel button').click())
  assert.equal(switched, 1)
  assert.equal(find('.erp-lineage-panel'), null)
  await toggle()
  await render(desktop, false, true, 'list')
  assert.equal(find('.erp-lineage-panel'), null)
  await render(desktop, false)
  assert.equal(find('.erp-lineage-panel'), null)
  assert.equal(find('#empty a').getAttribute('href'), inbound)
  assert.match(find('#row a').getAttribute('href'), /receipt_id=12&link_keyword=PR-12/u)
  assert.equal(find('#row a').classList.contains('erp-source-document-link'), true)
  assert.equal(find('#empty button').textContent, '订单列表')
  await ui.act(async () => find('#empty button').click())
  assert.equal(switched, 2)
  await render(desktop, true)
  assert.match(find('#empty').textContent, /当前筛选条件下无匹配记录/u)
  assert.equal(find('#empty a') === null, true)
  await ui.act(async () => find('#empty button').click())
  assert.equal(cleared, 1)
  for (const [path, allowed] of [[desktop, false], ['/m/purchase/tasks', true]]) {
    await render(path, false, allowed)
    await toggle()
    assert.equal(ui.container.querySelectorAll('a, .erp-lineage__links button, #empty button').length, 0)
    assert.equal(find('#row .erp-source-document-link') === null, true)
    assert.match(find('.erp-lineage-panel').textContent, /订单列表.*自动汇总/u)
    assert.match(find('#row').textContent, /收货单.*PR-12/u)
    assert.ok(find('#empty').textContent.includes(entry.sourceHint))
  }
})

test('具名列只显示单号，菜单可见但缺目标读取权限时不提供直跳', async (t) => {
  const ui = await createReactTestHarness(t)
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessPageContext } = await import('../../hooks/useBusinessPageContext.js')
  const { default: Source } = await import('../business-list/BusinessSourceDocument.jsx')
  const { getBusinessModule } = await import('../../config/businessModules.mjs')
  const { PermissionCode: codes } = await import('../../../common/consts/permissions.generated.mjs')
  for (const [type, page, permission, query] of [
    ['sales_order', 'sales-orders', codes.SALES_ORDER_READ, 'sales_order_id'],
    ['PURCHASE_ORDER', 'accessories-purchase', codes.PURCHASE_ORDER_READ, 'purchase_order_id'],
    ['QUALITY_INSPECTION', 'quality-inspections', codes.QUALITY_INSPECTION_READ, 'quality_inspection_id'],
    ['FINANCE_PAYMENT', 'finance-payments', codes.FINANCE_PAYMENT_READ, 'finance_payment_id'],
    ['FINANCE_FACT', 'receivables', codes.FINANCE_RECEIVABLE_READ, 'fact_id'],
  ]) {
    const { path } = getBusinessModule(page)
    const render = (permissions, id, mobile = false) => ui.render(h(MemoryRouter, {
      key: path + mobile, initialEntries: [mobile ? '/m/purchase/tasks' : path],
    }, h(BusinessPageContext.Provider, {
      value: {
        adminProfile: { permissions, effective_session: { pages: [page], actions: permissions } },
        allowedMenuPaths: [path],
      },
    }, h(Source, { type, id, factType: 'RECEIVABLE', label: '类型', showType: false, number: 'NO-71' }))))
    await render([permission], 71)
    const href = ui.container.querySelector('a')?.getAttribute('href')
    assert.ok(href, type)
    assert.equal(new URL(href, 'https://example.test').searchParams.get(query), '71')
    for (const args of [[[], 71], [[permission], 0], [[permission], 71, true]]) {
      await render(...args)
      assert.equal(ui.container.textContent, 'NO-71')
      assert.equal(ui.container.querySelectorAll('a,button').length, 0)
    }
  }
})
