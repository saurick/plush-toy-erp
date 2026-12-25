import { expect } from 'playwright/test'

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
        assert.deepEqual(writes.get(page), [], '全屏探索不调用业务写接口')
        await page.setViewportSize({ width: 1920, height: 1080 })
        await editor
          .getByRole('button', { name: '全屏探索', exact: true })
          .click()
        await editor
          .getByRole('button', { name: '适应画布全图', exact: true })
          .click()
        for (const viewport of [
          { width: 2048, height: 930 },
          { width: 1920, height: 1080 },
        ]) {
          await page.setViewportSize(viewport)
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
        }
      },
    },
  ]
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
  await enter.click()
  await expect(fullscreen).toBeVisible()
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
  await editor
    .getByRole('button', { name: '关闭画布说明', exact: true })
    .press('Escape')
  await expect(editor.locator('.erp-chain-design__card')).toHaveCount(0)
  await expect(fullscreen).toBeVisible()
  await expect(editor.getByRole('button', { name: '导出当前范围', exact: true })).toBeInViewport()
  await exit.click()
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

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport)
    await enter.click()
    const bounds = await fullscreen.boundingBox()
    assert(
      bounds.x === 0 &&
        bounds.y === 0 &&
        bounds.width === viewport.width &&
        bounds.height === viewport.height,
      '全屏铺满浏览器内容区'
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
    await exit.press('Escape')
    await expect(fullscreen).toHaveCount(0)
  }
  await page.setViewportSize(initialViewport)
}
