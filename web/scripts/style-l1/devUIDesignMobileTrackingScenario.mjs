import { openDesignMobileSearch } from './mobileListSearchActions.mjs'
import { chooseUIDesignScene } from './devUIDesignNavigation.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'

export function createDevUIDesignMobileTrackingScenario({
  assert,
  path,
  outputDir,
  assertNoHorizontalOverflow,
}) {
  return {
    name: 'dev-ui-design-mobile-task-management',
    path: '/__dev/ui-design?page=mobile-tasks',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
      const phone = frame.locator('.role-mobile-device')
      await phone.getByRole('tablist', { name: '任务状态', exact: true }).waitFor()
      await chooseUIDesignScene(page, '预览身份', '超级管理员')
      const document = await (
        await page.locator('iframe[title="ERP 最新可交互设计"]').elementHandle()
      ).contentFrame()
      const preview = {
        emulateMedia: (options) => page.emulateMedia(options),
        evaluate: (...args) => document.evaluate(...args),
        locator: (selector) => document.locator(selector),
      }
      const primaryGeometry = () => phone.locator('.rm-primary-tabs').evaluate((root) => {
        const box = root.getBoundingClientRect()
        return { height: box.height, top: box.top - root.closest('.role-mobile-device').getBoundingClientRect().top }
      })
      const taskGeometry = await primaryGeometry()
      await phone.locator('[data-action="mobile-main"][data-value="progress"]').click()
      const progressGeometry = await primaryGeometry()
      assert.equal(taskGeometry.height, 46)
      assert.deepEqual(progressGeometry, taskGeometry, '设计演示的两组主页面页签同高、同起点')
      await verifyMobileNavigationMotion(preview, assert, '.rm-primary-tabs[aria-label="进度视图"]', 1)
      await phone.locator('[data-action="mobile-progress-open"][data-id="MP03"]').click()
      await phone.getByRole('tab', { name: '任务', exact: true }).click()
      const progressTasks = phone.getByRole('tabpanel')
      assert.equal(await progressTasks.locator('article').count(), 2)
      assert.equal(await progressTasks.getByRole('button', { name: /^打开任务详情 /u }).count(), 2)
      await phone.locator('.rm-action-bar').getByRole('button', { name: '返回进度看板', exact: true }).click()
      await phone.locator('[data-action="mobile-progress-tasks"][data-id="MP03"]').click()
      const linkedTasks = phone.getByRole('region', { name: '本单关联任务', exact: true })
      await linkedTasks.locator('[data-action="mobile-open-task"]').first().click()
      await phone.getByRole('button', { name: '返回关联任务', exact: true }).first().click()
      await linkedTasks.getByRole('button', { name: '返回进度看板', exact: true }).click()
      await verifyMobileNavigationMotion(preview, assert, '.rm-primary-tabs[aria-label="进度视图"]', 0, true)
      await phone.locator('[data-action="mobile-main"][data-value="tasks"]').click()
      await verifyMobileNavigationMotion(
        preview,
        assert,
        '.rm-view-tabs[aria-label="任务状态"]',
        1
      )
      const tabs = phone.getByRole('tablist', { name: '任务状态', exact: true })
      assert.equal(await tabs.getByRole('tab').count(), 2)
      assert.equal(await phone.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
      assert.equal(await phone.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
      await tabs.getByRole('tab', { name: /^待办/u }).click()
      const todo = phone.getByRole('region', { name: '待办任务', exact: true })
      await todo.locator('.rm-task-card').first().waitFor()
      await openDesignMobileSearch(phone, 'mobile-task-search')
      const search = phone.getByRole('searchbox', { name: '搜索任务', exact: true })
      await search.fill('完成出货放行复核')
      await search.press('Enter')
      await todo.getByRole('button', { name: '查看完成出货放行复核', exact: true }).click()
      await phone.getByRole('region', { name: '本次流程', exact: true }).waitFor()
      await phone.getByRole('button', { name: '返回', exact: true }).click()
      assert.equal(await search.inputValue(), '完成出货放行复核')
      await todo.getByRole('button', { name: '查看完成出货放行复核', exact: true }).waitFor()
      await phone.getByRole('button', { name: '取消', exact: true }).click()
      await phone.getByRole('button', { name: '切换到日历', exact: true }).click()
      await phone.locator('.task-calendar-demo').waitFor()
      await phone.getByRole('button', { name: '切换到列表', exact: true }).click()
      await todo.locator('.rm-task-card').first().waitFor()
      await tabs.getByRole('tab', { name: /^已办/u }).click()
      await phone.getByRole('region', { name: '已办任务', exact: true }).waitFor()
      await assertNoHorizontalOverflow(page, '交互设计手机版任务管理')
      await page.screenshot({ path: path.join(outputDir, 'dev-ui-design-mobile-task-management.png') })
    },
  }
}
