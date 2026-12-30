import path from 'node:path'
import { readStyleL1BuildExpectation } from './systemRpcMocks.mjs'
import { createMobileTaskAssertions } from './mobileTaskAssertions.mjs'
import { isTransparentColor } from './colorAssertions.mjs'
import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { createMobileProgressScenarios } from './mobileProgressScenarios.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'

export function createMobileEntryAuditScenarios(deps) {
  const { assert, assertNoHorizontalOverflow, outputDir } = deps
  const { assertMobileMinePanelLayout } = createMobileTaskAssertions({ ...deps, isTransparentColor })
  const base = createMobileProgressScenarios(deps).find((scenario) => scenario.name === 'mobile-progress-boss')
  const audit = async (page, label) => {
    assert.equal(new URL(page.url()).pathname.startsWith('/m/boss/'), true, label)
    assert.equal(await page.locator('.erp-admin-layout').count(), 0, label)
    assert.equal(await page.getByRole('button', { name: /进入单据|打开业务页面|查看相关单据|核对业务单据|办理业务|切换到电脑版/u }).count(), 0, label)
    assert.deepEqual(await page.locator('a[href]').evaluateAll((links) => links.map((link) => new URL(link.href)).filter((url) => url.pathname.startsWith('/erp/') || (/^\/m\/[^/]+\/(?:tasks\/[1-9][0-9]*\/)?handle\//u.test(url.pathname))).map((url) => url.pathname)), [], label)
    await assertNoHorizontalOverflow(page, label)
  }
  const failVersion = async (route) => {
    const { method, id } = route.request().postDataJSON()
    if (method !== 'version') return route.fallback()
    await route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '版本暂不可用' } } })
  }
  return [{
    ...base,
    name: 'mobile-entry-task-only-contract',
    adminProfile: { ...base.adminProfile, is_super_admin: true },
    beforeNavigate: async (page) => {
      await base.beforeNavigate(page)
      await page.route('**/rpc/system', failVersion)
    },
    verify: async (page) => {
      await page.getByTestId('mobile-progress-panel').waitFor()
      await audit(page, '进度入口')
      for (const key of ['tasks', 'messages']) {
        await openMobileTaskView(page, key === 'messages' ? '风险' : '待办')
        const card = page.locator('.erp-business-card').filter({ hasText: '确认面料交期' }).first()
        await card.waitFor()
        await audit(page, `${key} 列表`)
        assert.equal(await page.getByTestId('mobile-role-work-entry-switch').count(), 0)
        await clickTaskCardContent(card, card.getByText('确认面料交期', { exact: true }))
        const detail = page.getByTestId('mobile-task-detail-screen')
        await detail.waitFor()
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab', { name: '任务详情', selected: true }).waitFor()
        assert.equal(await steps.getByRole('tab').count(), 3)
        await audit(page, `${key} 任务详情`)
        await page.getByRole('button', { name: '返回任务列表', exact: true }).click()
        await page.getByTestId('mobile-role-bottom-nav').waitFor()
      }
      await page.getByTestId('mobile-role-nav-tasks').click()
      assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
      await page.getByTestId('mobile-role-nav-mine').click()
      await audit(page, '我的入口')
      assert.equal(await page.getByTestId('mobile-role-work-entry-switch').count(), 1)
      assert.equal(await page.getByRole('button', { name: '帮助与手册', exact: true }).count(), 0)
      const about = page.getByRole('button', { name: /^关于系统/u })
      await about.getByText('后端版本暂不可用').waitFor()
      await about.click()
      const dialog = page.getByRole('region', { name: '关于系统' })
      await dialog.getByText('后端版本暂不可用').waitFor()
      await page.unroute('**/rpc/system', failVersion)
      await dialog.getByRole('button', { name: '重新核对版本' }).click()
      const { status } = await readStyleL1BuildExpectation(page)
      await dialog.getByText(status.label, { exact: true }).waitFor()
      assert.equal(await dialog.getByRole('button', { name: '重新核对版本' }).count(), 0)
      await dialog.getByRole('button', { name: '返回我的' }).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(await about.getByText('后端版本暂不可用').count(), 0)
      await assertMobileMinePanelLayout(page, { scenarioName: 'mobile-entry-task-only-contract' })
      await page.screenshot({ path: path.join(outputDir, 'mobile-entry-audit-mine.png') })
      await page.getByTestId('mobile-role-work-entry-switch').click()
      const confirmation = page.getByRole('dialog', { name: '切换至电脑版？' })
      await confirmation.getByRole('button', { name: /切\s*换/u }).click()
      await page.waitForURL('**/erp/dashboard')
      for (const legacy of ['/m/boss/handle/help-center?view=reference&book=business', '/m/boss/handle/production/orders?production_order_id=71', '/m/boss/handle/warehouse/shipments?shipment_id=3', '/m/boss/tasks/31/handle/warehouse/inbound?receipt_id=91']) {
        await page.goto(new URL(legacy, page.url()).href)
        await page.getByTestId('mobile-role-bottom-nav').waitFor()
        assert.equal(new URL(page.url()).pathname, '/m/boss/tasks')
        await audit(page, '旧链接回到手机版任务')
      }
    },
  }]
}
