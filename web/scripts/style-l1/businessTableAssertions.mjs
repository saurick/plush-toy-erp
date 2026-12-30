import assert from 'node:assert/strict'
import path from 'node:path'
import { expect } from 'playwright/test'
import { isBusinessActionColumn, isBusinessCommandCell } from '../../src/erp/utils/businessMainTableColumns.mjs'

export async function assertTableTopCorners(table) {
  const headers = table.locator('thead > tr:first-child > th')
  await expect(headers.first()).toHaveCSS('border-top-left-radius', '10px')
  await expect(headers.last()).toHaveCSS('border-top-right-radius', '10px')
  await expect(headers.first()).toHaveCSS('border-top-right-radius', '0px')
  await expect(headers.last()).toHaveCSS('border-top-left-radius', '0px')
}

// 对照工作概览的销售订单汇总，独立量取实际单元格。图片行允许自然增高。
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
  return { label, ...metrics }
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

// 同一工作区可能同时挂载多张主表。逐表核验，包括弹窗里的主表，排除明细子表及吸顶副本。
export async function checkRenderedBusinessTables(page, scenarioName) {
  const tables = await page.locator('.erp-business-data-table-card:visible').evaluateAll((cards) =>
    cards.map((card) => {
      const own = (node) => node.closest('.erp-business-data-table-card') === card &&
        !node.closest('[data-table-sticky-header], .ant-table-expanded-row') &&
        !node.parentElement.closest('td, th') && node.getClientRects().length
      const headers = [...card.querySelectorAll('.ant-table-thead th')].filter(own)
        .map((node) => node.textContent.trim())
      const cells = []
      for (const cell of card.querySelectorAll('.ant-table-tbody > tr[data-row-key] > td')) {
        if (!own(cell)) continue
        const controls = [...cell.querySelectorAll('button, a[href], [role="button"]')]
          .filter((node) => node.getClientRects().length && !node.parentElement.closest('button, a[href], [role="button"]'))
          // 图片预览和复制属于字段本身，不能把它们算作办理命令。
          .filter((node) => !node.matches('.erp-product-gallery__trigger, .erp-business-copy-button'))
        if (!controls.length) continue
        const content = cell.cloneNode(true)
        content.querySelectorAll('button, a[href], [role="button"]').forEach((node) => node.remove())
        cells.push({
          index: cell.cellIndex,
          commands: controls.map((node) => node.innerText.trim() || node.getAttribute('aria-label') || ''),
          hasData: Boolean(content.textContent.trim() || content.querySelector('img, input')),
          marked: controls.some((node) => node.matches('[data-business-action-key], [data-business-action-role]')),
          hasButton: controls.some((node) => node.matches('button:not(.ant-btn-link, .ant-btn-text)') && node.innerText.trim()),
        })
      }
      // 只查同一主区的后续正文。分页、提示、弹层、表内展开及左右分栏不属于下挂的办理区。
      const layout = card.closest('.erp-business-page-layout')
      const box = card.getBoundingClientRect()
      const stacked = layout && [...layout.querySelectorAll('table, form, [role="tablist"], [data-business-form-page]')].some((node) => {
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
      return { headers, cells, stacked, missingSize }
    })
  )
  for (const [index, { headers, cells, stacked, missingSize }] of tables.entries()) {
    const name = `${scenarioName} 第 ${index + 1} 张业务主表`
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
