import assert from 'node:assert/strict'
import test from 'node:test'
import { installTestDOM } from '../test/reactRuntime.mjs'
import { assertBusinessHeaderCompact, assertBusinessMainTableHasNoOperationColumn, checkRenderedBusinessTables } from './businessTableAssertions.mjs'

test('business header assertion rejects missing or malformed pagination for populated tables', async () => {
  const metrics = {
    primaryCount: 1,
    titles: ['订单'],
    redundantStats: 0,
    headers: [{ empty: false, left: 0, right: 100 }],
    viewportWidth: 100,
    pageWidth: 100,
    hasTableRows: true,
    pagination: [],
  }
  const page = {
    locator: () => ({ first: () => ({ waitFor: async () => {} }) }),
    evaluate: async () => metrics,
  }
  await assert.rejects(
    assertBusinessHeaderCompact(page, { scenarioName: 'populated' }),
    /应显示分页/u
  )
  metrics.pagination = ['格式错误']
  await assert.rejects(
    assertBusinessHeaderCompact(page, { scenarioName: 'populated' }),
    /分页应保留/u
  )
  metrics.pagination = ['第 1–10 条，共 10 条']
  await assertBusinessHeaderCompact(page, { scenarioName: 'populated' })
  metrics.hasTableRows = false
  metrics.pagination = []
  await assertBusinessHeaderCompact(page, { scenarioName: 'empty' })
})

test('主表检查覆盖第二张表和改名的按钮列，保留数据、查阅与空页面', async () => {
  const first = {
    headers: ['工单', '动作', '操作来源'],
    cells: [{ commands: ['MO-SIM-002'], hasData: false }, { commands: ['复制'], hasData: true }],
  }
  const page = (...tables) => ({ locator: () => ({ evaluateAll: async () => tables }) })
  assert.equal(await checkRenderedBusinessTables(page(), '无表页面'), 0)
  await assert.rejects(assertBusinessMainTableHasNoOperationColumn(page(), { scenarioName: '必有主表' }), /未找到业务主表/u)
  await assertBusinessMainTableHasNoOperationColumn(page(first), { scenarioName: '单据查阅' })
  await assert.rejects(checkRenderedBusinessTables(page(first, { headers: ['操 作'], cells: [] }), '双表'), /第 2 张业务主表/u)
  for (const cell of [
    { commands: ['核对发票'] },
    { commands: ['查看详情', '移出'] },
    { commands: ['任意名称'], hasButton: true },
    { commands: ['更多'], marked: true, hasData: true },
  ]) {
    const second = { headers: ['业务内容'], cells: [{ index: 0, ...cell }] }
    await assert.rejects(checkRenderedBusinessTables(page(first, second), '双表'), /第 2 张业务主表第 1 列/u)
  }
})

test('渲染校验区分图片、复制、单号与改名的操作按钮', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const card = document.createElement('div')
  card.className = 'erp-business-data-table-card'
  card.innerHTML = `<table>
    <thead class="ant-table-thead"><tr><th>业务内容</th></tr></thead>
    <tbody class="ant-table-tbody"><tr data-row-key="1"><td></td></tr></tbody>
  </table>`
  document.body.appendChild(card)
  const page = { locator: () => ({ evaluateAll: (read) => read([card]) }) }
  const check = (html) => {
    card.querySelector('td').innerHTML = html
    for (const node of card.querySelectorAll('*')) node.getClientRects = () => [{}]
    return checkRenderedBusinessTables(page, '实际列')
  }
  await check('<button class="erp-product-gallery__trigger"><span>玩具熊</span>查看图片</button>')
  await check('<a href="#details">MO-001</a><button class="erp-business-copy-button">复制</button>')
  await assert.rejects(check('<button>任意命令</button>'), /记录动作应放在上方操作区/u)
  await assert.rejects(check('<a href="#other">核对发票</a>'), /记录动作应放在上方操作区/u)
  card.dataset.tablePagination = 'enabled'
  card.dataset.tableTotal = '1'
  await assert.rejects(check('单页'), /每页条数选择/u)
  card.insertAdjacentHTML('beforeend', '<div class="ant-pagination">1</div>')
  await assert.rejects(check('单页'), /每页条数选择/u)
  card.lastElementChild.innerHTML = '<span class="ant-pagination-options-size-changer" style="visibility:visible">50 条/页</span>'
  await check('单页')
  card.lastElementChild.firstChild.style.visibility = 'hidden'
  await assert.rejects(check('条数被隐藏'), /每页条数选择/u)
})

test('主表下方不能追加办理区，允许同屏分栏、隐藏页签与独立弹窗', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const layout = document.createElement('div')
  layout.className = 'erp-business-page-layout'
  layout.innerHTML = `<div class="erp-business-data-table-card">
    <table><thead class="ant-table-thead"><tr><th>工单</th></tr></thead></table>
  </div><section><table></table></section>`
  document.body.appendChild(layout)
  const card = layout.firstElementChild
  card.querySelector('th').getClientRects = () => [{}]
  card.getBoundingClientRect = () => new window.DOMRect(0, 0, 600, 250)
  const page = { locator: () => ({ evaluateAll: (read) => read([card]) }) }
  const section = layout.lastElementChild
  for (const html of ['<table></table>', '<div role="tablist"></div>', '<form></form>']) {
    section.innerHTML = html
    const node = section.firstElementChild
    node.getBoundingClientRect = () => new window.DOMRect(0, 256, 600, 200)
    await assert.rejects(checkRenderedBusinessTables(page, '追加正文'), /下方不能追加/u)
    section.setAttribute('role', 'dialog')
    await checkRenderedBusinessTables(page, '弹窗')
    section.removeAttribute('role')
    node.getBoundingClientRect = () => new window.DOMRect(610, 0, 300, 400)
    await checkRenderedBusinessTables(page, '并排')
    node.getBoundingClientRect = () => new window.DOMRect()
    await checkRenderedBusinessTables(page, '已隐藏')
  }
})
