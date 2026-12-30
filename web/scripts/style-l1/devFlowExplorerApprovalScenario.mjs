import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { chooseExplorerAction, chooseGranularity, chooseLayout } from './devFlowExplorerControls.mjs'

export function createFlowExplorerApprovalScenario({ assert }) {
  return {
    name: 'dev-flow-explorer-approval-outlets',
    path: '/__dev/flow-explorer?chain=sales_to_production',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 3,
    verify: async (page) => {
      await page.locator('[data-design-node]').first().waitFor()
      // Keep the export and route geometry checks on the horizontal swimlane layout.
      await chooseLayout(page, '业务泳道')
      const viewport = page.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = page.getByRole('button', { name: '适应画布全图', exact: true })
      const surface = viewport.locator('.erp-chain-design__surface')
      const tags = viewport.locator('[data-outlet-label]')
      const geometry = (selector = '[data-outlet-label]') => surface.evaluate((element, selector) => {
        const view = element.parentElement.getBoundingClientRect()
        const origin = element.getBoundingClientRect()
        const scale = new DOMMatrix(getComputedStyle(element).transform).a
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const labels = [...element.querySelectorAll(selector)]
        const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        return {
          scale,
          labels: labels.map((label) => {
            const box = label.getBoundingClientRect()
            const leader = label.previousElementSibling.getBoundingClientRect()
            const path = label.closest('[data-design-edge]').querySelector('.erp-chain-design__edge')
            const group = path.parentElement
            const hit = group.querySelector('.erp-chain-design__edge-hit')
            const length = path.getTotalLength()
            const matrix = path.getScreenCTM()
            const start = path.getPointAtLength(0).matrixTransform(matrix)
            const end = path.getPointAtLength(length).matrixTransform(matrix)
            const marker = element.querySelector('[data-design-arrow="main"]')
            const inset = marker.markerWidth.baseVal.value * marker.refX.baseVal.value / marker.viewBox.baseVal.width
            const middle = path.getPointAtLength((length - inset) / 2).matrixTransform(matrix)
            const horizontal = Math.abs(start.y - end.y) < 0.1
            const clearance = horizontal ? Math.max(end.x - box.right, box.left - end.x) : Math.max(end.y - box.bottom, box.top - end.y)
            const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(matrix.inverse())
            const card = [...element.querySelectorAll('[data-design-node]')].find((node) => node.dataset.designNode === group.dataset.edgeFrom)
            return {
              text: label.textContent,
              mode: label.dataset.labelPlacement,
              d: path.getAttribute('d'),
              anchor: label.getAttribute('transform'),
              onLine: hit.isPointInStroke(center),
              cardHeight: card.getBoundingClientRect().height,
              midpointDistance: Math.hypot((box.left + box.right) / 2 - middle.x, (box.top + box.bottom) / 2 - middle.y),
              clearance,
              arrowLength: inset * scale,
              labelBox: [(box.left - origin.left) / scale, (box.top - origin.top) / scale, box.width / scale, box.height / scale],
              pixels: scale * parseFloat(getComputedStyle(label.querySelector('text')).fontSize),
              height: box.height,
              radius: label.querySelector('rect').rx.baseVal.value * scale,
              inView: box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom,
              clear: cards.every((card) => !overlaps(box, card)) && labels.every((other) => other === label || !overlaps(box, other.getBoundingClientRect())),
              leader: Math.hypot(leader.width, leader.height),
            }
          }),
        }
      }, selector)
      await expect(tags).toHaveCount(2)
      await fit.click()
      const atFit = await geometry()
      assert(atFit.scale < 0.45, '用整链全图尺寸核对可读性')
      for (const label of atFit.labels) {
        assert(Math.abs(label.pixels - 12 * atFit.scale) < 0.1 && label.inView && label.clear &&
          Math.abs(label.height - 28 * atFit.scale) < 0.2 && Math.abs(label.radius - 14 * atFit.scale) < 0.2, JSON.stringify(label))
        if (label.mode === 'callout') {
          assert(label.leader > 0 && label.leader < 50, '短箭头的引线应在出口附近')
        } else {
          assert(label.mode === 'inline' && label.leader === 0 && label.clearance > label.arrowLength, JSON.stringify(label))
        }
      }
      await page.getByRole('button', { name: '重置画布为 100%', exact: true }).click()
      assert((await geometry()).labels.every((label) => Math.abs(label.pixels - 12) < 0.1))
      await fit.click()
      const close = page.getByRole('button', { name: '关闭画布说明', exact: true })
      for (const [label, destination] of [['通过', '生效销售订单'], ['驳回', '驳回销售订单']]) {
        await tags.filter({ hasText: label }).locator('text').click()
        const detail = page.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(detail).toContainText('订单审批')
        await expect(detail).toContainText(destination)
        await close.click()
      }
      const ends = ['销售订单受理完成', '销售订单审批驳回结束']
      await expect(viewport.locator('[data-node-outline="end"]')).toHaveCount(2)
      for (const title of ends) {
        const node = viewport.locator('[data-terminal][data-node-outline="end"]').getByRole('button', { name: `查看节点：${title}`, exact: true })
        await expect(node).toBeInViewport({ ratio: 0.99 })
        await expect(node).toHaveCSS('border-top-style', 'none')
        await expect(node.locator('[data-notation-mark="end"]')).toHaveAttribute('stroke-width', '3')
        await expect(node.locator('..')).toHaveAttribute('data-terminal', 'true')
        await node.click()
        await expect(page.locator('.erp-chain-design__card')).toHaveCount(0)
        await page.getByRole('button', { name: '查看节点资料', exact: true }).click()
        await expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible()
        await close.click()
      }
      const folder = process.env.STYLE_L1_OUTPUT_DIR
      if (folder) await page.screenshot({ path: `${folder}/sales-approval-fit.png` })
      const legend = page.getByRole('complementary', { name: '画布图例', exact: true })
      const endKey = legend.locator('[data-legend-outline="end"]')
      await expect(endKey.locator(':scope > span:last-of-type')).toHaveText('业务结果 · 本次流程结束')
      await expect(endKey.locator('b')).toHaveText(String(await viewport.locator('[data-design-node][data-node-outline="end"]').count()))
      await expect(legend.locator('[data-node-outline="end"]')).toHaveCount(1)
      await expect(legend).not.toContainText(/连线条件|点选可查看完整说明|同号圆标/u)
      await expect(legend.locator('[data-path-meaning="condition"]')).toContainText('条件分支')
      await expect(viewport.locator('[data-design-edge]:has([data-outlet-label]) [marker-start]')).toHaveCount(2)
      const displayed = (await geometry()).labels.map(({ text, mode }) => [text, mode === 'callout'])
      const files = {}
      const exportFile = async (format) => {
        await chooseExplorerAction(page, '导出当前范围')
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        await expect(dialog.getByRole('checkbox', { name: '附带图例' })).toBeChecked()
        const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click()])
        await expect(dialog).toBeHidden()
        return fs.readFile(await download.path())
      }
      for (const format of ['SVG', 'PNG']) {
        files[format] = await exportFile(format)
        if (folder) await fs.writeFile(`${folder}/sales-approval-rejection.${format.toLowerCase()}`, files[format])
      }
      const exported = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const groups = [...doc.querySelectorAll('[data-export-label]')].filter((g) => ['通过', '驳回'].includes(g.querySelector('text')?.textContent))
        const frames = [...doc.querySelectorAll('[data-export-node]')].filter((node) => node.textContent.includes('本次终止')).map((node) => node.querySelector('[data-notation-mark="end"]'))
        return {
          width: Number(doc.documentElement.getAttribute('width')),
          height: Number(doc.documentElement.getAttribute('height')),
          tags: groups.map((g) => [g.querySelector('text').textContent, !!g.querySelector('line')]),
          ends: frames.map((r) => [r.getAttribute('stroke-width'), r.getAttribute('stroke-dasharray')]),
          origins: groups.map((g) => g.parentElement.querySelector('path').getAttribute('marker-start')),
          legend: !!doc.querySelector('[data-export-legend-outline="end"]') && !!doc.querySelector('[data-export-meaning-key="condition"]'),
          instructions: /连线条件|点选可查看完整说明|同号圆标/u.test(doc.documentElement.textContent),
        }
      }, files.SVG.toString())
      assert.deepEqual(exported.tags, displayed)
      assert.deepEqual(exported.ends, [['3', 'none'], ['3', 'none']])
      assert.deepEqual(exported.origins, ['url(#export-conditional)', 'url(#export-conditional)'])
      assert(exported.legend)
      assert.equal(exported.instructions, false)
      assert.equal(files.PNG.readUInt32BE(16), exported.width * 2)
      assert.equal(files.PNG.readUInt32BE(20), exported.height * 2)

      await chooseGranularity(page, '节点明细')
      await expect(viewport.locator('[data-design-node]')).toHaveCount(23)
      await expect(viewport.locator('[data-design-edge]')).toHaveCount(23)
      const reviewRoutes = await surface.evaluate((element) => {
        const routes = [...element.querySelectorAll('[data-design-edge]')].map((edge) => {
          const hit = edge.querySelector('.erp-chain-design__edge-hit')
          const paint = edge.querySelector('.erp-chain-design__edge')
          const d = hit.getAttribute('d')
          const runs = []
          let point
          for (const [, command, values] of d.matchAll(/([MHVQ]) ([^MHVQ]+)/gu)) {
            const coordinates = values.trim().split(/\s+/u).map(Number)
            let end = coordinates.slice(-2)
            if (command === 'H') end = [coordinates[0], point[1]]
            if (command === 'V') end = [point[0], coordinates[0]]
            if (command === 'H' || command === 'V') runs.push({ start: point, end, horizontal: command === 'H' })
            point = end
          }
          return { name: edge.getAttribute('aria-label'), runs, tip: point, hit, paint }
        })
        const between = (value, a, b) => value > Math.min(a, b) && value < Math.max(a, b)
        const crosses = (a, b) => {
          if (a.horizontal === b.horizontal) return null
          const [h, v] = a.horizontal ? [a, b] : [b, a]
          return between(v.start[0], h.start[0], h.end[0]) && between(h.start[1], v.start[1], v.end[1])
            ? new DOMPoint(v.start[0], h.start[1]) : null
        }
        const pairCrosses = (a, b) => a.runs.flatMap((run) => b.runs.map((other) => crosses(run, other)).filter(Boolean))
        const main = routes.find(({ name }) => name === '查看连线：生效销售订单 → 订单评审')
        const engineering = routes.find(({ name }) => name === '查看连线：工程资料 → 订单评审')
        const crossings = routes.flatMap((route, index) => routes.slice(index + 1).flatMap((other) => pairCrosses(route, other)))
        const endpoints = routes.every(({ hit, paint }) => {
          const a = hit.getPointAtLength(hit.getTotalLength())
          const b = paint.getPointAtLength(paint.getTotalLength())
          return a.x === b.x && a.y === b.y && Boolean(paint.getAttribute('marker-end'))
        })
        return {
          crossings,
          continuous: routes.every(({ hit, paint }) => hit.getAttribute('d') === paint.getAttribute('d') &&
            hit.getAttribute('d').match(/\bM /gu).length === 1),
          endpoints,
          review: pairCrosses(main, engineering).length,
          main: main.tip,
          engineering: engineering.tip,
          pathData: routes.map(({ paint }) => paint.getAttribute('d')),
        }
      })
      assert.equal(reviewRoutes.crossings.length, 0)
      assert(reviewRoutes.continuous)
      assert(reviewRoutes.endpoints && reviewRoutes.review === 0, JSON.stringify(reviewRoutes))
      assert(reviewRoutes.main[0] < reviewRoutes.engineering[0] && reviewRoutes.main[1] < reviewRoutes.engineering[1])
      const release = viewport.getByRole('button', { name: '查看连线：发布生产订单 → 生产订单', exact: true })
      await release.press('Enter')
      await expect(page.getByRole('dialog', { name: '接入条件', exact: true })).toContainText('生产订单')
      await close.click()
      const pictured = async () => {
        const value = await geometry('[data-readable-label]')
        return { ...value, labels: value.labels.filter(({ text }) => ['通过', '直接评审', '先办工程资料'].includes(text)) }
      }
      const reset = page.getByRole('button', { name: '重置画布为 100%', exact: true })
      await reset.click()
      const natural = await pictured()
      assert.equal(natural.scale, 1)
      const naturalSvg = (await exportFile('SVG')).toString()
      const zoomOut = page.getByRole('button', { name: '缩小画布', exact: true })
      for (let i = 0; i < 4; i++) await zoomOut.click()
      const reduced = await pictured()
      assert(reduced.scale > 0.45 && reduced.scale < 0.5)
      for (const view of [natural, reduced]) {
        assert.deepEqual(view.labels.map(({ text }) => text).sort(), ['先办工程资料', '直接评审', '通过'].sort())
        for (const label of view.labels) {
          assert(label.mode === 'inline' && label.onLine && label.leader === 0, JSON.stringify(label))
          assert(Math.abs(label.height / label.cardHeight - 28 / 88) < 0.005 && Math.abs(label.pixels - 12 * view.scale) < 0.1, JSON.stringify(label))
        }
      }
      const placement = ({ labels }) => labels.map(({ text, anchor, d }) => [text, anchor, d])
      assert.deepEqual(placement(reduced), placement(natural), '缩放保留胶囊所在的路径与画布坐标')
      if (folder) {
        await page.mouse.move(0, 0)
        await page.screenshot({ path: `${folder}/sales-approval-48-percent.png` })
      }
      const scaledSvg = (await exportFile('SVG')).toString()
      const exportedPaths = await page.evaluate((svg) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-edge]')].map((edge) => {
          const shape = edge.querySelector(':scope > path')
          return [shape.getAttribute('d'), Boolean(shape.getAttribute('marker-end'))]
        })
      }, scaledSvg)
      assert.deepEqual(exportedPaths, reviewRoutes.pathData.map((d) => [d, true]))
      if (folder) await fs.writeFile(`${folder}/sales-crossings.svg`, scaledSvg)
      const labelGeometry = (svg) => page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        return [...doc.querySelectorAll('[data-export-label]')].flatMap((group) => {
          const text = group.querySelector('text')?.textContent
          if (!['通过', '直接评审', '先办工程资料'].includes(text)) return []
          const rect = group.querySelector('rect')
          return [[text, ...['x', 'y', 'width', 'height', 'rx', 'stroke-width'].map((attr) => Number(rect.getAttribute(attr)))]]
        })
      }, svg)
      const before = await labelGeometry(naturalSvg)
      const after = await labelGeometry(scaledSvg)
      assert.equal(before.length, 3)
      assert.equal(after.length, before.length)
      for (const [[fullText, ...fullBox], [smallText, ...smallBox]] of before.map((label, index) => [label, after[index]])) {
        assert.equal(fullText, smallText)
        assert(fullBox.every((value, index) => Math.abs(value - smallBox[index]) < 0.03), fullText)
      }

      await page.goto(new URL('/__dev/flow-explorer?chain=inventory_adjustment', page.url()).href)
      await expect(viewport.locator('[data-outlet-label="通过"]')).toBeVisible()
      await chooseGranularity(page, '节点明细')
      await chooseLayout(page, '阶段排布')
      await chooseLayout(page, '业务泳道')
      const verifyInventory = async (axis, screenshot) => {
        await fit.click()
        const { labels: [label], scale } = await geometry()
        assert.equal(label.text, '通过')
        assert.match(label.d, axis === 'horizontal' ? /^M [\d.]+ [\d.]+ H [\d.]+$/u : /^M [\d.]+ [\d.]+ V [\d.]+$/u)
        assert(label.mode === 'inline' && label.midpointDistance < 0.255 * scale && label.leader === 0, JSON.stringify(label))
        assert(label.clear && label.inView && Math.abs(label.pixels - 12 * scale) < 0.1 && label.clearance > label.arrowLength, JSON.stringify(label))
        if (folder && screenshot) await viewport.screenshot({ path: `${folder}/${screenshot}` })
        return label
      }
      const horizontal = await verifyInventory('horizontal', 'inventory-approval-horizontal.png')
      const inventorySvg = (await exportFile('SVG')).toString()
      const projected = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const group = [...doc.querySelectorAll('[data-export-edge]')].find((edge) => edge.querySelector('text')?.textContent === '通过')
        const rect = group.querySelector('rect')
        return { d: group.querySelector('path').getAttribute('d'), leader: !!group.querySelector('line'), box: ['x', 'y', 'width', 'height'].map((attr) => Number(rect.getAttribute(attr))) }
      }, inventorySvg)
      assert.equal(projected.d, horizontal.d)
      assert.equal(projected.leader, false)
      assert(projected.box.every((value, index) => Math.abs(value - horizontal.labelBox[index]) < 0.02))
      if (folder) await fs.writeFile(`${folder}/inventory-approval.svg`, inventorySvg)
      await page.locator('[data-diagram-layout-action="toggle"]').click()
      await expect(viewport).toHaveAttribute('data-direction', 'TB')
      await verifyInventory('vertical', 'inventory-approval-vertical.png')
    },
  }
}
