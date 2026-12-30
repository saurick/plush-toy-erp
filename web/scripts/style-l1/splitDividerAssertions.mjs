import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { assertReadingView } from './diagramViewControlsAssertions.mjs'

// 外框即使没有重叠，内部页面仍可能按整窗宽度排版。宽表只允许在自己的滚动区内溢出。
export async function expectSourceReflow(panel) {
  await expect.poll(() => panel.evaluate((node) => {
    const layout = node.closest('.app-side-layout')
    const source = layout.querySelector(':scope > .app-side-source')
    const page = source.querySelector('.erp-dev-workspace-page')
    const divider = layout.querySelector(':scope > .app-split-divider')
    const target = layout.querySelector(':scope > .app-side-target')
    const left = source.getBoundingClientRect()
    const right = target.getBoundingClientRect()
    return {
      columns: layout.dataset.splitLayout,
      adjacent: divider && left.right === divider.getBoundingClientRect().left && divider.getBoundingClientRect().right === right.left,
      sourceFits: source.clientWidth > 0 && source.scrollWidth <= source.clientWidth + 1,
      pageFits: page && Math.abs(page.getBoundingClientRect().width - left.width) <= 1 && page.scrollWidth <= page.clientWidth + 1,
      panelFits: right.width > 0 && right.right <= layout.getBoundingClientRect().right + 1,
    }
  })).toEqual({ columns: 'right', adjacent: true, sourceFits: true, pageFits: true, panelFits: true })
}

// 按可见栏宽校验实际结果。松手前两栏就要跟随指针，取消后恢复。
export async function verifyColumnDivider(page, target, { right = true, keep = false } = {}) {
  const label = right ? '调整记录详情宽度' : '调整流转记录列表宽度'
  const handle = page.getByRole('slider', { name: label, exact: true })
  await handle.scrollIntoViewIfNeeded()
  const width = async () => (await target.boundingBox()).width
  const initial = await width()
  const expected = await handle.evaluate((node, ratio) => {
    const available = node.parentElement.clientWidth - node.offsetWidth
    return Math.max(Number(node.ariaValueMin), Math.min(Number(node.ariaValueMax), Math.round(available * ratio)))
  }, right ? 0.35 : 0.55)
  assert.ok(Math.abs(initial - expected) <= 1, `${label}按列表和详情 ${right ? '65:35' : '55:45'} 分配，预期 ${expected}px，实测 ${initial}px`)
  const url = page.url()
  const drag = async (dx, cancel) => {
    const box = await handle.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + Math.min(60, box.height / 2)
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const delta of [dx / 2, dx]) {
      await page.mouse.move(x + delta, y, { steps: 3 })
      await expect(handle).toHaveAttribute('data-resizing', 'true')
      await expect.poll(width, { timeout: 1600 }).toBeCloseTo(initial + (right ? -delta : delta), 0)
      const grip = await handle.boundingBox()
      assert.ok(Math.abs(grip.x + grip.width / 2 - x - delta) <= 1, '拖动时分隔条紧贴指针')
    }
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(handle).not.toHaveAttribute('data-resizing', 'true')
  }
  const direction = right ? -1 : 1
  const room = Number(await handle.getAttribute('aria-valuemax')) - initial
  const distance = Math.min(48, Math.floor(room))
  assert.ok(distance >= 20)
  await drag(direction * distance, true)
  await expect.poll(width).toBeCloseTo(initial, 0)
  await drag(direction * distance, false)
  await expect.poll(width).toBeCloseTo(initial + distance, 0)
  await handle.press(right ? 'ArrowRight' : 'ArrowLeft')
  await expect.poll(width).toBeCloseTo(initial + distance - 20, 0)
  await handle.press('Home')
  await expect.poll(width).toBeCloseTo(right ? 350 : 430, 0)
  await handle.press('End')
  await expect.poll(width).toBeCloseTo(Number(await handle.getAttribute('aria-valuemax')), 0)
  await handle.dblclick()
  await expect.poll(width).toBeCloseTo(initial, 0)
  if (keep) {
    await handle.press(right ? 'ArrowLeft' : 'ArrowRight')
    await expect.poll(width).toBeCloseTo(initial + 20, 0)
  }
  assert.equal(page.url(), url)
  return initial
}

export async function verifyLegendDivider(page, drawing, { mermaid = false } = {}) {
  const grip = drawing.getByRole('slider', { name: '调整图例宽度', exact: true })
  const legend = drawing.getByRole('complementary', { name: '画布图例' })
  const plot = drawing.locator('.erp-connections__plot')
  const width = async () => (await legend.boundingBox()).width
  await grip.scrollIntoViewIfNeeded()
  const initial = await width()
  const chart = (await plot.boundingBox()).width
  const svg = mermaid ? await drawing.locator('.erp-markdown-mermaid__canvas svg').first().elementHandle() : null
  const drag = async (cancel) => {
    const box = await grip.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const dx of [24, 48]) {
      await page.mouse.move(x - dx, y, { steps: 5 })
      await expect.poll(width).toBeCloseTo(initial + dx, 0)
      await expect.poll(async () => (await plot.boundingBox()).width).toBeCloseTo(chart - dx, 0)
      if (svg) assert(await svg.evaluate((node) => node.isConnected), '拖动中保留已渲染的 Mermaid 图')
    }
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(width).toBeCloseTo(initial + (cancel ? 0 : 48), 0)
  }
  await drag(true)
  await drag(false)
  const toggle = drawing.locator('[data-diagram-legend-action]')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle).toHaveAccessibleName('隐藏图例')
  await drawing.locator('[data-diagram-zoom-action="zoom-in"]').click()
  await toggle.click()
  await expect(toggle).toHaveAccessibleName('显示图例')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(legend).toBeHidden()
  await expect(grip).toBeHidden()
  await assertReadingView(drawing.locator('[data-diagram-zoom-action="fit-all"]'))
  await expect.poll(async () => (await plot.boundingBox()).width).toBeCloseTo(chart + initial + 12, 0)
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(legend).toBeVisible()
  await expect(grip).toBeVisible()
  await expect.poll(width).toBeCloseTo(initial + 48, 0)
  await grip.press('Home')
  await expect.poll(width).toBeCloseTo(184, 0)
  await expect.poll(() => legend.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await grip.press('ArrowLeft')
  await expect.poll(width).toBeCloseTo(204, 0)
  await grip.dblclick()
  await expect.poll(width).toBeCloseTo(initial, 0)
  if (svg) {
    assert(await svg.evaluate((node) => node.isConnected), '调宽、收起和复位保留 Mermaid 节点')
    await svg.dispose()
  }
}

// 同一图可能同时带目录、图例和节点说明，按手柄的控制对象核对真实宽度。
export async function verifyReadingDivider(page, label, { right = false, keep = false } = {}) {
  const handle = page.getByRole('slider', { name: label, exact: true })
  // 外栏复位后，内栏的默认比例要等容器通知与下一帧布局才稳定。
  await handle.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const width = () => handle.evaluate((element) => document.getElementById(element.getAttribute('aria-controls')).getBoundingClientRect().width)
  const initial = await width()
  const url = page.url()
  const direction = right ? -1 : 1
  // 宽屏目录按比例打开时可能已到上限，向剩余空间更大的一侧拖动。
  const increase = Number(await handle.getAttribute('aria-valuemax')) - initial
  const decrease = initial - Number(await handle.getAttribute('aria-valuemin'))
  const delta = increase >= decrease ? Math.min(42, Math.floor(increase)) : -Math.min(42, Math.floor(decrease))
  assert(Math.abs(delta) > 0, `${label}有可调空间`)
  const box = await handle.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + delta * direction, y, { steps: 6 })
  await expect.poll(width, { message: label }).toBeCloseTo(initial + delta, 0)
  await page.mouse.up()
  await expect.poll(width).toBeCloseTo(initial + delta, 0)
  if (!keep) {
    await handle.press('Enter')
    await expect.poll(width).toBeCloseTo(initial, 0)
  }
  assert.equal(page.url(), url, `${label}保留阅读位置`)
  return { handle, initial, adjusted: initial + delta }
}
