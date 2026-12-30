import assert from 'node:assert/strict'
import test from 'node:test'
import { installTestDOM } from '../test/reactRuntime.mjs'
import { checkToolbarInsets, checkToolbarGroups, checkBusinessToolbarWrapping, checkPageTabHierarchy, assertBusinessHeaderCompact, assertBusinessMainTableHasNoOperationColumn, checkRenderedBusinessTables } from './businessTableAssertions.mjs'

test('整页操作区拒绝漏标、重复留白和仅一侧覆写', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  document.body.innerHTML = '<div data-workbench-area="operations"><div data-toolbar-groups></div></div>'
  const panel = document.body.firstChild
  const bar = panel.firstChild
  panel.getBoundingClientRect = () => new window.DOMRect(0, 0, 800, 50)
  bar.getBoundingClientRect = () => new window.DOMRect(12, 6, 776, 38)
  panel.style.padding = '6px 12px'
  await assert.rejects(checkToolbarInsets(page, '漏标'), /未使用共享留白/u)
  panel.setAttribute('data-toolbar-surface', '')
  await checkToolbarInsets(page, '嵌套分组')
  panel.style.paddingTop = '3px'
  await assert.rejects(checkToolbarInsets(page, '旧画布'), /内边距异常/u)
  panel.style.paddingTop = '6px'
  bar.style.padding = '6px 12px'
  await assert.rejects(checkToolbarInsets(page, '内层单独加留白'), /内层分组额外留白/u)
  bar.setAttribute('data-toolbar-surface', '')
  await assert.rejects(checkToolbarInsets(page, '嵌套外框'), /操作区重复缩进/u)
})

test('当前操作穿过焦点容器回查留白，旁边合规的查询栏不能替它通过', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  document.body.innerHTML = `<section class="erp-business-operation-panel">
    <div data-toolbar-surface style="padding: 6px 12px">查询</div>
    <div><div><div class="erp-business-selection-action-bar--embedded">
      <div class="erp-business-selection-action-bar__row">当前操作</div>
    </div></div></div></section>`
  const panel = document.body.firstElementChild
  const [query, selection] = panel.children
  const row = selection.querySelector('.erp-business-selection-action-bar__row')
  const position = (element, ...rect) => { element.getBoundingClientRect = () => new window.DOMRect(...rect) }
  position(panel, 0, 0, 800, 100)
  position(query, 0, 0, 800, 50)
  position(selection, 0, 50, 800, 50)
  position(row, 12, 56, 776, 38)
  await assert.rejects(checkToolbarInsets(page, '漏标'), /未使用共享留白/u)
  selection.setAttribute('data-toolbar-surface', '')
  selection.className = 'erp-business-operation-panel__selection'
  selection.style.padding = '6px 12px'
  await checkToolbarInsets(page, '标准留白')
  position(row, 0, 56, 788, 38)
  await assert.rejects(checkToolbarInsets(page, '左贴边'), /左留白实测 0px/u)
  position(row, 12, 56, 764, 38)
  await assert.rejects(checkToolbarInsets(page, '右侧重复缩进'), /右留白实测 24px/u)
})

test('操作区按直接可见组检查跨行分隔、重叠和挂载点内越界', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  document.body.innerHTML = '<div data-toolbar-groups><div></div><div data-toolbar-host><div data-toolbar-divider></div></div></div>'
  const row = document.querySelector('[data-toolbar-groups]')
  const tool = row.querySelector('[data-toolbar-divider]')
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  const verify = (x, y) => {
    tool.getBoundingClientRect = () => new window.DOMRect(x, y, 80, 36)
    return checkToolbarGroups(page, '控制台')
  }
  row.getBoundingClientRect = () => new window.DOMRect(0, 0, 200, 80)
  row.firstChild.getBoundingClientRect = () => new window.DOMRect(0, 0, 90, 36)
  await verify(115, 0)
  await assert.rejects(verify(0, 44), /行首残留分隔线/u)
  tool.removeAttribute('data-toolbar-divider')
  await verify(0, 44)
  await assert.rejects(verify(75, 0), /重叠/u)
  await assert.rejects(verify(130, 0), /超出操作区/u)
})

test('工具栏检查拒绝能避免的孤行，允许窄栏分组换行和独立侧栏', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const bar = document.createElement('div')
  document.body.appendChild(bar)
  bar.className = 'erp-business-operation-panel__command'
  bar.setAttribute('data-toolbar-surface', '')
  bar.style.cssText = 'display:flex;flex-direction:row;padding:6px 12px;column-gap:7px'
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  const add = (part, width) => {
    const el = document.createElement(part === 'source' ? 'button' : 'div')
    el.className = 'erp-business-operation-panel__' + part
    bar.append(el)
    return (top) => { el.getBoundingClientRect = () => new window.DOMRect(0, top, width, 32) }
  }
  const quick = add('quick', 300)
  const search = add('search', 268)
  bar.lastChild.style.flexBasis = '268px'
  const source = add('source', 104)
  const tools = add('toolbar', 124)
  const verify = (width) => {
    bar.getBoundingClientRect = () => new window.DOMRect(0, 0, width + 24, 90)
    return checkBusinessToolbarWrapping(page, '布局回归')
  }
  quick(0)
  search(0)
  source(0)
  tools(39)
  await assert.rejects(verify(686), /可以同排却被拆开/u)
  source(39)
  await assert.rejects(verify(575), /快捷筛选应整组下移/u)
  quick(39)
  source(0)
  tools(0)
  await verify(575)
  tools(39)
  await verify(220)
  bar.style.flexDirection = 'column'
  await verify(575)
})

test('容器留白正确时仍检查可见按钮右沿，隐藏按钮不能填补空白', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  document.body.innerHTML = `<div class="erp-business-operation-panel__command" data-toolbar-surface>
    <div class="erp-business-operation-panel__quick"></div>
    <div class="erp-business-operation-panel__search"></div>
    <div class="erp-business-operation-panel__toolbar"><button style="visibility:visible">新建</button><button style="visibility:hidden">横滚</button></div>
  </div>`
  const bar = document.body.firstChild
  const [quick, search, tools] = bar.children
  const box = (node, x, y, width) => { node.getBoundingClientRect = () => new window.DOMRect(x, y, width, 36) }
  bar.style.cssText = 'display:flex;flex-direction:row;padding:6px 12px;column-gap:7px'
  search.style.flexBasis = '268px'
  box(bar, 0, 0, 924)
  box(quick, 12, 0, 154)
  box(search, 173, 0, 272)
  box(tools, 452, 0, 460)
  box(tools.firstChild, 704, 0, 132)
  box(tools.lastChild, 840, 0, 72)
  await assert.rejects(checkBusinessToolbarWrapping(page, '工具预留'), /距内容右沿 76px/u)
  box(tools.firstChild, 780, 0, 132)
  await checkBusinessToolbarWrapping(page, '仅显示新建')
  box(search, 12, 0, 433)
  box(quick, 12, 44, 154)
  await assert.rejects(checkBusinessToolbarWrapping(page, '状态强制另排'), /可同行/u)
})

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
    cells: [{ controls: [{ interaction: 'identity' }, { interaction: 'copy' }] }],
  }
  const page = (...tables) => ({ locator: () => ({ evaluateAll: async () => tables }) })
  assert.equal(await checkRenderedBusinessTables(page(), '无表页面'), 0)
  await assert.rejects(assertBusinessMainTableHasNoOperationColumn(page(), { scenarioName: '必有主表' }), /未找到业务主表/u)
  await assertBusinessMainTableHasNoOperationColumn(page(first), { scenarioName: '单据查阅' })
  await assert.rejects(checkRenderedBusinessTables(page(first, { headers: ['操 作'], cells: [] }), '双表'), /第 2 张业务主表/u)
  for (const cell of [
    { controls: [{}] },
    { controls: [{ interaction: 'identity' }, {}] },
    { controls: [{ interaction: 'copy', action: true }] },
  ]) {
    const second = { headers: ['业务内容'], cells: [{ index: 0, ...cell }] }
    await assert.rejects(checkRenderedBusinessTables(page(first, second), '双表'), /第 2 张业务主表第 1 列/u)
  }
})

test('交付进度即使在表格外层插入按钮或无标识说明也会失败', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const panel = document.createElement('section')
  panel.className = 'erp-progress-list-panel'
  panel.innerHTML = '<div data-business-record-table><table><thead><tr><th>订单</th></tr></thead></table></div>'
  document.body.appendChild(panel)
  const card = panel.firstElementChild
  const page = { locator: () => ({ evaluateAll: (read) => read([card]) }) }
  card.getClientRects = () => [{}]
  card.getBoundingClientRect = () => new window.DOMRect(0, 55, 600, 200)
  await assert.rejects(checkRenderedBusinessTables(page, '表头前说明'), /55px/u)
  card.getBoundingClientRect = () => new window.DOMRect(0, 0, 600, 200)
  await checkRenderedBusinessTables(page, '表头贴边')
  const action = document.createElement('div')
  action.className = 'erp-business-selection-action-bar'
  action.getClientRects = () => [{}]
  panel.prepend(action)
  await assert.rejects(checkRenderedBusinessTables(page, '浮动操作'), /表头前不能放操作/u)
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
  await check('<button data-business-cell-interaction="preview" class="erp-product-gallery__trigger"><span>玩具熊</span>查看图片</button>')
  await check('<a data-business-cell-interaction="identity" href="#details">MO-001</a><button data-business-cell-interaction="copy" class="erp-business-copy-button">复制</button>')
  await assert.rejects(check('<button>任意命令</button>'), /记录动作应放在上方操作区/u)
  await assert.rejects(check('<a href="#other">核对发票</a>'), /记录动作应放在上方操作区/u)
  for (const html of [
    '采购 <a href="#receipt">去收货入库</a>',
    '采购 <a href="#receipt" data-business-cell-interaction="identity">去收货入库</a>',
    '负责人 <button class="ant-btn-link">查看任务</button>',
    '<a href="#other">任意名称</a>',
    '<button data-business-cell-interaction="identity" data-business-action-key="post">确认</button>',
    '说明 <button aria-label="办理"></button>',
  ]) await assert.rejects(check(html), /记录动作应放在上方操作区/u)
  await check('<button data-business-cell-interaction="task-identity">办理来料检验</button>')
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

test('同一页面只允许一排可见下划线，左右分栏分别核验', async (t) => {
  const dom = installTestDOM()
  t.after(() => dom.restore())
  const root = document.createElement('main')
  root.className = 'erp-admin-content'
  document.body.appendChild(root)
  const page = { locator: (selector) => ({ evaluateAll: (read) => read([...document.querySelectorAll(selector)]) }) }
  const strip = '<div role="tablist" class="erp-sliding-tab-list erp-navigation-tabs" aria-label="业务视图"></div>'
  const module = '<div class="ant-tabs erp-sliding-tabs"><div class="ant-tabs-nav" role="tablist" aria-label="业务模块"></div></div>'
  const boxed = '<div role="tablist" class="erp-sliding-tab-list erp-navigation-tabs--boxed"></div>'
  const verify = (html) => {
    root.innerHTML = html
    for (const node of root.querySelectorAll('[role="tablist"]')) {
      node.getBoundingClientRect = () => new window.DOMRect(0, node.closest('.below') ? window.innerHeight : 0, 240, 38)
    }
    return checkPageTabHierarchy(page, '页签验收')
  }
  await verify(strip)
  await verify(module + boxed)
  await verify(strip + '<div role="dialog">' + strip + '</div>')
  const detail = (content) => '<div class="app-panel-content" role="dialog">' + content + '</div>'
  await verify(module + detail(strip + boxed) + detail(strip))
  await verify(detail(strip + '<div hidden>' + strip + '</div>'))
  await assert.rejects(verify(detail(strip + strip)), /详情面板.*实际 2 排/u)
  await assert.rejects(verify('<div class="ant-modal"><div class="app-panel-content">' + strip + strip + '</div></div>'), /详情面板.*实际 2 排/u)
  await verify(strip + '<div class="ant-tabs ant-tabs-card"><div class="ant-tabs-nav" role="tablist"></div></div>')
  await verify(module + '<div hidden>' + strip + '</div><div class="below">' + strip + '</div>')
  await verify('<section data-erp-split-pane="left">' + module + '</section><section data-erp-split-pane="right">' + strip + '</section>')
  await assert.rejects(verify(module + strip), /实际 2 排.*业务模块、业务视图/u)
  await assert.rejects(verify('<section data-erp-split-pane="right">' + strip + strip + '</section>'), /right.*实际 2 排/u)
})
