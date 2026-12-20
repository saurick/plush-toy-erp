import { assertBlockedAction } from './recordActionReasonAssertions.mjs'

export function createFinishedGoodsDeliveryScenarios({
  assert,
  expectHeading,
  expectText,
  outputDir,
  path,
}) {
  return [1440, 480, 390].map((width) => {
    const narrow = width === 390
    const name = narrow ? 'shipment-approval-saving-menu'
      : width === 480 ? 'shipment-approval-saving-phone' : 'shipment-finished-goods-delivery-start-desktop'
    return {
      name,
      path: '/erp/warehouse/shipments',
      auth: 'admin',
      effectiveSession: {
        configRevision: 'style-l1-finished-goods-delivery-start',
        configHash: 'style-l1-finished-goods-delivery-start-hash',
        customer: { key: 'yoyoosun', name: '永绅' },
        pages: ['shipments'],
        actions: ['shipment.read', 'shipment.create', 'workflow.task.read'],
        workflow_visible_owner_role_keys_by_capability: {},
        fieldPolicies: {},
        workPools: [],
        source: 'active_customer_config_revision',
      },
      viewport: { width, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '出货单')
        const shipmentRow = page
          .locator('.erp-business-data-table-card .ant-table-row')
          .filter({ hasText: 'SHIP-STYLE-L1' })
          .first()
        const approval = page.locator('[data-business-action-key="shipment-approval"]')
        const approvalReason = () => approval.evaluate((node) =>
          node.closest('.erp-business-action-tooltip-anchor')?.getAttribute('aria-label')
        )
        assert.equal(await approval.isDisabled(), true)
        assert.match(await approvalReason(), /请先选择/u)
        // 窄屏行中点可能落在单号的复制按钮上。选中列可明确区分两个操作。
        await shipmentRow.getByRole('radio').check()
        assert.equal(await approval.isEnabled(), true)

        const submitButton = page.getByRole('button', {
          name: '提交出货审批',
          exact: true,
        })
        const more = page.getByRole('button', { name: /更多操作/u })
        assert.equal(await submitButton.count(), 0, '任务协作直达时提交出货审批在更多菜单')
        await more.click()
        await submitButton.waitFor({ state: 'visible', timeout: 10_000 })
        assert.equal(
          await submitButton.isDisabled(),
          false,
          '草稿出货单且有权限时应允许启动版本化出货流程'
        )
        await page.screenshot({
          path: path.resolve(
            outputDir,
            `${name}-selected.png`
          ),
          fullPage: true,
        })

        await submitButton.click()
        const confirmButton = page.getByRole('button', {
          name: '提交放行',
          exact: true,
        })
        await confirmButton.waitFor({ state: 'visible', timeout: 10_000 })
        await expectText(page, '提交后：岗位：财务 · 待审批')
        let release
        const pending = new Promise((resolve) => { release = resolve })
        const isSubmission = (request) => request.method() === 'POST' &&
          request.url().endsWith('/rpc/customer_config') &&
          request.postDataJSON()?.method === 'start_finished_goods_delivery_process'
        await page.route('**/rpc/customer_config', async (route) => {
          if (isSubmission(route.request())) await pending
          return route.fallback()
        })
        try {
          await Promise.all([page.waitForRequest(isSubmission, { timeout: 8000 }), confirmButton.click()])
          assert.equal(await approval.isDisabled(), true)
          assert.equal(await approvalReason(), '当前操作完成后可查看审批')
          assert.equal(await shipmentRow.getByRole('radio').isChecked(), true)
          await assertBlockedAction(page, assert, { key: 'shipment-approval', expected: /当前操作完成后可查看审批/u, overflow: width <= 480 })
        } finally {
          release()
        }
        await expectText(page, '财务审批已提交；成品质检仍由品质检验单独判定')
        await page.screenshot({
          path: path.resolve(
            outputDir,
            `${name}-submitted.png`
          ),
          fullPage: true,
        })
      },
    }
  })
}
