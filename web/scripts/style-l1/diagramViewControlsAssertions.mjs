import { expect } from 'playwright/test'

// Check the rendered order, including the percentage and controls hidden by local CSS.
export async function assertCompleteDiagramTools(page, name) {
  const failures = await page.evaluate(() => {
    const failures = []
    const visible = (node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      node.offsetWidth > 0 && node.offsetHeight > 0
    const hosts = [
      '.erp-markdown-mermaid__toolbar', '.erp-dev-visualization__figure', '.erp-integration-diagram',
      '.erp-dev-relations-plot__toolbar', '.erp-chain-design__canvas-actions', '.erp-scene__drawing',
    ]
    for (const host of document.querySelectorAll(hosts.join(','))) {
      if (!visible(host)) continue
      const bars = host.querySelectorAll('.erp-diagram-view-controls')
      if (bars.length !== 1 || !visible(bars[0])) failures.push(host.className)
    }
    for (const graph of document.querySelectorAll('.erp-infra-graph')) {
      if (visible(graph) && !graph.closest('.erp-dev-visualization__figure')) failures.push(graph.ariaLabel)
    }
    for (const bar of document.querySelectorAll('.erp-diagram-view-controls')) {
      if (!visible(bar)) continue
      const actual = [...bar.querySelectorAll('button, [data-diagram-zoom-label]')].map((node) => {
        if (!visible(node)) return 'hidden'
        const data = node.dataset
        if (data.diagramZoomLabel !== undefined && /^\d+(?:\.\d+)?%$/u.test(node.textContent)) return 'percent'
        if (!node.ariaLabel) return 'unnamed'
        return data.diagramZoomAction || data.diagramLayoutAction || data.diagramExportAction || data.diagramFullscreenAction
      })
      const expectedExport = bar.closest('.erp-chain-design__canvas-actions') ? 'options' : 'svg'
      const expectedFullscreen = bar.dataset.fullscreen === 'true' ? 'close' : 'open'
      const expected = ['toggle', 'fit-all', 'fit', 'zoom-out', 'percent', 'zoom-in', 'reset', expectedExport, expectedFullscreen]
      if (actual.join() !== expected.join()) failures.push({ label: bar.ariaLabel, actual, expected })
    }
    return failures
  })
  expect(failures, `${name} 图形工具栏缺失或顺序错误`).toEqual([])
}

export async function expectDiagramControlTooltip(controls, text) {
  const tooltip = controls.getByRole('tooltip').filter({ hasText: text })
  await expect(tooltip).toHaveText(text)
  await expect(tooltip).toBeInViewport({ ratio: 0.98 })
}

export async function verifyDiagramControlTooltips(page, controls, layoutTooltip, { exportOptions = false } = {}) {
  const actions = [
    ['data-diagram-layout-action', 'toggle', layoutTooltip || '此图按图源固定方向阅读'],
    ['data-diagram-zoom-action', 'fit-all', '适应全图'],
    ['data-diagram-zoom-action', 'fit', '适配宽度'],
    ['data-diagram-zoom-action', 'zoom-out', '缩小'],
    ['data-diagram-zoom-action', 'zoom-in', '放大'],
    ['data-diagram-zoom-action', 'reset', '重置 100%'],
    exportOptions
      ? ['data-diagram-export-action', 'options', '导出当前范围']
      : ['data-diagram-export-action', 'svg', '导出 SVG'],
    ['data-diagram-fullscreen-action', 'open', '进入全屏'],
  ]
  const buttons = controls.getByRole('button')
  await expect(buttons).toHaveCount(actions.length)
  await expect(controls.locator('[data-diagram-zoom-label]')).toHaveText(/^\d+(?:\.\d+)?%$/u)
  await controls.scrollIntoViewIfNeeded()
  await page.mouse.move(1, 1)

  const enabled = []
  for (const [index, [attribute, value, label]] of actions.entries()) {
    const button = buttons.nth(index)
    await expect(button).toHaveAttribute(attribute, value)
    await expect(button).toHaveText('')
    await expect(button).not.toHaveAttribute('title', /.+/u)
    await button.locator('..').hover()
    await expectDiagramControlTooltip(controls, label)
    if (await button.isEnabled()) enabled.push({ button, label })
  }

  await page.mouse.move(1, 1)
  await expect(controls.getByRole('tooltip')).toHaveCount(0)
  await enabled[0].button.focus()
  for (const [index, { button, label }] of enabled.entries()) {
    if (index) await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await expectDiagramControlTooltip(controls, label)
  }
  await enabled.at(-1).button.blur()
  await expect(controls.getByRole('tooltip')).toHaveCount(0)
}
