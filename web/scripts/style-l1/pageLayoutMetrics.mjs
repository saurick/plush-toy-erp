import { readToolbarInsets } from './businessTableAssertions.mjs'
import { measureTableSpacing } from './pageLayoutTables.mjs'
import { readButtonSpacing } from './buttonSpacingAssertions.mjs'

export async function readPageMetrics(root, selectors, route) {
  const metrics = await root.evaluate(measurePageMetrics, selectors)
  const { tables, insets, errors } = await root.evaluate(measureTableSpacing, route)
  const areas = root.locator(`:is(${selectors.join(',')})`)
  const spacing = await readButtonSpacing(areas, route)
  const toolbars = await readToolbarInsets(root)
  return {
    ...metrics,
    tables,
    insets,
    buttons: spacing.buttons,
    toolbars: toolbars.measurements,
    errors: [...metrics.errors, ...errors, ...spacing.errors, ...toolbars.errors],
  }
}

// 在当前浏览器内比较实际盒模型。令牌取自根节点，防止页面局部覆写后与自身比较。
export function measurePageMetrics(root, selectors) {
  const errors = []
  const visible = (node) => node.offsetHeight > 0 && getComputedStyle(node).visibility === 'visible' && !node.closest('[role="dialog"]')
  const find = (selector) => [...root.querySelectorAll(selector)].find(visible)
  const [title, operations, content] = selectors.map(find)
  const workbench = root.matches('.erp-dev-workspace-page')
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  document.documentElement.append(probe)
  const px = (key) => {
    probe.style.paddingTop = `var(--erp-${key})`
    const value = parseFloat(getComputedStyle(probe).paddingTop)
    if (!(value > 0)) errors.push(`缺少尺寸变量 --erp-${key}`)
    return value
  }
  const outer = px('page-padding')
  const gap = px('page-gap')
  const block = px('panel-padding-block')
  const inline = px('panel-padding-inline')
  const cellBlock = px('table-cell-padding-block')
  const radius = px('business-card-radius')
  const control = px('business-control-height')
  const text = px('font-body')
  const topbar = px('topbar-height')
  probe.remove()
  const check = (value, expected, label, tolerance = 0.5) => {
    if (!(Math.abs(value - expected) <= tolerance)) errors.push(`${label} 实测 ${value}，应为 ${expected}`)
  }
  if (innerWidth >= 768) {
    check(outer, 8, '桌面外围')
    check(gap, 6, '独立分区间隔')
    check(block, 6, '面板上下留白')
    check(inline, 12, '面板左右留白')
    check(cellBlock, document.documentElement.dataset.erpDensity === 'compact' ? 4 : 9, '单元格上下留白')
  }
  const padding = (node, label, y, x, left = x) => {
    const style = getComputedStyle(node)
    const actual = ['Top', 'Right', 'Bottom', 'Left'].map((side) => parseFloat(style[`padding${side}`]))
    actual.forEach((n, i) => check(n, [y, x, y, left][i], `${label}内边距${'上右下左'[i]}`))
    return actual
  }
  const shell = workbench ? root : root.closest('.erp-admin-content')
  if (!shell || !title) throw new Error('缺少桌面工作区或页头')
  const page = padding(shell, '页面', outer, outer, workbench ? 0 : outer)
  const box = title.getBoundingClientRect()
  if (workbench) {
    const compactCanvas = innerWidth >= 768 && title.hasAttribute('data-compact-canvas')
    if (compactCanvas) {
      if (!operations?.hasAttribute('data-compact-canvas')) errors.push('缺少同规格画布操作区')
      check(box.height, 44, '紧凑画布页头')
      const bar = operations?.querySelector('.erp-workbench-toolbar')
      if (!bar) {
        errors.push('缺少紧凑画布工具栏')
      } else {
        const bounds = bar.getBoundingClientRect()
        const rows = bounds.width >= 1160 ? 1 : 2
        const items = [...bar.querySelectorAll('[role="tablist"], [role="radiogroup"], .erp-search-input, .erp-anchored-control-trigger, .erp-formula-ref')].filter(visible)
        const centers = new Set()
        for (const item of items) {
          const rect = item.getBoundingClientRect()
          const center = rect.top - bounds.top + rect.height / 2
          const index = Math.round((center - 18) / 44)
          check(center, 18 + index * 44, '画布工具行内居中', 1)
          centers.add(index)
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.bottom > bounds.bottom + 1) errors.push('画布控件越界')
        }
        if (bounds.width >= 630) check(centers.size, rows, '画布工具行数')
        check(operations.getBoundingClientRect().height, 2 * (block + 1) + centers.size * 36 + (centers.size - 1) * 8, '紧凑画布操作区')
        if ([bar, ...bar.children, ...items].some((node) => node.scrollWidth > node.clientWidth + 1)) errors.push('画布工具栏横向裁切')
      }
    }
    const nav = find('.erp-dev-workspace-nav')
    check(box.left - (nav?.getBoundingClientRect().right ?? 0), outer, '侧栏与页头距离', 1)
    check(root.getBoundingClientRect().right - box.right, outer, '页头右边距', 1)
    check(box.top - root.getBoundingClientRect().top, outer, '页头上边距', 1)
    check(parseFloat(getComputedStyle(root).fontSize), text, '正文字号')
    check(parseFloat(getComputedStyle(root).lineHeight), text * 1.5, '正文行高')
    padding(title, '页头', 0, inline)
    const views = title.querySelector('.erp-dev-workspace-tool-views')
    if (compactCanvas) {
      check(views?.getBoundingClientRect().height, 42, '紧凑画布页签条高度')
      if (views) check(parseFloat(getComputedStyle(views).borderBottomWidth), 1, '紧凑画布页签条底边')
    }
    for (const tab of title.querySelectorAll(".erp-dev-workspace-tool-views > [role='tab']")) {
      check(parseFloat(getComputedStyle(tab).minHeight), compactCanvas ? 41 : 45, '一级页签最小高度')
    }
    check(parseFloat(getComputedStyle(title).minHeight), compactCanvas ? 44 : topbar, '页头最小高度')
  } else {
    const body = title.querySelector(':scope > .ant-card-body')
    if (body) padding(body, '页头', block, inline)
  }
  const heading = title.querySelector('h1')
  if (heading) {
    check(parseFloat(getComputedStyle(heading).fontSize), 18, '标题字号')
    check(parseFloat(getComputedStyle(heading).lineHeight), 22.5, '标题行高')
  }
  const panels = []
  for (const [label, node] of [['页头', title], ['操作区', operations], ['正文', content]]) {
    if (!node) continue
    // 只让目录内部的面板缩进，承载分栏的整个外框仍需与页头对齐；未激活的 display:contents 侧栏容器无自身盒模型。
    const split = node.parentElement.closest('.app-split-layout:not([data-split-layout="inactive"]), .erp-design-document-shell')
    const rect = (split && root.contains(split) ? split : node).getBoundingClientRect()
    check(rect.right, box.right, `${label}右边缘`, 1)
    if (node.matches('.erp-role-center-content')) {
      const sidebar = node.closest('.erp-role-center-layout').querySelector('.erp-role-center-sidebar').getBoundingClientRect()
      check(sidebar.left, box.left, '岗位目录左边缘', 1)
      check(sidebar.top, rect.top, '岗位目录与正文顶部', 1)
      check(rect.left - sidebar.right, gap, '岗位目录与正文间距', 1)
    } else {
      check(rect.left, box.left, `${label}左边缘`, 1)
    }
    const style = getComputedStyle(node)
    if (workbench && [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft].some((value) => parseFloat(value) !== 0)) {
      errors.push(`${label}存在额外外边距 ${style.margin}`)
    }
    if (node.matches('.erp-dev-page-header, .erp-workbench-surface, .erp-business-operation-panel, .erp-business-page-header-card, .erp-business-data-table-card')) {
      check(parseFloat(style.borderTopLeftRadius), radius, `${label}圆角`)
    }
    if (node.matches('.erp-workbench-surface--flush, .erp-dev-integration__surface, .erp-dev-visualization__directory, .erp-business-operation-panel, .erp-business-data-table-card')) {
      padding(node, label, 0, 0)
    } else if (node.matches('.erp-workbench-surface, .erp-workbench-section')) {
      padding(node, label, block, inline)
    }
    panels.push({ padding: style.padding, radius: style.borderRadius })
  }
  const controls = new Set()
  const standardControls = [
    '[data-workbench-area="operations"] .erp-navigation-tabs--boxed > [role="tab"]',
    '[data-workbench-area="operations"] .erp-formula-ref',
    '[data-workbench-area="operations"] .erp-business-toolbar-button:not(.ant-btn-sm,.ant-btn-lg)',
    '.erp-dev-workspace-search__trigger',
    '.erp-search-input.ant-input-affix-wrapper',
    '.ant-select-single:not(.ant-select-sm,.ant-select-lg) .ant-select-selector',
    '.erp-workbench-toolbar__tools > .ant-btn-default:not(.ant-btn-sm,.ant-btn-lg)',
    '.erp-business-page-header-card .ant-btn-default:not(.ant-btn-sm,.ant-btn-lg)',
  ].join(',')
  for (const area of [title, operations]) {
    if (!area) continue
    for (const item of area.querySelectorAll(standardControls)) {
      if (!visible(item)) continue
      const { height } = item.getBoundingClientRect()
      const inWorkbenchOperations = Boolean(
        workbench &&
        area === operations &&
        item.closest('[data-workbench-area="operations"], [data-workbench-list]')
      )
      const expected = inWorkbenchOperations
        ? 36
        : item.matches('.erp-search-input')
          ? parseFloat(getComputedStyle(document.body).getPropertyValue('--erp-form-control-height'))
          : control
      check(height, expected, `${item.classList[0]}控件高度`, 1)
      controls.add(height)
    }
  }
  return { page, panels, controls: [...controls], errors }
}
