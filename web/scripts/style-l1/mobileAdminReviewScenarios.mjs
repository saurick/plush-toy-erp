import path from 'node:path'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { mobileMineScenario } from './mobileMineScenario.mjs'
import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'

async function assertMobileNavigationFitsViewport(page, assert) {
  const geometry = await page.evaluate(() => {
    const nav = document.querySelector('[data-testid="mobile-role-bottom-nav"]')
    const describe = (element) => {
      const box = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        className: element.className,
        top: box.top,
        bottom: box.bottom,
        left: box.left,
        right: box.right,
        height: box.height,
        minHeight: style.minHeight,
        paddingTop: style.paddingTop,
        paddingBottom: style.paddingBottom,
        overflowY: style.overflowY,
      }
    }
    const ancestors = []
    for (
      let element = nav.parentElement;
      element;
      element = element.parentElement
    ) {
      ancestors.push(describe(element))
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      nav: describe(nav),
      labels: [...nav.querySelectorAll('.mobile-role-bottom-nav__label')].map(
        describe
      ),
      ancestors,
    }
  })
  const diagnostic = JSON.stringify(geometry)
  assert(
    geometry.nav.top >= 0 &&
      geometry.nav.bottom <= geometry.viewport.height + 1,
    diagnostic
  )
  for (const label of geometry.labels) {
    assert(
      label.top >= geometry.nav.top && label.bottom <= geometry.nav.bottom,
      diagnostic
    )
    assert(
      label.left >= 0 && label.right <= geometry.viewport.width + 1,
      diagnostic
    )
  }
  return geometry
}

export function createMobileAdminReviewScenarios({
  outputDir,
  assert,
  expectText,
  waitForPath,
  customerRuntimeEffectiveSession,
}) {
  const reviewScenarios = [
    {
      name: 'light',
      themeMode: 'light',
      viewport: { width: 390, height: 844 },
    },
    { name: 'dark', themeMode: 'dark', viewport: { width: 320, height: 844 } },
    {
      name: 'desktop',
      themeMode: 'light',
      viewport: { width: 1024, height: 600 },
    },
  ].map(({ name, themeMode, viewport }) => ({
    name: `mobile-admin-review-${name}`,
    path: '/m/all/tasks',
    auth: 'admin',
    customerKey: 'yoyoosun',
    themeMode,
    viewport,
    adminProfile: {
      id: 1,
      username: 'mobile-review-admin',
      is_super_admin: true,
      roles: [{ role_key: 'admin', name: '系统管理员' }],
      permissions: [],
      menus: [],
    },
    effectiveSession: {
      ...customerRuntimeEffectiveSession,
      roles: ['sales', 'warehouse', 'finance'],
      actions: [
        'mobile.sales.access',
        'mobile.warehouse.access',
        'workflow.task.read',
        'workflow.task.approve',
      ],
    },
    workflowTaskFixtures: [
      {
        id: 97001,
        owner_role_key: 'sales',
        task_name: '业务全局查看任务',
        task_status_key: 'ready',
      },
      {
        id: 97002,
        owner_role_key: 'warehouse',
        task_name: '仓库全局查看任务',
        task_status_key: 'blocked',
      },
      {
        id: 97003,
        owner_role_key: 'sales',
        task_name: '业务已办查看记录',
        task_status_key: 'done',
      },
      {
        id: 97004,
        owner_role_key: 'finance',
        task_name: '未开放的财务任务',
        task_status_key: 'ready',
      },
    ].map((task) => ({
      ...task,
      version: 1,
      task_code: `MOBILE-REVIEW-${task.id}`,
      task_group: 'review',
      source_type: 'review',
      source_id: task.id,
      source_no: `REVIEW-${task.id}`,
      required_capability_key: 'workflow.task.approve',
      assignee_id: 9,
      created_at: 1_788_840_000,
      payload: {},
    })),
    verify: async (page) => {
      await expectText(page, '业务全局查看任务')
      await expectText(page, '仓库全局查看任务')
      await assertMobileNavigationFitsViewport(page, assert)
      assert.equal(await page.getByRole('button', { name: /^任务查看范围/u }).count(), 0, '任务页不重复管理员岗位栏')
      assert.equal(
        await page.getByText('未开放的财务任务', { exact: true }).count(),
        0
      )
      const rows = page.locator('.erp-mobile-list-item')
      const search = page.getByRole('searchbox', {
        name: '搜索任务编号、订单、产品、物料或款号',
      })
      await submitMobileListSearch(page, search, '仓库全局查看')
      const searchResults = mobileSearchPage(page).locator('.erp-mobile-list-item')
      await searchResults.first().waitFor()
      assert.equal(await searchResults.count(), 1)
      await expectText(page, '仓库全局查看任务')
      await cancelMobileListSearch(page)
      await expectText(page, '业务全局查看任务')
      await rows.filter({ hasText: '业务全局查看任务' }).click()
      await page
        .locator('[data-testid="mobile-task-detail-screen"]')
        .waitFor({ state: 'visible' })
      assert.equal(
        await page
          .getByRole('button', { name: '确认完成', exact: true })
          .count(),
        0
      )
      assert.equal(await page.getByRole('button', { name: '当前仅供查看', exact: true }).isDisabled(), true)
      await page.goBack()
      await expectText(page, '仓库全局查看任务')
      await page.getByTestId('mobile-role-nav-mine').click()
      await page.getByRole('button', { name: /^任务查看范围/u }).click()
      assert.equal(
        await page
          .getByRole('dialog', { name: '任务查看范围' }).getByRole('button')
          .filter({ hasText: '财务' })
          .count(),
        0
      )
      await page
        .getByRole('dialog', { name: '任务查看范围' }).getByRole('button')
        .filter({ hasText: '业务' })
        .click()
      await waitForPath(page, '/m/sales/tasks')
      await page
        .locator('[aria-label="管理员查看范围"] .mobile-mine-summary')
        .filter({ hasText: /^业务$/ })
        .waitFor({ state: 'visible' })
      await page.getByTestId('mobile-role-nav-tasks').click()
      assert.equal(
        await page.getByText('仓库全局查看任务', { exact: true }).count(),
        0
      )
      await expectText(page, '业务全局查看任务')
      await page.getByText('已办', { exact: true }).click()
      await expectText(page, '业务已办查看记录')
      await page.reload()
      await expectText(page, '业务已办查看记录')
      assert.equal(await page.getByRole('button', { name: /^任务查看范围/u }).count(), 0)
      await page.getByTestId('mobile-role-nav-mine').click()
      await page.getByRole('button', { name: /^任务查看范围/u }).waitFor()
      await waitForPath(page, '/m/sales/tasks')
      const geometry = await page.evaluate(() => {
        const selector = document
          .querySelector('[aria-label="管理员查看范围"] button')
          .getBoundingClientRect()
        const nav = document
          .querySelector('[data-testid="mobile-role-bottom-nav"]')
          .getBoundingClientRect()
        return {
          selectorHeight: selector.height,
          navBottom: nav.bottom,
          height: innerHeight,
        }
      })
      assert(geometry.selectorHeight >= 44, JSON.stringify(geometry))
      assert(
        geometry.navBottom <= geometry.height + 1,
        JSON.stringify(geometry)
      )
      await assertMobileNavigationFitsViewport(page, assert)
      const keyboardSelector = page.getByRole('button', { name: /^任务查看范围/u })
      await keyboardSelector.focus()
      await keyboardSelector.press('Enter')
      const picker = page.getByRole('dialog', { name: '任务查看范围' })
      await picker.waitFor()
      await waitForFiniteAnimations(page)
      assert.equal(await picker.getByRole('button', { name: '业务', pressed: true }).count(), 1)
      const bounds = await picker.boundingBox()
      assert.ok(Math.abs(bounds.y + bounds.height - page.viewportSize().height) < 2, '底部面板贴合视口')
      assert.ok(await picker.locator('.mobile-picker-option').evaluateAll((items) => items.every((item) => item.offsetHeight >= 44)))
      await page.screenshot({ path: path.join(outputDir, `mine-roles-${name}.png`) })
      await picker.getByRole('button', { name: '业务', pressed: true }).evaluate((node) => {
        if (document.activeElement !== node) throw new Error('打开时应定位到当前岗位')
      })
      await page.keyboard.press('Escape')
      await picker.waitFor({ state: 'hidden' })
      assert.equal(
        await keyboardSelector.getAttribute('aria-expanded'),
        'false'
      )
      assert.equal(
        await keyboardSelector.evaluate(
          (element) => element === document.activeElement
        ),
        true
      )
      await keyboardSelector.click()
      await picker.waitFor()
      await page.goBack()
      await picker.waitFor({ state: 'hidden' })
      await waitForPath(page, '/m/sales/tasks')
      await page.goForward()
      await picker.waitFor()
      await waitForFiniteAnimations(page)
      await page.keyboard.press('Escape')
      await picker.waitFor({ state: 'hidden' })
      assert.equal(await keyboardSelector.evaluate((node) => node === document.activeElement), true, '前进重开岗位选择后仍返回原入口')
      await page.reload()
      await page.getByTestId('mobile-role-nav-mine').click()
      await page.locator('[aria-label="管理员查看范围"] .mobile-mine-summary').filter({ hasText: /^业务$/ }).waitFor()
      await page.getByRole('button', { name: /^任务查看范围/u }).click()
      await page.getByRole('dialog', { name: '任务查看范围' }).getByRole('button', { name: '全部岗位', exact: true }).click()
      await waitForPath(page, '/m/all/tasks')
      await page.getByTestId('mobile-role-nav-tasks').click()
      await expectText(page, '业务全局查看任务')
      await expectText(page, '仓库全局查看任务')
    },
  }))
  return [
    ...reviewScenarios,
    mobileMineScenario(reviewScenarios[0], outputDir),
    {
      ...reviewScenarios[0],
      name: 'mobile-admin-review-four-tabs-responsive',
      effectiveSession: {
        ...reviewScenarios[0].effectiveSession,
        actions: [
          ...reviewScenarios[0].effectiveSession.actions,
          'erp.business_dashboard.read',
          'pmc.plan.read',
        ],
      },
      workflowTaskFixtures: Array.from({ length: 124 }, (_, index) => ({
        ...reviewScenarios[0].workflowTaskFixtures[0],
        id: 98000 + index,
        task_code: `MOBILE-NAV-${index + 1}`,
        task_name: `导航布局待处理任务 ${index + 1}`,
        task_status_key: 'blocked',
      })),
      verify: async (page) => {
        const nav = page.getByTestId('mobile-role-bottom-nav')
        await nav.waitFor({ state: 'visible' })
        await page
          .getByTestId('mobile-nav-todo-count')
          .getByText('99+', { exact: true })
          .waitFor()
        await openMobileTaskView(page, '待办')
        assert.equal(await nav.locator('.mobile-navigation-badge').count(), 1)
        await page.getByTestId('mobile-task-risk-count').getByText(/^\d{3,}$/u).waitFor()
        const labels = ['进度', '工作概览', '任务管理', '我的']
        assert.deepEqual(
          await nav.locator('.mobile-role-bottom-nav__label').allTextContents(),
          labels
        )
        const originalNav = await nav.elementHandle()
        const samples = []
        for (const viewport of [
          { width: 390, height: 844 },
          { width: 320, height: 568 },
          { width: 767, height: 480 },
          { width: 768, height: 480 },
          { width: 1024, height: 600 },
          { width: 1440, height: 900 },
        ]) {
          await page.setViewportSize(viewport)
          for (const label of labels) {
            await nav.getByRole('tab', { name: label, exact: true }).click()
            assert.equal(
              await nav
                .getByRole('tab', { name: label, exact: true })
                .getAttribute('aria-selected'),
              'true'
            )
            await assertMobileNavigationFitsViewport(page, assert)
          }
          const geometry = await assertMobileNavigationFitsViewport(
            page,
            assert
          )
          samples.push({
            ...viewport,
            navBottom: geometry.nav.bottom,
            labelBottom: geometry.labels[0].bottom,
          })
        }
        assert.equal(
          await originalNav.evaluate((element) => element.isConnected),
          true
        )
        await page.getByTestId('mobile-role-nav-mine').click()
        await page.getByRole('button', { name: /^任务查看范围/u }).click()
        await page
          .getByRole('dialog', { name: '任务查看范围' }).getByRole('button')
          .filter({ hasText: /^业务$/ })
          .click()
        await waitForPath(page, '/m/sales/tasks')
        await page.reload()
        await page
          .getByTestId('mobile-role-bottom-nav')
          .waitFor({ state: 'visible' })
        await assertMobileNavigationFitsViewport(page, assert)
        await page.getByTestId('mobile-role-nav-tasks').click()
        await page
          .locator('.erp-mobile-list-item')
          .first()
          .waitFor({ state: 'visible' })
        await assertMobileNavigationFitsViewport(page, assert)
        console.info(
          `[style:l1] mobile admin navigation geometry ${JSON.stringify(samples)}`
        )
      },
    },
  ]
}
