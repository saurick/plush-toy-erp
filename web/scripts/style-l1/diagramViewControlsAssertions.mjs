import { expect } from 'playwright/test'
import { measureDiagramFit } from './diagramFitMeasurements.mjs'
import { diagramNotations } from '../../src/common/components/diagram/diagramNotation.mjs'

// 在任何主动缩放之前核对模式、实际图元边界和小字阅读入口。
export async function assertReadingView(button) {
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  const viewer = button.locator('xpath=ancestor::*[@data-diagram-mode][1]')
  await expect(viewer).toHaveAttribute('data-diagram-mode', 'fit-all')
  await expect.poll(async () => {
    const results = await button.evaluate(measureDiagramFit)
    return results.some((item) => item.layer.endsWith('/content') && item.count > 0) ? results.filter((item) => item.error) : results.concat('未测到全图内容')
  }, { message: '默认视图须完整居中，小字可主动放大' }).toEqual([])
}

export async function chooseDiagramOverview(button) {
  await assertReadingView(button)
  await button.click()
  await assertReadingView(button)
}

// 逐次按工具栏加号，实际字框须随比例增大。达到上限仍太小或缩放无效时直接失败。
export async function zoomToReadable(button, measureFont) {
  let size = await measureFont()
  do {
    await expect(button).toBeEnabled()
    await button.click()
    await expect.poll(measureFont).toBeGreaterThan(size)
    size = await measureFont()
  } while (size < 12)
}

// Check the rendered order, including the percentage and controls hidden by local CSS.
export async function assertCompleteDiagramTools(page, name) {
  const failures = await page.evaluate((notations) => {
    const failures = []
    const visible = (node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      node.offsetWidth > 0 && node.offsetHeight > 0
    const hosts = [
      '.erp-document-topology', '.erp-markdown-mermaid__toolbar', '.erp-dev-visualization__figure', '.erp-integration-diagram',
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
    const legends = new Map()
    for (const bar of document.querySelectorAll('.erp-diagram-view-controls')) {
      if (!visible(bar)) continue
      if (bar.querySelector('.erp-connections__keys, .erp-connections__key, [data-line-kind], [data-legend-route]')) {
        failures.push({ label: bar.ariaLabel, error: '画布工具栏不能挂载图例分类或选项' })
      }
      const heading = bar.querySelector(':scope > .erp-diagram-view-controls__heading')
      const title = heading?.querySelector(':scope > :is(h2, h3)')
      const badge = title?.nextElementSibling
      const guide = notations[badge?.dataset.diagramNotation]
      if (!title?.textContent.trim() || !visible(title) || !guide || !visible(badge) ||
          badge.innerText.trim() !== guide.badge || bar.querySelectorAll('[data-diagram-notation]').length !== 1) {
        failures.push({ label: bar.ariaLabel, title: title?.innerText, badge: badge?.innerText })
      }
      const actions = bar.querySelector(':scope > .erp-diagram-view-controls__actions')
      if (!actions || !visible(actions)) failures.push({ label: bar.ariaLabel, error: '缺少图形操作组' })
      else {
        const groups = [...actions.children]
        const gap = parseFloat(getComputedStyle(actions).columnGap)
        const total = groups.reduce((width, group) => width + group.offsetWidth, (groups.length - 1) * gap)
        if (total <= bar.clientWidth && groups.some((group) => group.offsetTop !== groups[0].offsetTop)) {
          failures.push({ label: bar.ariaLabel, error: '可用宽度足够时工具应整体换行' })
        }
      }
      const actual = [...bar.querySelectorAll('button, [data-diagram-zoom-label]')].map((node) => {
        if (!visible(node)) return 'hidden'
        const data = node.dataset
        if (data.diagramZoomLabel !== undefined && /^\d+(?:\.\d+)?%$/u.test(node.textContent)) return 'percent'
        if (!node.ariaLabel) return 'unnamed'
        if (node.closest('[data-diagram-notation]') && node.ariaLabel === '查看图形规范') return 'notation'
        return data.diagramZoomAction || data.diagramLayoutAction || data.diagramLegendAction || data.diagramExportAction || data.diagramFullscreenAction
      })
      const expectedExport = bar.closest('.erp-chain-design__canvas-actions') ? 'options' : 'svg'
      const expectedFullscreen = bar.dataset.fullscreen === 'true' ? 'close' : 'open'
      const hostSelector = '.erp-document-topology, .erp-chain-design-shell, .erp-markdown-mermaid, .erp-dev-relations-plot, .erp-integration-diagram, .erp-scene__drawing, .erp-dev-visualization__figure'
      const host = bar.closest(hostSelector)
      const localLegends = host && [...host.querySelectorAll('[data-diagram-legend-target]')].filter((item) => item.closest(hostSelector) === host)
      const active = bar.dataset.fullscreen === 'true'
      const pane = bar.dataset.diagramScope === 'pane'
      const native = host && document.fullscreenElement === host
      if (pane ? native : active !== Boolean(native)) {
        failures.push({ label: bar.ariaLabel, error: '图形全屏状态必须与浏览器当前全屏元素一致，分栏展开仅限本栏' })
      }
      const toggle = bar.querySelector('[data-diagram-legend-action]')
      const target = document.getElementById(toggle?.getAttribute('aria-controls'))
      const content = target?.textContent.trim()
      if (!target?.matches('.erp-connections > aside.erp-connections__legend[data-diagram-legend-target]') ||
          bar.contains(target) || !content || ['图例', '图例无', '无'].includes(content) ||
          (host && (localLegends.length !== 1 || localLegends[0] !== target)) ||
          (toggle.getAttribute('aria-pressed') === 'true') !== visible(target)) {
        failures.push({ label: bar.ariaLabel, error: '图例开关必须对应本图唯一的非空图例及其可见状态' })
      }
      if (target && visible(target)) {
        const layout = target.parentElement
        if (legends.has(layout)) failures.push({ label: bar.ariaLabel, error: '同一图例分栏绑定了多个开关' })
        legends.set(layout, { bar, target })
      }
      if (bar.querySelector('[data-diagram-reading-action], .erp-diagram-view-controls__read') || bar.textContent.includes('放大阅读')) {
        failures.push({ label: bar.ariaLabel, error: '放大操作只能保留工具栏内的加号，不得另留按钮或占位' })
      }
      const expected = ['notation', 'toggle', 'fit-all', 'fit', 'zoom-out', 'percent', 'zoom-in', 'reset', 'legend', expectedExport, expectedFullscreen]
      if (actual.join() !== expected.join()) failures.push({ label: bar.ariaLabel, actual, expected })
    }
    // 详情可以在主图的分栏里再开一张图。按最近的画布和实际开关认领每个可见分类，游离分类也要报错。
    for (const group of document.querySelectorAll('.erp-connections__keys')) {
      if (!visible(group)) continue
      const layout = group.closest('.erp-connections')
      const owner = legends.get(layout)
      const title = group.querySelector(':scope > strong')
      const first = group.querySelector(':scope > .erp-connections__key')
      if (!owner?.target.contains(group) || group.closest('.erp-diagram-view-controls') ||
          !title || !first || !visible(title) || !visible(first)) {
        failures.push({ label: owner?.bar.ariaLabel, group: group.ariaLabel, error: '可见图例分类和选项须位于本图的图例区' })
        continue
      }
      const { target, bar } = owner
      const style = getComputedStyle(target)
      const width = target.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      if (layout.dataset.splitLayout !== 'stack' || width < 360) continue
      const headingBox = title.getBoundingClientRect()
      const keyBox = first.getBoundingClientRect()
      if (headingBox.right > keyBox.left + 1 || headingBox.bottom <= keyBox.top ||
          headingBox.top >= keyBox.bottom || target.scrollWidth > target.clientWidth + 1) {
        failures.push({ label: bar.ariaLabel, group: group.ariaLabel, error: '下置图例应在同一行显示分类和首项，且不横向溢出' })
      }
    }
    return failures
  }, diagramNotations)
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
    ['data-diagram-legend-action', 'legend', '隐藏图例'],
    exportOptions
      ? ['data-diagram-export-action', 'options', '导出当前范围']
      : ['data-diagram-export-action', 'svg', '导出 SVG'],
    ['data-diagram-fullscreen-action', 'open', '进入全屏'],
  ]
  await expect(controls.getByRole('button')).toHaveCount(actions.length + 1)
  await expect(controls.locator('[data-diagram-zoom-action="zoom-in"]')).toHaveCount(1)
  await expect(controls.getByRole('button', { name: '查看图形规范', exact: true })).toBeVisible()
  const buttons = controls.locator('button.erp-diagram-view-controls__button')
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
