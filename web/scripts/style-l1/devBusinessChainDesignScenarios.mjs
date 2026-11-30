import { expect } from 'playwright/test'
import { chooseGranularity, chooseLayout, chooseExplorerAction, searchWholeLibrary } from './devFlowExplorerControls.mjs'
import { chooseChainNodeView } from './devBusinessChainNodeFilterAssertions.mjs'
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
      path: '/__dev/flow-explorer?new=blank',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: (page) => startNoWriteAudit(page, writes),
      verify: async (page) => {
        const editor = page.getByRole('region', {
          name: '流程探索',
          exact: true,
        })
        await searchWholeLibrary(editor)
        // Object-level gestures remain available through the complete node library.
        await chooseChainNodeView(page, editor, '全部')
        const saveStatus = editor.getByRole('status', {
          name: '视图保存状态',
          exact: true,
        })
        const exportButton = editor.getByRole('button', { name: '导出当前范围', exact: true })
        const fulfillmentDiagram = page.getByRole('img', { name: /环节总链与约定分支$/u })
        const add = async (name) => {
          await searchWholeLibrary(editor)
          await editor
            .getByRole('button', { name: `加入：${name}`, exact: true })
            .click()
          await editor
            .getByRole('button', { name: '关闭画布说明', exact: true })
            .click()
        }
        await expect(editor.getByRole('status', { name: '节点筛选结果' })).toHaveAttribute('title', '全库 11 条链路')
        await expect(saveStatus).toHaveCount(0)
        await expect(fulfillmentDiagram).toHaveCount(0)
        await expect(
          editor.getByRole('button', { name: '岗位高亮：全链路视角', exact: true })
        ).toBeVisible()
        await expect(editor.getByRole('combobox', { name: '选择收藏视图' })).toHaveCount(0)
        const browse = editor.getByRole('tab', { name: '浏览流程', exact: true })
        const edit = editor.getByRole('tab', { name: '编辑视图', exact: true })
        const createDraft = editor.getByRole('button', { name: '新建空白视图', exact: true })
        await expect(createDraft).toBeInViewport()
        const undo = editor.getByRole('button', { name: '撤销', exact: true })
        await expect(undo).toBeDisabled()
        await expect(exportButton).toBeDisabled()
        await expect(
          page.getByRole('link', { name: '业务规则', exact: true })
        ).toHaveAttribute('href', '/__dev/business-rules')
        await chooseLayout(editor, '阶段排布')
        await chooseGranularity(editor, '节点明细')
        await add('销售订单')
        await add('提交后启动受理')
        await add('销售订单受理流程')
        await expect.poll(() => editor.evaluate((element) =>
          element.querySelector('.erp-chain-design__viewport').getBoundingClientRect().width >=
            element.querySelector('.erp-chain-design__canvas-area').getBoundingClientRect().width - 2
        ), { message: '关闭详情后恢复全部画布宽度，再开始拖线' }).toBe(true)
        await expect(undo).toBeEnabled()
        await expect(saveStatus).toHaveCount(0)
        await editor.getByRole('button', { name: '切换画布为纵向布局', exact: true }).click()
        await expect(editor.getByRole('region', { name: '流程探索画布', exact: true })).toHaveAttribute('data-direction', 'TB')
        const from = editor.getByRole('button', {
          name: '从销售订单拖出连线',
          exact: true,
        })
        await expect(from).toBeVisible()
        const to = editor.getByRole('button', {
          name: '查看节点：提交后启动受理',
          exact: true,
        })
        const feedbackLabel = (status) => editor.locator(
          `[data-design-node][data-connection-feedback="${status}"] .erp-chain-design__target-label`
        )
        const a = await from.boundingBox()
        const b = await to.boundingBox()
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await page.mouse.down()
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {
          steps: 8,
        })
        await expect(feedbackLabel('known')).toHaveText('此方向有衔接规则')
        await page.mouse.up()
        await expect(
          editor.locator('[data-connection-status]')
        ).toHaveAttribute('data-connection-status', 'known')
        await expect(editor.locator('[data-design-edge]')).toHaveCount(0)
        const initialURL = page.url()
        await editor
          .getByRole('button', { name: '加入视图连线', exact: true })
          .click()
        await expect(editor.locator('[data-design-edge="known"]')).toHaveCount(
          1
        )
        await browse.click()
        await expect(from).toHaveCount(0)
        await edit.click()
        const relation = editor.getByRole('button', { name: '查看连线：销售订单 → 提交后启动受理', exact: true })
        const onLine = await relation.locator('.erp-chain-design__edge-hit').evaluate((path) => {
          const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
          return { x, y }
        })
        await page.mouse.click(onLine.x, onLine.y)
        await expect(editor.locator('[data-connection-status]')).toHaveAttribute('data-connection-status', 'known')
        await expect(editor.getByRole('button', { name: '继续选点', exact: true })).toHaveCount(0)
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await chooseExplorerAction(editor, '撤销')
        await expect(editor.locator('[data-design-edge]')).toHaveCount(0)
        await expect(editor.locator('[data-design-node]')).toHaveCount(3)
        await chooseExplorerAction(editor, '重做')
        await expect(editor.locator('[data-design-edge="known"]')).toHaveCount(1)
        assert.equal(page.url(), initialURL, '画布连线与条件检查不触发页面跳转')
        await from.click()
        const blocked = editor.getByRole('button', {
          name: '查看节点：销售订单受理流程',
          exact: true,
        })
        await blocked.focus()
        await expect(feedbackLabel('blocked')).toHaveText('不能直连')
        await blocked.press('Enter')
        await expect(
          editor.locator('[data-connection-status]')
        ).toHaveAttribute('data-connection-status', 'blocked')
        await expect(
          editor.getByRole('button', { name: '加入视图连线', exact: true })
        ).toHaveCount(0)
        await editor
          .getByRole('button', { name: '取消连线', exact: true })
          .click()
        await add('采购订单')
        await from.click()
        const unknownPort = editor.getByRole('button', { name: '连接至采购订单', exact: true })
        await unknownPort.hover()
        await expect(feedbackLabel('unknown')).toHaveText('连接规则待核对')
        await expect(unknownPort).toHaveCSS('border-top-style', 'dashed')
        await unknownPort.click()
        await expect(
          editor.locator('[data-connection-status]')
        ).toHaveAttribute('data-connection-status', 'unknown')
        await editor
          .getByRole('button', { name: '保留待核对参考线', exact: true })
          .click()
        await expect(
          editor.locator('[data-design-edge="unknown"] .erp-chain-design__edge')
        ).not.toHaveAttribute('marker-end', /.+/u)
        const originalViewport = page.viewportSize()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await to.click()
        const selected = editor.locator('[data-design-node][data-selected]').filter({
          has: page.getByRole('button', { name: '查看节点：提交后启动受理', exact: true }),
        })
        await expect(selected).toHaveCount(1)
        await expect(to).toHaveCSS('outline-width', '2px')
        const outline = () => to.evaluate((node) => getComputedStyle(node).outline)
        const selectedOutline = await outline()
        await from.click()
        await to.hover()
        await expect(feedbackLabel('known')).toBeVisible()
        await expect(selected).toHaveCount(1)
        assert.equal(await outline(), selectedOutline, '拖到已选节点时保留选中外圈')
        assert(await selected.evaluate((node) => {
          const body = node.querySelector('.erp-chain-design__node-body').getBoundingClientRect()
          const port = node.querySelector('.erp-chain-design__target-port').getBoundingClientRect()
          const label = node.querySelector('.erp-chain-design__target-label').getBoundingClientRect()
          return (port.bottom < body.top || port.right < body.left) && label.bottom < body.top
        }), '连接点与反馈文字避开选中节点')
        await to.click()
        await expect(editor.locator('[data-connection-status]')).toHaveAttribute('data-connection-status', 'known')
        await browse.click()
        await expect(from).toHaveCount(0)
        await expect(editor.getByRole('button', { name: '取消连线', exact: true })).toHaveCount(0)
        await edit.click()
        await expect(selected).toHaveCount(1)
        await expect(feedbackLabel('known')).toHaveCount(0)
        await expect(editor.getByRole('button', { name: '继续选点', exact: true })).toHaveCount(0)
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await page.setViewportSize(originalViewport)
        await expect(saveStatus).toHaveCount(0)
        await page.reload()
        await edit.click()
        await chooseChainNodeView(page, editor, '单据资料')
        await expect(saveStatus).toHaveCount(0)
        await expect(editor.locator('[data-design-node]')).toHaveCount(4)
        await expect(editor.locator('[data-design-edge]')).toHaveCount(2)
        const search = editor.getByRole('textbox', {
          name: '搜索节点库',
          exact: true,
        })
        await search.fill('BOM')
        await search.press('Enter')
        const nodeLibrary = editor.getByRole('complementary', { name: '业务节点库', exact: true })
        const bom = nodeLibrary.getByRole('button', { name: '查看：有效 BOM 版本', exact: true })
        await expect(nodeLibrary.locator('.erp-chain-design__library-summary')).toContainText('单据资料 · “BOM”')
        await expect(bom).toBeVisible()
        await expect(bom).toHaveAccessibleDescription(/工程 · 基础资料/u)
        await chooseChainNodeView(page, editor, '岗位任务')
        await search.fill('采购审批任务')
        await search.press('Enter')
        await add('采购订单审批')
        await editor
          .getByRole('button', { name: '查看节点：采购订单审批', exact: true })
          .click()
        await editor.getByRole('tab', { name: '状态', exact: true }).click()
        await expect(
          editor.locator('.erp-chain-design__state-preview').getByText(/任务完成不代表库存/u)
        ).toBeVisible()
        await editor
          .getByRole('button', { name: '关闭画布说明', exact: true })
          .click()
        for (const width of [1920, 1280, 1024]) {
          await page.setViewportSize({ width, height: 900 })
          await assertNoHorizontalOverflow(page)
          await expect(createDraft).toBeInViewport()
          const library = await editor
            .locator('.erp-chain-design__library-list')
            .evaluate((el) => ({
              height: el.clientHeight,
              content: el.scrollHeight,
            }))
          assert(
            library.height > 0 && library.height < 900,
            '节点库保持有界滚动'
          )
          await expect(exportButton).toBeInViewport()
          await expect(editor.getByRole('button', { name: '保存视图', exact: true })).toHaveCount(0)
          await editor.getByRole('button', { name: '图例与操作说明', exact: true }).click()
          const legend = editor.getByRole('dialog', { name: '画布图例', exact: true })
          await expect(legend).toBeVisible()
          await legend.press('Escape')
          await expect(legend).toBeHidden()
        }
        await page
          .getByRole('link', { name: '业务链路', exact: true })
          .click()
        await expect(page.getByRole('tab', { name: '订单全流程', exact: true })).toHaveAttribute('aria-selected', 'true')
        await expect(fulfillmentDiagram).toBeVisible()
        await page.getByRole('link', { name: '流程探索', exact: true }).click()
        await edit.click()
        await chooseChainNodeView(page, editor, '全部')
        await expect(fulfillmentDiagram).toHaveCount(0)
        await expect(saveStatus).toHaveCount(0)
        await expect(editor.locator('[data-design-node]')).toHaveCount(5)
        await expect(page.getByRole('heading', { name: '流程探索', level: 1 })).toBeVisible()
        await expect(page.getByRole('tablist', { name: '流程视图' })).toHaveCount(0)
        await page.setViewportSize({ width: 1920, height: 1080 })
        await search.fill('')
        await search.press('Enter')
        await from.click()
        await to.click()
        await expect(
          editor.locator('[data-connection-status]')
        ).toHaveAttribute('data-connection-status', 'known')
        await editor
          .getByRole('button', { name: '取消连线', exact: true })
          .click()
        await editor
          .getByRole('button', { name: '全屏探索', exact: true })
          .click()
        await expect(undo).toBeInViewport()
        await expect(exportButton).toBeInViewport()
        await exportButton.click()
        const exportDialog = page.getByRole('dialog', { name: '导出当前范围', exact: true })
        await expect(exportDialog).toBeVisible()
        await exportDialog.getByRole('checkbox', { name: '附带图例', exact: true }).press('Escape')
        await expect(exportDialog).toBeHidden()
        await expect(
          page.getByRole('dialog', { name: '流程探索全屏', exact: true })
        ).toBeVisible()
        await expect(exportButton).toBeFocused()
        await editor.getByRole('button', { name: '退出全屏', exact: true }).click()
        await page.reload()
        await edit.click()
        await chooseChainNodeView(page, editor, '全部')
        await expect(editor.locator('[data-design-node]')).toHaveCount(5)
        assert.deepEqual(writes.get(page), [], '视图编辑不调用业务写接口')
      },
    },
  ]
}
