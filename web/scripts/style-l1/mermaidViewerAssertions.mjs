import { expect } from 'playwright/test'
import { openERPAppearance } from './themeAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { assertReadingView, chooseDiagramOverview, expectDiagramControlTooltip, verifyDiagramControlTooltips } from './diagramViewControlsAssertions.mjs'

export async function assertMermaidEdgeLabelContrast(diagram, assert) {
  const labels = await diagram.evaluate((root) =>
    [...root.querySelectorAll('.edgeLabels > .edgeLabel')].flatMap((label) => {
      const html = Boolean(label.querySelector('foreignObject'))
      const text = label.querySelector(html ? 'p, span.edgeLabel' : 'text')
      if (!text?.textContent.trim()) return []
      const backgrounds = []
      for (let node = text; node; node = node.parentElement) {
        // SVG groups report background-color but do not paint a background.
        if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
          backgrounds.unshift(getComputedStyle(node).backgroundColor)
        }
      }
      const rect = !html && label.querySelector('rect')
      const rectStyle = rect ? getComputedStyle(rect) : null
      return [{
        text: text.textContent.trim(),
        foreground: getComputedStyle(text)[html ? 'color' : 'fill'],
        backgrounds,
        rectFill: rectStyle?.fill,
        rectOpacity: rectStyle
          ? Number(rectStyle.opacity) * Number(rectStyle.fillOpacity)
          : 1,
      }]
    })
  )
  assert(labels.length > 0, '对比度回归必须实际覆盖连线标签')
  return labels.map((label) => {
    const layers = label.backgrounds.map(parseRgb)
    if (label.rectFill) {
      const fill = parseRgb(label.rectFill)
      assert(fill, `无法读取连线标签底色：${label.rectFill}`)
      layers.push([...fill.slice(0, 3), fill[3] * label.rectOpacity])
    }
    const background = layers.reduce((surface, color) => {
      assert(color, `无法读取连线标签背景：${JSON.stringify(label)}`)
      return color.slice(0, 3).map((channel, index) =>
        channel * color[3] + surface[index] * (1 - color[3])
      )
    }, [255, 255, 255])
    const foreground = parseRgb(label.foreground)
    assert(foreground, `无法读取连线标签文字颜色：${JSON.stringify(label)}`)
    const ratio = getContrastRatio(foreground, background)
    assert(ratio >= 4.5, `连线标签文字对比度须达到 4.5:1：${JSON.stringify({ ...label, background, ratio })}`)
    return { text: label.text, ratio }
  })
}

export async function assertMermaidDefaultView(page, diagram, assert) {
  await diagram.locator('.erp-markdown-mermaid__canvas > svg').waitFor()
  await assertReadingView(diagram.locator('[data-diagram-zoom-action="fit-all"]'))
  const controls = await diagram
    .locator('.erp-markdown-mermaid__toolbar button')
    .evaluateAll((buttons) => buttons.map((button) =>
      (button.closest('[data-diagram-notation]') && button.ariaLabel === '查看图形规范' && 'notation') ||
      button.dataset.diagramLayoutAction ||
      button.dataset.diagramZoomAction ||
      button.dataset.diagramExportAction ||
      button.dataset.diagramFullscreenAction ||
      button.dataset.diagramLegendAction
    ))
  const hasLayout = Boolean(await diagram.getAttribute('data-mermaid-direction'))
  assert.deepEqual(controls, [
    'notation', 'toggle',
    'fit-all', 'fit', 'zoom-out', 'zoom-in', 'reset',
    ...(await diagram.locator('.erp-connections__legend, .erp-diagram-type-legend').count() ? ['legend'] : []),
    'svg', 'open',
  ], '所有页面直接显示相同的图表工具及顺序')
  assert.equal(await diagram.locator('[data-diagram-layout-action]').isEnabled(), hasLayout)
  assert.equal(await diagram.getAttribute('data-mermaid-zoom-mode'), 'fit-all')
  await fitMermaidDiagram(diagram, assert)
  await assertMermaidZoomMode(diagram, assert, 'fit-all')
  await assertMermaidFits(diagram, assert)
  await assertMermaidCentered(diagram, assert)
}

async function verifyStableMermaidScroll(page, diagram, assert, action) {
  const watcher = await diagram.evaluateHandle((root) => {
    const scrollers = new Set([document.scrollingElement])
    for (let node = root.parentElement; node; node = node.parentElement) {
      if (/auto|scroll|hidden/u.test(getComputedStyle(node).overflowY)) {
        scrollers.add(node)
      }
    }
    const positions = [...scrollers].map((node) => ({
      node,
      top: node.scrollTop,
      left: node.scrollLeft,
      clientHeight: node.clientHeight,
      scrollHeight: node.scrollHeight,
    }))
    const toolbar = root.querySelector('.erp-markdown-mermaid__toolbar')
    let maxScrollDelta = 0
    let toolbarDetached = false
    let largestShift = null
    const sample = () => {
      for (const { node, top, left, clientHeight, scrollHeight } of positions) {
        const delta = Math.max(
          Math.abs(node.scrollTop - top),
          Math.abs(node.scrollLeft - left)
        )
        if (delta > maxScrollDelta) {
          largestShift = {
            tag: node.tagName,
            className: String(node.className),
            top,
            currentTop: node.scrollTop,
            clientHeight,
            currentHeight: node.clientHeight,
            scrollHeight,
            currentScrollHeight: node.scrollHeight,
          }
        }
        maxScrollDelta = Math.max(
          maxScrollDelta,
          Math.abs(node.scrollTop - top),
          Math.abs(node.scrollLeft - left)
        )
      }
      toolbarDetached ||= !toolbar.isConnected
    }
    const observer = new MutationObserver(sample)
    observer.observe(root, { attributes: true, childList: true, subtree: true })
    document.addEventListener('scroll', sample, true)
    let frame
    const tick = () => {
      sample()
      frame = requestAnimationFrame(tick)
    }
    tick()
    return {
      finish() {
        sample()
        cancelAnimationFrame(frame)
        observer.disconnect()
        document.removeEventListener('scroll', sample, true)
        return { maxScrollDelta, toolbarDetached, largestShift }
      },
    }
  })
  let result
  try {
    await action()
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
    )
  } finally {
    result = await watcher.evaluate((watch) => watch.finish())
    await watcher.dispose()
  }
  assert(
    result.maxScrollDelta <= 1,
    `图表操作不得移动外层滚动位置：${JSON.stringify(result)}`
  )
  assert.equal(result.toolbarDetached, false, '重渲染不得卸载工具栏或丢失焦点')
}

export async function switchMermaidLayout(
  page,
  diagram,
  assert,
  { rapid = false, advanceFocus = false } = {}
) {
  await waitForFiniteAnimations(page)
  const button = diagram.locator('[data-diagram-layout-action="toggle"]')
  await button.scrollIntoViewIfNeeded()
  const svg = diagram.locator('.erp-markdown-mermaid__canvas > svg')
  const previous = await svg.getAttribute('id')
  const direction = await diagram.getAttribute('data-mermaid-direction')
  await verifyStableMermaidScroll(page, diagram, assert, async () => {
    if (rapid) await button.dblclick()
    else await button.click()
    if (advanceFocus) await page.keyboard.press('Tab')
    await page.waitForFunction(
      ({ root, previousID }) =>
        root.dataset.mermaidStatus === 'rendered' &&
        root.querySelector('.erp-markdown-mermaid__canvas > svg')?.id !==
          previousID,
      { root: await diagram.elementHandle(), previousID: previous }
    )
  })
  if (rapid) {
    assert.equal(
      await diagram.getAttribute('data-mermaid-direction'),
      direction === 'TD' ? 'TB' : direction
    )
  }
  if (advanceFocus) {
    assert(
      await diagram
        .locator('[data-diagram-zoom-action="fit-all"]')
        .evaluate((node) => node === document.activeElement),
      '渲染完成后不得抢回用户已移走的焦点'
    )
  }
  // 直接核对自动适配，主动点击会把焦点从方向按钮移到适应全图。
  await assertReadingView(diagram.locator('[data-diagram-zoom-action="fit-all"]'))
  await assertMermaidFits(diagram, assert)
  await assertMermaidCentered(diagram, assert)
  await assertMermaidZoomMode(diagram, assert, 'fit-all')
}

export async function assertMermaidCentered(diagram, assert) {
  const geometry = await diagram.evaluate((root) => {
    const viewport = root.querySelector('.erp-markdown-mermaid__viewport')
    const canvas = root.querySelector('.erp-markdown-mermaid__canvas')
    const svg = canvas.querySelector('svg')
    const viewportBox = viewport.getBoundingClientRect()
    const svgBox = svg.getBoundingClientRect()
    return {
      offsetX:
        svgBox.left +
        svgBox.width / 2 -
        (viewportBox.left + viewport.clientLeft + viewport.clientWidth / 2),
      offsetY:
        svgBox.top +
        svgBox.height / 2 -
        (viewportBox.top + viewport.clientTop + viewport.clientHeight / 2),
      viewport: { width: viewport.clientWidth, height: viewport.clientHeight },
      canvas: {
        height: canvas.getBoundingClientRect().height,
        minHeight: getComputedStyle(canvas).minHeight,
        alignItems: getComputedStyle(canvas).alignItems,
      },
      svg: { width: svgBox.width, height: svgBox.height },
    }
  })
  assert(
    Math.abs(geometry.offsetX) <= 1 && Math.abs(geometry.offsetY) <= 1,
    `适配后的图应在画布内水平、垂直居中：${JSON.stringify(geometry)}`
  )
}

// 图例挂载和二次排版可能替换加载中的根节点，每次从定位器读取当前画布。
function mermaidFitIssue(diagram) {
  return diagram.evaluateAll((roots) => {
    if (roots.length !== 1) return { matches: roots.length }
    const [root] = roots
    const viewport = root.querySelector('.erp-markdown-mermaid__viewport')
    const status = root.dataset.mermaidStatus
    if (root.isConnected && status === 'rendered' && viewport &&
      viewport.clientWidth > 0 && viewport.clientHeight > 0 &&
      viewport.scrollWidth <= viewport.clientWidth + 2 &&
      viewport.scrollHeight <= viewport.clientHeight + 2) return null
    return {
      section: root.closest('[data-section]')?.dataset.section,
      status,
      connected: root.isConnected,
      viewport: viewport && [viewport.clientWidth, viewport.clientHeight],
      content: viewport && [viewport.scrollWidth, viewport.scrollHeight],
    }
  })
}

export async function assertMermaidFits(diagram, assert) {
  const issue = await mermaidFitIssue(diagram)
  assert.equal(issue, null, `适应全图后不能裁切：${JSON.stringify(issue)}`)
}

export async function waitForMermaidFit(page, diagram) {
  await chooseDiagramOverview(diagram.locator('[data-diagram-zoom-action="fit-all"]'))
  await expect.poll(() => mermaidFitIssue(diagram), {
    timeout: 30_000,
    message: `${new URL(page.url()).pathname} 流程图应完成渲染并完整显示`,
  }).toBeNull()
}

export async function fitMermaidDiagram(diagram, assert) {
  await diagram.locator('[data-diagram-zoom-action="fit-all"]').click()
  await assertMermaidFits(diagram, assert)
  await assertMermaidCentered(diagram, assert)
  await assertMermaidZoomMode(diagram, assert, 'fit-all')
}

export async function assertMermaidZoomMode(diagram, assert, selectedAction) {
  const controls = await diagram.evaluate((root) =>
    ['fit-all', 'fit', 'reset'].map((action) => {
      const button = root.querySelector(
        `[data-diagram-zoom-action="${action}"]`
      )
      const style = getComputedStyle(button)
      return {
        action,
        pressed: button.getAttribute('aria-pressed'),
        color: style.color,
        background: style.backgroundColor,
      }
    })
  )
  assert.deepEqual(
    Object.fromEntries(
      controls.map(({ action, pressed }) => [action, pressed])
    ),
    Object.fromEntries(
      controls.map(({ action }) => [action, String(action === selectedAction)])
    ),
    `缩放模式按钮应准确且互斥地显示当前状态：${JSON.stringify(controls)}`
  )
  if (selectedAction) {
    assert.notEqual(
      controls.find(({ action }) => action === selectedAction).color,
      controls.find(({ action }) => action !== selectedAction).color,
      '选中模式应有持续可辨认的图标颜色'
    )
  }
}

export async function verifyMermaidZoomModes(page, diagram, assert) {
  const initialViewport = page.viewportSize()
  const button = (action) =>
    diagram.locator(`[data-diagram-zoom-action="${action}"]`)
  const assertWidth = async () => {
    const geometry = await diagram.evaluate((root) => {
      const viewport = root.querySelector('.erp-markdown-mermaid__viewport')
      const svg = root.querySelector('.erp-markdown-mermaid__canvas > svg')
      return {
        width: svg.getBoundingClientRect().width,
        target: Math.min(viewport.clientWidth, svg.viewBox.baseVal.width),
        intrinsicWidth: svg.viewBox.baseVal.width,
      }
    })
    assert(
      geometry.width > 0 &&
        geometry.width <= geometry.target + 1 &&
        geometry.target - geometry.width < geometry.intrinsicWidth / 100 + 1,
      `宽度模式须按当前容器宽度适配：${JSON.stringify(geometry)}`
    )
  }
  await page.mouse.move(0, 0)
  await assertMermaidZoomMode(diagram, assert, 'fit-all')
  await button('fit').click()
  await assertMermaidZoomMode(diagram, assert, 'fit')
  await assertWidth()
  await button('reset').click()
  await assertMermaidZoomMode(diagram, assert, 'reset')
  await button('zoom-in').click()
  await assertMermaidZoomMode(diagram, assert, null)
  await button('zoom-out').click()
  await assertMermaidZoomMode(diagram, assert, null)
  await button('fit').click()
  await page.setViewportSize({
    width: Math.max(320, Math.min(initialViewport.width - 30, 960)),
    height: Math.min(initialViewport.height, 720),
  })
  await waitForFiniteAnimations(page)
  await assertMermaidZoomMode(diagram, assert, 'fit')
  await assertWidth()
  await page.setViewportSize(initialViewport)
  await waitForFiniteAnimations(page)
  await assertWidth()
  const appearance = () =>
    diagram.evaluate((root) => {
      const tool = getComputedStyle(
        root.querySelector('[data-diagram-zoom-action="zoom-out"]')
      )
      return {
        theme: root.dataset.mermaidTheme,
        background: getComputedStyle(root).backgroundColor,
        toolBackground: tool.backgroundColor,
        toolColor: tool.color,
        toolBorder: tool.borderColor,
        labelColor: getComputedStyle(
          root.querySelector('[data-diagram-zoom-label]')
        ).color,
      }
    })
  const inlineAppearance = await appearance()
  assert(
    getContrastRatio(
      parseRgb(inlineAppearance.toolColor),
      parseRgb(inlineAppearance.toolBackground)
    ) >= 3,
    '图表控件的图标与背景须有足够对比度'
  )
  await diagram.locator('[data-diagram-fullscreen-action="open"]').click()
  await expect.poll(() => diagram.evaluate((root) => document.fullscreenElement === root)).toBe(true)
  assert.deepEqual(
    await appearance(),
    inlineAppearance,
    '全屏沿用当前主题的画布与控件配色'
  )
  assert.equal(
    await diagram
      .locator('.erp-markdown-mermaid__viewport')
      .evaluate((node) => getComputedStyle(node).backgroundColor),
    inlineAppearance.background,
    '全屏画布与当前主题背景保持一致'
  )
  await assertReadingView(diagram.locator('[data-diagram-zoom-action="fit-all"]'))
  // 原生全屏期间浏览器不允许调整窗口大小。分别在两种视口进入全屏。
  const close = diagram.locator('[data-diagram-fullscreen-action="close"]')
  await close.click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await page.setViewportSize({ width: 900, height: 500 })
  await diagram.locator('[data-diagram-fullscreen-action="open"]').click()
  await expect.poll(() => diagram.evaluate((root) => document.fullscreenElement === root)).toBe(true)
  await waitForFiniteAnimations(page)
  assert(
    await close.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return node.contains(
        document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        )
      )
    }),
    '窄窗口的全屏工具栏不能被页面导航或父级层叠遮挡'
  )
  await button('reset').click()
  await assertMermaidZoomMode(diagram, assert, 'reset')
  await close.press('Escape')
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await page.setViewportSize(initialViewport)
  await waitForFiniteAnimations(page)
  await chooseDiagramOverview(diagram.locator('[data-diagram-zoom-action="fit-all"]'))
  assert.deepEqual(
    await appearance(),
    inlineAppearance,
    '退出全屏恢复原有主题外观'
  )
  await assertMermaidFits(diagram, assert)
  await fitMermaidDiagram(diagram, assert)
  await assertMermaidZoomMode(diagram, assert, 'fit-all')
}

export async function verifyMermaidDarkTheme(page, diagram, assert) {
  const dialog = page.getByRole('dialog', { name: '外观与密度', exact: true })
  await openERPAppearance(page)
  const previousMode = await dialog
    .getByRole('radiogroup', { name: '主题模式', exact: true })
    .evaluate((node) => node.querySelector('input:checked').closest('label').textContent.trim())
  await dialog.getByText('暗色', { exact: true }).click()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  try {
    await page.waitForFunction(
      (root) => root.dataset.mermaidTheme === 'dark' && root.dataset.mermaidStatus === 'rendered',
      await diagram.elementHandle()
    )
    await waitForMermaidFit(page, diagram)
    await verifyMermaidZoomModes(page, diagram, assert)
  } finally {
    const close = diagram.locator('[data-diagram-fullscreen-action="close"]')
    if (await close.count()) await close.press('Escape')
    await openERPAppearance(page)
    await dialog.getByText(previousMode, { exact: true }).click()
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await waitForMermaidFit(page, diagram)
  }
}

export async function verifyMermaidViewer(page, diagram, assert) {
  const svg = diagram.locator('.erp-markdown-mermaid__canvas > svg')
  const viewport = diagram.locator('.erp-markdown-mermaid__viewport')
  const canvas = diagram.locator('.erp-markdown-mermaid__canvas')
  const controls = diagram.getByRole('group', { name: /视图操作$/u })
  await assertMermaidDefaultView(page, diagram, assert)
  const direction = await diagram.getAttribute('data-mermaid-direction')
  const horizontal = ['LR', 'RL'].includes(direction)
  const layoutTooltip = horizontal ? '切换为纵向布局' : '切换为横向布局'
  await verifyDiagramControlTooltips(page, controls, direction ? layoutTooltip : undefined)
  await verifyMermaidZoomModes(page, diagram, assert)
  const initialViewport = page.viewportSize()
  await page.setViewportSize({
    width: Math.min(initialViewport.width, 960),
    height: Math.min(initialViewport.height, 640),
  })
  await waitForMermaidFit(page, diagram)
  await assertMermaidFits(diagram, assert)
  await page.setViewportSize(initialViewport)
  await waitForMermaidFit(page, diagram)
  const original = await svg.evaluate((node) => ({
    width: node.getBoundingClientRect().width,
    intrinsicWidth: node.viewBox.baseVal.width,
    labels: [...node.querySelectorAll('.node')]
      .map((item) => item.textContent.trim())
      .sort(),
  }))
  const initialZoom = Number(await canvas.getAttribute('data-mermaid-zoom'))
  assert(
    initialZoom >= 1 && initialZoom <= 100,
    '主动总览应完整适配全图，不放大小图'
  )
  assert(
    original.width > 0 && original.width <= original.intrinsicWidth + 1,
    `HTML 换行标签仍须按原生尺寸缩放：${JSON.stringify(original)}`
  )
  assert((await viewport.boundingBox()).height <= 520)

  await diagram.locator('[data-diagram-zoom-action="zoom-in"]').click()
  assert((await svg.boundingBox()).width > original.width * 1.1)
  await diagram.locator('[data-diagram-zoom-action="reset"]').click()
  assert.equal(await canvas.getAttribute('data-mermaid-zoom'), '100')
  await page.setViewportSize({
    width: Math.min(initialViewport.width, 1100),
    height: Math.min(initialViewport.height, 720),
  })
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  )
  assert.equal(
    await canvas.getAttribute('data-mermaid-zoom'),
    '100',
    '窗口变化不得覆盖用户选择的手动缩放'
  )
  await page.setViewportSize(initialViewport)

  const fit = () => fitMermaidDiagram(diagram, assert)
  await fit()

  if (direction) {
    for (let i = 0; i < 2; i += 1) {
      await switchMermaidLayout(page, diagram, assert)
      const tooltip = i === 0 ? (horizontal ? '切换为横向布局' : '切换为纵向布局') : layoutTooltip
      await expectDiagramControlTooltip(controls, tooltip)
      assert.deepEqual(
        await svg
          .locator('.node')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.textContent.trim()).sort()
          ),
        original.labels
      )
      assert.equal(
        await diagram
          .locator('[data-diagram-layout-action="toggle"]')
          .evaluate((node) => node === document.activeElement),
        true
      )
    }
    assert.equal(
      await diagram.getAttribute('data-mermaid-direction'),
      direction === 'TD' ? 'TB' : direction
    )
    await switchMermaidLayout(page, diagram, assert, { rapid: true })
    await switchMermaidLayout(page, diagram, assert, { advanceFocus: true })
    await switchMermaidLayout(page, diagram, assert)
  }

  const inlineZoom = await canvas.getAttribute('data-mermaid-zoom')
  await diagram
    .locator('[data-diagram-fullscreen-action="open"]')
    .scrollIntoViewIfNeeded()
  await verifyStableMermaidScroll(page, diagram, assert, async () => {
    await diagram.locator('[data-diagram-fullscreen-action="open"]').click()
    await diagram.locator('[data-diagram-fullscreen-action="close"]').hover()
    await expectDiagramControlTooltip(controls, '退出全屏')
    await fit()
    if (direction) {
      await switchMermaidLayout(page, diagram, assert)
      await switchMermaidLayout(page, diagram, assert)
    }
    await diagram
      .locator('[data-diagram-fullscreen-action="close"]')
      .press('Escape')
    await diagram.locator('[data-diagram-fullscreen-action="open"]').waitFor()
  })
  assert.equal(await canvas.getAttribute('data-mermaid-zoom'), inlineZoom)
  await page.waitForFunction(
    (root) =>
      root.querySelector('[data-diagram-fullscreen-action="open"]') ===
      document.activeElement,
    await diagram.elementHandle()
  )

  // Deliberately overflow the canvas to prove dragging changes the actual scroll position.
  for (let i = 0; i < 12; i += 1) {
    const button = diagram.locator('[data-diagram-zoom-action="zoom-in"]')
    if (await button.isEnabled()) await button.click()
  }
  const zoomBeforeDrag = await canvas.getAttribute('data-mermaid-zoom')
  await viewport.scrollIntoViewIfNeeded()
  // A node or connector can occupy the center after zooming. Those targets
  // select a relationship, so exercise panning from an actual background point.
  const before = await viewport.evaluate((node) => {
    const bounds = node.getBoundingClientRect()
    for (const dy of [Math.min(bounds.height / 2, 120), 88, bounds.height - 16, 16]) {
      for (const ratio of [0.5, 0.75, 0.25, 0.9]) {
        const left = bounds.x + bounds.width * ratio
        const top = bounds.y + dy
        const hit = document.elementFromPoint(left, top)
        if (hit && node.contains(hit) && !hit.closest('a, button, input, select, textarea, [role="button"], .erp-connections__hit')) {
          return { x: node.scrollLeft, y: node.scrollTop, left, top }
        }
      }
    }
    return null
  })
  assert(before, '放大后画布应保留可拖动的背景')
  await page.mouse.move(before.left, before.top)
  await page.mouse.down()
  await page.mouse.move(before.left - 90, before.top - 70, { steps: 5 })
  await page.mouse.up()
  const after = await viewport.evaluate((node) => ({
    x: node.scrollLeft,
    y: node.scrollTop,
  }))
  assert.equal(await canvas.getAttribute('data-mermaid-zoom'), zoomBeforeDrag, '滚动正文和拖拽时必须保留图示缩放')
  assert(
    after.x > before.x + 20 || after.y > before.y + 20,
    '拖拽必须移动放大后的画布'
  )
  assert.equal(await viewport.getAttribute('data-mermaid-panning'), null)
  await fit()

  await page.emulateMedia({ media: 'print' })
  assert.equal(
    await viewport.evaluate((node) => getComputedStyle(node).maxHeight),
    'none'
  )
  assert(
    await viewport.evaluate(
      (node) => node.scrollHeight <= node.clientHeight + 2
    ),
    '打印必须展开完整图，不能沿用切换布局时保留的屏幕高度'
  )
  assert.equal(
    await diagram.locator('.erp-markdown-mermaid__toolbar').isVisible(),
    false
  )
  await page.emulateMedia({ media: 'screen' })
}
