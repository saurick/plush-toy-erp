import { expect } from 'playwright/test'
import { chooseChainScope } from './devFlowExplorerControls.mjs'

export function createDevBusinessChainMapScenarios({
  assert,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    {
      name: 'dev-business-chain-map-desktop',
      path: '/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_receipt',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const canvas = page.getByRole('region', { name: '流程探索画布', exact: true })
        const card = page.locator('.erp-chain-design__card')
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        await expect(card).toContainText('采购到货')
        const working = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('plush-workbench:business-chain-design:reading')))
        const camera = () => canvas.locator('.erp-chain-design__surface').evaluate((element) => element.style.transform)
        const selected = (name) => canvas.locator('[data-design-node][data-selected]').getByRole('button', { name: '查看节点：' + name, exact: true })
        const growth = page.getByRole('button', { name: /往前展开一步|往后展开一步|收起扩展/u })
        await expect(growth).toHaveCount(0)
        const divider = page.getByRole('separator', { name: '调整链路图宽度' })
        const panel = page.locator('.erp-chain-design__diagram-panel')
        const width = (await panel.boundingBox()).width
        await divider.press('ArrowLeft')
        await expect.poll(async () => (await panel.boundingBox()).width).toBeLessThan(width)
        await divider.press('Enter')
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(width, 0)
        await expect(card).toContainText('采购到货')
        const initial = await working()
        const neighbors = card.getByRole('region', { name: '输入、办理与结果', exact: true })
        await page.getByRole('button', { name: '放大画布', exact: true }).click()
        const origin = await camera()
        const originTitle = await card.locator(':scope > header h2').innerText()
        for (const label of ['自动建立逐行待检 IQC', '登记采购到货实点']) {
          await neighbors.getByRole('button', { name: label, exact: true }).click()
          await expect(card.locator(':scope > header h2')).toHaveText(originTitle)
          await expect(card.getByRole('button', { name: '返回上一项' })).toHaveCount(0)
          assert.equal(await camera(), origin)
          assert.deepEqual((await working()).map, initial.map)
        }
        await expect(selected(originTitle)).toBeVisible()
        await canvas.getByRole('button', { name: '查看节点：自动建立逐行待检 IQC', exact: true }).press('Enter')
        await expect(card.locator(':scope > header h2')).toHaveText('自动建立逐行待检 IQC')
        await card.getByRole('button', { name: '显示直接下游' }).click()
        await expect(canvas.getByRole('button', { name: '查看节点：IQC 确认本行检验通过', exact: true })).toBeVisible()
        const expanded = await working()
        assert(expanded.map.visibleIds.length > initial.map.visibleIds.length)
        assert.equal(expanded.map.focusId, initial.map.focusId)
        await card.getByRole('button', { name: '关闭画布说明' }).click()
        await page.reload()
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        assert.deepEqual((await working()).map.visibleIds, expanded.map.visibleIds)
        await chooseChainScope(page, '采购下单到入库应付')
        await expect(canvas).toHaveAttribute('data-map-scope', 'whole')
        await expect(growth).toHaveCount(0)
        await page.goBack()
        await expect(canvas).toHaveAttribute('data-map-scope', 'local')
        assert.deepEqual((await working()).map.visibleIds, expanded.map.visibleIds)
        assert.deepEqual(writes.get(page), [], '聚焦、展开与返回均只读')
      },
    },
  ]
}
