import { prepareDocumentHistory } from './documentHistoryAssertions.mjs'
import { exerciseTableScrollControls } from './tableScrollControlAssertions.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertAntdModalCentered } from './modalAssertions.mjs'

export function summaryFixture(inventoryStatus = 'AVAILABLE', empty = false) {
  const items = Array.from({ length: 16 }, (_, index) => ({
    material_id: index + 1,
    unit_id: (index % 2) + 1,
    material_name: index === 0 ? '米白短毛绒' : `核对材料 ${index + 1}`,
    unit_name: index % 2 ? '个' : '米',
    color: '米白',
    spec: '58 英寸 / 280g',
    supplier_item_no: `ML-${index + 1}`,
    supplier_name: '模拟材料厂商',
    required_quantity: '180.285',
  }))
  const sources = items.flatMap((item) =>
    [1212, 505].map((quantity, index) => ({
      material_id: item.material_id,
      unit_id: item.unit_id,
      sales_order_item_id: index + 1,
      line_no: index + 1,
      product_id: index ? null : 901,
      product_name: index ? '小熊挂件' : '节庆毛绒礼盒',
      customer_product_no: `DEMO-${index + 1}`,
      product_unit_name: '只',
      ordered_quantity: index ? '500' : '1200',
      pre_shipment_sample_quantity: index ? '5' : '12',
      production_quantity: String(quantity),
      order_date: '2026-09-25',
      bom_id: index + 1,
      bom_version: `BOM-${index + 1}`,
      bom_item_id: item.material_id * 10 + index,
      position: index ? '耳朵' : '身体',
      piece_count: '1',
      unit_usage: '0.1',
      loss_rate: '0.05',
      total_usage: index ? '53.025' : '127.26',
      material_note:
        item.material_id === 1
          ? '同一产品应使用同一染色批次，按确认色样裁剪。'.repeat(6)
          : '按确认样板核对',
    }))
  )
  return {
    id: 51,
    sales_order_id: 101,
    order_no: 'SO-MATERIAL-UI',
    order_status: 'active',
    status: 'SUBMITTED',
    submitted_at: '2026-09-26T01:00:00Z',
    version: 1,
    issues: [],
    purchase_orders: [],
    items: empty ? [] : items,
    sources: empty ? [] : sources,
    inventory_reference: {
      status: inventoryStatus,
      scope: 'ALL',
      as_of: '2026-09-26T02:00:00Z',
      items: items.map((item) => ({
        material_id: item.material_id,
        unit_id: item.material_id === 2 ? 3 : item.unit_id,
        quantity: '2500.125',
      })),
    },
  }
}

export function createMaterialSummaryScenarios({
  assert,
  outputDir,
  customerRuntimeEffectiveSession,
}) {
  return [
    { themeMode: 'light', mobile: false },
    { themeMode: 'dark', mobile: false },
    { themeMode: 'light', mobile: true },
  ].map(({ themeMode, mobile }) => {
    let inventoryStatus = 'AVAILABLE'
    let empty = false
    let reads = 0
    const readRequests = []
    const writes = []
    return {
      name: mobile ? 'mobile-material-summary-dialog' : `material-summary-task-${themeMode}`,
      path: mobile ? '/m/boss/tasks' : '/erp/task-board',
      auth: 'admin',
      themeMode,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 1000 },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [
          'workflow.task.read',
          'workflow.task.update',
          'workflow.task.complete',
          'sales_order.read',
          'engineering.material.read',
          'product.read',
          ...(mobile ? ['mobile.boss.access'] : []),
        ],
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': ['boss'],
          'workflow.task.update': ['boss'],
          'workflow.task.complete': ['boss'],
        },
      },
      workflowTaskFixtures: [
        {
          id: 9451,
          task_code: 'source-material-boss-review-51',
          task_group: 'engineering_material_boss_review',
          task_name: '审核工程用料',
          source_type: 'engineering_material_request',
          source_id: 51,
          source_no: 'SO-MATERIAL-UI',
          task_status_key: 'ready',
          owner_role_key: 'boss',
          required_capability_key: 'engineering.material.boss_approve',
          created_at: 1790085600,
          version: 1,
          payload: {
            product_name: '节庆毛绒礼盒',
            sales_order_id: 101,
            engineering_material_request_id: 51,
            source_task_contract: 'workflow.source-task/v1',
            source_task_producer: 'engineering_material_request.approval',
            source_task_intent_hash: 'a'.repeat(64),
          },
        },
      ],
      beforeNavigate: async (page) => {
        inventoryStatus = 'AVAILABLE'
        empty = false
        reads = 0
        readRequests.length = 0
        writes.length = 0
        if (mobile) {
          // 来源可读，当前账号只核对材料，不办理审批。
          await page.route('**/rpc/workflow', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (method !== 'explain_action_access' || params.task_id !== 9451) return route.fallback()
            const source_access = { applicable: true, resolved: true, allowed: true, reason_code: 'source_access_allowed', reason: '' }
            const action = { action_key: params.action_key || 'complete', allowed: false, owner_role_matched: false }
            const data = params.action_key ? { source_access, action } : { task_id: params.task_id, source_access, actions: [action] }
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
          })
        }
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'get_engineering_material_request') {
            if (/submit|review|update|create|delete/.test(method)) {
              writes.push(method)
            }
            return route.fallback()
          }
          readRequests.push(params)
          reads += 1
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: styleRpcResult(summaryFixture(inventoryStatus, empty)),
            }),
          })
        })
      },
      verify: async (page) => {
        const checkSummaryHelp = async (summary) => {
          assert.equal(await summary.getByRole('button', { name: /页面说明$/u }).count(), 0)
          await summary.getByText(/当前库存仅供参考，未自动抵扣/u).first().waitFor()
        }
        await page
          .getByRole('button', {
            name: '查看审核工程用料详情',
            exact: true,
          })
          .click()
        const tabs = mobile ? page.getByTestId('mobile-task-flow-steps') : page.locator('.erp-task-action-drawer')
        await tabs.getByRole('tab', { name: '任务详情', exact: true }).click()
        if (mobile) {
          const detail = page.getByTestId('mobile-task-detail-screen')
          const trigger = detail.getByRole('button', { name: '查看材料汇总', exact: true })
          await trigger.click()
          const summary = page.locator('.erp-material-summary-modal')
          await summary.getByRole('heading', { name: /米白短毛绒$/u }).waitFor()
          await assertAntdModalCentered(page, summary, '手机材料汇总')
          await checkSummaryHelp(summary)
          const box = await summary.boundingBox()
          const { width, height } = page.viewportSize()
          assert(Math.abs(box.width - width) <= 1 && Math.abs(box.height - height) <= 1, '手机材料汇总占满可用区域')
          await page.screenshot({ path: `${outputDir}/mobile-material-summary-visible.png` })
          await summary.locator('.ant-modal-close').focus()
          await page.keyboard.press('Escape')
          await summary.waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page)
          assert.equal(await trigger.evaluate((el) => el === document.activeElement), true, '关闭汇总后焦点回到底栏')
          assert.deepEqual(writes, [])
          return
        }
        const drawer = page.locator('.erp-task-action-drawer')
        const trigger = drawer.getByRole('button', {
          name: '查看材料汇总',
          exact: true,
        })
        await trigger.waitFor()
        await drawer.getByRole('region', { name: '用料核对', exact: true }).waitFor()
        assert.equal(await drawer.getByRole('region', { name: '任务进度' }).count(), 0)
        assert.equal(reads, 1, '真实应用通过浏览器拦截 RPC，打开汇总前只读取一次处理链')
        await trigger.scrollIntoViewIfNeeded()
        const taskScroll = await drawer
          .locator('.app-panel-body')
          .evaluate((node) => node.scrollTop)
        const taskStep = await drawer
          .locator('.erp-task-action-drawer__step--active')
          .innerText()
        await trigger.click()
        const dialog = page.locator('.erp-business-details-modal')
        await dialog.getByText('米白短毛绒', { exact: true }).waitFor()
        await checkSummaryHelp(dialog)
        assert.deepEqual(readRequests, [
          { sales_order_id: 101, request_id: 51 },
          { sales_order_id: 101, request_id: 51, preview: false },
        ])
        await waitForFiniteAnimations(page)
        const products = dialog.locator('.erp-material-product')
        assert.equal(await products.count(), 2)
        const productRects = await products.evaluateAll((nodes) =>
          nodes.map((node) => ({
            y: node.getBoundingClientRect().y,
            height: node.getBoundingClientRect().height,
          }))
        )
        assert(
          Math.abs(productRects[0].y - productRects[1].y) < 1,
          '两个产品摘要应并排'
        )
        assert(
          productRects.every((rect) => rect.height < 130),
          '产品摘要保持紧凑'
        )
        await dialog.getByRole('img', {
          name: '节庆毛绒礼盒：暂无可显示的图片',
          exact: true,
        }).waitFor()
        await dialog.getByRole('img', {
          name: '小熊挂件：仅有款式资料，未关联产品档案',
          exact: true,
        }).waitFor()
        const scroller = dialog
          .locator('.erp-material-sheet__table .ant-table-body')
          .first()
        assert.equal(
          await dialog.locator('.erp-material-sheet__table > .app-table .app-table-scroll-buttons').count(),
          0,
          '宽度足够时没有无效定位按钮'
        )
        assert.equal(
          await dialog.getByText('单位待核对', { exact: true }).count(),
          1
        )
        await page.screenshot({
          path: `${outputDir}/material-summary-${themeMode}.png`,
        })
        const openParts = dialog.getByRole('button', {
          name: '查看米白短毛绒部位用量',
          exact: true,
        })
        assert.equal(await openParts.getAttribute('aria-haspopup'), 'dialog')
        assert.equal(
          await dialog
            .locator('.erp-material-sheet__totals .ant-space-item')
            .count(),
          2,
          '不同单位分别合计'
        )
        await openParts.press('Enter')
        const parts = page.getByRole('dialog', { name: '米白短毛绒 · 部位用量', exact: true })
        await parts.waitFor()
        assert.match(
          await parts.locator('.erp-material-parts').innerText(),
          /127.26.*53.025/s
        )
        const longNote = '同一产品应使用同一染色批次，按确认色样裁剪。'.repeat(6)
        const partNotes = parts.getByText(longNote, { exact: true })
        assert.equal(await partNotes.count(), 2)
        for (const note of await partNotes.all()) await note.waitFor()
        await parts.locator('.ant-modal-close').press('Escape')
        await parts.waitFor({ state: 'hidden' })
        assert(await dialog.isVisible(), '关闭部位用量后保留材料汇总')
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === '查看米白短毛绒部位用量',
          null,
          { timeout: 5000 }
        )
        await dialog.getByText(longNote, { exact: true }).waitFor()
        assert.match(
          await dialog.locator('.erp-material-sheet__help').innerText(),
          /库存仅作参考.*不自动抵扣采购数量/s
        )

        const history = await prepareDocumentHistory(page)
        const historyButton = dialog.getByRole('button', { name: '状态记录', exact: true })
        const reading = dialog.locator('.erp-business-details-reading__scroll')
        const directory = dialog.getByRole('navigation', { name: '详情目录' })
        await directory.getByRole('button', { name: '用料计算与采购生成依据' }).click()
        await page.waitForFunction(() => document.querySelector('.erp-business-details-reading__scroll')?.scrollTop > 0)
        const top = await reading.evaluate((node) => node.scrollTop)
        assert(top > 0, '长表可从详情目录直接定位计算依据')
        await historyButton.click()
        await dialog.getByText('暂无可查看的状态记录', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await historyButton.waitFor()
        assert.equal(await historyButton.evaluate((node) => document.activeElement === node), true)
        assert(Math.abs(await reading.evaluate((node) => node.scrollTop) - top) < 2)
        assert.deepEqual(history.calls, [{ document_type: 'engineering_material_request', document_id: 51, offset: 0 }])
        await page.unroute('**/rpc/admin', history.handler)
        await directory.getByRole('button', { name: '材料明细' }).click()

        await page.setViewportSize({ width: 850, height: 900 })
        await exerciseTableScrollControls(page, dialog.locator('.erp-material-sheet__table > .app-table'), scroller)

        assert(
          (await scroller.evaluate((node) => node.scrollWidth)) >
            (await scroller.evaluate((node) => node.clientWidth))
        )
        assert.equal(
          await dialog.evaluate(
            (node) => node.scrollWidth > node.clientWidth + 1
          ),
          false
        )
        await page.setViewportSize({ width: 1600, height: 1000 })
        await dialog
          .locator('.erp-material-sheet__table > .app-table .app-table-scroll-buttons')
          .waitFor({ state: 'detached' })
        await dialog.locator('.ant-modal-close').press('Escape')
        await dialog.waitFor({ state: 'detached' })
        assert(await drawer.isVisible(), '关闭汇总应保留原任务')
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === '查看材料汇总'
        )
        assert.equal(
          await trigger.evaluate((node) => node === document.activeElement),
          true
        )
        assert.equal(
          await drawer
            .locator('.erp-task-action-drawer__step--active')
            .innerText(),
          taskStep
        )
        assert(
          Math.abs(
            (await drawer
              .locator('.app-panel-body')
              .evaluate((node) => node.scrollTop)) - taskScroll
          ) < 2,
          '返回后保持任务滚动位置'
        )

        inventoryStatus = 'FORBIDDEN'
        await trigger.click()
        await dialog.getByText('未开放查看', { exact: true }).first().waitFor()
        assert.equal(
          await dialog.getByText('未开放查看', { exact: true }).count(),
          16
        )
        await dialog.locator('.ant-modal-close').click()
        inventoryStatus = 'UNAVAILABLE'
        await trigger.click()
        await dialog.getByText('暂不可用', { exact: true }).first().waitFor()
        inventoryStatus = 'AVAILABLE'
        const beforeRetry = reads
        await dialog
          .getByRole('button', { name: '重新读取', exact: true })
          .click()
        await dialog.getByText('单位待核对', { exact: true }).waitFor()
        assert.equal(reads, beforeRetry + 1)
        assert.equal(
          await dialog.getByText('暂不可用', { exact: true }).count(),
          0
        )
        await dialog.locator('.ant-modal-close').click()
        empty = true
        await trigger.click()
        await dialog
          .getByText('暂无材料明细，请先补齐订单工程资料与 BOM', {
            exact: true,
          })
          .waitFor()
        assert.equal(await dialog.locator('.erp-material-product').count(), 0)
        assert.equal(
          await dialog.getByRole('button', { name: /部位用量/ }).count(),
          0
        )
        assert.deepEqual(writes, [], '只读核对与重新读取不得提交业务写入')
      },
    }
  })
}
