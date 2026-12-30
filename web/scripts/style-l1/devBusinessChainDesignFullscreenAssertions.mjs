import { expect } from 'playwright/test'
import { chooseChainScope, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'

export function createDevBusinessChainDesignFullscreenScenarios({
  assert,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    {
      name: 'dev-business-chain-design-fullscreen-desktop',
      path: '/__dev/flow-explorer?chain=sales_to_production',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        await assertChainDesignFullscreen(page, editor, assert)
        await chooseChainScope(page, '生产执行、成品入库与包装')
        await chooseGranularity(editor, '主干步骤')
        await chooseLayout(editor, '阶段排布')
        await page.setViewportSize({ width: 1920, height: 873 })
        await expect(editor.locator('[data-design-node]')).toHaveCount(14)
        const shell = page.locator('.erp-chain-design-shell')
        const enter = editor.getByRole('button', { name: '全屏探索', exact: true })
        const exit = editor.getByRole('button', { name: '退出全屏', exact: true })
        await enter.hover()
        await expect(page.getByRole('tooltip', { name: '进入全屏' })).toBeVisible()
        await checkFullscreenFrames(shell, () => enter.click(), true, { glide: true })
        await checkFullscreenFrames(shell, () => exit.click(), false)
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await checkFullscreenFrames(shell, () => enter.click(), true, { reduced: true })
        await checkFullscreenFrames(shell, () => exit.click(), false)
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        assert.deepEqual(writes.get(page), [], '全屏探索不调用业务写接口')
        // 原生全屏期间不能调整浏览器窗口，每个尺寸都从普通视图进入。
        for (const viewport of [
          { width: 2048, height: 930 },
          { width: 1920, height: 1080 },
        ]) {
          await page.setViewportSize(viewport)
          await editor.getByRole('button', { name: '全屏探索', exact: true }).click()
          await expect.poll(() => editor.evaluate((node) => document.fullscreenElement === node.closest('.erp-chain-design-shell'))).toBe(true)
          await editor.getByRole('button', { name: '适应画布全图', exact: true }).click()
          const layout = await editor.evaluate((element) => {
            const box = (selector) => {
              const rect = element
                .querySelector(selector)
                .getBoundingClientRect()
              return { top: rect.top, height: rect.height, bottom: rect.bottom }
            }
            return {
              canvas: box('.erp-chain-design__viewport'),
              footer: box('.erp-chain-design__footer'),
              reading: box('[aria-label="链路探索工具"]'),
              tools: box('.erp-chain-design__toolbar'),
              captionLine: parseFloat(getComputedStyle(element.querySelector('.erp-chain-design__granularity')).lineHeight),
              actions: box('.erp-chain-design__canvas-actions'),
              scope: box('.erp-choice-popover'),
            }
          })
          console.log(
            `[chain-design-density] ${viewport.width}x${viewport.height} ${JSON.stringify(layout)}`
          )
          const wrapped = layout.actions.top >= layout.scope.bottom
          assert(layout.actions.bottom <= layout.canvas.top + 1, '全屏时查找和缩放操作仍在图上方')
          assert(
            layout.tools.bottom - layout.reading.top <= (wrapped ? 130 : 90) + layout.captionLine,
            '全屏阅读时，画布操作按可用宽度同排或换一行'
          )
          assert(layout.footer.height <= 40, '图例按需查看，底部仅占一行')
          assert(
            viewport.height - layout.canvas.height <= 300,
            '宽屏上下工具与图例总占用不超过 300 像素，其余高度留给画布'
          )
          await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
          await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
        }
      },
    },
  ]
}

// 从操作前开始，区分画布布局、实际取景和浏览器全屏状态，覆盖整个入场过程。
async function checkFullscreenFrames(shell, action, active, { glide = false, reduced = false } = {}) {
  const sample = await shell.evaluateHandle((root, expected) => {
    const frames = []
    let entered
    let raf
    const capture = (time) => {
      const native = document.fullscreenElement === root
      if (native === expected) entered ??= time
      const box = (element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return [x, y, width, height]
      }
      const surface = root.querySelector('.erp-chain-design__surface')
      const controls = root.querySelector('[data-diagram-fullscreen-action]')
      const frame = {
        native,
        layout: [...box(root.querySelector('.erp-chain-design__viewport')), ...box(controls)],
        nodes: [...root.querySelectorAll('[data-design-node]')].flatMap(box),
        camera: surface.style.transform,
        moving: surface.hasAttribute('data-entering'),
        tooltip: Boolean(controls.parentElement.querySelector('.ant-tooltip:not(.ant-tooltip-hidden)')),
      }
      frames.push(frame)
      if (entered === undefined || time - entered < 500) raf = requestAnimationFrame(capture)
      else raf = null
    }
    capture(performance.now())
    return { frames, done: () => raf === null, stop: () => cancelAnimationFrame(raf) }
  }, active)
  try {
    await action()
    await expect.poll(() => sample.evaluate((record) => record.done())).toBe(true)
    const frames = await sample.evaluate((record) => record.frames)
    const start = frames[0]
    const current = frames.slice(frames.findIndex((frame) => frame.native === active))
    const end = current.at(-1)
    expect(start.native).toBe(!active)
    expect(end.moving).toBe(false)
    expect(current.length).toBeGreaterThanOrEqual(6)
    for (const frame of current) {
      expect(frame.native).toBe(active)
      expect(frame.camera).toBe(end.camera)
      expect(Math.max(...frame.layout.map((x, i) => Math.abs(x - end.layout[i])))).toBeLessThanOrEqual(1)
      if (!frame.moving || reduced || !active) {
        expect(Math.max(...frame.nodes.map((x, i) => Math.abs(x - end.nodes[i])))).toBeLessThanOrEqual(1)
      }
    }
    if (glide) {
      const left = frames.map(({ nodes }) => nodes[0])
      const travel = Math.abs(end.nodes[0] - start.nodes[0])
      expect(travel).toBeGreaterThan(100)
      expect(current[0].tooltip).toBe(false)
      expect(Math.abs(current[0].nodes[0] - left[0]), '首帧从点击前的节点位置接续').toBeLessThanOrEqual(1)
      expect(Math.max(...left.slice(1).map((x, i) => Math.abs(x - left[i]))), '任一帧不应跨过大半行程').toBeLessThan(travel * 0.6)
      expect(left.some((x) => x < left[0] - 5 && x > left.at(-1) + 5)).toBe(true)
      for (let i = 1; i < left.length; i++) {
        expect(left[i] - left[i - 1], '节点向左平滑移动，不能先移过头再回弹').toBeLessThanOrEqual(1)
      }
    }
  } finally {
    await sample.evaluate((record) => record.stop())
    await sample.dispose()
  }
}

async function assertChainDesignFullscreen(page, editor, assert) {
  const initialViewport = page.viewportSize()
  const canvas = editor.locator('.erp-chain-design__viewport')
  const node = editor.locator('[data-design-node]').first()
  const normalHeight = (await canvas.boundingBox()).height
  const bodyOverflow = await page
    .locator('body')
    .evaluate((body) => body.style.overflow)
  await node.evaluate((element) => {
    element.dataset.fullscreenIdentity = 'same-node'
  })
  await canvas.evaluate((element) => {
    element.scrollLeft = 60
  })
  const previousScroll = await canvas.evaluate((element) => element.scrollLeft)
  const fullscreen = page.getByRole('dialog', {
    name: '流程探索全屏',
    exact: true,
  })
  const enter = editor.getByRole('button', { name: '全屏探索', exact: true })
  const exit = editor.getByRole('button', { name: '退出全屏', exact: true })
  // 全屏会按可用画布重新排布，退出后应恢复进入前同一视口下的位置。
  const before = await node.getAttribute('style')
  const shell = page.locator('.erp-chain-design-shell')
  const isNative = () => shell.evaluate((node) => node.ownerDocument.fullscreenElement === node)
  // 仅阻断本图的一次请求，随后用浏览器原生接口验证重试。
  await shell.evaluate((node) => {
    node.requestFullscreen = () => {
      delete node.requestFullscreen
      return Promise.reject(new DOMException('denied', 'NotAllowedError'))
    }
  })
  await enter.click()
  await expect(editor.getByRole('alert').filter({ hasText: '全屏权限' })).toBeVisible()
  await expect(enter).toHaveAttribute('aria-pressed', 'false')
  await expect(fullscreen).toHaveCount(0)
  assert.equal(await isNative(), false)
  await checkFullscreenFrames(shell, () => enter.click(), true)
  await expect(fullscreen).toBeVisible()
  await expect.poll(isNative).toBe(true)
  await expect(editor.locator('.erp-chain-design__header')).toBeHidden()
  await expect(editor.getByRole('alert').filter({ hasText: '全屏权限' })).toHaveCount(0)
  const formula = fullscreen.getByRole('button', { name: '衔接公式', exact: true })
  await formula.click()
  const closeFormula = fullscreen.getByRole('button', { name: '已钉住 · 关闭', exact: true })
  await expect(closeFormula).toBeInViewport()
  await closeFormula.click()
  await expect(formula).toBeFocused()
  await expect.poll(isNative).toBe(true)
  const picker = fullscreen.getByRole('button', { name: /^流程范围：/u })
  await picker.click()
  const panel = fullscreen.getByRole('dialog', { name: '选择流程范围' })
  await expect(panel.getByRole('button', { pressed: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(picker).toBeFocused()
  await expect(fullscreen).toBeVisible()
  assert(
    (await canvas.boundingBox()).height > normalHeight,
    '全屏扩大画布阅读区域'
  )
  await node.getByRole('button').first().press('Enter')
  await expect(editor.locator('.erp-chain-design__card')).toHaveCount(0)
  await expect(node).toHaveAttribute('data-selected', 'true')
  await fullscreen.getByRole('button', { name: '查看节点资料', exact: true }).click()
  await expect(editor.locator('.erp-chain-design__card')).toBeVisible()
  await checkFullscreenFrames(shell, () => exit.click(), false)
  await checkFullscreenFrames(shell, () => enter.click(), true)
  await expect(editor.locator('.erp-chain-design__card')).toBeVisible()
  await editor
    .getByRole('button', { name: '关闭画布说明', exact: true })
    .press('Escape')
  await expect(editor.locator('.erp-chain-design__card')).toHaveCount(0)
  await expect(fullscreen).toBeVisible()
  await expect(editor.getByRole('button', { name: '导出当前范围', exact: true })).toBeInViewport()
  await checkFullscreenFrames(shell, () => exit.click(), false)
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await expect(fullscreen).toHaveCount(0)
  await expect(enter).toBeFocused()
  await expect(
    editor.locator('[data-fullscreen-identity="same-node"]')
  ).toHaveCount(1)
  await expect(node, '退出全屏保留原节点位置').toHaveAttribute('style', before)
  await expect
    .poll(() => canvas.evaluate((element) => element.scrollLeft))
    .toBe(previousScroll)
  assert.equal(
    await page.locator('body').evaluate((element) => element.style.overflow),
    bodyOverflow
  )

  await enter.click()
  await expect.poll(isNative).toBe(true)
  await checkFullscreenFrames(shell, () => page.evaluate(() => document.exitFullscreen()), false)
  await expect(enter).toBeFocused()
  await expect(fullscreen).toHaveCount(0)

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport)
    await enter.click()
    await expect.poll(isNative).toBe(true)
    const bounds = await fullscreen.boundingBox()
    assert(
      bounds.x === 0 &&
        bounds.y === 0 &&
        bounds.width === viewport.width &&
        bounds.height === viewport.height,
      '原生全屏工作区铺满可用视口'
    )
    await expect(
      editor.getByRole('button', { name: '导出当前范围', exact: true })
    ).toBeInViewport()
    const legendPanel = editor.getByRole('complementary', { name: '画布图例', exact: true })
    await expect(legendPanel).toBeVisible()
    const legend = await legendPanel.boundingBox()
    assert(legend.y >= 0 && legend.y + legend.height <= viewport.height, '全屏图例分栏完整可见')
    const toggle = editor.locator('[data-diagram-legend-action]')
    await toggle.click()
    await expect(legendPanel).toBeHidden()
    await toggle.click()
    await expect(legendPanel).toBeVisible()
    await expect(fullscreen).toBeVisible()
    await expect(editor.getByRole('button', { name: '节点目录', exact: true })).toHaveCount(0)
    await editor.getByRole('textbox', { name: '搜索链路或业务节点' }).press('Enter')
    const filterTrigger = editor.getByRole('button', { name: /^筛选业务节点 · /u })
    await filterTrigger.click()
    const filterPanel = page.getByRole('dialog', {
      name: '筛选业务节点',
      exact: true,
    })
    await expect(filterPanel).toBeVisible()
    const closeFilter = filterPanel.getByRole('button', { name: '收起', exact: true })
    await expect(closeFilter).toBeInViewport()
    await filterPanel.getByRole('group', { name: '常用视角', exact: true })
      .getByRole('button', { name: '单据资料', exact: true }).click()
    await closeFilter.click()
    await expect(filterPanel).toBeHidden()
    await expect(filterTrigger).toBeFocused()
    await expect(filterTrigger).toHaveAccessibleName('筛选业务节点 · 单据资料')
    await expect(fullscreen).toBeVisible()
    await filterTrigger.click()
    await filterPanel.press('Escape')
    await expect(filterPanel).toBeHidden()
    await expect(filterTrigger).toBeFocused()
    await expect(fullscreen).toBeVisible()
    await editor.getByRole('button', { name: '收起查找结果', exact: true }).click()
    const scopeTrigger = editor.getByRole('button', { name: /^流程范围：/u })
    await scopeTrigger.click()
    const scopePanel = fullscreen.getByRole('dialog', { name: '选择流程范围', exact: true })
    await expect(scopePanel).toBeVisible()
    await scopePanel.getByRole('button', { pressed: true }).press('Escape')
    await expect(scopePanel).toBeHidden()
    await expect(scopeTrigger).toBeFocused()
    await expect(fullscreen).toBeVisible()
    await checkFullscreenFrames(shell, () => exit.press('Escape'), false)
    await expect(fullscreen).toHaveCount(0)
  }
  await page.setViewportSize(initialViewport)
}
