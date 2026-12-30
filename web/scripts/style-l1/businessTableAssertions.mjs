import assert from 'node:assert/strict'
import path from 'node:path'
import { expect } from 'playwright/test'
import { readButtonGroupSpacing } from './buttonSpacingAssertions.mjs'
import { isBusinessActionColumn, isBusinessCommandCell } from '../../src/erp/utils/businessMainTableColumns.mjs'

export async function assertTableTopCorners(table) {
  const headers = table.locator('thead > tr:first-child > th')
  await expect(headers.first()).toHaveCSS('border-top-left-radius', '10px')
  await expect(headers.last()).toHaveCSS('border-top-right-radius', '10px')
  await expect(headers.first()).toHaveCSS('border-top-right-radius', '0px')
  await expect(headers.last()).toHaveCSS('border-top-left-radius', '0px')
}

// 对照业务汇总的销售订单汇总，独立量取实际单元格。图片行允许自然增高。
export async function assertCompactGridSurface(table, outputDir, name) {
  await assertTableTopCorners(table)
  const head = table.locator('thead th').first()
  const row = table.locator('tbody tr:not(.ant-table-measure-row)').first()
  const edge = '1px solid rgb(188, 203, 194)'
  const cells = row.locator(':scope > :is(td, th)')
  await expect(head).toHaveCSS('border-inline-end', edge)
  await expect(head).toHaveCSS('border-bottom', edge)
  await expect(head).toHaveCSS('background-color', 'rgb(247, 249, 248)')
  await expect(head).toHaveCSS('font-size', '12px')
  await expect(head).toHaveCSS('font-weight', '650')
  await expect(head).toHaveCSS('height', '40px')
  await expect(head).toHaveCSS('padding', '4px 11px')
  for (const index of [0, 1]) {
    const cell = cells.nth(index)
    await expect(cell).toHaveCSS('font-size', '13px')
    await expect(cell).toHaveCSS('font-weight', '400')
    await expect(cell).toHaveCSS('line-height', '19.5px')
    await expect(cell).toHaveCSS('padding', '4px 11px')
    await expect(cell).toHaveCSS('text-align', 'left')
    await expect(cell).toHaveCSS('vertical-align', 'middle')
    await expect(cell).toHaveCSS('border-bottom', '1px solid rgb(220, 228, 223)')
    await expect(cell).toHaveCSS('box-shadow', 'rgb(220, 228, 223) -1px 0px 0px 0px inset')
  }
  await cells.first().hover()
  await expect.poll(() => cells.first().evaluate((cell) => {
    const bg = getComputedStyle(cell).backgroundColor
    return bg === 'rgba(0, 0, 0, 0)' ? getComputedStyle(cell.parentElement).backgroundColor : bg
  })).toBe('rgb(247, 249, 248)')
  const page = table.page()
  await page.mouse.move(1, 1)
  const { x, y } = await head.boundingBox()
  const shot = await page.screenshot({
    path: path.join(outputDir, `${name}-grid.png`),
    animations: 'disabled',
    clip: { x, y, width: 1000, height: 185 },
  })
  // 同样的外阴影声明可能被相邻行遮挡，直接量取首列表头留白处的实际颜色。
  const thickness = await page.evaluate(async (png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const scale = image.width / 1000
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 10 * scale
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, -5 * scale, -35 * scale)
    const { data } = ctx.getImageData(0, 0, 1, canvas.height)
    let pixels = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 188 && data[i + 1] === 203 && data[i + 2] === 194) pixels++
    }
    return pixels / scale
  }, shot.toString('base64'))
  assert.equal(thickness, 2, `${name} 表头下沿应完整显示 2 CSS px`)
}

// 从可见操作行反查外框，不能只检查已经标记留白的容器。
export async function readToolbarInsets(root) {
  const selector = [
    '[data-toolbar-surface]', '[data-workbench-area="operations"]', '[data-demo-workbench-area="operations"]',
    '.erp-business-operation-panel__command', '.erp-business-operation-panel__selection',
    '.erp-business-selection-action-bar__row', '.erp-business-operation-panel__summary',
    '.erp-statistics-toolbar', '.erp-template-guide__toolbar', '.erp-permission-checklist-toolbar',
    '.erp-role-center-detail__head', '.erp-role-effective-access__operations',
  ].join(',')
  return root.locator(selector).evaluateAll((nodes) => {
    const errors = []
    const measurements = []
    const sides = ['Top', 'Right', 'Bottom', 'Left']
    const expected = [6, 12, 6, 12]
    const visible = (node) => {
      const box = node.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden'
    }
    const pixels = (value) => parseFloat(value) || 0
    const padding = (node) => {
      const style = getComputedStyle(node)
      return sides.map((side) => pixels(style['padding' + side]))
    }
    const inner = (node) => {
      const rect = node.getBoundingClientRect()
      const css = getComputedStyle(node)
      return [rect.top + pixels(css.borderTopWidth), rect.right - pixels(css.borderRightWidth),
        rect.bottom - pixels(css.borderBottomWidth), rect.left + pixels(css.borderLeftWidth)]
    }
    for (const node of nodes.filter(visible)) {
      const area = node.className || node.getAttribute('data-workbench-area') || '操作区'
      const embedded = node.matches('.erp-business-selection-action-bar--embedded .erp-business-selection-action-bar__row')
      const surface = embedded ? node.parentElement.closest('[data-toolbar-surface]') : node
      // 表单正文和弹窗记录使用所在内容区的留白，独立列表仍由操作面负责。
      if (!surface && node.closest('.erp-business-form-section, [role="dialog"]') && !node.closest('.erp-business-operation-panel')) continue
      if (!surface?.hasAttribute('data-toolbar-surface')) {
        errors.push(area + ' 未使用共享留白')
        continue
      }
      const inset = padding(surface)
      if (inset.some((size, i) => size !== expected[i])) errors.push(area + ' 内边距异常 ' + inset)
      if (surface.parentElement?.closest('[data-toolbar-surface]')) errors.push(area + ' 操作区重复缩进')
      const edges = inner(surface)
      // 卡片正文、挂载点和焦点容器都可能额外缩进。多行共用外框时只量首尾外沿。
      const panel = surface.closest('.erp-business-operation-panel, .erp-business-selection-action-bar.ant-card')
      if (panel && surface.matches('.erp-business-operation-panel__command, .erp-business-operation-panel__summary, .erp-business-operation-panel__selection, .erp-business-selection-action-bar__row')) {
        const frame = inner(panel)
        edges[1] = frame[1]
        edges[3] = frame[3]
      }
      // 行内按钮组只占内容宽度，外框到整行的距离由最外层分组决定。
      const groups = embedded ? [node] : [...surface.querySelectorAll('[data-toolbar-groups], .erp-progress-controls')]
        .filter((group) => visible(group) && (group.matches('.erp-progress-controls') ||
          !surface.contains(group.parentElement.closest('[data-toolbar-group], [data-toolbar-groups]'))))
      if (!groups.length) groups.push(surface)
      for (const group of groups) {
        const bounds = inner(group)
        const pad = padding(group)
        if (group !== surface && pad.some(Boolean)) errors.push(area + ' 内层分组额外留白')
        const actual = bounds.map((n, i) => (n - edges[i]) * (i === 1 || i === 2 ? -1 : 1) + pad[i])
        for (let child = group; child !== surface; child = child.parentElement) {
          const siblings = [...child.parentElement.children].filter(visible)
          if (siblings[0] !== child) actual[0] = null
          if (siblings.at(-1) !== child) actual[2] = null
        }
        measurements.push({ area, actual })
        actual.forEach((value, i) => {
          if (value !== null && Math.abs(value - expected[i]) > 1) {
            errors.push(area + ' ' + '上右下左'[i] + '留白实测 ' + value + 'px，应为 ' + expected[i] + 'px')
          }
        })
      }
    }
    return { measurements, errors }
  })
}

export async function checkToolbarInsets(page, label) {
  const { errors } = await readToolbarInsets(page)
  assert.deepEqual(errors, [], `${label} 操作区留白`)
}

// 独立页面使用真实盒模型。相邻操作面合规不能掩盖当前行缺失或重复的留白。
export async function verifyToolbarInsetGuards(page) {
  const fixture = await page.context().newPage()
  try {
    const row = `<div class="erp-business-selection-action-bar--embedded">
      <div class="erp-business-selection-action-bar__row">当前操作</div></div>`
    const selection = `<section class="erp-business-operation-panel"><div data-toolbar-surface
      class="erp-business-operation-panel__selection"><div id="host">${row}</div></div></section>`
    const workbench = '<div data-workbench-area="operations" data-toolbar-surface><div data-toolbar-groups>查询</div></div>'
    const measure = async (html, css = '') => {
      await fixture.setContent(`<style>[data-toolbar-surface] { padding: 6px 12px }
        [data-workbench-area], .erp-business-operation-panel { border: 1px solid }
        .erp-business-operation-panel__selection { border-top: 1px solid } ${css}</style>${workbench}${html}`)
      return readToolbarInsets(fixture)
    }
    const valid = await measure(selection)
    assert.deepEqual(valid.errors, [])
    assert.deepEqual(valid.measurements.map(({ actual }) => actual), Array(3).fill([6, 12, 6, 12]))
    const cases = [
      ['嵌入行缺外框', `<div>${row}</div>`, '', '未使用共享留白'],
      ['内层重复留白', selection, '#host { padding: 6px 12px }', '左留白'],
      ['按钮侧贴边', selection, '#host { margin-right: -12px }', '右留白'],
      ['顶部贴边', selection, '#host { margin-top: -6px }', '上留白'],
      ['底部额外留白', selection, '#host { padding-bottom: 6px }', '下留白'],
      ['卡片重复缩进', selection, 'section { padding-inline: 12px }', '左留白'],
      ['控制台分组偏移', selection, '[data-toolbar-groups] { transform: translateX(-12px) }', '左留白'],
    ]
    for (const [label, html, css, message] of cases) {
      const { errors } = await measure(html, css)
      assert(errors.some((error) => error.includes(message)), label + ' 应被拦截')
    }
    return { valid: valid.measurements, rejected: cases.map(([label]) => label) }
  } finally {
    await fixture.close()
  }
}

// 同时检查列表、控制台和嵌套分区，只比较同一行容器的直接分组。
export async function checkToolbarGroups(page, label) {
  await checkToolbarInsets(page, label)
  const failures = await page.locator('[data-toolbar-groups]').evaluateAll((bars) => bars.flatMap((bar) => {
    const bounds = bar.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return []
    const children = [...bar.children].flatMap((item) =>
      item.hasAttribute('data-toolbar-host') ? [...item.children] : [item])
    const groups = children.map((item) => ({ item, box: item.getBoundingClientRect() }))
      .filter(({ box }) => box.width && box.height)
    const errors = []
    for (const [index, { item, box }] of groups.entries()) {
      const name = item.dataset.toolbarGroup || item.className || item.tagName
      if (box.left < bounds.left - 1 || box.right > bounds.right + 1) errors.push(`${name} 超出操作区`)
      if (groups.slice(index + 1).some(({ box: peer }) =>
        Math.min(box.right, peer.right) - Math.max(box.left, peer.left) > 1 &&
        Math.min(box.bottom, peer.bottom) - Math.max(box.top, peer.top) > 1
      )) errors.push(`${name} 与其他组重叠`)
      if (!item.hasAttribute('data-toolbar-divider')) continue
      const mid = box.top + box.height / 2
      if (!groups.some(({ box: peer }) => peer.right < box.left && peer.top <= mid && mid <= peer.bottom)) {
        errors.push(`${name} 行首残留分隔线`)
      }
    }
    return errors
  }))
  assert.deepEqual(failures, [], `${label} 操作区分组`)
}

// 以实际盒子判定，不能用组件自身的换行标记证明排版正确。
export async function checkBusinessToolbarWrapping(page, label) {
  await checkToolbarGroups(page, label)
  const failures = await page.locator('.erp-business-operation-panel__command').evaluateAll((bars) => bars.flatMap((bar) => {
    const style = getComputedStyle(bar)
    const box = bar.getBoundingClientRect()
    if (!box.width || style.flexDirection !== 'row') return []
    const available = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const gap = parseFloat(style.columnGap)
    const part = (name) => bar.querySelector(`.erp-business-operation-panel__${name}`)
    const tools = part('toolbar')
    const rect = tools?.getBoundingClientRect()
    if (!rect?.width) return []
    const source = tools.previousElementSibling
    const before = source?.matches('button') && source.getBoundingClientRect()
    if (before?.width && before.bottom <= rect.top && before.width + gap + rect.width <= available) {
      return ['数据来源和列表工具可以同排却被拆开']
    }
    const quick = part('quick')?.getBoundingClientRect()
    const search = part('search')
    const input = search?.getBoundingClientRect()
    // 搜索吸收本行余量。工具另起一行时允许行尾留白，同排时量到最后一个可见按钮。
    if (input?.width && input.top < rect.bottom && input.bottom > rect.top) {
      const buttons = [...tools.querySelectorAll('button')]
        .filter((button) => getComputedStyle(button).visibility === 'visible')
        .map((button) => button.getBoundingClientRect()).filter((button) => button.width && button.height)
      if (buttons.length && buttons.every((button) => button.top < input.bottom && button.bottom > input.top)) {
        const right = Math.max(...buttons.map((button) => button.right))
        const end = box.right - (parseFloat(style.borderRightWidth) || 0) - parseFloat(style.paddingRight)
        if (Math.abs(end - right) > 1) return [`同排末个工具按钮距内容右沿 ${end - right}px`]
      }
      const quickMargin = quick?.width ? parseFloat(getComputedStyle(part('quick')).marginInlineEnd) || 0 : 0
      if (quick?.width && quick.top >= input.bottom && input.width - parseFloat(getComputedStyle(search).flexBasis) >= quick.width + quickMargin + gap) {
        return ['可同行的快捷筛选被强制换行']
      }
    }
    if (!quick?.width || !input?.width || quick.bottom <= input.top || quick.top >= input.bottom || rect.top < input.bottom) return []
    // 查询同行、工具另排时，检查移走快捷组和收缩搜索框能否容纳整个工具组。
    const released = quick.width + gap + input.width - parseFloat(getComputedStyle(search).flexBasis)
    const needed = rect.width + gap + (before?.width && before.top >= input.bottom ? before.width + gap : 0)
    return released >= needed ? ['快捷筛选应整组下移，列表工具可以留在查询行'] : []
  }))
  assert.equal(failures.length, 0, `${label} ${failures.join('、')}`)
}

export async function assertBusinessToolbarSpacing(page, label) {
  await checkBusinessToolbarWrapping(page, label)
  const groups = await readButtonGroupSpacing(page)
  assert.deepEqual(groups.errors, [], `${label} 同组按钮间距`)
  const rows = await page.locator('.erp-business-operation-panel__toolbar:visible').evaluateAll((toolbars) => {
    // 横滚按钮按需出现。量同排可见按钮的边缘，不能只量预留宽度的容器。
    const gap = (left, right, parent) => {
      const a = left?.getBoundingClientRect()
      const b = right?.getBoundingClientRect()
      if (!a || !b || a.bottom <= b.top || b.bottom <= a.top) return null
      return { actual: b.left - a.right, expected: parseFloat(getComputedStyle(parent).columnGap) }
    }
    return toolbars.map((tools) => {
      const buttons = (group) => [...tools.querySelectorAll(`.erp-business-operation-panel__${group} button`)]
        .filter((button) => button.getBoundingClientRect().width > 0)
      const actions = buttons('actions')
      const previous = tools.previousElementSibling
      const command = tools.closest('.erp-business-operation-panel__command')
      return {
        sourceGap: previous?.matches('button') ? gap(previous, actions[0], command) : null,
        primaryGap: gap(actions.at(-1), buttons('primary')[0], tools),
      }
    })
  })
  for (const { sourceGap, primaryGap } of rows) {
    for (const [pair, spacing] of [['数据来源与列表工具', sourceGap], ['列表工具与主操作', primaryGap]]) {
      if (spacing) assert.ok(Math.abs(spacing.actual - spacing.expected) <= 1, `${label} ${pair}应保持同排标准间距 ${JSON.stringify(spacing)}`)
    }
  }
  return rows
}

export async function assertBusinessListSurfaceSpacing(page, label, { tableView = true } = {}) {
  const metrics = await page.locator('.erp-admin-outlet').first().evaluate((root) => {
    const visible = (node) => node.getBoundingClientRect().height > 1
    const toolbar = [...root.querySelectorAll('.erp-business-operation-panel')].find(visible)
    const surface = [...root.querySelectorAll('.erp-business-view-surface, .erp-business-data-table-card, .erp-business-visual-frame')].find(visible)
    if (!toolbar || !surface) return { found: false }
    const toolbarBox = toolbar.getBoundingClientRect()
    const surfaceBox = surface.getBoundingClientRect()
    const table = [...root.querySelectorAll('.erp-business-data-table-card')].find(visible)
    return {
      found: true,
      expected: Number.parseFloat(getComputedStyle(toolbar).getPropertyValue('--erp-page-gap')),
      actual: surfaceBox.top - toolbarBox.bottom,
      tableGap: table ? table.getBoundingClientRect().top - toolbarBox.bottom : null,
      toolbar: toolbarBox.toJSON(),
      surface: surfaceBox.toJSON(),
    }
  })
  assert.equal(metrics.found, true, `${label}: 应有真实工具栏和列表内容`)
  assert.ok(Math.abs(metrics.actual - metrics.expected) <= 1, `${label}: 工具栏与内容只保留一份全局间距: ${JSON.stringify(metrics)}`)
  if (tableView) {
    assert.notEqual(metrics.tableGap, null, `${label}: 应有真实列表表格`)
    assert.ok(Math.abs(metrics.tableGap - metrics.expected) <= 1, `${label}: 嵌套表格不能遗漏或重复间距: ${JSON.stringify(metrics)}`)
  }
  return { label, ...metrics, toolbars: await assertBusinessToolbarSpacing(page, label) }
}

export async function assertTableSemanticAlignment(
  scope,
  { scenarioName, expected, tableSelector = '.app-table' }
) {
  const evidence = await scope.evaluate(
    (root, { expectedTitles, tableSelector }) => {
      const visible = (node) => node.getBoundingClientRect().height > 1
      const normalize = (value) =>
        String(value || '')
          .replace(/\s+/g, ' ')
          .trim()
      const table = [...root.querySelectorAll(tableSelector)].find(
        (candidate) =>
          visible(candidate) &&
          [
            ...candidate.querySelectorAll(
              '.ant-table-tbody > tr.ant-table-row'
            ),
          ].some(visible)
      )
      if (!table) return { tableFound: false, columns: [] }

      const headers = [
        ...table.querySelectorAll('.ant-table-thead > tr > th'),
      ].filter(visible)
      const row = [
        ...table.querySelectorAll('.ant-table-tbody > tr.ant-table-row'),
      ].find(visible)
      const cells = [...(row?.children || [])].filter(
        (cell) => cell.tagName === 'TD'
      )

      return {
        tableFound: true,
        columns: expectedTitles.map((title) => {
          const index = headers.findIndex(
            (header) => normalize(header.textContent) === title
          )
          const header = headers[index]
          const cell = cells[index]
          return {
            title,
            found: Boolean(header && cell),
            headerAlign: header ? getComputedStyle(header).textAlign : null,
            headerVertical: header
              ? getComputedStyle(header).verticalAlign
              : null,
            bodyAlign: cell ? getComputedStyle(cell).textAlign : null,
            bodyVertical: cell ? getComputedStyle(cell).verticalAlign : null,
          }
        }),
      }
    },
    { expectedTitles: Object.keys(expected), tableSelector }
  )

  assert(
    evidence.tableFound,
    `${scenarioName} 未找到可检查的业务表格: ${JSON.stringify(evidence)}`
  )
  for (const column of evidence.columns) {
    assert(
      column.found,
      `${scenarioName} 未找到表格列 ${column.title}: ${JSON.stringify(evidence)}`
    )
    assert.equal(
      column.headerAlign,
      expected[column.title],
      `${scenarioName} ${column.title} 表头应沿对应字段对齐`
    )
    assert.equal(
      column.headerVertical,
      'middle',
      `${scenarioName} ${column.title} 表头应垂直居中`
    )
    assert.equal(
      column.bodyAlign,
      expected[column.title],
      `${scenarioName} ${column.title} 正文对齐不符合字段语义`
    )
    assert.equal(
      column.bodyVertical,
      'middle',
      `${scenarioName} ${column.title} 正文应垂直居中`
    )
  }
}

export async function assertTableHeaderControlsFit(
  page,
  { scenarioName, tableSelector = '.app-table' }
) {
  const controls = await page.locator(tableSelector).evaluateAll((tables) =>
    tables.flatMap((table) =>
      [...table.querySelectorAll('thead th')].flatMap((cell) => {
        const outer = cell.getBoundingClientRect()
        if (outer.height < 1) return []
        return [...cell.querySelectorAll('.ant-table-column-sorter')].map(
          (control) => {
            const inner = control.getBoundingClientRect()
            return {
              header:
                cell.querySelector('.erp-module-column-header-text')
                  ?.textContent || cell.textContent,
              control: control.getAttribute('aria-label') || '排序图标',
              width: inner.width,
              height: inner.height,
              gaps: [
                inner.left - outer.left,
                outer.right - inner.right,
                inner.top - outer.top,
                outer.bottom - inner.bottom,
              ],
            }
          }
        )
      })
    )
  )
  assert.deepEqual(
    controls.filter(
      (control) =>
        control.width < 1 ||
        control.height < 1 ||
        control.gaps.some((gap) => gap < -1)
    ),
    [],
    `${scenarioName} 表头按钮应完整位于所属单元格内，不能越界或被相邻列遮挡`
  )
  const headers = await page.locator(tableSelector).evaluateAll((tables) =>
    tables.flatMap((table) =>
      [...table.querySelectorAll('thead:not([aria-hidden="true"]) th')]
        .filter((cell) => cell.getBoundingClientRect().height > 1)
        .map((cell) => {
          const style = getComputedStyle(cell)
          const label = cell.querySelector(
            '.erp-module-column-header-text, .ant-table-column-title'
          )
          const sorter = cell.querySelector('.ant-table-column-sorter')
          return {
            label: cell.textContent,
            height: cell.getBoundingClientRect().height,
            split: cell.nextElementSibling
              ? Number.parseFloat(style.borderInlineEndWidth) >= 1 &&
                style.borderInlineEndStyle === 'solid' &&
                style.borderInlineEndColor !== style.backgroundColor
              : true,
            clipped: label ? label.scrollWidth > label.clientWidth + 1 : false,
            sorterGap:
              label && sorter
                ? sorter.getBoundingClientRect().left -
                  label.getBoundingClientRect().right
                : null,
          }
        })
    )
  )
  assert(headers.length > 0, `${scenarioName} 应有可读表头`)
  assert.deepEqual(
    headers.filter(
      (header) =>
        !header.split ||
        header.clipped ||
        header.height < 39 ||
        (header.sorterGap !== null &&
          (header.sorterGap < 3 || header.sorterGap > 8))
    ),
    [],
    `${scenarioName} 字段边界应清楚，列名完整显示，排序紧邻所属列名`
  )
}

// 路由分栏与详情面板分别计数。独立面板也可能通过 Portal 挂在页面外。
export async function checkPageTabHierarchy(page, scenarioName) {
  const conflicts = await page.locator('.erp-admin-content, .app-panel-content').evaluateAll((roots) => {
    const result = []
    for (const root of roots) {
      const groups = new Map()
      const strips = root.querySelectorAll(
        '.erp-navigation-tabs[role="tablist"], .ant-tabs:not(.ant-tabs-card) > .ant-tabs-nav[role="tablist"]'
      )
      for (const strip of strips) {
        if (strip.closest('[hidden]')) continue
        if (strip.closest('.erp-admin-content, .app-panel-content, [role="dialog"], .ant-drawer, .ant-modal') !== root) continue
        const view = strip.ownerDocument.defaultView
        const rect = strip.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0 || rect.left >= view.innerWidth ||
          rect.top >= view.innerHeight || rect.right <= 0 || rect.bottom <= 0) continue
        if (strip.checkVisibility && !strip.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
        const pane = strip.closest('.app-panel-content, [data-erp-split-pane]') || root
        if (!groups.has(pane)) groups.set(pane, [])
        const label = strip.getAttribute('aria-label') ||
          [...strip.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim()).join(' / ')
        groups.get(pane).push(label || '未命名页签')
      }
      for (const [pane, labels] of groups) {
        const name = pane.matches('.app-panel-content') ? '详情面板' : pane.dataset.erpSplitPane || 'main'
        if (labels.length > 1) result.push({ pane: name, labels })
      }
    }
    return result
  })
  for (const { pane, labels } of conflicts) {
    assert.fail(`${scenarioName} 业务页面 ${pane} 只允许一排下划线主导航，实际 ${labels.length} 排（${labels.join('、')}）`)
  }
}

// 同一工作区可能同时挂载多张主表。逐表核验，包括弹窗里的主表，排除明细子表及吸顶副本。
export async function checkRenderedBusinessTables(page, scenarioName) {
  const tables = await page.locator('.erp-business-data-table-card:visible, [data-business-record-table]:visible').evaluateAll((cards) =>
    cards.map((card) => {
      const standalone = card.hasAttribute('data-business-record-table')
      const own = (node) => node.closest('.erp-business-data-table-card, [data-business-record-table]') === card &&
        !node.closest('[data-table-sticky-header], .ant-table-expanded-row') &&
        !node.parentElement.closest('td, th') && node.getClientRects().length
      const headers = [...card.querySelectorAll(standalone ? 'thead th' : '.ant-table-thead th')].filter((node) => own(node) || (standalone && !node.closest('[data-table-sticky-header]')))
        .map((node) => node.textContent.trim())
      const cells = []
      for (const cell of card.querySelectorAll(standalone ? 'tbody > tr > td' : '.ant-table-tbody > tr[data-row-key] > td')) {
        if (!own(cell)) continue
        const controls = [...cell.querySelectorAll('button, a[href], [role="button"], [role="link"]')]
          .filter((node) => node.getClientRects().length)
          .map((node) => ({
            interaction: node.dataset.businessCellInteraction,
            label: node.textContent.trim(),
            action: node.matches('[data-business-action-key], [data-business-action-role]'),
          }))
        if (controls.length) cells.push({ index: cell.cellIndex, controls })
      }
      // 只查同一主区的后续正文。分页、提示、弹层、表内展开及左右分栏不属于下挂的办理区。
      const layout = card.closest('.erp-business-page-layout')
      const box = card.getBoundingClientRect()
      const stacked = !standalone && layout && [...layout.querySelectorAll('table, form, [role="tablist"], [data-business-form-page]')].some((node) => {
        if (node.closest('.erp-business-page-layout') !== layout || card.contains(node) ||
            !(card.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) ||
            node.closest('[role="dialog"]') !== card.closest('[role="dialog"]')) return false
        const rect = node.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0 && rect.top >= box.bottom - 1 &&
          rect.left < box.right && rect.right > box.left
      })
      const pagers = [...card.querySelectorAll('.ant-pagination')].filter(own)
      const missingSize = card.dataset.tablePagination === 'enabled' &&
        Number(card.dataset.tableTotal || card.dataset.tableRows) > 0 &&
        (pagers.length !== 1 || ![...pagers[0].querySelectorAll('.ant-pagination-options-size-changer')].some(
          (select) => own(select) && getComputedStyle(select).visibility === 'visible'
        ))
      const surface = card.closest('.erp-progress-list-panel, .erp-business-data-table-card')
      const viewport = standalone ? card : card.querySelector('.ant-table-wrapper')
      const topGap = surface && viewport && viewport.getClientRects().length
        ? viewport.getBoundingClientRect().top - surface.getBoundingClientRect().top - surface.clientTop
        : 0
      const mixed = surface && [...surface.querySelectorAll('.ant-table-title, .app-table-scroll-top:not(:empty), .erp-business-selection-action-bar, [data-toolbar-surface]')]
        .some((item) => !item.closest('td, th, [role="dialog"]') && item.getClientRects().length)
      return { headers, cells, stacked, missingSize, topGap, mixed }
    })
  )
  for (const [index, { headers, cells, stacked, missingSize, topGap, mixed }] of tables.entries()) {
    const name = `${scenarioName} 第 ${index + 1} 张业务主表`
    assert(!mixed && Math.abs(topGap ?? 0) <= 1, `${name}表头前不能放操作或说明，实测上方留白 ${topGap}px`)
    assert(!missingSize, `${name}应显示每页条数选择，单页有记录时也要保留`)
    assert(!stacked, `${name}下方不能追加另一张表或办理区，请用整页、页签或分栏`)
    assert(headers.length > 0, `${name} 未找到业务主表表头`)
    for (const title of headers) {
      assert(!isBusinessActionColumn({ title }), `${name}不允许独立操作列「${title}」`)
    }
    for (const cell of cells) {
      assert(!isBusinessCommandCell(cell), `${name}第 ${cell.index + 1} 列「${headers[cell.index] || '未命名'}」的记录动作应放在上方操作区`)
    }
  }
  return tables.length
}

async function assertBusinessMainTableHasNoOperationColumn(page, { scenarioName }) {
  assert(await checkRenderedBusinessTables(page, scenarioName), `${scenarioName} 未找到业务主表`)
}

async function assertBusinessMainTableInitialSelectionEmpty(
  page,
  { scenarioName }
) {
  const metrics = await page.evaluate(() => {
    const tableCard = document.querySelector('.erp-business-data-table-card')
    const dataRows = Array.from(
      tableCard?.querySelectorAll('.ant-table-tbody > tr.ant-table-row') || []
    )
    const checkedInputs = Array.from(
      tableCard?.querySelectorAll('.ant-table-selection-column input') || []
    ).filter((input) => input.checked)
    const checkedWrappers = Array.from(
      tableCard?.querySelectorAll(
        '.ant-table-selection-column .ant-checkbox-wrapper-checked, .ant-table-selection-column .ant-radio-wrapper-checked'
      ) || []
    )
    const selectedRows = dataRows.filter((row) =>
      row.classList.contains('ant-table-row-selected')
    )
    const actionBars = Array.from(
      document.querySelectorAll('.erp-business-module-current-action')
    ).filter((node) => node.checkVisibility())
    const actionBar = actionBars[0]
    const buttons = actionBars.flatMap((bar) => [...bar.querySelectorAll('button')])
      .filter((button) => button.checkVisibility() && !button.disabled)
    const guide = '.erp-record-action-context > button.erp-record-action-summary'
    return {
      hasTable: Boolean(tableCard),
      dataRowCount: dataRows.length,
      checkedInputCount: checkedInputs.length,
      checkedWrapperCount: checkedWrappers.length,
      selectedRowCount: selectedRows.length,
      actionBarCount: actionBars.length,
      guideLabels: buttons.filter((button) => button.matches(guide)).map((button) => button.getAttribute('aria-label')),
      enabledActionButtonCount: buttons.filter((button) =>
        !button.matches(guide) && !button.classList.contains('erp-business-selection-action-bar__compact-more')
      ).length,
      actionText: actionBar?.textContent?.replace(/\s+/g, ' ').trim() || '',
      actionHasEmptyClass:
        actionBar?.classList.contains(
          'erp-business-selection-action-bar--empty'
        ) || false,
      actionHasActiveClass:
        actionBar?.classList.contains(
          'erp-business-selection-action-bar--active'
        ) || false,
    }
  })

  assert(
    metrics.hasTable && metrics.dataRowCount > 0,
    `${scenarioName} 业务主表应已有可检查的数据行: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.checkedInputCount,
    0,
    `${scenarioName} 初始进入不应默认勾选业务记录: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.checkedWrapperCount,
    0,
    `${scenarioName} 初始进入不应残留选中控件样式: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.selectedRowCount,
    0,
    `${scenarioName} 初始进入不应默认高亮业务记录: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.actionBarCount <= 1,
    `${scenarioName} 初始不应重复展示操作栏: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.actionHasActiveClass,
    false,
    `${scenarioName} 初始操作栏不应处于选中态: ${JSON.stringify(metrics)}`
  )
  // 操作说明可在未选单时查看，同时校验说明和实际记录操作都显示零项可用。
  assert(metrics.guideLabels.length <= 1, `${scenarioName} 操作说明不应重复`)
  for (const label of metrics.guideLabels) {
    assert.match(label, /^操作说明，0 \/ \d+ 可用$/u, `${scenarioName} 初始操作说明不应包含可用动作`)
  }
  assert.equal(
    metrics.enabledActionButtonCount,
    0,
    `${scenarioName} 初始记录操作按钮不可执行: ${JSON.stringify(metrics)}`
  )
  if (metrics.actionBarCount > 0) {
    assert(
      metrics.actionHasEmptyClass,
      `${scenarioName} 初始操作栏应为空选择态: ${JSON.stringify(metrics)}`
    )
    assert.match(
      metrics.actionText,
      /请选择一条记录/u,
      `${scenarioName} 初始操作栏应说明先选记录再操作`
    )
  }
}

async function assertBusinessMainTableSortableColumns(
  page,
  { scenarioName, unsortableHeaders = [] }
) {
  await assertTableHeaderControlsFit(page, { scenarioName })
  await page.mouse.move(0, 0)
  await page.waitForTimeout(220)
  const metrics = await page.evaluate(() => {
    const tableCard = document.querySelector('.erp-business-data-table-card')
    const headers = tableCard
      ? Array.from(tableCard.querySelectorAll('.ant-table-thead th')).map(
          (node) => ({
            text: String(node.textContent || '')
              .replace(/\s+/g, ' ')
              .trim(),
            isSelectionColumn: node.classList.contains(
              'ant-table-selection-column'
            ),
            isExpandColumn: node.classList.contains(
              'ant-table-row-expand-icon-cell'
            ),
            hasSelectionControl: Boolean(
              node.querySelector(
                '.ant-checkbox, .ant-radio, input[type="checkbox"], input[type="radio"]'
              )
            ),
            whiteSpace: window.getComputedStyle(node).whiteSpace,
            verticalAlign: window.getComputedStyle(node).verticalAlign,
            textAlign: window.getComputedStyle(node).textAlign,
            hasSorter: Boolean(
              node.querySelector(
                '.ant-table-column-sorters, .ant-table-column-sorter'
              )
            ),
            sorterAlignItems:
              node.querySelector('.ant-table-column-sorters') &&
              window.getComputedStyle(
                node.querySelector('.ant-table-column-sorters')
              ).alignItems,
          })
        )
      : []
    const columnHeaderTexts = tableCard
      ? Array.from(
          tableCard.querySelectorAll(
            '.ant-table-thead th .erp-module-column-header-text'
          )
        ).map((node) => {
          const style = window.getComputedStyle(node)
          const textRect = node.getBoundingClientRect()
          const cellRect = node.closest('th').getBoundingClientRect()
          const sorterRect = node
            .closest('.ant-table-column-sorters')
            ?.querySelector('.ant-table-column-sorter')
            ?.getBoundingClientRect()
          return {
            text: String(node.textContent || '')
              .replace(/\s+/g, ' ')
              .trim(),
            centerOffset:
              textRect.x + textRect.width / 2 - cellRect.x - cellRect.width / 2,
            clientWidth: node.clientWidth,
            scrollWidth: node.scrollWidth,
            textOverflow: style.textOverflow,
            overflow: style.overflow,
            whiteSpace: style.whiteSpace,
            sorterGap: sorterRect ? sorterRect.left - textRect.right : null,
            outsideCell:
              textRect.left < cellRect.left || textRect.right > cellRect.right,
          }
        })
      : []
    const ellipsisCells = tableCard
      ? Array.from(tableCard.querySelectorAll('.ant-table-cell-ellipsis')).map(
          (node) =>
            String(node.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
        )
      : []
    const currentAction = document.querySelector(
      '.erp-business-module-current-action:not([hidden])'
    )
    return {
      headers,
      columnHeaderTexts,
      ellipsisCells,
      hasCurrentAction: Boolean(currentAction),
    }
  })
  const selectionHeaders = metrics.headers.filter(
    (header) => header.isSelectionColumn
  )
  const selectionHeadersWithChoiceText = selectionHeaders.filter(
    (header) => header.text === '选择'
  )
  const skippedHeaders = new Set(unsortableHeaders)
  const sortableHeaders = metrics.headers.filter(
    (header) =>
      header.text &&
      !header.isSelectionColumn &&
      !header.isExpandColumn &&
      !skippedHeaders.has(header.text)
  )
  const missingSorters = sortableHeaders.filter((header) => !header.hasSorter)
  const unstableHeaders = sortableHeaders.filter(
    (header) =>
      header.whiteSpace !== 'nowrap' ||
      header.verticalAlign !== 'middle' ||
      !['left', 'right', 'center'].includes(header.textAlign)
  )
  const unstableSorters = sortableHeaders.filter(
    (header) => header.hasSorter && header.sorterAlignItems !== 'center'
  )
  const ellipsisHeaderTexts = metrics.columnHeaderTexts.filter(
    (node) =>
      node.text &&
      (node.textOverflow === 'ellipsis' ||
        node.overflow === 'hidden' ||
        node.scrollWidth > node.clientWidth + 1)
  )
  const wrappedHeaderTexts = metrics.columnHeaderTexts.filter(
    (node) => node.text && node.whiteSpace !== 'nowrap'
  )
  const overlappingHeaderTexts = metrics.columnHeaderTexts.filter(
    (node) =>
      node.outsideCell || (node.sorterGap !== null && node.sorterGap < 3)
  )

  assert(
    sortableHeaders.length > 0,
    `${scenarioName} 未找到可排序业务主表列: ${JSON.stringify(metrics)}`
  )
  if (metrics.hasCurrentAction) {
    assert(
      selectionHeaders.length > 0,
      `${scenarioName} 当前操作业务主表应保留选择列: ${JSON.stringify(metrics)}`
    )
    assert.deepEqual(
      selectionHeadersWithChoiceText,
      [],
      `${scenarioName} 选择控制列不应显示“选择”二字: ${JSON.stringify(metrics)}`
    )
  }
  assert.deepEqual(
    missingSorters,
    [],
    `${scenarioName} 业务主表数据列缺少排序入口: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    unstableHeaders,
    [],
    `${scenarioName} 业务主表表头应统一单行、垂直居中: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    unstableSorters,
    [],
    `${scenarioName} 业务主表排序控件应与标题垂直居中: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    wrappedHeaderTexts,
    [],
    `${scenarioName} 业务主表列标题文字应保持单行: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    overlappingHeaderTexts,
    [],
    `${scenarioName} 业务主表列名和排序应清楚分开且完整位于所属列内: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    ellipsisHeaderTexts,
    [],
    `${scenarioName} 业务主表列标题不应再省略或裁切: ${JSON.stringify(metrics)}`
  )
  assert.deepEqual(
    metrics.ellipsisCells,
    [],
    `${scenarioName} 业务主表数据列不应使用 AntD 省略单元格: ${JSON.stringify(metrics)}`
  )
}

async function assertBusinessHeaderHasNoSectionTitle(page, { scenarioName }) {
  const metrics = await page.evaluate(() => {
    const isVisible = (node) => {
      if (!(node instanceof HTMLElement)) return false
      const rect = node.getBoundingClientRect()
      const style = window.getComputedStyle(node)
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      )
    }
    const header = document.querySelector('.erp-business-page-header-card')
    const directSectionLabels = header
      ? Array.from(
          header.querySelectorAll(
            '.erp-business-page-header-card__main > div > .ant-typography'
          )
        )
          .filter(isVisible)
          .map((node) =>
            String(node.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
          )
      : []
    const forbiddenLabels = ['基础资料', '销售链路', '正式业务入口']
    const forbiddenLabelsInHeader = header
      ? Array.from(header.querySelectorAll('*'))
          .filter(
            (node) =>
              isVisible(node) &&
              node.children.length === 0 &&
              !node.closest('h1') &&
              forbiddenLabels.includes(
                String(node.textContent || '')
                  .replace(/\s+/g, ' ')
                  .trim()
              )
          )
          .map((node) =>
            String(node.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
          )
      : []

    return {
      hasHeader: Boolean(header),
      directSectionLabels,
      forbiddenLabelsInHeader,
    }
  })

  assert(
    metrics.hasHeader,
    `${scenarioName} 缺少业务页头部卡片: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.directSectionLabels.length,
    0,
    `${scenarioName} 业务页头部不应显示分组小标题: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.forbiddenLabelsInHeader.length,
    0,
    `${scenarioName} 业务页头部仍出现重复分组文案: ${JSON.stringify(metrics)}`
  )
}

async function assertBusinessHeaderCompact(page, { scenarioName }) {
  await page.locator('.erp-business-page-header-card').first().waitFor()
  const metrics = await page.evaluate(() => {
    const visible = (node) =>
      node.getBoundingClientRect().width > 0 &&
      node.getBoundingClientRect().height > 0
    const headers = [
      ...document.querySelectorAll('.erp-business-page-header-card'),
    ].filter(visible)
    const primary = headers.filter(
      (node) =>
        !node.classList.contains('erp-business-page-header-card--secondary')
    )
    return {
      primaryCount: primary.length,
      titles: headers.flatMap((node) =>
        [...node.querySelectorAll('h1')].map((title) => title.textContent)
      ),
      redundantStats: headers.reduce(
        (count, node) =>
          count +
          node.querySelectorAll(
            '.erp-business-module-stats, .erp-business-page-header-card__stat, .erp-business-page-header-card__summary'
          ).length,
        0
      ),
      headers: headers.map((node) => {
        const rect = node.getBoundingClientRect()
        return {
          left: rect.left,
          right: rect.right,
          height: rect.height,
          empty: !node.textContent.trim(),
        }
      }),
      viewportWidth: innerWidth,
      pageWidth: Math.max(
        document.body.scrollWidth,
        document.documentElement.scrollWidth
      ),
      pagination: [...document.querySelectorAll('.ant-pagination-total-text')]
        .filter(visible)
        .map((node) => node.textContent),
      hasTableRows: [
        ...document.querySelectorAll('.ant-table-tbody > tr.ant-table-row'),
      ].some(visible),
    }
  })
  assert.equal(
    metrics.primaryCount,
    1,
    `${scenarioName} 应仅显示一个主页面标题: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.titles.length,
    1,
    `${scenarioName} 不应重复显示模块与当前页标题: ${JSON.stringify(metrics)}`
  )
  assert.equal(
    metrics.redundantStats,
    0,
    `${scenarioName} 页头不应保留重复统计: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.headers.every(
      (item) =>
        !item.empty &&
        item.left >= -1 &&
        item.right <= metrics.viewportWidth + 1
    ),
    `${scenarioName} 页头应有内容且不溢出: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.pageWidth <= metrics.viewportWidth + 2,
    `${scenarioName} 页面不应横向溢出: ${JSON.stringify(metrics)}`
  )
  assert(
    !metrics.hasTableRows || metrics.pagination.length > 0,
    `${scenarioName} 有数据时应显示分页范围和查询总数: ${JSON.stringify(metrics)}`
  )
  assert(
    metrics.pagination.every((text) => /第.*条.*共.*条/u.test(text)),
    `${scenarioName} 分页应保留当前范围和查询总数: ${JSON.stringify(metrics)}`
  )
}

export {
  assertBusinessMainTableHasNoOperationColumn,
  assertBusinessMainTableInitialSelectionEmpty,
  assertBusinessMainTableSortableColumns,
  assertBusinessHeaderHasNoSectionTitle,
  assertBusinessHeaderCompact,
}
