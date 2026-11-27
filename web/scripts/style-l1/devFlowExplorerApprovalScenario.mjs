import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { chooseExplorerAction } from './devFlowExplorerControls.mjs'

export function createFlowExplorerApprovalScenario({ assert }) {
  return {
    name: 'dev-flow-explorer-approval-outlets',
    path: '/__dev/flow-explorer?chain=sales_to_production',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 3,
    verify: async (page) => {
      const layerMenu = page.locator('button[data-picker="layers"]')
      await page.locator('[data-design-node]').first().waitFor()
      if (await layerMenu.isVisible()) await layerMenu.click()
      await page.getByRole('checkbox', { name: '异常与回接', exact: true }).check()
      const closeLayers = page.getByRole('button', { name: '关闭显示内容', exact: true })
      if (await closeLayers.isVisible()) await closeLayers.click()
      const viewport = page.getByRole('region', { name: '流程探索画布', exact: true })
      const fit = page.getByRole('button', { name: '适应画布全图', exact: true })
      const surface = viewport.locator('.erp-chain-design__surface')
      const tags = viewport.locator('[data-outlet-label]')
      const geometry = () => surface.evaluate((element) => {
        const view = element.parentElement.getBoundingClientRect()
        const scale = new DOMMatrix(getComputedStyle(element).transform).a
        const cards = [...element.querySelectorAll('[data-design-node]')].map((card) => card.getBoundingClientRect())
        const labels = [...element.querySelectorAll('[data-outlet-label]')]
        const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        return {
          scale,
          labels: labels.map((label) => {
            const box = label.getBoundingClientRect()
            const leader = label.previousElementSibling.getBoundingClientRect()
            return {
              text: label.textContent,
              pixels: scale * parseFloat(getComputedStyle(label.querySelector('text')).fontSize),
              inView: box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom,
              clear: cards.every((card) => !overlaps(box, card)) && labels.every((other) => other === label || !overlaps(box, other.getBoundingClientRect())),
              leader: Math.hypot(leader.width, leader.height),
            }
          }),
        }
      })
      await expect(tags).toHaveCount(2)
      await fit.click()
      const atFit = await geometry()
      assert(atFit.scale < 0.45, '用整链全图尺寸核对可读性')
      for (const label of atFit.labels) {
        assert(Math.abs(label.pixels - 12) < 0.1 && label.inView && label.clear, JSON.stringify(label))
        assert(label.leader > 0 && label.leader < 50, '引线应在出审批节点的两条短箭头附近')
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
      await expect(viewport.locator('[data-node-outline="capsule"]')).toHaveCount(2)
      for (const title of ends) {
        const node = viewport.locator('[data-terminal][data-node-outline="capsule"]').getByRole('button', { name: `查看节点：${title}`, exact: true })
        await expect(node).toBeInViewport({ ratio: 0.99 })
        await expect(node).toHaveCSS('border-top-style', title === ends[1] ? 'dashed' : 'solid')
        await node.click()
        await expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible()
        await close.click()
      }
      const folder = process.env.STYLE_L1_OUTPUT_DIR
      if (folder) await page.screenshot({ path: `${folder}/sales-approval-fit.png` })
      await page.getByRole('button', { name: '图例与操作说明', exact: true }).click()
      const legend = page.getByRole('dialog', { name: '画布图例', exact: true })
      await expect(legend).toContainText('胶囊 · 本次流程结束')
      await expect(legend).toContainText('出口条件')
      await page.keyboard.press('Escape')
      const files = {}
      for (const format of ['SVG', 'PNG']) {
        await chooseExplorerAction(page, '导出当前范围')
        const dialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        await expect(dialog.getByRole('checkbox', { name: '附带图例' })).toBeChecked()
        const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: `导出 ${format}`, exact: true }).click()])
        files[format] = await fs.readFile(await download.path())
        if (folder) await fs.writeFile(`${folder}/sales-approval-rejection.${format.toLowerCase()}`, files[format])
      }
      const exported = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
        const groups = [...doc.querySelectorAll('[data-export-outlet]')]
        const frames = [...doc.querySelectorAll('[data-export-node]')].filter((node) => node.textContent.includes('本次终止')).map((node) => node.querySelector('rect'))
        return {
          width: Number(doc.documentElement.getAttribute('width')),
          height: Number(doc.documentElement.getAttribute('height')),
          tags: groups.map((g) => [g.querySelector('text').textContent, !!g.querySelector('line'), g.querySelector('rect').hasAttribute('stroke-dasharray')]),
          ends: frames.map((r) => [Number(r.getAttribute('rx')) === Number(r.getAttribute('height')) / 2, r.hasAttribute('stroke-dasharray')]),
          legend: !!doc.querySelector('[data-export-legend-outline="capsule"]') && doc.documentElement.textContent.includes('出口条件'),
        }
      }, files.SVG.toString())
      assert.deepEqual(exported.tags, [['通过', true, false], ['驳回', true, true]])
      assert.deepEqual(exported.ends.sort(), [[true, false], [true, true]].sort())
      assert(exported.legend)
      assert.equal(files.PNG.readUInt32BE(16), exported.width * 2)
      assert.equal(files.PNG.readUInt32BE(20), exported.height * 2)
    },
  }
}
