import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { verifyProductionWorkspaces } from './businessCoreProductionChecks.mjs'
import { openBusinessTableTool } from './businessTableTools.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createProductionRecordScenarios(deps) {
  const {
    assert,
    assertBusinessPageRefreshEntrypoint,
    assertERPThemeMode,
    assertNoHorizontalOverflow,
    assertTextAbsent,
    clickERPThemeOption,
    expectButton,
    expectHeading,
    expectText,
    outputDir,
    path,
    customerRuntimeEffectiveSession,
  } = deps
  const reads = []
  const refreshCases = [
    ['warehouse', '/erp/warehouse/inbound?warehouse_view=completion', 'list_warehouse_production_work'],
    ['receipt', '/erp/warehouse/inbound?warehouse_view=purchase', 'list_purchase_receipts'],
    ['purchase', '/erp/purchase/accessories', 'list_purchase_orders'],
    ['sales', '/erp/sales/project-orders/sales-orders', 'list_sales_orders'],
    ['shipment', '/erp/warehouse/shipments', 'list_shipments'],
  ]
  return [
    ...refreshCases.map(([key, url, method]) => ({
      name: `business-refresh-outcome-${key}`,
      path: url,
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const refresh = page.getByRole('button', { name: '刷新当前页' })
        await refresh.waitFor()
        await waitForFiniteAnimations(page)
        const success = page.getByText('当前页面数据已刷新', { exact: true })
        let failed = false
        const failRead = async (route) => {
          const request = route.request().postDataJSON()
          if (request.method !== method) return route.fallback()
          failed = true
          return route.fulfill({ json: { jsonrpc: '2.0', id: request.id,
            result: { code: RpcErrorCode.INTERNAL, message: '读取失败', data: {} } } })
        }
        await page.route('**/rpc/*', failRead)
        const trigger = () => Promise.all([
          page.waitForResponse((response) => response.url().includes('/rpc/') &&
            response.request().postDataJSON()?.method === method, { timeout: 10000 }),
          refresh.click(),
        ])
        await trigger()
        await page.locator('.ant-message-error:visible, .ant-alert-error:visible, .ant-alert-warning:visible').first().waitFor({ timeout: 5000 })
        await waitForFiniteAnimations(page)
        assert(failed)
        assert.equal(await success.count(), 0, `${key} 读取失败不能提示成功`)
        if (key === 'warehouse' || key === 'receipt') {
          await page.getByRole('button', { name: '分栏', exact: true }).click()
          const left = page.locator('.erp-split-pane--left')
          await left.getByRole('button', { name: '刷新当前页' }).waitFor()
          failed = false
          await trigger()
          await waitForFiniteAnimations(page)
          assert(failed)
          assert.equal(await left.getByRole('button', { name: '重新读取', exact: true }).count(), 1)
          assert.equal(await left.getByRole('button', { name: '重试读取', exact: true }).count(), 0)
          assert.equal(await success.count(), 0)
          assert.equal(await left.locator('.ant-alert-error:visible').count(), 1)
          await page.unroute('**/rpc/*', failRead)
          await left.getByRole('button', { name: '重新读取', exact: true }).click()
          await left.locator('.ant-alert-error').waitFor({ state: 'hidden' })
          assert.equal(await left.getByRole('button', { name: /重试读取|重新读取/u }).count(), 0)
          assert.equal(await success.count(), 0)
        } else {
          await page.unroute('**/rpc/*', failRead)
        }
        if (key === 'sales') {
          await page.locator('.ant-message-error').waitFor({ state: 'hidden' })
          const gate = Promise.withResolvers()
          const started = Promise.withResolvers()
          const failCustomer = async (route) => {
            const body = route.request().postDataJSON()
            if (body.method !== 'list_customers' || !body.params?.ids?.length) return route.fallback()
            started.resolve()
            await gate.promise
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id,
              result: { code: RpcErrorCode.INTERNAL, message: '客户资料读取失败', data: {} } } })
          }
          await page.route('**/rpc/*', failCustomer)
          const waitCustomer = page.waitForRequest((request) =>
            request.url().includes('/rpc/') && request.postDataJSON()?.method === 'list_customers' &&
            request.postDataJSON().params?.ids?.length > 0, { timeout: 8000 })
          try {
            await Promise.all([trigger(), waitCustomer, started.promise])
            await waitForFiniteAnimations(page)
            assert.equal(await success.count(), 0, '客户资料读取未完成不能报成功')
          } finally {
            gate.resolve()
          }
          await page.locator('.ant-message-error:visible').first().waitFor({ timeout: 5000 })
          assert.equal(await success.count(), 0, '客户资料失败不能报成功')
          await page.unroute('**/rpc/*', failCustomer)
        }
        await trigger()
        await success.waitFor({ timeout: 5000 })
        assert.equal(await success.count(), 1)
      },
    })),
    {
      name: 'business-production-workspaces-refresh',
      path: '/erp/production/progress',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [...customerRuntimeEffectiveSession.actions, 'workflow.task.read', 'production.fact.read'],
        workflow_visible_owner_role_keys_by_capability: { 'workflow.task.read': ['pmc'] },
      },
      verify: (page) => verifyProductionWorkspaces(page, deps),
    },
    {
      name: 'business-production-exception-tabs-desktop',
      path: '/erp/production/progress?display=exceptions',
      auth: 'admin',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        configRevision: 'style-l1-production-exception-tabs',
        configHash: 'style-l1-production-exception-tabs-hash',
        actions: [
          ...customerRuntimeEffectiveSession.actions,
          'production.exception.approve',
          'production.exception.submit',
          'production.fact.post',
          'workflow.task.read',
        ],
        workflow_visible_owner_role_keys_by_capability: {
          'workflow.task.read': ['production', 'boss'],
        },
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        page.on('request', (request) => {
          if (!request.url().includes('/rpc/')) return
          const { method, params } = request.postDataJSON() || {}
          if (method === 'list_production_exceptions' || method === 'list_tasks') reads.push({ method, params })
        })
        reads.length = 0
      },
      verify: async (page) => {
        const panel = page.locator('.erp-production-record-workspace')
        const assertDecisionPanel = async (name) => {
          await expectHeading(page, '异常处理')
          await expectText(page, '暂无生产异常处置申请')
          await waitForFiniteAnimations(page)
          assert.equal(await panel.locator('.ant-table-wrapper:visible').count(), 1)
          assert.equal(await panel.getByRole('tab', { name: '待审批' }).count(), 0)
          await assertTextAbsent(page, '任务编号')
          await assertBusinessPageRefreshEntrypoint(page, { scenarioName: name })
          const bounds = await panel.evaluate((node) => {
            const toolbar = node.querySelector('.erp-business-operation-panel')
            const table = node.querySelector('.erp-business-data-table-card')
            return { gap: table.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom,
              expected: parseFloat(getComputedStyle(toolbar.parentElement).rowGap) }
          })
          assert.ok(bounds.gap >= 0 && Math.abs(bounds.gap - bounds.expected) <= 1, JSON.stringify(bounds))
          await assertNoHorizontalOverflow(page, name)
        }
        await assertDecisionPanel('business-production-exceptions-decisions-tab')
        await panel.getByRole('group', { name: '异常审批状态' }).getByRole('button', { name: /^待审批/u }).click()
        await panel.getByRole('button', { name: '筛选', exact: true }).click()
        const filters = page.getByRole('dialog', { name: '筛选条件' })
        for (const name of ['异常类型', '业务状态']) {
          const filter = filters.getByRole('group', { name, exact: true })
          await filter.getByRole('button', { name: '不限', exact: true }).waitFor()
          assert.equal(await filter.getByRole('button', { name: '不限', exact: true }).getAttribute('aria-pressed'), 'true')
        }
        await filters.getByRole('button', { name: '收起', exact: true }).click()
        await filters.waitFor({ state: 'hidden' })
        await openBusinessTableTool(page, '列设置')
        const decisionColumnOrderDialog = page.getByRole('dialog', {
          name: '列设置',
        })
        await decisionColumnOrderDialog.waitFor({ state: 'visible' })
        await expectText(page, '异常单号')
        await decisionColumnOrderDialog.locator('.ant-modal-close').click()
        await decisionColumnOrderDialog.waitFor({ state: 'hidden' })
        const before = reads.length
        assert.ok(before >= 2)
        assert.ok(reads.every(({ method }) => method === 'list_production_exceptions'))
        await page.getByRole('button', { name: '刷新当前页' }).click()
        await expectText(page, '当前页面数据已刷新')
        assert.equal(reads.length, before + 1)
        assert.deepEqual(reads.at(-1).params, reads.at(-2).params)
        await page.screenshot({ path: path.join(outputDir, 'business-production-exceptions-decisions-tab.png'), fullPage: true })
        await clickERPThemeOption(page, '暗色')
        await assertERPThemeMode(page, {
          scenarioName: 'business-production-exceptions-saved-dark',
          expectedMode: 'dark',
          expectedEffectiveTheme: 'dark',
        })
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expectText(page, '暂无生产异常处置申请')
        await assertERPThemeMode(page, {
          scenarioName: 'business-production-exceptions-decisions-tab-dark',
          expectedMode: 'dark',
          expectedEffectiveTheme: 'dark',
        })
        await assertDecisionPanel('business-production-exceptions-decisions-tab-dark')
        await page.screenshot({
          path: path.join(
            outputDir,
            'business-production-exceptions-decisions-tab-dark.png'
          ),
          fullPage: true,
        })

        await clickERPThemeOption(page, '浅色')
        await assertERPThemeMode(page, {
          scenarioName: 'business-production-exceptions-saved-light',
          expectedMode: 'light',
          expectedEffectiveTheme: 'light',
        })
        await page.setViewportSize({ width: 390, height: 844 })
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expectText(page, '暂无生产异常处置申请')
        await assertERPThemeMode(page, {
          scenarioName: 'business-production-exceptions-mobile-light',
          expectedMode: 'light',
          expectedEffectiveTheme: 'light',
        })
        await assertDecisionPanel('business-production-exceptions-decisions-tab-mobile')
        await page.screenshot({
          path: path.join(
            outputDir,
            'business-production-exceptions-decisions-tab-mobile.png'
          ),
          fullPage: true,
        })
      },
    },
    {
      name: 'business-production-orders-refresh-entrypoint',
      path: '/erp/production/orders',
      auth: 'admin',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        configRevision: 'style-l1-business-production-order-refresh',
        configHash: 'style-l1-business-production-order-refresh-hash',
      },
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '生产订单')
        await expectText(page, 'MO-STYLE-L1-20260713')
        await expectButton(page, '新建生产订单')
        await assertBusinessPageRefreshEntrypoint(page, {
          scenarioName: 'business-production-orders',
        })
        await page.getByRole('button', { name: '刷新当前页' }).click()
        await expectText(page, '当前页面数据已刷新')
        await page.screenshot({
          path: path.join(
            outputDir,
            'business-production-orders-shell-refresh-only-desktop.png'
          ),
          fullPage: true,
        })
        await page.setViewportSize({ width: 520, height: 900 })
        await page.waitForTimeout(160)
        await assertBusinessPageRefreshEntrypoint(page, {
          scenarioName: 'business-production-orders-narrow',
        })
        await assertNoHorizontalOverflow(
          page,
          'business-production-orders-narrow'
        )
        await page.screenshot({
          path: path.join(
            outputDir,
            'business-production-orders-shell-refresh-only-narrow.png'
          ),
          fullPage: true,
        })
      },
    },
  ]
}
