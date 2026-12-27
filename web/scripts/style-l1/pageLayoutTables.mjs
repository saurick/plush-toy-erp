// 在浏览器里按表核对。验收基准独立于运行时的主题、局部变量和设计样例。
export function measureTableSpacing(root, route) {
  const errors = []
  const insets = []
  const tables = []
  const visible = (node) => node?.offsetHeight > 0 && getComputedStyle(node).visibility === 'visible' &&
    !node.closest('[role="dialog"], [hidden]')
  const all = (node, selector) => [...node.querySelectorAll(selector)].filter(visible)
  const check = (actual, expected, label, tolerance = 0.5) => {
    if (!(Math.abs(actual - expected) <= tolerance)) errors.push(`${label} 实测 ${actual}，应为 ${expected}`)
  }
  const block = document.documentElement.dataset.erpDensity === 'compact' ? 4 : 9
  const padding = (node, y, x, label) => {
    const style = getComputedStyle(node)
    for (const [side, expected] of [['Top', y], ['Bottom', y], ['Left', x], ['Right', x]]) {
      check(parseFloat(style['padding' + side]), expected, label + ' padding' + side)
    }
  }
  // 从卡片内沿量到内容，包含夹在中间的容器。表格横向滚动时只量视口。
  const inset = (panel, node, label, expected, owner) => {
    const rect = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    const start = panel.getBoundingClientRect().left + panel.clientLeft
    const values = [
      rect.left - start + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      start + panel.clientWidth - rect.right + parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight),
    ]
    check(values[0], expected, owner + ' ' + label + '左留白', 1)
    check(values[1], expected, owner + ' ' + label + '右留白', 1)
    insets.push({ owner, label, values })
  }
  const required = (condition, owner, part) => {
    if (!condition) errors.push(owner + ' 未测到' + part)
  }
  const sample = (row, owner, part, x, matrix = false) => {
    if (!row) return 0
    const cells = [...row.cells].filter(visible)
    for (const cell of cells) {
      // 办理事项和范围是文字列，之后的岗位列按矩阵的紧凑尺寸核对。
      const width = matrix && cell.cellIndex >= 2 ? 6 : x
      padding(cell, block, width, owner + ' ' + part + (cell.cellIndex + 1))
    }
    return cells.length
  }
  const checkPager = (card, pager, owner) => {
    inset(card, pager, '表格分页', 10, owner)
    padding(pager, 8, 10, owner + ' 表格分页')
  }
  for (const panel of all(root, '.erp-business-operation-panel')) {
    const bar = panel.querySelector('.erp-business-operation-panel__command')
    required(visible(bar), '列表操作区', '操作栏')
    if (visible(bar)) {
      const parent = panel.closest('.erp-task-tracking-toolbar')
      if (parent) padding(parent, 6, 12, '任务跟踪工具栏')
      inset(panel, bar, '列表操作栏', parent ? 0 : 7, '操作区')
      padding(bar, parent ? 0 : 5, parent ? 0 : 7, '列表操作栏')
    }
  }

  const cards = '[data-split-table], .erp-business-data-table-card'
  for (const card of all(root, cards)) {
    const parts = (selector) => all(card, selector).filter((el) => el.closest(cards) === card)
    const owner = '业务主表 ' + (tables.length + 1)
    const shared = card.hasAttribute('data-split-table')
    const wrappers = parts('.ant-table-wrapper').filter((el) => !el.parentElement.closest('.ant-table-wrapper'))
    if (shared) {
      required(card.matches('.erp-business-data-table-card'), owner, '主表卡片样式')
      required(wrappers.length === 1, owner, '唯一主表容器')
    }
    const headers = parts('.erp-business-data-table-card__header')
    if (card.dataset.tableHeader) required(headers.length === 1, owner, '主表顶部')
    for (const header of headers) {
      inset(card, header, '主表顶部', 12, owner)
      padding(header, 10, 12, owner + ' 顶部')
    }
    for (const wrapper of wrappers) {
      inset(card, wrapper, '主表外框', 0, owner)
      const small = wrapper.querySelector('.ant-table-small')
      if (shared) required(visible(small), owner, '小号主表')
      const own = (selector) => all(wrapper, selector).filter((node) => node.closest('.ant-table-wrapper') === wrapper)
      const head = own('thead tr')[0]
      const rows = own('tbody tr[data-row-key]')
      const headerCells = small ? sample(head, owner, '表头', 11) : 0
      const bodyCells = small ? sample(rows[0], owner, '数据行', 11) : 0
      if (shared) {
        required(headerCells, owner, '表头单元格')
        if (Number(card.dataset.tableRows) > 0) required(bodyCells, owner, '数据行单元格')
      }
      const pagers = own('.ant-pagination')
      const { tablePagination, tableRows, tableTotal, tablePageSize } = card.dataset
      const total = Number(tableTotal) || Number(tableRows)
      if (total > 0 && (tablePagination === 'enabled' ||
        (tablePagination === 'multiple' && total > Number(tablePageSize)))) {
        required(pagers.length, owner, '分页')
      }
      for (const pager of pagers) checkPager(card, pager, owner)
      tables.push({ owner, type: 'business', headerCells, bodyCells, pagers: pagers.length })
    }
  }

  // 原生工具表在普通面板、贴边面板和嵌套分区里都测单元格。仅贴边面板要求视口与外框齐平。
  const flushSelector = '[data-workbench-flush], .erp-workbench-surface--flush'
  const native = 'table.erp-dev-tool-table'
  for (const table of all(root, native)) {
    const owner = table.getAttribute('aria-label') || '工具表 ' + (tables.length + 1)
    const matrix = table.matches('.erp-dev-permission-matrix__table')
    const headerCells = sample(all(table, ':scope > thead > tr')[0], owner, '表头', 12, matrix)
    const row = all(table, ':scope > tbody > tr').find((item) => [...item.cells].some((cell) => cell.tagName === 'TD'))
    const bodyCells = sample(row, owner, '数据行', 12, matrix)
    required(headerCells, owner, '表头单元格')
    if (row) required(bodyCells, owner, '数据行单元格')
    const wrap = table.closest('.erp-dev-tool-table-wrap')
    const section = wrap?.parentElement
    const card = table.closest('.erp-workbench-surface, [data-workbench-flush]')
    const flush = card?.matches(flushSelector)
    const record = { owner, type: 'native', headerCells, bodyCells, flush: Boolean(flush), pagers: 0 }
    tables.push(record)
    if (!flush) continue
    required(wrap, owner, '表格滚动容器')
    if (!wrap) continue
    inset(card, wrap, '表格外框', 0, owner)
    const heading = section.querySelector(':scope > [data-workbench-heading], :scope > .erp-workbench-section__heading')
    const toolbar = section.querySelector(':scope > [data-workbench-toolbar], :scope > .erp-workbench-toolbar')
    if (visible(heading)) {
      inset(card, heading, '表格标题', 12, owner)
      if (heading.matches(':first-child')) check(parseFloat(getComputedStyle(heading).paddingTop), 6, owner + ' 标题上留白')
      record.heading = true
    }
    if (visible(toolbar)) {
      inset(card, toolbar, '表格查询栏', 12, owner)
      if (heading?.nextElementSibling === toolbar) check(toolbar.getBoundingClientRect().top - heading.getBoundingClientRect().bottom, 6, owner + ' 标题到查询间隔')
      record.toolbar = true
    }
    const pager = wrap.nextElementSibling
    if (visible(pager) && pager.matches('.ant-pagination')) {
      checkPager(card, pager, owner)
      record.pagers++
    }
  }
  for (const panel of all(root, flushSelector)) {
    for (const wrap of all(panel, '.erp-dev-tool-table-wrap')) {
      required(visible(wrap.querySelector(native)), '贴边表格', '工具表')
    }
  }
  const declaration = route === '/__dev/customer-config?view=preflight&section=declarations'
  if (route === '/__dev/customer-config?view=preflight&section=fields' || declaration) {
    const name = declaration ? '客户包声明' : '配置字段及影响'
    const matches = tables.filter((record) => record.owner === name && record.flush)
    required(matches.length === 1, name, '唯一贴边工具表')
    const [record] = matches
    required(record?.bodyCells, name, '数据行')
    const panel = root.querySelector('[data-workbench-area="operations"]')
    const query = panel?.querySelector(declaration ? '[aria-label="配置声明查询"]' : '[aria-label="配置字段对照"]')
    required(visible(query) && visible(query.querySelector('.erp-search-input')), name, '独立操作区查询栏')
    if (visible(query)) {
      inset(panel, query, '表格查询栏', 12, name)
      if (record) record.toolbar = true
    }
    if (declaration) {
      required(record?.heading, name, '标题')
      required(record?.pagers, name, '分页')
    }
  }
  if (route === '/erp/purchase/accessories' || route === '/__dev/product-core') {
    required(tables.some((record) => record.type === 'business' && record.headerCells), route, '业务主表及表头')
  }
  return { tables, insets, errors }
}

// 独立空白页只跑盒模型反例，不修改业务页面和应用数据。
export async function verifyTableSpacingGuards(page, assert) {
  const fixture = await page.context().newPage()
  try {
    const measure = async (html) => {
      await fixture.setContent(`<!doctype html><style>
        * { box-sizing: border-box }
        .title { padding: 10px 12px }
        th, td { padding: 9px 11px }
        .ant-pagination { padding: 8px 10px }
      </style><main>${html}</main>`)
      return fixture.locator('main').evaluate(measureTableSpacing, '/erp/purchase/accessories')
    }
    const main = `<section class="erp-business-data-table-card" data-split-table data-table-rows="1"
      data-table-header="present" data-table-pagination="enabled">
      <div class="erp-business-data-table-card__header title">标题</div>
      <div class="ant-table-wrapper"><div class="ant-table-small">
        <table><thead><tr><th>名称</th></tr></thead><tbody><tr data-row-key="1"><td>样例</td></tr></tbody></table>
        <div class="ant-pagination">分页</div>
      </div></div>
    </section>`
    const empty = main.replace('data-table-rows="1"', 'data-table-rows="0"')
      .replace('<tr data-row-key="1"><td>样例</td></tr>', '').replace('<div class="ant-pagination">分页</div>', '')
    const single = main.replace('data-table-pagination="enabled"', 'data-table-pagination="multiple" data-table-page-size="10"')
      .replace('<div class="ant-pagination">分页</div>', '')
    const good = await measure(main + empty + single)
    assert.deepEqual(good.errors, [])
    assert.deepEqual(good.tables.map(({ headerCells, bodyCells, pagers }) => [headerCells, bodyCells, pagers]),
      [[1, 1, 1], [1, 0, 0], [1, 1, 0]])
    const cases = [
      ['标题贴边', ' title"', ' title" style="padding:0"', '主表顶部左留白'],
      ['父层重复缩进', 'data-split-table', 'data-split-table style="padding-inline:12px"', '主表外框左留白'],
      ['标题丢失', 'erp-business-data-table-card__header', 'other', '未测到主表顶部'],
      ['表头丢失', '<thead>', '<thead hidden>', '未测到表头单元格'],
      ['数据行丢失', 'data-row-key', 'data-other', '未测到数据行单元格'],
      ['表格未命中', 'ant-table-wrapper', 'other', '未测到唯一主表容器'],
      ['分页丢失', 'ant-pagination', 'other', '未测到分页'],
      ['单元格留白丢失', '<td>', '<td style="padding-left:0">', '数据行1 paddingLeft'],
    ]
    for (const [label, from, to, message] of cases) {
      // 完好的相邻表不能替缺失的部件提供证据。
      const result = await measure(main.replace(from, to) + main)
      assert(result.errors.some((error) => error.includes(message)), label + ' 应被拦截')
    }
    const missing = await measure('<section>没有表格</section>')
    assert(missing.errors.some((error) => error.includes('未测到业务主表及表头')))
    return { valid: good.tables.length, rejected: [...cases.map(([label]) => label), '整表丢失'] }
  } finally {
    await fixture.close()
  }
}
