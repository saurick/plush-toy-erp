import assert from 'node:assert/strict'

export async function openDateFilter(page, scope) {
  await scope.locator('.erp-filter-date-trigger').click()
  const dates = page.getByRole('dialog', { name: '选择日期范围', exact: true })
  await dates.waitFor()
  return dates
}

export async function waitForFilterPanelLayout(page, dialog) {
  const panel = await dialog.elementHandle()
  try {
    await page.waitForFunction((node) => {
      const popup = node.closest('.ant-popover')
      const box = popup?.getBoundingClientRect()
      return box?.width > 0 && box.height > 0
        && ![...popup.classList].some((name) => /^ant-.*-(?:appear|enter|leave)(?:-|$)/u.test(name))
        && getComputedStyle(popup).transform === 'none'
        && Math.abs(box.width - popup.offsetWidth) <= 1
        && Math.abs(box.height - popup.offsetHeight) <= 1
    }, panel)
  } finally {
    await panel.dispose()
  }
}

export async function assertDateFilterPanelFits(page, dates) {
  await waitForFilterPanelLayout(page, dates)
  const metrics = await dates.evaluate((node) => {
    const popup = node.closest('.ant-popover')
    const bounds = popup?.getBoundingClientRect()
    return {
      width: bounds?.width ?? 0,
      left: bounds?.left ?? -1,
      right: bounds?.right ?? Infinity,
      viewWidth: document.documentElement.clientWidth,
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
    }
  })
  assert(metrics.width > 0 && metrics.left >= -1 && metrics.right <= metrics.viewWidth + 1, `日期浮层留在视口内 ${JSON.stringify(metrics)}`)
  assert(metrics.scrollWidth <= metrics.clientWidth + 1, `日期面板无需横向滚动 ${JSON.stringify(metrics)}`)
}

export const dateFilterButton = (dates, label) => dates.getByRole('button', { name: label, exact: true })
export const visibleCalendarDays = (dates) => dates.locator('.erp-filter-date-days:visible').last().getByRole('button')

export async function manualDateInputs(dates) {
  const entry = dateFilterButton(dates, '输入日期')
  if (await entry.isVisible()) await entry.click()
  return {
    from: dates.getByRole('textbox', { name: '开始日期', exact: true }),
    to: dates.getByRole('textbox', { name: '结束日期', exact: true }),
  }
}

export async function applyDateFilter(dates, { from, to }) {
  const fields = await manualDateInputs(dates)
  await fields.from.fill(from)
  await fields.to.fill(to)
  await dateFilterButton(dates, '应用日期').click()
}
