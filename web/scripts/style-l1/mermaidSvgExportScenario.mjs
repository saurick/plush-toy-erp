import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect } from 'playwright/test'
import { buildDevDocsLocation } from '../../src/dev-workbench/pages/devDocsNavigation.mjs'
import { chooseDiagramOverview, expectDiagramControlTooltip, zoomToReadable } from './diagramViewControlsAssertions.mjs'
import { openERPAppearance } from './themeAssertions.mjs'

function diagramContent(svg) {
  const arrows = [...svg.querySelectorAll('[marker-end]')]
  const label = svg.querySelector('.nodeLabel p')
  const node = svg.querySelector('.node .label-container')
  return {
    viewBox: svg.getAttribute('viewBox'),
    nodes: [...svg.querySelectorAll('.node')].map((item) => item.textContent.trim()),
    labels: [...svg.querySelectorAll('.edgeLabels > .edgeLabel')].map((item) => item.textContent.trim()),
    icons: svg.querySelectorAll('.label-icon path').length,
    breaks: svg.querySelectorAll('foreignObject br').length,
    foreground: getComputedStyle(label).color,
    labelHeight: getComputedStyle(label).lineHeight,
    border: getComputedStyle(node).stroke,
    arrowStroke: getComputedStyle(arrows[0]).stroke,
    markersResolve: arrows.every((edge) => {
      const ref = edge.getAttribute('marker-end').match(/^url\(#(.+)\)$/u)?.[1]
      return ref && svg.getElementById(ref)?.localName === 'marker'
    }),
  }
}

async function checkDuringRedraw(exportButton, change) {
  const monitor = await exportButton.evaluateHandle((button) => {
    const disabled = []
    const observer = new MutationObserver((records) => {
      disabled.push(...records.map(({ oldValue }) => oldValue === null))
    })
    // A fast render can finish before the loading indicator is painted.
    observer.observe(button, { attributeFilter: ['disabled'], attributeOldValue: true })
    return () => { observer.disconnect(); return disabled }
  })
  try {
    await change()
    return await monitor.evaluate((stop) => stop())
  } finally {
    await monitor.dispose()
  }
}

export function createMermaidSvgExportScenario({ assert, assertNoHorizontalOverflow }) {
  return {
    name: 'dev-visualization-mermaid-svg-export',
    path: '/__dev/business-rules?view=facts&fact=fact.purchase_receipt',
    viewport: { width: 1166, height: 984 },
    verify: async (page) => {
      const title = '采购入库来源与纠正规则图'
      const graph = page.getByRole('region', { name: title, exact: true }).locator('.erp-markdown-mermaid')
      const svg = graph.locator('.erp-markdown-mermaid__canvas > svg')
      const controls = graph.getByRole('group', { name: /视图操作$/u })
      const exportButton = controls.getByRole('button', { name: '导出 SVG', exact: true })
      const fullscreen = controls.locator('[data-diagram-fullscreen-action="open"]')
      const viewport = graph.locator('.erp-markdown-mermaid__viewport')
      await expect(exportButton).toBeEnabled()
      // 分栏宽度决定初始方向，窗口宽度不能代替图形容器宽度。
      await expect.poll(() => graph.evaluate((element) =>
        element.dataset.mermaidDirection === (element.clientWidth < 560 ? 'TB' : 'LR')
      )).toBe(true)
      const selected = graph.getByRole('button', { name: '采购入库', exact: true })
      await selected.press('Enter')
      await expect(selected).toHaveAttribute('aria-pressed', 'true')
      await exportButton.hover()
      await expectDiagramControlTooltip(controls, '导出 SVG')
      await page.mouse.move(1, 1)
      const tabKey = process.platform === 'darwin' && page.context().browser().browserType().name() === 'webkit'
        ? 'Alt+Tab'
        : 'Tab'
      await controls.locator('[data-diagram-zoom-action="reset"]').focus()
      await page.keyboard.press(tabKey)
      const legendButton = controls.getByRole('button', { name: '隐藏图例' })
      await expect(legendButton).toBeFocused()
      await expectDiagramControlTooltip(controls, '隐藏图例')
      await page.keyboard.press('Enter')
      await expectDiagramControlTooltip(controls, '显示图例')
      await expect(graph.locator('.erp-connections__legend')).toBeHidden()
      await page.keyboard.press('Enter')
      await expect(graph.locator('.erp-connections__legend')).toBeVisible()
      await expect(selected).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press(tabKey)
      await expect(exportButton).toBeFocused()
      await expectDiagramControlTooltip(controls, '导出 SVG')
      await page.keyboard.press(tabKey)
      await expect(fullscreen).toBeFocused()

      const desktop = page.viewportSize()
      const mobile = { width: 390, height: 660 }
      await page.setViewportSize(mobile)
      await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
      await expect(exportButton).toBeEnabled()
      await controls.locator('[data-diagram-layout-action="toggle"]').press('Enter')
      await expect(graph).toHaveAttribute('data-mermaid-direction', 'LR')
      await expect(exportButton).toBeEnabled()
      await assertNoHorizontalOverflow(page, 'SVG 导出工具栏 390')
      await chooseDiagramOverview(controls.locator('[data-diagram-zoom-action="fit-all"]'))
      await expect.poll(() => viewport.evaluate((area) => area.scrollWidth <= area.clientWidth + 1)).toBe(true)
      await controls.locator('[data-diagram-zoom-action="reset"]').click()
      await controls.locator('[data-diagram-zoom-action="zoom-in"]').click()
      await expect.poll(() => viewport.evaluate((node) => {
        node.scrollLeft = node.scrollWidth
        return node.scrollLeft
      })).toBeGreaterThan(0)
      await expect(selected).toHaveAttribute('aria-pressed', 'true')
      const horizontal = await svg.evaluate(diagramContent)
      assert.equal(horizontal.nodes.length, 5)
      assert(horizontal.icons > 0 && horizontal.breaks > 0 && horizontal.markersResolve)
      const folder = await mkdtemp(join(tmpdir(), 'plush-mermaid-export-'))
      const detached = await page.context().newPage()
      let fileIndex = 0
      const openDownload = async (filename, action) => {
        const [download] = await Promise.all([page.waitForEvent('download'), action()])
        assert.equal(download.suggestedFilename(), filename)
        const file = join(folder, `${++fileIndex}.svg`)
        await download.saveAs(file)
        await detached.goto(pathToFileURL(file).href)
        assert.equal(await detached.evaluate(() => document.contentType), 'image/svg+xml')
        await expect(detached.locator('parsererror')).toHaveCount(0)
        const asset = detached.locator('svg:root')
        await expect(asset).toBeVisible()
        await expect(asset.locator('[aria-pressed], [data-mermaid-node-id], [data-diagram-export-action]')).toHaveCount(0)
        return asset
      }
      try {
        const light = await openDownload(`${title}.svg`, () => exportButton.press('Enter'))
        assert.deepEqual(await light.evaluate(diagramContent), horizontal)
        const width = await light.evaluate((asset) => Number(asset.getAttribute('width')))
        assert(width > await viewport.evaluate((node) => node.clientWidth), '下载宽度应包含屏幕外的图形')
        await expect(selected).toHaveAttribute('aria-pressed', 'true')

        const directionLoad = await checkDuringRedraw(exportButton, async () => {
          await controls.locator('[data-diagram-layout-action="toggle"]').press('Enter')
          await expect(graph).toHaveAttribute('data-mermaid-direction', 'TB')
          await expect(exportButton).toBeEnabled()
        })
        assert.deepEqual(directionLoad, [true, false], '切换布局期间暂时禁用导出')
        const vertical = await svg.evaluate(diagramContent)
        assert.notEqual(vertical.viewBox, horizontal.viewBox)
        assert.deepEqual(vertical.nodes, horizontal.nodes)

        await page.setViewportSize(desktop)
        await openERPAppearance(page)
        const appearance = page.getByRole('dialog', { name: '外观与密度', exact: true })
        const themeLoad = await checkDuringRedraw(exportButton, async () => {
          const darkMode = appearance.getByRole('radio', { name: '暗色', exact: true })
          await darkMode.locator('..').click()
          await expect(darkMode).toBeChecked()
          await expect(page.locator('html')).toHaveAttribute('data-erp-theme', 'dark')
          await appearance.getByRole('button', { name: '关闭', exact: true }).click()
          await expect(graph).toHaveAttribute('data-mermaid-theme', 'dark')
          await expect(exportButton).toBeEnabled()
        })
        assert.deepEqual(themeLoad, [true, false], '切换主题期间暂时禁用导出')

        await page.setViewportSize(mobile)
        await expect(svg).toHaveAttribute('viewBox', vertical.viewBox)
        await fullscreen.click()
        const exit = controls.locator('[data-diagram-fullscreen-action="close"]')
        await expect(exit).toBeFocused()
        await exportButton.evaluate((button) => {
          const create = URL.createObjectURL
          URL.createObjectURL = () => { throw new Error('Simulated local download failure') }
          try { button.click() } finally { URL.createObjectURL = create }
        })
        await expect(graph.getByRole('alert')).toHaveText('SVG 导出失败，请重试。')
        const dark = await openDownload(`${title}.svg`, () => exportButton.click())
        const darkOnPage = await svg.evaluate(diagramContent)
        const darkExport = await dark.evaluate(diagramContent)
        assert.deepEqual(darkExport, darkOnPage)
        assert.equal(darkExport.viewBox, vertical.viewBox)
        assert.notEqual(darkExport.foreground, vertical.foreground)
        const darkFill = await dark.evaluate((asset) => {
          const background = asset.firstElementChild
          return background?.localName === 'rect' ? getComputedStyle(background).fill : null
        })
        assert.equal(darkFill, await graph.evaluate((root) => getComputedStyle(root).backgroundColor))
        await expect(graph.getByRole('alert')).toHaveCount(0)
        const inspection = graph.getByRole('status', { name: '图形说明', exact: true })
        const correction = graph.getByRole('button', { name: '查看条件：按所属规则纠正', exact: true })
        await correction.press('Enter')
        await expect(inspection).toContainText('按所属规则纠正')
        await expect(graph).toHaveAttribute('data-mermaid-fullscreen', 'true')
        const voucher = graph.getByRole('button', { name: '结果凭证', exact: true })
        await voucher.press('Enter')
        await expect(voucher).toHaveAttribute('aria-pressed', 'true')
        await expect(inspection).toContainText('结果凭证')
        await expect(graph).toHaveAttribute('data-mermaid-fullscreen', 'true')
        await page.keyboard.press('Escape')
        await expect(inspection).toHaveText('')
        await expect(voucher).toBeFocused()
        await expect(graph).toHaveAttribute('data-mermaid-fullscreen', 'true')
        await page.keyboard.press('Escape')
        await expect(fullscreen).toBeFocused()

        const product = buildDevDocsLocation({ path: 'docs/architecture/主数据源单据事实边界评审.md' })
        await page.goto(new URL(product.pathname + product.search, page.url()).href)
        const productChart = page.locator('.erp-dev-docs-markdown [data-mermaid-status="rendered"]').filter({ hasText: '显式规格' })
        const checkLabels = async (container) => {
          const labels = container.locator('g.edgeLabel foreignObject p')
          await expect(labels).toHaveText(['显式规格', '按产品和版本管理'])
          const clipped = await labels.evaluateAll((items) => items.filter((label) => {
            const outer = label.closest('foreignObject').getBoundingClientRect()
            const inner = label.getBoundingClientRect()
            return inner.height <= 0 || inner.bottom > outer.bottom + 0.5 || inner.top < outer.top - 0.5 ||
              inner.left < outer.left - 0.5 || inner.right > outer.right + 0.5
          }).map((label) => label.textContent))
          assert.deepEqual(clipped, [], '正文行高不能裁切图内标签及其边框')
        }
        await productChart.waitFor()
        await checkLabels(productChart)
        await productChart.locator('[data-diagram-layout-action]').click()
        await expect(productChart).toHaveAttribute('data-mermaid-direction', 'LR')
        await checkLabels(productChart)
        await productChart.locator('[data-line-kind="main"]').press('ArrowRight')
        await expect(productChart.locator('path[data-graph-wire][data-connection-focus="lit"]')).toHaveCount(1)
        const exportedProduct = await openDownload('产品、规格和物料清单的归属.svg', () => productChart.locator('[data-diagram-export-action]').click())
        await expect(exportedProduct.locator('[data-connection-focus], .erp-connections__hit, [data-graph-wire]')).toHaveCount(0)
        await checkLabels(exportedProduct)

        const { pathname, search } = buildDevDocsLocation({ path: 'docs/design/打印模板字段与编辑行为清单.md' })
        await page.goto(new URL(pathname + search, page.url()).href)
        await page.getByRole('link', { name: '窗口传参和初始草稿', exact: true }).click()
        const sequenceTitle = '独立窗口读取打印草稿'
        const sequenceLabel = '返回独立草稿'
        const sequenceGraph = page.locator('.erp-dev-docs-markdown .erp-markdown-mermaid').filter({ hasText: sequenceLabel })
        await sequenceGraph.locator('.erp-markdown-mermaid__canvas > svg').waitFor()
        await expect(sequenceGraph.locator('svg > title')).toHaveText(sequenceTitle)
        await expect(sequenceGraph.locator('[data-diagram-layout-action]')).toBeDisabled()
        await expect(sequenceGraph.locator('[data-diagram-legend-action]')).toHaveAttribute('aria-pressed', 'true')
        await expect(sequenceGraph.locator('.erp-connections > aside[data-diagram-legend-target]')).toContainText('横向消息')
        await expect(sequenceGraph.locator('.erp-diagram-view-controls [data-diagram-legend-target]')).toHaveCount(0)
        await chooseDiagramOverview(sequenceGraph.locator('[data-diagram-zoom-action="fit-all"]'))
        await expect(sequenceGraph.getByRole('button', { name: '查看图形规范', exact: true })).toBeVisible()
        await expect(sequenceGraph.locator('.erp-diagram-view-controls__actions button')).toHaveCount(9)
        const zoomIn = sequenceGraph.locator('[data-diagram-zoom-action="zoom-in"]')
        await expect(zoomIn).toBeVisible()
        await expect(sequenceGraph.locator('.erp-diagram-view-controls button')).toHaveCount(10)
        const smallest = () => sequenceGraph.locator('.erp-markdown-mermaid__canvas svg text').evaluateAll((items) =>
          Math.min(...items.filter((item) => item.textContent.trim()).map((item) =>
            parseFloat(getComputedStyle(item).fontSize) * item.getScreenCTM().d)))
        await expect.poll(smallest).toBeLessThan(12)
        await zoomToReadable(zoomIn, smallest)
        await expect.poll(smallest).toBeGreaterThanOrEqual(12)
        await expect(sequenceGraph.locator('.erp-diagram-view-controls button')).toHaveCount(10)
        await sequenceGraph.locator('[data-diagram-zoom-action="fit-all"]').click()
        await expect(zoomIn).toBeVisible()
        const sequenceExport = sequenceGraph.getByRole('button', { name: '导出 SVG', exact: true })
        await expect(sequenceExport).toBeEnabled()
        const sequence = await openDownload(`${sequenceTitle}.svg`, () => sequenceExport.press('Enter'))
        await expect(sequence).toContainText(sequenceLabel)
        await expect(sequence).not.toContainText('按所属规则纠正')
        await page.emulateMedia({ media: 'print' })
        await expect(sequenceExport).toBeHidden()
        await page.emulateMedia({ media: 'screen' })
      } finally {
        await detached.close()
        await rm(folder, { force: true, recursive: true })
      }
    },
  }
}
