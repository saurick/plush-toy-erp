import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { getBusinessUsabilityEntry } from '../../config/businessUsabilityCatalog.mjs'

test('空态按筛选切换，引导入口按页面权限和手机边界裁剪，父页签只触发本地操作', async (t) => {
  const ui = await createReactTestHarness(t)
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessPageContext } = await import('../../hooks/useBusinessPageContext.js')
  const { BusinessLineageBar, BusinessLineageFlow, BusinessLineageEmptyState } = await import('./BusinessLineage.jsx')
  const { default: BusinessSourceDocument } = await import('../business-list/BusinessSourceDocument.jsx')
  const pageKey = 'accessories-purchase'
  const entry = getBusinessUsabilityEntry(pageKey, 'followup')
  const desktop = entry.path
  const inbound = getBusinessUsabilityEntry('inbound').path
  let cleared = 0
  let switched = 0
  const render = (path, filtered, allowed = true) => {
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
        h(BusinessLineageFlow, { entry }),
        h(BusinessLineageBar, { pageKey, viewKey: 'followup', onParent: () => switched++ }),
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
  await render(desktop, false)
  assert.equal(find('[aria-current="step"]').textContent.includes('采购跟进'), true)
  assert.equal(find('.erp-lineage-bar a').getAttribute('href'), inbound)
  assert.match(find('.erp-lineage-bar').textContent, /数据来源.*订单列表.*自动汇总/u)
  await ui.act(async () => find('.erp-lineage-bar button').click())
  assert.equal(switched, 1)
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
    assert.equal(ui.container.querySelectorAll('a, button').length, 0)
    assert.equal(find('#row .erp-source-document-link') === null, true)
    assert.match(find('.erp-lineage-bar').textContent, /订单列表.*自动汇总/u)
    assert.match(find('#row').textContent, /收货单.*PR-12/u)
    assert.ok(find('#empty').textContent.includes(entry.sourceHint))
  }
})
