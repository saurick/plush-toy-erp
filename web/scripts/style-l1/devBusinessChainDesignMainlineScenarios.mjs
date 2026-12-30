import { expect } from 'playwright/test'
import { chooseNodeObject, verifyNodeRelations } from './modelWorkspaceMenu.mjs'
import { grainControl, chooseGranularity } from './devFlowExplorerControls.mjs'

export function createDevBusinessChainDesignMainlineScenarios({
  assert,
  startNoWriteAudit,
}) {
  const writes = new WeakMap()
  return [
    {
      name: 'dev-business-chain-design-mainline-desktop',
      path: '/__dev/flow-explorer?chain=sales_to_production',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        const canvas = editor.getByRole('region', {
          name: '流程探索画布',
          exact: true,
        })
        const nodes = editor.locator('[data-design-node]')
        const card = editor.locator('.erp-chain-design__card')
        const working = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('plush-workbench:business-chain-design:reading')))
        await expect(canvas).toHaveAttribute('data-map-scope', 'whole')
        await chooseGranularity(editor, '含异常步骤')
        const beforeGranularity = await working()
        const granularity = grainControl(editor)
        const steps = granularity.getByRole('radio', { name: '含异常步骤' })
        await expect(steps).toBeChecked()
        await steps.focus()
        assert.deepEqual(await working(), beforeGranularity, '聚焦颗粒度不会修改画布')
        await steps.press('ArrowRight')
        await expect(granularity.getByRole('radio', { name: '节点明细' })).toBeChecked()
        await expect(canvas).toHaveAttribute('data-view-mode', 'all')
        const detailed = await working()
        assert.deepEqual(detailed.map, beforeGranularity.map, '颗粒度不扩大范围或改变展开状态')
        assert.deepEqual(detailed.nodes, beforeGranularity.nodes, '颗粒度不新增节点并保留位置')
        assert.deepEqual(detailed.edges, beforeGranularity.edges, '颗粒度切换保留已载入关系')
        await chooseGranularity(editor, '含异常步骤')
        assert.deepEqual((await working()).nodes, beforeGranularity.nodes, '返回业务步骤保留位置')
        await expect(canvas).toHaveAttribute('data-view-mode', 'exception')
        for (const label of ['老板批准用料', '财务批准采购']) {
          await expect(
            editor.getByRole('button', {
              name: `查看节点：${label}`,
              exact: true,
            })
          ).toHaveCount(1)
        }
        await expect(
          editor.getByRole('button', {
            name: '查看节点：自动汇总用料并完成两级审核',
            exact: true,
          })
        ).toHaveCount(0)
        await editor
          .getByRole('button', { name: '全屏探索', exact: true })
          .click()
        await editor
          .getByRole('button', { name: '适应画布全图', exact: true })
          .click()
        await expect(editor.getByRole('button', { name: '适应画布全图' })).toHaveAttribute('aria-pressed', 'true')
        await expect(editor.locator('[data-picker="sales-variant"]')).toHaveCount(0)
        const content = await working()
        const activate = canvas.getByRole('button', { name: '查看节点：生效销售订单', exact: true })
        await activate.click()
        await expect(page.locator('.erp-chain-design__card')).toHaveCount(0)
        await page.getByRole('button', { name: '查看节点资料', exact: true }).click()
        const variant = card.getByRole('region', { name: '销售订单受理（审批 + 工程 + PMC）', exact: true })
        await chooseNodeObject(card, '所属流程', '销售订单受理（审批 + PMC）')
        await expect(card.getByRole('region', { name: '销售订单受理（审批 + PMC）', exact: true })).toBeVisible()
        await chooseNodeObject(card, '所属流程', '销售订单受理（审批 + 工程 + PMC）')
        await expect(variant).toBeVisible()
        await verifyNodeRelations(variant, '任务与单据')
        await expect(activate).toHaveAttribute('aria-pressed', 'true')
        await expect(card.getByRole('button', { name: '展开此节点' })).toHaveCount(0)
        await expect(canvas.locator('[data-edge-from$=":activate_sales_order"][data-edge-to$=":order_review"]')).toHaveCount(1)
        const taskMap = variant.getByRole('region', { name: '任务与单据关系图', exact: true })
        await expect(taskMap.locator('[data-graph-node][aria-pressed="true"]')).toContainText('生效销售订单')
        for (const name of ['工程资料', '订单审批', '订单评审']) {
          await expect(taskMap.getByRole('button', { name, exact: true }).first()).toBeVisible()
        }
        await card
          .getByRole('button', { name: '关闭画布说明', exact: true })
          .click()
        assert.deepEqual(await working(), content, '查看关联任务不改变视图')
        const count = await nodes.count()
        await chooseGranularity(editor, '节点明细')
        assert(
          (await nodes.count()) > count,
          '节点明细显示办理步骤间已载入的单据和业务记录'
        )
        await chooseGranularity(editor, '含异常步骤')
        assert.deepEqual(
          (await working()).nodes,
          content.nodes,
          '切换范围保留位置'
        )
        for (const width of [1024, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          await editor
            .getByRole('button', { name: '适应画布全图', exact: true })
            .click()
          await expect(
            editor.getByRole('button', { name: '导出当前范围', exact: true })
          ).toBeInViewport()
          const bounds = await canvas.boundingBox()
          assert(
            await nodes.evaluateAll(
              (items, b) =>
                items.every((item) => {
                  const r = item.getBoundingClientRect()
                  return (
                    r.left >= b.x &&
                    r.right <= b.x + b.width + 1 &&
                    r.top >= b.y &&
                    r.bottom <= b.y + b.height + 1
                  )
                }),
              bounds
            ),
            '步骤总览完整位于画布内'
          )
        }
        assert.deepEqual(
          writes.get(page),
          [],
          '流程探索、状态预览与保存不调用业务写接口'
        )
      },
    },
  ]
}
