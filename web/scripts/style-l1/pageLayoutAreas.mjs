// 控制台和高保真整页共用。区域由页面语义和可见控件决定，不按路由或报告名豁免。
export const workbenchAreas = {
  title: '[data-workbench-area="title"], .erp-dev-page-header',
  operations: '[data-workbench-area="operations"], .erp-business-operation-panel',
  content: '[data-workbench-area="content"], .erp-business-data-table-card, .erp-dev-docs-shell, .erp-dev-skills__workspace',
}

// 传给 Playwright 在页面或原型所在 iframe 内执行，不依赖模块闭包。
export function measureWorkbenchAreas(root, { selectors, mode }) {
  const visible = (node) => node.getClientRects().length && node.offsetHeight &&
    getComputedStyle(node).visibility === 'visible' && !node.closest('[role="dialog"], [hidden]')
  const all = (parent, selector) => [...parent.querySelectorAll(selector)].filter(visible)
  const kind = (node) => Object.keys(selectors).find((key) => node.matches(selectors[key]))
  const nodes = all(root, Object.values(selectors).join(','))
  const panels = nodes.filter((node) => !nodes.some((other) => other !== node && other.contains(node)))
  const kinds = panels.map(kind)
  const errors = []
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
