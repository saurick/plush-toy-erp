// 控制台和高保真整页共用。区域由页面语义和可见控件决定，不按路由或报告名豁免。
export const workbenchAreas = {
  title: '[data-workbench-area="title"], .erp-dev-page-header',
  operations: '[data-workbench-area="operations"], .erp-business-operation-panel',
  content: '[data-workbench-area="content"], .erp-business-data-table-card, .erp-dev-docs-shell, .erp-dev-skills__workspace',
}

// 传给 Playwright 在页面或原型所在 iframe 内执行，不依赖模块闭包。
export function measureWorkbenchAreas(root, { selectors, mode, panesOnly = false }) {
  // 页面、停靠栏和 portal 弹窗共用。每个打开的阅读区单独计数，不能因父层合规就跳过内部导航。
  const groups = new Map()
  const scope = [
    '[role="dialog"]', '[role="tabpanel"]', '.app-side-target',
    '.app-split-layout:is([data-split-layout="left"], [data-split-layout="right"]) > :not(.app-split-divider)',
    '[data-workbench-columns] > *',
  ].join(',')
  for (const chart of root.querySelectorAll('.erp-diagram-view-controls')) {
    if (!chart.getClientRects().length || !chart.offsetHeight || getComputedStyle(chart).visibility === 'hidden' ||
        chart.closest('[hidden], [data-graph-node]')) continue
    const area = chart.closest(scope) || root
    // 章节式阅读可以连续插图，页签和对话框中的普通 article 仍属于活动操作区。
    if (!chart.closest('[role="dialog"], [role="tabpanel"], .app-side-target') &&
        chart.closest('[data-workbench-reading], article')) continue
    groups.set(area, (groups.get(area) || 0) + 1)
  }
  const errors = [...groups.values()].some((count) => count > 1) ? ['同一阅读区堆叠独立画布'] : []
  if (root.querySelector('header .ant-segmented, header [role="tablist"], [data-workbench-heading] .ant-segmented, [data-workbench-heading] [role="tablist"]')) {
    errors.push('标题区嵌入视图切换')
  }
  for (const area of root.querySelectorAll('[data-workbench-area="operations"]')) {
    if (area.querySelectorAll('[role="tablist"]').length > 1) errors.push('同一操作区存在多套页签')
  }
  // 只计数据正文。同一张表的固定表头、嵌套行资料和图内图例都归所属主体。
  const tables = new Map()
  for (const table of root.querySelectorAll('table, [role="table"], [role="grid"]')) {
    if (!table.getClientRects().length || !table.offsetHeight || getComputedStyle(table).visibility === 'hidden' ||
        table.closest('[hidden], [data-graph-node], .ant-table-header, .ant-table-summary') ||
        table.parentElement?.closest('table, [role="table"], [role="grid"]')) continue
    if (!table.closest('[role="dialog"], [role="tabpanel"], .app-side-target') &&
        table.closest('[data-workbench-reading], article')) continue
    const area = table.closest(scope) || root
    const documentBody = table.closest('[role="document"]')
    if (documentBody && area.contains(documentBody) &&
        !table.querySelector('[data-row-action], [aria-selected], [aria-sort], [role="checkbox"]')) continue
    tables.set(area, (tables.get(area) || 0) + 1)
  }
  for (const [area, count] of tables) {
    if (groups.has(area)) errors.push('同一阅读区堆叠画布与数据表')
    if (count > 1) errors.push('同一阅读区堆叠独立数据表')
  }
  if (panesOnly) return { errors, counts: [...groups.values()], tables: [...tables.values()] }
  const visible = (node) => node.getClientRects().length && node.offsetHeight &&
    getComputedStyle(node).visibility === 'visible' && !node.closest('[role="dialog"], [hidden]')
  const all = (parent, selector) => [...parent.querySelectorAll(selector)].filter(visible)
  const kind = (node) => Object.keys(selectors).find((key) => node.matches(selectors[key]))
  const nodes = all(root, Object.values(selectors).join(','))
  const panels = nodes.filter((node) => !nodes.some((other) => other !== node && other.contains(node)))
  const kinds = panels.map(kind)
  const content = panels.find((node) => node.matches(selectors.content))
  const actions = '[role="radiogroup"], button, a[href], input:not([type="hidden"]), textarea, select, [role="tab"], [role="button"], [role="combobox"], [role="search"], [role="tablist"], [data-workbench-command]'
  const queries = 'input:not([type="hidden"]), select, [role="combobox"], [role="search"], [role="tablist"], [data-workbench-command]'
  const local = 'table, [role="table"], [role="grid"], .ant-pagination, .erp-directory, [data-diagram-controls], [data-workbench-heading]'
  // 目录、图例和行操作服务于当前对象，整页查询不能借用这些位置。
  const inContent = content ? all(content, actions).filter((node) => !node.closest(local)) : []
  const reading = content?.hasAttribute('data-workbench-reading') &&
    !all(content, queries).length && !all(content, actions).some((node) => !node.matches('a[href]') && !node.closest('[role="figure"], [data-diagram-controls], .erp-diagram-view-controls, .erp-connections__legend, .erp-markdown-mermaid'))
  const empty = content?.hasAttribute('data-workbench-empty') && !all(content, actions).length &&
    all(content, '[role="status"], [role="alert"], .ant-empty, [aria-busy="true"]').length > 0
  const expectedKinds = reading || empty ? 'title/content' : 'title/operations/content'
  if (kinds.join('/') !== expectedKinds) errors.push('分区数量或顺序')
  if (nodes.some((node) => kind(node) === 'operations' && !panels.includes(node))) errors.push('操作区嵌套')
  if (nodes.some((node) => kind(node) === 'content' && node.parentElement?.closest(selectors.operations))) errors.push('正文嵌套')
  const embeddedQuery = (node) => {
    const toolbar = node.closest('[data-workbench-toolbar][aria-controls]')
    const section = toolbar?.closest('section[aria-label]')
    const table = toolbar && document.getElementById(toolbar.getAttribute('aria-controls'))
    // 局部查询必须关联本节实际表格，且同一内容区另有独立结果，不能把整页表格自称局部。
    return section && content.contains(section) && section !== content && table?.matches('table') &&
      section.contains(table) && visible(table) && all(content, 'table').some((other) => !section.contains(other))
  }
  if (inContent.some((node) => node.hasAttribute('data-workbench-command') ||
    (node.matches(queries) && !embeddedQuery(node) && (node.parentElement === content || node.closest('[data-workbench-toolbar], form, [role="search"]'))))) {
    errors.push('整页操作混入正文')
  }
  // 沿正文向外查同级分支，避免未标记的交互区绕过分区计数。停靠面板与弹窗另有容器。
  for (let current = content; current && current !== root; current = current.parentElement) {
    const extra = [...current.parentElement.children].some((sibling) => {
      if (sibling === current || panels.some((panel) => sibling.contains(panel)) || !visible(sibling)) return false
      const interactive = '.app-split-layout, [data-workbench-columns], .erp-diagram-view-controls, table, [role="table"], [role="grid"]'
      // 即使没有使用分栏组件，成组选择器与同级详情也构成第二个工作区。
      if (all(sibling, '[role="group"] [aria-pressed]').length &&
        all(sibling, 'article, [aria-live="polite"]').length) return true
      const candidates = sibling.matches(interactive) ? [sibling] : all(sibling, interactive)
      return candidates.some((candidate) => !candidate.closest('[role="dialog"], [role="menu"], .app-side-target') &&
        (candidate.matches('table, [role="table"], [role="grid"], .erp-diagram-view-controls') || all(candidate, actions).length))
    })
    if (extra) {
      errors.push('内容区外另有未声明的工作区')
      break
    }
  }
  // 统计卡片常用普通按钮实现，不能只查 input。查表前成组的可选计数，保留行操作和图内选择。
  if (content) {
    const results = all(content, 'table, [role="table"], [role="grid"]')
    const card = 'button[aria-pressed], [role="button"][aria-pressed]'
    const isCountCard = (node) => node.matches(card) &&
      !node.closest('[data-graph-node], [role="figure"], .erp-connections__legend, .erp-diagram-view-controls') &&
      all(node, 'strong, b, [role="progressbar"]').some((label) => /\d/u.test(label.textContent) || label.hasAttribute('aria-valuenow'))
    const cards = inContent.filter(isCountCard)
    if (cards.some((node) => cards.some((other) => other !== node && other.parentElement === node.parentElement) &&
      results.some((table) => node.compareDocumentPosition(table) === Node.DOCUMENT_POSITION_FOLLOWING))) {
      errors.push('正文筛选卡片')
    }
  }
  if (mode && document.documentElement.dataset.erpTheme !== mode) errors.push('主题未生效')
  if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('页面横向溢出')
  const expected = parseFloat(getComputedStyle(root).getPropertyValue('--erp-page-gap'))
  const gaps = panels.slice(1).map((node, i) => node.getBoundingClientRect().top - panels[i].getBoundingClientRect().bottom)
  if (!(expected > 0) || gaps.some((gap) => Math.abs(gap - expected) > 1)) errors.push('间距不一致')
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--erp-surface-bg)'
  root.append(probe)
  const surface = getComputedStyle(probe).backgroundColor
  probe.remove()
  if (surface === 'rgba(0, 0, 0, 0)') errors.push('缺少主题底色')
  for (const [index, panel] of panels.entries()) {
    const style = getComputedStyle(panel)
    const parts = [...panel.children].filter((child) => visible(child) && !child.matches('[role="slider"]'))
    const columns = kind(panel) === 'content' && panel.matches('.app-split-layout, [data-workbench-columns]') &&
      parts.length >= 2 && parts.every((child) =>
        getComputedStyle(child).backgroundColor === surface ||
        [...child.children].some((part) => visible(part) && getComputedStyle(part).backgroundColor === surface))
    if (style.backgroundColor !== surface && !columns) errors.push('分区底色')
    if (kind(panel) === 'operations') {
      const controls = all(panel, actions)
      if (controls.length === 1 && controls[0].matches('a')) errors.push('链接独占操作区')
      if (!panel.textContent.trim() && !controls.length) errors.push('空操作区')
    }
    for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
      if (panels.slice(0, index).some((other) => parent.contains(other)) && getComputedStyle(parent).backgroundColor === surface) {
        errors.push('操作和正文共用外框')
        break
      }
      if (parent === root) break
    }
  }
  return { kinds, gaps, errors, reading: Boolean(reading), empty: Boolean(empty) }
}
