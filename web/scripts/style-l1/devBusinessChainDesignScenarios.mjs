import { expect } from 'playwright/test'
import { createDevBusinessChainDesignFullscreenScenarios } from './devBusinessChainDesignFullscreenAssertions.mjs'
import { createDevBusinessChainDesignViewportScenarios } from './devBusinessChainDesignViewportScenarios.mjs'
import { createDevBusinessChainDesignMainlineScenarios } from './devBusinessChainDesignMainlineScenarios.mjs'
import { createDevBusinessChainMapScenarios } from './devBusinessChainMapScenarios.mjs'
import { createDevFlowExplorerScenarios } from './devFlowExplorerScenarios.mjs'

export function createDevBusinessChainDesignScenarios({
  assert,
  assertNoHorizontalOverflow,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    ...createDevFlowExplorerScenarios({ assert, assertNoHorizontalOverflow, startNoWriteAudit }),
    ...createDevBusinessChainMapScenarios({ assert, startNoWriteAudit }),
    ...createDevBusinessChainDesignFullscreenScenarios({
      assert,
      startNoWriteAudit,
    }),
    ...createDevBusinessChainDesignViewportScenarios({
      assert,
      startNoWriteAudit,
    }),
    ...createDevBusinessChainDesignMainlineScenarios({
      assert,
      startNoWriteAudit,
    }),
    {
      name: 'dev-business-chain-design-desktop',
      path: '/__dev/flow-explorer?chain=purchase_to_inventory',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const editor = page.getByRole('region', { name: '流程探索', exact: true })
        const search = editor.getByRole('textbox', { name: '搜索链路或业务节点' })
        await search.fill('IQC 确认')
        await search.press('Enter')
        const result = editor.getByRole('button', { name: '查看：IQC 确认本行检验通过', exact: true })
        await result.press('Enter')
        const card = editor.locator('.erp-chain-design__card')
        const path = card.getByRole('region', { name: '输入、办理与结果', exact: true })
        await expect(path.getByRole('button', { name: '自动建立逐行待检 IQC', exact: true })).toBeVisible()
        await expect(path.getByRole('button', { name: '仓库确认本次合格行入库', exact: true })).toBeVisible()
        await expect(card.locator('summary, [role=tab], [role=combobox]')).toHaveCount(0)
        const quality = card.getByRole('region', { name: '质量检验状态图', exact: true })
        const edge = quality.locator('.edgeLabel[data-graph-edge="SUBMITTED->PASSED"][role="button"]')
        await edge.press('Enter')
        await expect(quality.locator('[data-graph-node]')).toHaveCount(5)
        await expect(quality.locator('[data-graph-node="REJECTED"]')).toBeVisible()
        await card.press('Escape')
        await expect(result).toBeFocused()
        await result.click()
        await card.getByRole('button', { name: '聚焦此处' }).click()
        await expect(editor.locator('[data-map-scope="local"]')).toBeVisible()
        await expect(editor.getByRole('button', { name: /加入：|拖出连线|撤销|重做/u })).toHaveCount(0)
        await card.getByRole('button', { name: '关闭画布说明' }).click()
        await page.goBack()
        await expect(card).toBeVisible()
        await card.press('Escape')
        await expect(result).toBeFocused()
        await assertNoHorizontalOverflow(page)
        assert.deepEqual(writes.get(page), [], '查规则、聚焦和返回不调用业务写接口')
      },
    },
  ]
}
