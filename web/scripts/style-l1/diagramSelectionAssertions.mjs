import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { DEV_TESTING_PROJECT_MAP_API } from '../../src/dev-workbench/config/devTestingProjectReader.mjs'

// 从操作前采到目标内容就绪后的连续帧。只比较应保留的对象，分支内容可以替换。
async function stableSelection(viewer, anchors, label, action, { nested = false } = {}) {
  const sample = await viewer.evaluateHandle((root, { selector, nested }) => {
    const area = root.querySelector('.erp-diagram-canvas')
    const nodes = [...root.querySelectorAll(selector)]
    if (!area || !nodes.length) throw new Error('没有测到画布或定位节点')
    const box = (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return [x, y, width, height]
    }
    const controls = root.querySelector('[data-diagram-zoom-label]')
    // 窄屏树随内容长高并滚动，仍须逐帧核对实际点击的按钮。
    const read = () => nested ? nodes.flatMap(box) : [
      ...box(area), area.scrollLeft, area.scrollTop, ...box(controls), ...nodes.flatMap(box),
    ]
    const start = read()
    const zoom = controls.textContent
    let frame, count = 0, shift = 0, replaced = false, zoomChanged = false
    const measure = () => {
      count++
      replaced ||= !area.isConnected || !controls.isConnected || nodes.some((node) => !node.isConnected)
      if (!replaced) {
        zoomChanged ||= zoom !== controls.textContent
        shift = Math.max(shift, ...read().map((value, i) => Math.abs(value - start[i])))
      }
      frame = requestAnimationFrame(measure)
    }
    measure()
    return { stop: () => cancelAnimationFrame(frame), result: () => ({ count, shift, replaced, zoomChanged }) }
  }, { selector: anchors, nested })
  try {
    await action()
    const result = await sample.evaluate(async (record) => {
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame)
      return record.result()
    })
    console.log('[diagram-selection]', label, result)
    assert(result.count >= 6 && !result.replaced && !result.zoomChanged && result.shift <= 1,
      `${label} 应保留取景和节点位置，逐帧偏移不超过 1 CSS px：${JSON.stringify(result)}`)
  } finally {
    await sample.evaluate((record) => record.stop())
    await sample.dispose()
  }
}

export async function verifyMermaidSelection(page) {
  const anchor = '[data-mermaid-node-id="review"]'
  const viewer = page.locator('.erp-markdown-mermaid').filter({ has: page.locator(anchor) }).first()
  const node = viewer.locator(anchor)
  await expect(node).toHaveAttribute('aria-pressed', 'false')
  await viewer.locator('[data-diagram-zoom-action="zoom-in"]').click()
  await expect(viewer).toHaveAttribute('data-mermaid-zoom-mode', /^(manual|reading)$/u)
  await node.scrollIntoViewIfNeeded()
  await node.focus()
  await stableSelection(viewer, anchor, '放大后选中和取消审核节点', async () => {
    await node.press('Enter')
    await expect(node).toHaveAttribute('aria-pressed', 'true')
    await node.press('Space')
    await expect(node).toHaveAttribute('aria-pressed', 'false')
  })
  await viewer.locator('[data-diagram-zoom-action="fit-all"]').click()
}

export async function verifyProcessSelection(page, assertFitCenter) {
  await page.goto(new URL('/__dev/testing?view=guide', page.url()).href)
  await page.getByRole('button', { name: '目录脑图', exact: true }).click()
  const viewer = page.locator('.erp-dev-visualization__figure').filter({ has: page.locator('[data-map-node="root"]') })
  const groups = '[data-map-node="root"], [data-map-level="group"]'
  const processes = `${groups}, [data-map-level="process"]`
  const first = viewer.getByRole('button', { name: '选测、Hook 与门禁', exact: true })
  const second = viewer.getByRole('button', { name: '数据准备与隔离', exact: true })
  const process = viewer.locator('[data-map-level="process"]').first()
  const steps = viewer.locator('[data-map-branch="step"]')
  await expect(steps).toBeVisible()
  await assertFitCenter(page, '测试流程脑图展开', true)
  await stableSelection(viewer, processes, '收起与展开步骤', async () => {
    await process.click()
    await expect(steps).toHaveCount(0)
    await assertFitCenter(page, '测试流程脑图收起步骤', true)
    await process.press('Enter')
    await expect(steps).toBeVisible()
  })
  await stableSelection(viewer, groups, '收起与展开分类', async () => {
    await first.click()
    await expect(process).toHaveCount(0)
    await assertFitCenter(page, '测试流程脑图总览', true)
    await first.click()
    await expect(process).toBeVisible()
  })
  const request = (url) => url.pathname === DEV_TESTING_PROJECT_MAP_API && url.searchParams.has('group')
  const pending = Promise.withResolvers()
  const delay = async (route) => {
    await pending.promise
    await route.fallback()
  }
  await page.route(request, delay)
  try {
    await stableSelection(viewer, groups, '慢响应换组', async () => {
      await second.click()
      await expect(viewer.locator('[aria-busy="true"][data-layout="wide"]')).toBeVisible()
      await expect(process).toHaveCount(0)
      await assertFitCenter(page, '测试流程脑图读取中', true)
      pending.resolve()
      await expect(process).toHaveAccessibleName('登记的测试数据准备')
    })
  } finally {
    pending.resolve()
    await page.unroute(request, delay)
  }
  await stableSelection(viewer, groups, '换组失败与重试', async () => {
    // 让读取器走真实的响应解析失败路径，重试仍读本机数据。
    await page.route(request, (route) => route.fulfill({ contentType: 'application/json', body: '{' }), { times: 1 })
    await first.click()
    const retry = page.getByRole('button', { name: '重新读取', exact: true })
    await expect(retry).toBeVisible()
    await expect(process).toHaveCount(0)
    await retry.click()
    await expect(process).toHaveAccessibleName('从改动到质量证据')
  })
  const size = page.viewportSize()
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(viewer.locator('[data-layout="narrow"] [data-map-branch="process"]')).toBeVisible()
    await process.click()
    await expect(steps).toBeVisible()
    await second.scrollIntoViewIfNeeded()
    const key = await second.getAttribute('data-map-node')
    await stableSelection(viewer, `[data-map-node="${key}"]`, '窄屏收起前方分支', async () => {
      await second.click()
      await expect(process).toHaveAccessibleName('登记的测试数据准备')
    }, { nested: true })
  } finally {
    await page.setViewportSize(size)
  }
}
