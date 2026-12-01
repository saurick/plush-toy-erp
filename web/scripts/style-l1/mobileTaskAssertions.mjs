import { writeFile } from 'node:fs/promises'
import { mobileListSearchToggle, scrollMobileTaskListToEnd, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { assertMobileBackToTop } from './mobileBackToTopAssertions.mjs'
import { assertFilterAffordance } from './controlAffordanceAssertions.mjs'
import { ERP_ACCENTS } from '../../src/common/theme/erpAppearance.mjs'
import { readStyleL1BuildExpectation } from './systemRpcMocks.mjs'

export function createMobileTaskAssertions(deps) {
  const {
    assert,
    assertDarkThemeContrast,
    assertReadableOnBackground,
    assertThemeReadable,
    expectText,
    gotoScenarioPath,
    isDarkNeutralBorderColor,
    isLightSurfaceColor,
    isTransparentColor,
    isWarningBorderColor,
    outputDir,
    path,
  } = deps

  async function assertMobileFlowReferenceLayout(
    page,
    screen,
    kind,
    scenarioName
  ) {
    const viewport = page.viewportSize()
    const original = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-erp-theme'),
      style: document.documentElement.getAttribute('style'),
    }))
    const checks = []
    const settleScreen = () =>
      page.waitForFunction(
        (selector) => {
          const root = document.querySelector(selector)
          return root
            ?.getAnimations({ subtree: true })
            .every(
              (animation) =>
                animation.playState !== 'running' ||
                animation.effect?.getTiming().iterations === Infinity ||
                !(animation.timeline instanceof window.DocumentTimeline)
            )
        },
        `[data-testid="mobile-task-${kind}-screen"]`,
        { timeout: 5000 }
      )
    try {
      await page.setViewportSize({ width: 393, height: 852 })
      await page.waitForFunction(
        () => !document.querySelector('.ant-message-notice'),
        undefined,
        { timeout: 10_000 }
      )
      for (const accentName of ['purple', 'pink']) {
        await page.evaluate(async (accent) => {
          const root = document.documentElement
          root.setAttribute('data-erp-theme', 'light')
          root.style.setProperty('--erp-accent', accent.primary)
          root.style.setProperty('--erp-accent-strong', accent.strong)
          root.style.setProperty('--erp-accent-hover', accent.hover)
          root.style.setProperty('--erp-on-accent', accent.onPrimary)
          await new Promise((resolve) => requestAnimationFrame(resolve))
          await new Promise((resolve) => requestAnimationFrame(resolve))
        }, ERP_ACCENTS[accentName])
        await settleScreen()
        const metrics = await screen.evaluate((root, surface) => {
          const rect = (selector) =>
            root.querySelector(selector)?.getBoundingClientRect()
          const footer = root.querySelector('.mobile-role-action-bar')
          const buttons = Array.from(footer.querySelectorAll('button'))
          const primary = buttons.at(-1)
          const result = {
            overflow: root.scrollWidth - root.clientWidth,
            footerGap: parseFloat(getComputedStyle(footer).columnGap),
            footerContentWidth: footer.clientWidth - parseFloat(getComputedStyle(footer).paddingLeft) - parseFloat(getComputedStyle(footer).paddingRight),
            footerButtons: buttons.map((button) => ({
              text: button.textContent.trim(),
              width: button.getBoundingClientRect().width,
              height: button.getBoundingClientRect().height,
            })),
            primaryColor: getComputedStyle(primary).backgroundColor,
          }
          if (surface === 'action') {
            const selected = root.querySelector('[data-selected="true"]')
            result.choices = Array.from(
              root.querySelectorAll('.mobile-task-action-choice')
            )
              .filter((choice) => choice.getBoundingClientRect().height > 0)
              .map((choice) => ({
                width: choice.getBoundingClientRect().width,
                availableWidth:
                  choice.parentElement.getBoundingClientRect().width,
                height: choice.getBoundingClientRect().height,
                label: choice.querySelector('strong')?.textContent,
                overflow: choice.scrollWidth - choice.clientWidth,
              }))
            result.sameCard =
              root.querySelector('[role="radiogroup"]').closest('section') ===
              root.querySelector('textarea').closest('section')
            result.selectedColor = getComputedStyle(selected).borderColor
            result.radioColor = getComputedStyle(
              selected.querySelector('input')
            ).borderColor
          } else {
            const icon = rect('.mobile-task-receipt-outcome__icon')
            const title = rect('.mobile-task-receipt-outcome h2')
            const card = rect('.mobile-task-receipt-outcome')
            result.outcomeSideBySide = icon.right <= title.left && title.top < icon.bottom
            result.outcomeOverflow = card.width < root.querySelector('.mobile-task-receipt-outcome').scrollWidth
            result.sourceOutsideFacts = root.querySelector(
              '.workflow-task-info-card__identity'
            )?.textContent
            result.status = root.querySelector(
              '.mobile-task-flow-status'
            )?.textContent
            result.factAlignment = Array.from(
              root.querySelectorAll('.mobile-detail-fact dd')
            ).every((field) => getComputedStyle(field).textAlign === 'right')
            result.productCards =
              root.querySelectorAll('.erp-task-identity').length
          }
          return result
        }, kind)
        assert(
          metrics.overflow <= 1 &&
            metrics.footerButtons.every((button) => button.height >= 44),
          JSON.stringify(metrics)
        )
        if (kind === 'action') {
          assert(
            metrics.sameCard &&
              metrics.choices.length >= 2 &&
              metrics.choices.every(
                (choice) =>
                  choice.width >= 120 && choice.width <= choice.availableWidth + 1 &&
                  choice.height >= 48 && choice.overflow <= 1 && choice.label
              ),
            JSON.stringify(metrics)
          )
          assert.equal(
            metrics.selectedColor,
            metrics.primaryColor,
            `${accentName} 选项必须跟随主题色`
          )
          assert.equal(
            metrics.radioColor,
            metrics.primaryColor,
            `${accentName} 单选标记必须跟随主题色`
          )
          await screen.getByRole('button', { name: '返回任务详情', exact: true }).click({ trial: true })
          assert.equal(metrics.footerButtons.length, 2, '办理底栏保留附件和唯一主动作，返回位于页头')
          assert(
            Math.abs(metrics.footerButtons.reduce((sum, button) => sum + button.width, 0) + metrics.footerGap - metrics.footerContentWidth) <= 1 && metrics.footerButtons[1].width > metrics.footerButtons[0].width,
            JSON.stringify(metrics)
          )
        } else {
          assert(
            metrics.outcomeSideBySide && !metrics.outcomeOverflow &&
              metrics.sourceOutsideFacts &&
              metrics.status &&
              metrics.factAlignment &&
              metrics.productCards <= 1,
            JSON.stringify(metrics)
          )
          assert.equal(metrics.footerButtons.at(-1).text, '返回任务列表')
          assert.notEqual(
            metrics.primaryColor,
            'rgb(255, 255, 255)',
            '成功回执应提供主色返回按钮'
          )
        }
        checks.push({ accentName, ...metrics })
        await screen.screenshot({
          path: path.join(
            outputDir,
            `${scenarioName}-${kind}-${accentName}-393.png`
          ),
        })
      }
      await writeFile(
        path.join(outputDir, `${scenarioName}-${kind}-geometry.json`),
        JSON.stringify(checks, null, 2)
      )
    } finally {
      await page.evaluate(({ theme, style }) => {
        for (const [name, value] of [
          ['data-erp-theme', theme],
          ['style', style],
        ]) {
          if (value === null) document.documentElement.removeAttribute(name)
          else document.documentElement.setAttribute(name, value)
        }
      }, original)
      await page.setViewportSize(viewport)
      await settleScreen()
    }
  }

  function assertMobileTaskCompactCountTags(
    metrics,
    { expectedCount, expectedTestID = '', scenarioName, tabLabel }
  ) {
    assert.equal(
      metrics.loadedSummaryText,
      '',
      `${scenarioName} ${tabLabel}不应保留“已加载 N 条”顶部摘要: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.countTags.length,
      expectedCount,
      `${scenarioName} ${tabLabel}数字标签数量异常: ${JSON.stringify(metrics)}`
    )
    if (expectedTestID) {
      assert(
        metrics.countTags.some((tag) => tag.testID === expectedTestID),
        `${scenarioName} ${tabLabel}缺少目标数字标签: ${JSON.stringify(metrics)}`
      )
    }
    metrics.countTags.forEach((tag) => {
      assert(
        /^\d+$/u.test(tag.text) &&
          ['flex', 'inline-flex'].includes(tag.display) &&
          tag.whiteSpace === 'nowrap' &&
          Number.parseFloat(tag.borderRadius) >= 12 &&
          tag.width >= 7 &&
          tag.height >= 12 &&
          tag.scrollWidth <= tag.clientWidth + 1,
        `${scenarioName} ${tabLabel}筛选数字应完整、可读且保持单行: ${JSON.stringify(metrics)}`
      )
    })
  }

  async function assertMobileTaskMainNavigation(page, { scenarioName }) {
    const todoMetrics = await readMobileTaskLayoutMetrics(page)
    assertMobileTaskBottomNavLayout(todoMetrics, scenarioName)
    assertMobileTaskCompactCountTags(todoMetrics, {
      expectedCount: 4,
      scenarioName,
      tabLabel: '待办页',
    })
    assert.equal(
      todoMetrics.heading,
      '任务管理',
      `${scenarioName} 默认分区应为待办: ${JSON.stringify(todoMetrics)}`
    )
    assert.equal(
      todoMetrics.logoutVisible,
      false,
      `${scenarioName} 退出登录不应出现在待办分区: ${JSON.stringify(todoMetrics)}`
    )
    assert(
      !todoMetrics.sectionHeadings.includes('当前岗位任务状态') &&
        !todoMetrics.sectionHeadings.includes('已加载任务进度') &&
        !todoMetrics.sectionHeadings.includes('超时') &&
        !todoMetrics.sectionHeadings.includes('风险') &&
        !todoMetrics.sectionHeadings.includes('跨岗风险'),
      `${scenarioName} 待办分区应直接展示任务且不重复状态统计或风险/超时区块: ${JSON.stringify(todoMetrics)}`
    )
    await assertMobileTaskLoadedOverview(page, { scenarioName })
    await assertMobileTaskListToggle(page, {
      scenarioName,
      listKey: 'todo',
      itemSelector: '.erp-mobile-list-item',
      collapsedMax: 12,
      expectServerPagination: true,
    })
    await assertMobileTaskScrollTopControl(page, { scenarioName })
    await assertMobileTaskFilterTabsSticky(page, { scenarioName })

    await page.getByTestId('mobile-role-nav-messages').click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      const counts = Array.from(
        document.querySelectorAll('[data-testid="mobile-role-risk-filters"] .erp-filter-chip__count')
      ).map((count) => count.textContent?.trim() || '')
      return (
        heading?.textContent?.trim() === '风险' &&
        counts.length === 2 &&
        counts.every((count) => /^\d+$/u.test(count))
      )
    })
    const reminderMetrics = await readMobileTaskLayoutMetrics(page)
    assertMobileTaskBottomNavLayout(reminderMetrics, scenarioName)
    assertMobileTaskCompactCountTags(reminderMetrics, {
      expectedCount: 2,
      scenarioName,
      tabLabel: '风险页',
    })
    assert.deepEqual(reminderMetrics.sectionHeadings, [], `${scenarioName} 风险列表不应重复类别标题`)
    assert.equal(await page.getByRole('region', { name: '风险任务', exact: true }).count(), 1)
    await assertMobileTaskRiskFiltersSwitch(page, { scenarioName })
    await assertMobileTaskDarkMessagesReadable(page, { scenarioName })

    await page.getByTestId('mobile-role-nav-tasks').click()

    await page
      .getByLabel('任务状态', { exact: true })
      .getByText('已办', { exact: true })
      .click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      const count = document
        .querySelector('[data-testid="mobile-role-done-count"]')
        ?.textContent?.trim()
      return (
        heading?.textContent?.trim() === '任务管理' && /^\d+$/u.test(count || '')
      )
    })
    const doneMetrics = await readMobileTaskLayoutMetrics(page)
    assertMobileTaskBottomNavLayout(doneMetrics, scenarioName)
    assertMobileTaskCompactCountTags(doneMetrics, {
      expectedCount: 0,
      scenarioName,
      tabLabel: '已办页',
    })
    assert(
      !doneMetrics.sectionHeadings.includes('已办任务') &&
        !doneMetrics.sectionHeadings.includes('当前岗位任务状态') &&
        !doneMetrics.sectionHeadings.includes('已加载任务进度'),
      `${scenarioName} 已办列表不应重复页签标题或岗位状态摘要: ${JSON.stringify(doneMetrics)}`
    )
    assert.equal(
      await page.getByTestId('mobile-loaded-task-overview').count(),
      0,
      `${scenarioName} 已办分区不应保留待办页的岗位状态摘要`
    )
    await assertMobileTaskListToggle(page, {
      scenarioName,
      listKey: 'done',
      itemSelector: '.erp-mobile-list-item',
      collapsedMax: 10,
    })

    await page.getByTestId('mobile-role-nav-mine').click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '我的'
    })
    const mineMetrics = await readMobileTaskLayoutMetrics(page)
    assertMobileTaskBottomNavLayout(mineMetrics, scenarioName)
    assertMobileTaskCompactCountTags(mineMetrics, {
      expectedCount: 0,
      scenarioName,
      tabLabel: '我的页',
    })
    assert(
      mineMetrics.logoutVisible,
      `${scenarioName} 退出登录应只在我的分区出现: ${JSON.stringify(mineMetrics)}`
    )
    await assertMobileMinePanelLayout(page, { scenarioName })
    await page.screenshot({
      path: path.join(outputDir, `${scenarioName}-mine-copy-cleanup.png`),
      fullPage: true,
      animations: 'disabled',
    })

    await page.getByTestId('mobile-role-nav-tasks').click()

    await page
      .getByLabel('任务状态', { exact: true })
      .getByText('待办', { exact: true })
      .click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '任务管理'
    })
    const restoredMetrics = await readMobileTaskLayoutMetrics(page)
    assertMobileTaskBottomNavLayout(restoredMetrics, scenarioName)
    assert.equal(
      restoredMetrics.logoutVisible,
      false,
      `${scenarioName} 从我的返回待办后不应残留退出登录: ${JSON.stringify(restoredMetrics)}`
    )
    await assertMobileTaskPrimaryFilterNavigation(page, { scenarioName })
  }

  async function readVisibleMobileTaskListText(page) {
    return page.locator('.erp-mobile-list-item').evaluateAll((items) =>
      items
        .filter((item) => {
          const rect = item.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        })
        .map((item) => item.textContent?.replace(/\s+/g, ' ').trim() || '')
        .join('\n')
    )
  }

  async function assertMobileTaskVisibleTextNoTechnicalFields(
    page,
    { scenarioName, scope = '页面' } = {}
  ) {
    const metrics = await page.evaluate(() => {
      const text = document.body?.innerText?.replace(/\s+/g, ' ').trim() || ''
      const patterns = [
        'owner_role_key',
        'task_status_key',
        'task_group',
        'source_type',
        'source_id',
        'assignee_id',
        'payload',
        'business_status_key',
        'unknown_task_group',
        'unknown_source',
        'project-orders',
        'boss-review',
        'TASK-\\d+',
        '#\\d+',
      ]
      const matches = patterns.filter((pattern) =>
        new RegExp(pattern, 'iu').test(text)
      )
      return {
        matches,
        sample: text.slice(0, 1200),
      }
    })
    assert.equal(
      metrics.matches.length,
      0,
      `${scenarioName} ${scope} 泄漏技术字段或内部编号 fallback: ${JSON.stringify(metrics)}`
    )
  }

  async function assertMobileTaskLoadedOverview(page, { scenarioName }) {
    assert.equal(
      await page.locator('[data-testid="mobile-loaded-task-overview"]').count(),
      0,
      `${scenarioName} 不保留独立状态统计卡`
    )
    await mobileListSearchToggle(page).waitFor({ state: 'visible' })
    const range = await page.getByTestId('mobile-task-list-range').innerText()
    assert(
      /已显示\s*\d+\s*项.*共\s*\d+\s*项/u.test(range),
      `${scenarioName} 应展示当前列表范围: ${range}`
    )
    assert.equal(
      await page
        .locator(
          '[data-testid="mobile-role-task-filters"] button[aria-pressed="true"]'
        )
        .count(),
      1
    )
  }

  async function assertMobileTaskPrimaryFilterNavigation(
    page,
    { scenarioName }
  ) {
    await page.getByTestId('mobile-role-filter-risk').click()
    await assertMobileTaskFilterSelected(page, 'mobile-role-filter-risk', {
      scenarioName,
      label: '跨岗风险',
    })
    await page.locator('.erp-mobile-list-item').filter({ hasText: '暗色任务验证' }).first().waitFor()
    const visibleText = await readVisibleMobileTaskListText(page)
    assert(
      visibleText.includes('暗色任务验证') &&
        !visibleText.includes('批量待办任务 1'),
      `${scenarioName} 点击“风险”后未进入风险筛选: ${visibleText}`
    )

    await page.getByTestId('mobile-role-filter-all').click()
    await assertMobileTaskFilterSelected(page, 'mobile-role-filter-all', {
      scenarioName,
      label: '全部',
    })
  }

  async function assertMobileTaskBossDoneList(page, { scenarioName }) {
    await gotoScenarioPath(page, '/m/boss/tasks', {
      waitUntil: 'domcontentloaded',
    })
    await expectText(page, '待办')
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="mobile-role-scroll"]')
          ?.getAttribute('aria-busy') === 'false',
      undefined,
      { timeout: 10_000 }
    )
    await page.getByTestId('mobile-role-nav-tasks').click()
    await page
      .getByLabel('任务状态', { exact: true })
      .getByText('已办', { exact: true })
      .click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '任务管理'
    })
    await page
      .locator('.erp-mobile-list-item')
      .filter({ hasText: '批量老板已办任务' })
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })

    const visibleText = await readVisibleMobileTaskListText(page)
    const bossDoneMetrics = await page.evaluate(() => ({
      url: window.location.href,
      heading:
        document
          .querySelector('.mobile-role-tasks-page h1')
          ?.textContent?.trim() || '',
      ariaBusy:
        document
          .querySelector('[data-testid="mobile-role-scroll"]')
          ?.getAttribute('aria-busy') || '',
      loadError:
        document
          .querySelector('.mobile-role-load-error')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim() || '',
      emptyText:
        document
          .querySelector('.erp-mobile-empty-state')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim() || '',
    }))
    assert(
      visibleText.includes('批量老板已办任务') &&
        !visibleText.includes('暂无已办任务'),
      `${scenarioName} 老板端已办列表未渲染造数任务: ${JSON.stringify({
        ...bossDoneMetrics,
        visibleText,
      })}`
    )
    await assertMobileTaskListToggle(page, {
      scenarioName: `${scenarioName} boss`,
      listKey: 'done',
      itemSelector: '.erp-mobile-list-item',
      collapsedMax: 10,
    })
  }

  async function assertMobileMinePanelLayout(page, { scenarioName }) {
    const buildExpectation = await readStyleL1BuildExpectation(page)
    const metrics = await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      const cards = Array.from(
        scroll?.querySelectorAll('.mobile-mine-card') || []
      ).map((card) => {
        const style = window.getComputedStyle(card)
        const rect = card.getBoundingClientRect()
        return {
          text: card.textContent?.replace(/\s+/g, ' ').trim() || '',
          backgroundColor: style.backgroundColor,
          width: rect.width,
          height: rect.height,
          scrollWidth: card.scrollWidth,
          clientWidth: card.clientWidth,
        }
      })
      const actionButtons = Array.from(scroll?.querySelectorAll('button') || [])
        .filter((button) =>
          ['切换工作入口', '退出登录'].includes(
            button.textContent?.replace(/\s+/g, ' ').trim() || ''
          )
        )
        .map((button) => {
          const rect = button.getBoundingClientRect()
          return {
            text: button.textContent?.replace(/\s+/g, ' ').trim() || '',
            disabled: button.disabled,
            width: rect.width,
            height: rect.height,
          }
        })
      return {
        cards,
        actionButtons,
        adminReviewCount: scroll?.querySelectorAll('[aria-label="管理员查看范围"]').length || 0,
        removedMetricCount: document.querySelectorAll(
          '[data-testid^="mobile-role-mine-metric-"]'
        ).length,
        duplicateHeaderEntryCount: document.querySelectorAll(
          '[data-testid="mobile-role-desktop-entry"]'
        ).length,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })

    assert.equal(
      metrics.removedMetricCount,
      0,
      `${scenarioName} 我的页不应恢复已删除的重复任务指标: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.adminReviewCount <= 1 &&
        metrics.cards.length === 5 + metrics.adminReviewCount &&
        metrics.cards.some(
          (card) =>
            card.text.includes('账号：') &&
            !card.text.includes('账号岗位') &&
            !card.text.includes('可用入口')
        ) &&
        metrics.cards.some((card) => card.text.includes('入口与安全')) &&
        metrics.cards.some(
          (card) =>
            card.text.includes('显示设置') &&
            card.text.includes('明暗模式') &&
            card.text.includes('主题色') &&
            !card.text.includes('表格密度')
        ) &&
        metrics.cards.some((card) => card.text.includes('退出登录')) &&
        metrics.cards.some(
          (card) =>
            card.text.includes('系统信息') &&
            card.text.includes(buildExpectation.status.systemVersion) &&
            card.text.includes(buildExpectation.buildCode) &&
            card.text.includes(buildExpectation.status.label)
        ) &&
        metrics.cards.every((card) => !card.text.includes('任务端')),
      `${scenarioName} 我的页应展示账号身份、入口安全和当前构建的核对结果且不重复岗位与入口说明: ${JSON.stringify(metrics)}`
    )
    metrics.cards.forEach((card) => {
      assert(
        card.width > 280 &&
          card.height >= 44 &&
          card.scrollWidth <= card.clientWidth + 1 &&
          !isTransparentColor(card.backgroundColor),
        `${scenarioName} 我的页信息卡布局或主题背景异常: ${JSON.stringify(metrics)}`
      )
    })
    const actionButtonTexts = metrics.actionButtons.map((button) => button.text)
    assert.deepEqual(
      actionButtonTexts,
      ['切换工作入口', '退出登录'],
      `${scenarioName} 我的页应只保留一个工作入口切换与退出动作: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.duplicateHeaderEntryCount,
      0,
      `${scenarioName} 页头不应重复显示工作入口切换: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.actionButtons.every(
        (button) =>
          !button.disabled && button.width > 280 && button.height >= 42
      ) && metrics.documentScrollWidth <= metrics.documentClientWidth + 1,
      `${scenarioName} 我的页操作点击区或横向布局异常: ${JSON.stringify(metrics)}`
    )
  }

  async function assertMobileTaskFilterSelected(
    page,
    testID,
    { scenarioName, label }
  ) {
    const metrics = await page.getByTestId(testID).evaluate((node) => {
      const style = window.getComputedStyle(node)
      const rect = node.getBoundingClientRect()
      return {
        testID: node.getAttribute('data-testid'),
        ariaPressed: node.getAttribute('aria-pressed'),
        className: node.className,
        hasCheck: Boolean(node.querySelector('.erp-filter-chip__check')),
        borderWidth: Number.parseFloat(style.borderWidth),
        backgroundColor: style.backgroundColor,
        color: style.color,
        boxShadow: style.boxShadow,
        width: rect.width,
        height: rect.height,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      }
    })
    assert.equal(
      metrics.ariaPressed,
      'true',
      `${scenarioName} ${label} 缺少 aria-pressed 选中态: ${JSON.stringify(metrics)}`
    )
    assert(
      !metrics.hasCheck &&
        metrics.borderWidth >= 1 &&
        metrics.boxShadow === 'none' &&
        metrics.height >= 34,
      `${scenarioName} ${label} 筛选应以单线强调边框、底色及足够点击区域表达选中，不应添加勾号或粗边框: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.scrollWidth <= metrics.clientWidth + 1,
      `${scenarioName} ${label} 筛选选中态造成按钮内容横向溢出: ${JSON.stringify(metrics)}`
    )
  }

  async function assertMobileTaskListToggle(
    page,
    {
      scenarioName,
      listKey,
      itemSelector,
      collapsedMax,
      expectServerPagination = false,
    }
  ) {
    if (listKey === 'todo' || listKey === 'done') {
      const cards = page.locator(itemSelector)
      await cards.first().waitFor()
      const initial = await cards.count()
      const firstTask = await cards.first().getAttribute('data-mobile-task-id')
      assert(initial <= collapsedMax, `${scenarioName} 默认只显示首批任务`)
      assert.equal(await page.getByTestId(`mobile-role-list-toggle-${listKey}`).count(), 0)
      const append = expectServerPagination ? page.waitForRequest((request) => {
        if (!request.url().includes('/rpc/workflow')) return false
        const body = request.postDataJSON()
        return body?.method === 'list_role_tasks' && Boolean(body.params?.cursor)
      }) : null
      await scrollMobileTaskListToEnd(page)
      await cards.nth(initial).waitFor()
      if (append) await append
      assert.equal(await cards.first().getAttribute('data-mobile-task-id'), firstTask, `${scenarioName} 续载保留首批任务`)
      return
    }
    const toggle = page.getByTestId(`mobile-role-list-toggle-${listKey}`)
    const captureUnifiedMoreState = async (stateKey) => {
      if (
        !expectServerPagination ||
        !outputDir ||
        typeof path?.join !== 'function'
      ) {
        return
      }
      await toggle.scrollIntoViewIfNeeded()
      await page.screenshot({
        path: path.join(
          outputDir,
          `${scenarioName}-${listKey}-unified-more-${stateKey}.png`
        ),
        fullPage: true,
      })
    }
    await toggle.waitFor({ state: 'visible', timeout: 10_000 })
    const toggleCount = await toggle.count()
    assert.equal(
      toggleCount,
      1,
      `${scenarioName} ${listKey} 长列表应出现唯一展开控制，实际 ${toggleCount}`
    )
    assert.equal(
      await page.getByTestId(`mobile-role-server-load-more-${listKey}`).count(),
      0,
      `${scenarioName} ${listKey} 不应再显示第二个服务端加载按钮`
    )

    const collapsedMetrics = await readMobileTaskVisibleListMetrics(
      page,
      itemSelector
    )
    assert(
      collapsedMetrics.itemCount > 0 &&
        collapsedMetrics.itemCount <= collapsedMax,
      `${scenarioName} ${listKey} 默认收起数量异常: ${JSON.stringify(collapsedMetrics)}`
    )
    assert(
      collapsedMetrics.toggleText.includes(`再显示 ${collapsedMax}`) &&
        !collapsedMetrics.toggleText.includes('当前只显示已加载内容'),
      `${scenarioName} ${listKey} 统一显示更多控制文案异常: ${JSON.stringify(collapsedMetrics)}`
    )
    assert(
      collapsedMetrics.documentScrollWidth <=
        collapsedMetrics.documentClientWidth + 1,
      `${scenarioName} ${listKey} 默认收起态横向溢出: ${JSON.stringify(collapsedMetrics)}`
    )
    await captureUnifiedMoreState('collapsed')

    await toggle.click()
    const expandedMetrics = await readMobileTaskVisibleListMetrics(
      page,
      itemSelector
    )
    const expectedFirstBatchCount = Math.min(
      collapsedMetrics.totalItemCount,
      collapsedMetrics.itemCount + collapsedMax
    )
    assert(
      expandedMetrics.itemCount === expectedFirstBatchCount,
      `${scenarioName} ${listKey} 首次展开后没有按批次增加: ${JSON.stringify({ collapsedMetrics, expandedMetrics, expectedFirstBatchCount })}`
    )
    assert(
      expandedMetrics.itemCount === expandedMetrics.totalItemCount ||
        expandedMetrics.toggleText.includes('显示'),
      `${scenarioName} ${listKey} 未到最后一批时应继续显示分批展开入口: ${JSON.stringify(expandedMetrics)}`
    )

    const appendRequests = []
    const captureAppendRequest = (request) => {
      if (!request.url().includes('/rpc/workflow')) return
      let body = null
      try {
        body = request.postDataJSON()
      } catch {
        return
      }
      if (
        body?.method === 'list_role_tasks' &&
        String(body?.params?.cursor || '').trim()
      ) {
        appendRequests.push(body)
      }
    }
    page.on('request', captureAppendRequest)
    let finalMetrics = expandedMetrics
    let serverBoundaryMetrics = null
    try {
      for (
        let index = 0;
        index < 20 && !finalMetrics.toggleText.includes('收起');
        index += 1
      ) {
        const beforeClickMetrics = finalMetrics
        const appendRequestCount = appendRequests.length
        await toggle.click()
        await page.waitForFunction(
          ({
            beforeItemCount,
            beforeTotalItemCount,
            itemSelector,
            listToggleTestID,
          }) => {
            const node = document.querySelector(
              `[data-testid="${listToggleTestID}"]`
            )
            const itemCount = document.querySelectorAll(itemSelector).length
            const totalItemCount = Number(node?.dataset?.totalItemCount || 0)
            const settled = node?.getAttribute('aria-busy') !== 'true'
            const collapsed = node?.textContent?.includes('收起') === true
            return (
              settled &&
              (itemCount > beforeItemCount ||
                totalItemCount > beforeTotalItemCount ||
                collapsed)
            )
          },
          {
            beforeItemCount: beforeClickMetrics.itemCount,
            beforeTotalItemCount: beforeClickMetrics.totalItemCount,
            itemSelector,
            listToggleTestID: `mobile-role-list-toggle-${listKey}`,
          },
          { timeout: 15_000 }
        )
        finalMetrics = await readMobileTaskVisibleListMetrics(
          page,
          itemSelector
        )
        if (
          appendRequests.length > appendRequestCount &&
          !serverBoundaryMetrics
        ) {
          serverBoundaryMetrics = {
            before: beforeClickMetrics,
            after: finalMetrics,
          }
          await captureUnifiedMoreState('server-page')
        }
      }
    } finally {
      page.off('request', captureAppendRequest)
    }
    if (expectServerPagination) {
      assert(
        appendRequests.length > 0 &&
          appendRequests.every((body) =>
            String(body?.params?.cursor || '').trim()
          ),
        `${scenarioName} ${listKey} 统一入口没有用游标续取服务端下一页: ${JSON.stringify(appendRequests)}`
      )
      assert(
        serverBoundaryMetrics &&
          serverBoundaryMetrics.after.totalItemCount >
            serverBoundaryMetrics.before.totalItemCount &&
          serverBoundaryMetrics.after.itemCount >
            serverBoundaryMetrics.before.itemCount,
        `${scenarioName} ${listKey} 跨服务端分页的同次点击没有增加可见任务: ${JSON.stringify(serverBoundaryMetrics)}`
      )
    }
    assert(
      finalMetrics.toggleText.includes('收起') &&
        finalMetrics.itemCount === finalMetrics.totalItemCount,
      `${scenarioName} ${listKey} 展开到最后后缺少收起入口: ${JSON.stringify(finalMetrics)}`
    )

    await toggle.click()
    const restoredMetrics = await readMobileTaskVisibleListMetrics(
      page,
      itemSelector
    )
    assert.equal(
      restoredMetrics.itemCount,
      collapsedMetrics.itemCount,
      `${scenarioName} ${listKey} 收起后没有恢复默认数量: ${JSON.stringify({ collapsedMetrics, restoredMetrics })}`
    )
  }

  async function assertMobileTaskScrollTopControl(page, { scenarioName }) {
    const button = page.getByTestId('mobile-back-to-top')
    await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      if (scroll instanceof HTMLElement) {
        scroll.scrollTop = 0
        scroll.dispatchEvent(new Event('scroll', { bubbles: true }))
      }
    })
    await page.waitForTimeout(100)
    assert.equal(
      await button.count(),
      0,
      `${scenarioName} 回到顶部按钮默认不应显示`
    )

    const scrolled = await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      if (!(scroll instanceof HTMLElement)) return null
      const maxScrollTop = Math.max(
        0,
        scroll.scrollHeight - scroll.clientHeight
      )
      scroll.scrollTop = Math.min(720, maxScrollTop)
      scroll.dispatchEvent(new Event('scroll', { bubbles: true }))
      const nav = document.querySelector(
        '[data-testid="mobile-role-bottom-nav"]'
      )
      return {
        scrollTop: scroll.scrollTop,
        scrollHeight: scroll.scrollHeight,
        clientHeight: scroll.clientHeight,
        navTop: nav?.getBoundingClientRect().top || 0,
      }
    })
    assert(
      scrolled && scrolled.scrollTop >= 280,
      `${scenarioName} 回到顶部控制缺少可滚动距离: ${JSON.stringify(scrolled)}`
    )

    await button.waitFor({ state: 'visible', timeout: 10_000 })
    const visibleMetrics = await page.evaluate(() => {
      const buttonNode = document.querySelector(
        '[data-testid="mobile-back-to-top"]'
      )
      const nav = document.querySelector(
        '[data-testid="mobile-role-bottom-nav"]'
      )
      const buttonRect = buttonNode?.getBoundingClientRect()
      const navRect = nav?.getBoundingClientRect()
      return {
        button: buttonRect
          ? {
              top: buttonRect.top,
              right: buttonRect.right,
              bottom: buttonRect.bottom,
              width: buttonRect.width,
              height: buttonRect.height,
            }
          : null,
        nav: navRect
          ? {
              top: navRect.top,
              bottom: navRect.bottom,
            }
          : null,
        ariaLabel: buttonNode?.getAttribute('aria-label') || '',
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })
    assert.equal(
      visibleMetrics.ariaLabel,
      '回到顶部',
      `${scenarioName} 回到顶部按钮缺少 aria-label: ${JSON.stringify(visibleMetrics)}`
    )
    assert(
      visibleMetrics.button &&
        visibleMetrics.button.width === 44 &&
        visibleMetrics.button.height === 44,
      `${scenarioName} 回到顶部按钮尺寸异常: ${JSON.stringify(visibleMetrics)}`
    )
    assert(
      visibleMetrics.button &&
        visibleMetrics.nav &&
        visibleMetrics.button.bottom <= visibleMetrics.nav.top - 8,
      `${scenarioName} 回到顶部按钮遮挡底部导航: ${JSON.stringify(visibleMetrics)}`
    )
    assert(
      visibleMetrics.documentScrollWidth <=
        visibleMetrics.documentClientWidth + 1,
      `${scenarioName} 回到顶部按钮造成横向溢出: ${JSON.stringify(visibleMetrics)}`
    )

    await button.click()
    await page.waitForFunction(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      return scroll instanceof HTMLElement && scroll.scrollTop <= 2
    })
    assert.equal(
      await button.count(),
      0,
      `${scenarioName} 回到顶部后按钮应隐藏`
    )
  }

  async function assertMobileTaskRiskFiltersSwitch(page, { scenarioName }) {
    const filters = page.getByTestId('mobile-role-risk-filters')
    const notice = page.getByTestId('mobile-role-risk-filter-notice')
    const warning = page.getByTestId('mobile-role-risk-filter-warning')
    await notice.waitFor({ state: 'visible', timeout: 10_000 })
    await warning.waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(await filters.getAttribute('role'), 'group')
    assert.equal(await filters.getByRole('tab').count(), 0)
    await assertFilterAffordance(filters.getByRole('button'), 34)
    const initialMetrics = await readMobileTaskRiskFilterMetrics(page)
    const riskLabel = initialMetrics.filterItems[0].label
    assert.deepEqual(initialMetrics.sectionLabels, [`${riskLabel}任务`])
    assert.deepEqual(initialMetrics.sectionHeadings, [])
    assert(
      initialMetrics.cards.every((card) =>
        Math.abs(card.left - initialMetrics.filters.left) <= 1 &&
        Math.abs(card.width - initialMetrics.filters.width) <= 1
      ) && initialMetrics.list.paddingTop === 8 && initialMetrics.list.firstCardInset === 0,
      `${scenarioName} 风险任务应与筛选对齐，列表顶部不留重复容器空间: ${JSON.stringify(initialMetrics)}`
    )
    const initialCountByLabel = Object.fromEntries(
      initialMetrics.filterItems.map((item) => [item.label, Number(item.count)])
    )
    assert(
      Number.isSafeInteger(initialCountByLabel[riskLabel]) &&
        Number.isSafeInteger(initialCountByLabel['超时']) &&
        initialCountByLabel['超时'] <= initialCountByLabel[riskLabel],
      `${scenarioName} 超时必须是风险子集: ${JSON.stringify(initialMetrics)}`
    )
    await assertMobileTaskListToggle(page, {
      scenarioName,
      listKey: 'warning',
      itemSelector: '.mobile-role-message-card',
      collapsedMax: 8,
      expectServerPagination: true,
    })
    await notice.click()
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="mobile-role-risk-filter-notice"]')
        ?.getAttribute('aria-pressed') === 'true'
    )
    await assertFilterAffordance(filters.getByRole('button'), 34)
    const noticeMetrics = await readMobileTaskRiskFilterMetrics(page)
    assert.equal(noticeMetrics.activeFilter, '超时')
    assert.equal(await warning.getAttribute('aria-pressed'), 'false')
    assert.deepEqual(noticeMetrics.sectionHeadings, [])
    assert.deepEqual(noticeMetrics.sectionLabels, ['超时任务'])
    assert(
      noticeMetrics.cards.every((card) =>
        Math.abs(card.left - noticeMetrics.filters.left) <= 1 &&
        Math.abs(card.width - noticeMetrics.filters.width) <= 1
      ) && noticeMetrics.list.paddingTop === 8 && noticeMetrics.list.firstCardInset === 0,
      `${scenarioName} 超时任务应复用风险列表的紧凑横纵间距: ${JSON.stringify(noticeMetrics)}`
    )
    assert(
      noticeMetrics.filtersSticky &&
        noticeMetrics.filters &&
        noticeMetrics.filters.width > 280 &&
        noticeMetrics.filters.scrollWidth <= noticeMetrics.filters.clientWidth + 1 &&
        !noticeMetrics.filters.edgesVisible,
      `${scenarioName} 两项风险筛选完整显示，不应横向滚动或渐隐: ${JSON.stringify(noticeMetrics)}`
    )
    assert(
      Math.abs(noticeMetrics.filters.height - initialMetrics.filters.height) <= 1,
      `${scenarioName} 切换筛选不得改变筛选条高度`
    )
    assert(
      noticeMetrics.cards.length > 0 &&
        noticeMetrics.cards.every(
          (card) => card.width > 280 && card.scrollWidth <= card.clientWidth + 1
        ),
      `${scenarioName} 超时卡片出现横向溢出: ${JSON.stringify(noticeMetrics)}`
    )
    await assertMobileTaskListToggle(page, {
      scenarioName,
      listKey: 'notice',
      itemSelector: '.mobile-role-message-card',
      collapsedMax: 8,
    })
    await warning.click()
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="mobile-role-risk-filter-warning"]')
        ?.getAttribute('aria-pressed') === 'true'
    )
    const warningMetrics = await readMobileTaskRiskFilterMetrics(page)
    assert.equal(warningMetrics.activeFilter, riskLabel)
    assert.deepEqual(warningMetrics.sectionHeadings, [])
    assert.deepEqual(warningMetrics.sectionLabels, [`${riskLabel}任务`])
    assert.equal(await notice.getAttribute('aria-pressed'), 'false')
  }

  async function assertMobileTaskDarkMessagesReadable(page, { scenarioName }) {
    const metrics = await page.evaluate(() => {
      const readRect = (element) => {
        const rect = element?.getBoundingClientRect?.()
        return rect
          ? {
              width: rect.width,
              height: rect.height,
              top: rect.top,
              bottom: rect.bottom,
            }
          : null
      }
      const readColor = (element) => {
        const style = window.getComputedStyle(element)
        return {
          color: style.color,
          backgroundColor: style.backgroundColor,
          borderColor: style.borderColor,
        }
      }
      const textSelectors = [
        '.erp-task-identity__status > span',
        '.erp-task-identity__heading',
        '.erp-task-identity__source',
        '.mobile-task-list-row__reason',
        '.erp-task-timing dt',
        '.erp-task-timing dd',
      ].join(',')

      const sections = Array.from(
        document.querySelectorAll('.mobile-role-message-section')
      ).map((section) => {
        return {
          label: section.getAttribute('aria-label'),
          headingCount: section.querySelectorAll('h2').length,
          rect: readRect(section),
        }
      })

      const cards = Array.from(
        document.querySelectorAll(
          '.mobile-role-message-card, .mobile-role-message-empty'
        )
      ).map((card) => {
        const textNodes = Array.from(card.querySelectorAll(textSelectors))
        if (textNodes.length === 0 && card.textContent?.trim()) {
          textNodes.push(card)
        }
        return {
          text: card.textContent?.replace(/\s+/g, ' ').trim() || '',
          isWarning: card.classList.contains(
            'mobile-role-message-card--warning'
          ),
          isNotice: card.classList.contains('mobile-role-message-card--notice'),
          isEmpty: card.classList.contains('mobile-role-message-empty'),
          rect: readRect(card),
          ...readColor(card),
          textNodes: textNodes.map((node) => ({
            text: node.textContent?.replace(/\s+/g, ' ').trim() || '',
            color: window.getComputedStyle(node).color,
          })),
        }
      })

      return {
        effectiveTheme: document.documentElement.dataset.erpTheme || '',
        sections,
        cards,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })

    assert.equal(
      metrics.effectiveTheme,
      'dark',
      `${scenarioName} 风险可读性断言必须在暗色模式执行: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.sections.length === 1 && metrics.sections[0].label === '风险任务' && metrics.sections[0].headingCount === 0,
      `${scenarioName} 风险页默认应只渲染当前全局风险区块: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.cards.length >= 1,
      `${scenarioName} 风险页缺少可验证卡片或空态: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.cards.some((card) => card.isWarning),
      `${scenarioName} 风险页缺少风险卡片: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.documentScrollWidth <= metrics.documentClientWidth + 1,
      `${scenarioName} 风险页出现横向溢出: ${JSON.stringify(metrics)}`
    )

    metrics.cards.forEach((card) => {
      assert(
        card.rect && card.rect.width > 280 && card.rect.height >= 40,
        `${scenarioName} 风险卡片尺寸异常: ${JSON.stringify(card)}`
      )
      assert(
        !isLightSurfaceColor(card.backgroundColor),
        `${scenarioName} 风险卡片仍是浅色背景: ${JSON.stringify(card)}`
      )
      assert(
        isDarkNeutralBorderColor(card.borderColor) ||
          isWarningBorderColor(card.borderColor),
        `${scenarioName} 风险卡片边框不够清楚: ${JSON.stringify(card)}`
      )
      card.textNodes.forEach((node) => {
        if (!node.text) return
        assertReadableOnBackground(
          node.color,
          card.backgroundColor,
          `${scenarioName} 风险卡片文字对比度不足`
        )
      })
    })
  }

  async function assertMobileTaskDarkDetailReadable(page, { scenarioName }) {
    await page
      .getByRole('button', { name: /暗色任务验证/ })
      .first()
      .click()
    await page
      .locator('.mobile-role-tasks-page--detail')
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page.getByRole('region', { name: '业务信息', exact: true }).waitFor()
    await expectText(page, '历史处理线索')
    await expectText(page, '附件（1）')
    await page
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '选择处理方式', exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })
    await assertMobileTaskVisibleTextNoTechnicalFields(page, {
      scenarioName,
      scope: '本岗位详情',
    })
    await page.waitForFunction(() => {
      const attachment = document.querySelector('button[data-testid="mobile-task-attachment-action"]')
      return attachment && getComputedStyle(attachment).flexGrow === '0'
    })
    await assertThemeReadable(page, {
      scenarioName,
      selector: '.mobile-role-detail-header',
    })
    await assertThemeReadable(page, {
      scenarioName,
      selector: '.mobile-role-tasks-page--detail',
    })

    const detailMetrics = await page.evaluate(() => {
      const shell = document.querySelector('.mobile-role-tasks-page--detail')
      const header = document.querySelector('.mobile-role-detail-header')
      const actionBar = document.querySelector('.mobile-role-action-bar')
      const taskHero = document.querySelector('.mobile-task-detail-hero')
      const attachmentAction = document.querySelector(
        '[data-testid="mobile-task-attachment-action"]'
      )
      const attachmentButton = attachmentAction
      const attachmentStyle = attachmentButton ? getComputedStyle(attachmentButton) : null
      const shellRect = shell?.getBoundingClientRect()
      const headerRect = header?.getBoundingClientRect()
      const actionBarRect = actionBar?.getBoundingClientRect()
      const buttons = Array.from(
        actionBar?.querySelectorAll('.mobile-role-action-bar__button') || []
      ).map((button) => {
        const rect = button.getBoundingClientRect()
        const style = window.getComputedStyle(button)
        return {
          text: button.textContent?.replace(/\s+/g, ' ').trim() || '',
          width: rect.width,
          height: rect.height,
          color: style.color,
          backgroundColor: style.backgroundColor,
          opacity: style.opacity,
        }
      })
      const flowSteps = Array.from(
        document.querySelectorAll(
          '[data-testid="mobile-task-flow-steps"] [data-step-key]'
        )
      ).map((step) => ({
        key: step.dataset.stepKey || '',
        title: step.querySelector('.mobile-task-flow-step__title')?.textContent || '',
        state: step.dataset.state || '',
        current: step.getAttribute('aria-current') || '',
        disabled: step.disabled,
        height: step.getBoundingClientRect().height,
      }))
      return {
        shell: shellRect
          ? {
              bottom: shellRect.bottom,
              height: shellRect.height,
            }
          : null,
        header: headerRect
          ? {
              top: headerRect.top,
              height: headerRect.height,
            }
          : null,
        actionBar: actionBarRect
          ? {
              top: actionBarRect.top,
              bottom: actionBarRect.bottom,
              height: actionBarRect.height,
            }
          : null,
        inlineActionInputCount: shell?.querySelectorAll('textarea').length || 0,
        actionGuidanceCount: document.querySelectorAll(
          '[data-testid="mobile-role-action-guidance"]'
        ).length,
        attachmentActionInsideHero: Boolean(
          taskHero && attachmentAction && taskHero.contains(attachmentAction)
        ),
        attachmentActionInsideFooter: Boolean(actionBar?.contains(attachmentAction)),
        attachmentStyle: attachmentStyle ? { flex: attachmentStyle.flex, width: attachmentStyle.width, minWidth: attachmentStyle.minWidth, maxWidth: attachmentStyle.maxWidth } : null,
        attachmentButton: attachmentButton
          ? {
              text:
                attachmentButton.textContent?.replace(/\s+/g, ' ').trim() || '',
              width: attachmentButton.getBoundingClientRect().width,
              height: attachmentButton.getBoundingClientRect().height,
            }
          : null,
        standaloneAttachmentSectionCount: [
          ...shell.querySelectorAll('section'),
        ].filter(
          (section) =>
            section.querySelector('h2')?.textContent?.trim() === '任务附件'
        ).length,
        summaryText:
          document
            .querySelector('.workflow-task-current')
            ?.textContent?.replace(/\s+/g, ' ')
            .trim() || '',
        timingText:
          document.querySelector(
            '[data-testid="mobile-task-detail-screen"] .workflow-task-info-card__details .erp-task-timing'
          )?.textContent || '',
        redundantCopy: Array.from(
          shell.querySelectorAll('h1, h2, h3, h4, [role="heading"]')
        )
          .filter((heading) => heading.getClientRects().length > 0)
          .map((heading) => heading.textContent.trim())
          .filter((heading) =>
            ['当前任务', '当前办理状态', '关联来源'].includes(heading)
          ),
        buttons,
        flowSteps,
        scrollTopButtonCount: document.querySelectorAll(
          '[data-testid="mobile-back-to-top"]'
        ).length,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })

    assert(detailMetrics.shell, `${scenarioName} 详情页容器未渲染`)
    assert(detailMetrics.header, `${scenarioName} 详情页标题栏未渲染`)
    assert(detailMetrics.actionBar, `${scenarioName} 详情页动作栏未渲染`)
    assert.equal(
      detailMetrics.buttons.length,
      1,
      `${scenarioName} 详情页动作栏只应保留唯一处理入口: ${JSON.stringify(detailMetrics)}`
    )
    assert.deepEqual(
      detailMetrics.buttons.map((button) => button.text),
      ['选择处理方式'],
      `${scenarioName} 详情页不应继续平铺全部写动作: ${JSON.stringify(detailMetrics)}`
    )
    assert(
      detailMetrics.summaryText.includes('业务') &&
        detailMetrics.summaryText.includes('处理截止') &&
        detailMetrics.timingText.includes('进入岗位') &&
        detailMetrics.redundantCopy.length === 0,
      `${scenarioName} 详情页摘要缺失或仍有重复区块: ${JSON.stringify(detailMetrics)}`
    )
    assert(
      !detailMetrics.attachmentActionInsideHero &&
        detailMetrics.attachmentActionInsideFooter &&
        detailMetrics.attachmentButton?.text === '附件（1）' &&
        detailMetrics.attachmentButton.height >= 44 &&
        detailMetrics.standaloneAttachmentSectionCount === 0,
      `${scenarioName} 任务附件应保留在底部，触控高度不少于 44px: ${JSON.stringify(detailMetrics)}`
    )
    assert.deepEqual(
      detailMetrics.flowSteps.map((step) => step.key),
      ['detail', 'process', 'result'],
      `${scenarioName} 任务详情保留完整三步导航`
    )
    assert.deepEqual(detailMetrics.flowSteps.map((step) => step.title), ['任务信息', '任务办理', '结果回执'])
    assert.equal(detailMetrics.flowSteps[0].current, 'step')
    assert(detailMetrics.flowSteps.every((step) => step.height >= 44), JSON.stringify(detailMetrics.flowSteps))
    assert.equal(
      detailMetrics.inlineActionInputCount,
      0,
      `${scenarioName} 详情页不应残留内嵌处理表单: ${JSON.stringify(detailMetrics)}`
    )
    assert.equal(
      detailMetrics.scrollTopButtonCount,
      0,
      `${scenarioName} 详情页初始位于顶部时不应显示回到顶部按钮: ${JSON.stringify(detailMetrics)}`
    )
    await assertMobileBackToTop(page, page.getByTestId('mobile-task-detail-screen').locator('.mobile-role-tasks-page__detail-main'))
    assert(
      detailMetrics.documentScrollWidth <=
        detailMetrics.documentClientWidth + 1,
      `${scenarioName} 详情页出现横向溢出: ${JSON.stringify(detailMetrics)}`
    )
    assert(
      Math.abs(detailMetrics.actionBar.bottom - detailMetrics.shell.bottom) <=
        1.5,
      `${scenarioName} 详情页动作栏未贴住容器底部: ${JSON.stringify(detailMetrics)}`
    )
    detailMetrics.buttons.forEach((button) => {
      assert(
        button.width > detailMetrics.attachmentButton.width && button.height >= 44,
        `${scenarioName} 详情页主动作点击区不稳定: ${JSON.stringify(detailMetrics)}`
      )
    })
    assert.equal(
      detailMetrics.actionGuidanceCount,
      0,
      `${scenarioName} 本岗位可处理任务不应显示不可代办提示: ${JSON.stringify(detailMetrics)}`
    )
    await page.getByTestId('mobile-task-detail-screen').screenshot({
      path: path.resolve(
        outputDir,
        `${scenarioName}-task-summary-attachment.png`
      ),
    })
    const attachmentButton = page
      .getByTestId('mobile-task-attachment-action')
    await attachmentButton.click()
    const attachmentDialog = page.getByRole('dialog', {
      name: '任务附件',
      exact: true,
    })
    await attachmentDialog.waitFor({ state: 'visible', timeout: 10_000 })
    await attachmentDialog.evaluate((dialog) => {
      return new Promise((resolve, reject) => {
        const deadline = performance.now() + 2_000
        const waitForVisibleFrame = () => {
          if (window.getComputedStyle(dialog).opacity === '1') {
            resolve()
            return
          }
          if (performance.now() >= deadline) {
            reject(new Error('任务附件弹窗动画未进入可见态'))
            return
          }
          window.requestAnimationFrame(waitForVisibleFrame)
        }
        waitForVisibleFrame()
      })
    })
    await expectText(attachmentDialog, 'style-l1-evidence.txt')
    const attachmentDialogMetrics = await attachmentDialog.evaluate(
      (dialog) => {
        const content = dialog.querySelector('.ant-modal-content')
        const wrap = dialog.closest('.ant-modal-wrap')
        const root = dialog.closest('.ant-modal-root')
        const rect = dialog.getBoundingClientRect()
        const styleOf = (element) =>
          element
            ? {
                backgroundColor:
                  window.getComputedStyle(element).backgroundColor,
                opacity: window.getComputedStyle(element).opacity,
                transform: window.getComputedStyle(element).transform,
                visibility: window.getComputedStyle(element).visibility,
              }
            : null
        return {
          className: dialog.className,
          dialog: styleOf(dialog),
          content: styleOf(content),
          wrap: styleOf(wrap),
          root: styleOf(root),
          rect: {
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            left: rect.left,
          },
          viewport: {
            width: window.innerWidth,
            height: window.innerHeight,
          },
        }
      }
    )
    attachmentDialogMetrics.text = (await attachmentDialog.innerText())
      .replace(/\s+/g, ' ')
      .trim()
    attachmentDialogMetrics.uploadCopyCount = await attachmentDialog
      .getByText('选择附件', { exact: true })
      .count()
    attachmentDialogMetrics.fileInputCount = await attachmentDialog
      .locator('input[type="file"]')
      .count()
    assert(
      attachmentDialogMetrics.dialog?.opacity === '1' &&
        attachmentDialogMetrics.dialog?.visibility === 'visible' &&
        attachmentDialogMetrics.content?.backgroundColor !==
          'rgba(0, 0, 0, 0)' &&
        attachmentDialogMetrics.rect.left >= 0 &&
        attachmentDialogMetrics.rect.right <=
          attachmentDialogMetrics.viewport.width,
      `${scenarioName} 任务附件弹窗未在移动视口内稳定显示: ${JSON.stringify(
        attachmentDialogMetrics
      )}`
    )
    await attachmentDialog.screenshot({
      path: path.resolve(outputDir, `${scenarioName}-task-attachment.png`),
    })
    assert(
      attachmentDialogMetrics.uploadCopyCount === 1 &&
        attachmentDialogMetrics.fileInputCount === 1,
      `${scenarioName} 具备任务更新范围时应保留附件上传入口: ${JSON.stringify(
        attachmentDialogMetrics
      )}`
    )
    await attachmentDialog.locator('.ant-modal-close').click()
    await attachmentDialog.waitFor({ state: 'hidden', timeout: 10_000 })

    await page
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '选择处理方式', exact: true })
      .click()
    const actionScreen = page.getByTestId('mobile-task-action-screen')
    await actionScreen.waitFor({ state: 'visible', timeout: 10_000 })
    await expectText(page, '选择处理方式')
    const actionLabels = (
      await actionScreen
        .locator('label[data-action-key] strong')
        .allTextContents()
    ).map((label) => label.replace(/\s+/g, ' ').trim())
    assert.deepEqual(
      actionLabels,
      ['完成本岗', '标记阻塞', '退回', '催办'],
      `${scenarioName} 独立处理页应直接展示全部后端授权动作: ${JSON.stringify({ actionLabels, screenText: (await actionScreen.innerText()).replace(/\s+/g, ' ').trim() })}`
    )
    assert.equal(
      await actionScreen.getByText('更多处理方式', { exact: true }).count(),
      0,
      `${scenarioName} 动作数量少，不应再通过更多处理方式折叠`
    )
    const doneRadio = actionScreen.getByRole('radio', {
      name: '完成本岗',
      exact: true,
    })
    const blockedRadio = actionScreen.getByRole('radio', {
      name: '标记阻塞',
      exact: true,
    })
    assert.equal(
      await doneRadio.count(),
      1,
      `${scenarioName} 独立处理页应有且仅有一个完成动作`
    )
    assert.equal(
      await blockedRadio.count(),
      1,
      `${scenarioName} 独立处理页应有且仅有一个阻塞动作`
    )
    assert.equal(
      await doneRadio.isChecked(),
      true,
      `${scenarioName} 进入处理页后应选中推荐的完成动作`
    )
    await expectText(
      actionScreen,
      '确认后只完成当前任务；相关业务是否办结以对应业务页面为准。'
    )
    assert.equal(
      await actionScreen
        .getByTestId('mobile-task-action-options')
        .locator('button[aria-pressed]')
        .count(),
      0,
      `${scenarioName} 处理方式必须是单选项，不能继续伪装成命令按钮`
    )
    assert.equal(
      await actionScreen
        .getByRole('button', { name: '完成本岗', exact: true })
        .count(),
      0,
      `${scenarioName} 完成动作不能渲染成单击即执行的按钮`
    )
    await doneRadio.focus()
    await doneRadio.press('ArrowRight')
    assert.equal(
      await blockedRadio.isChecked(),
      true,
      `${scenarioName} 多动作选择应支持原生方向键切换`
    )
    await assertMobileFlowReferenceLayout(
      page,
      actionScreen,
      'action',
      scenarioName
    )
    await doneRadio.check()
    await page.getByRole('button', { name: '确认完成本岗' }).click()
    const completionFeedbackInput = page.getByRole('textbox', { name: '完成反馈', exact: true })
    assert.equal(
      await page.getByRole('textbox', { name: '现场证据', exact: true }).count(),
      0,
      `${scenarioName} 处理页不应继续显示自由文本现场证据`
    )
    const feedbackError = '完成反馈为必填项'
    await expectText(page, feedbackError)
    assert.equal(
      await completionFeedbackInput.evaluate(
        (node) => document.activeElement === node
      ),
      true,
      `${scenarioName} 完成反馈缺失时应聚焦首个错误字段`
    )
    const draftFeedback = '已完成核对并交接下一岗位'
    await page.evaluate(() => {
      window.__styleL1OriginalHistoryReplaceState =
        window.history.replaceState.bind(window.history)
      window.__styleL1HistoryReplaceStateCount = 0
      window.history.replaceState = (...args) => {
        window.__styleL1HistoryReplaceStateCount += 1
        return window.__styleL1OriginalHistoryReplaceState(...args)
      }
    })
    await completionFeedbackInput.pressSequentially(draftFeedback)
    await page.waitForFunction(
      (expectedFeedback) =>
        window.history.state?.mobileRoleTasksReason === expectedFeedback,
      draftFeedback,
      { timeout: 3_000 }
    )
    const draftHistoryWrites = await page.evaluate(
      () => window.__styleL1HistoryReplaceStateCount
    )
    assert(
      draftHistoryWrites <= 3,
      `${scenarioName} 草稿输入不应逐字同步写入浏览器历史: ${draftHistoryWrites}`
    )
    const finalDraftFeedback = `${draftFeedback}｜反馈尾字已保留`
    await completionFeedbackInput.pressSequentially('｜反馈尾字已保留')
    await page.goBack({ waitUntil: 'domcontentloaded' })
    await page
      .getByTestId('mobile-task-detail-screen')
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page
      .getByTestId('mobile-task-detail-screen')
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page.goForward({ waitUntil: 'domcontentloaded' })
    await page
      .getByTestId('mobile-task-action-screen')
      .waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(
      await page.getByRole('textbox', { name: '完成反馈', exact: true }).inputValue(),
      finalDraftFeedback,
      `${scenarioName} 系统返回、刷新详情再前进后应恢复完成反馈草稿`
    )
    assert.equal(
      await page.getByRole('textbox', { name: '现场证据', exact: true }).count(),
      0,
      `${scenarioName} 历史恢复后不能重新出现已移除的证据输入`
    )
    assert(
      !(await page.getByText(feedbackError, { exact: true }).count()),
      `${scenarioName} 补齐完成反馈后应清除字段错误`
    )
    await assertThemeReadable(page, {
      scenarioName,
      selector: '[data-testid="mobile-task-action-screen"]',
    })
    await assertThemeReadable(page, {
      scenarioName,
      selector: 'textarea[placeholder^="说明已完成什么"]',
    })
    await assertDarkThemeContrast(page, {
      scenarioName,
      selector: '[data-testid="mobile-task-action-screen"]',
      minRatio: 4.5,
    })
    const actionMetrics = await actionScreen.evaluate((screen) => {
      const actionChoices = Array.from(
        screen.querySelectorAll('label[data-action-key]')
      ).map((choice) => {
        const input = choice.querySelector('input[type="radio"]')
        const rect = choice.getBoundingClientRect()
        const style = window.getComputedStyle(choice)
        const inputStyle = input ? window.getComputedStyle(input) : null
        return {
          text:
            choice
              .querySelector('strong')
              ?.textContent?.replace(/\s+/g, ' ')
              .trim() || '',
          width: rect.width,
          height: rect.height,
          disabled: input?.disabled ?? true,
          selected: input?.checked ?? false,
          backgroundColor: style.backgroundColor,
          radioAppearance: inputStyle?.appearance || '',
          radioBorderRadius: inputStyle?.borderRadius || '',
        }
      })
      const optionsCard = screen.querySelector(
        '[data-testid="mobile-task-action-options"]'
      )
      const optionsHeading = optionsCard?.querySelector('h3')
      const cardRect = optionsCard?.getBoundingClientRect()
      const headingRect = optionsHeading?.getBoundingClientRect()
      const flowSteps = Array.from(
        screen.querySelectorAll(
          '[data-testid="mobile-task-flow-steps"] [data-step-key]'
        )
      ).map((step) => ({
        key: step.dataset.stepKey || '',
        state: step.dataset.state || '',
        current: step.getAttribute('aria-current') || '',
        disabled: step.disabled,
      }))
      return {
        actionChoices,
        cardContainsHeading: Boolean(
          cardRect &&
          headingRect &&
          headingRect.top >= cardRect.top - 1 &&
          headingRect.bottom <= cardRect.bottom + 1 &&
          headingRect.left >= cardRect.left - 1 &&
          headingRect.right <= cardRect.right + 1
        ),
        cardHasNoHorizontalOverflow: Boolean(
          optionsCard && optionsCard.scrollWidth <= optionsCard.clientWidth + 1
        ),
        flowSteps,
        footerButtons: Array.from(
          screen.querySelectorAll('.mobile-role-action-bar button')
        ).map(
          (button) => button.textContent?.replace(/\s+/g, ' ').trim() || ''
        ),
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })
    assert(
      actionMetrics.actionChoices.some(
        (choice) => choice.text === '完成本岗' && !choice.disabled
      ) &&
        actionMetrics.actionChoices.some(
          (choice) => choice.text === '标记阻塞' && !choice.disabled
        ) &&
        actionMetrics.actionChoices.every(
          (choice) => choice.width >= 120 && choice.height >= 48
        ) &&
        actionMetrics.actionChoices.every(
          (choice) =>
            choice.radioAppearance === 'none' &&
            Number.parseFloat(choice.radioBorderRadius) >= 10
        ) &&
        actionMetrics.actionChoices.find((choice) => choice.selected)
          ?.backgroundColor !==
          actionMetrics.actionChoices.find((choice) => !choice.selected)
            ?.backgroundColor &&
        actionMetrics.cardContainsHeading &&
        actionMetrics.cardHasNoHorizontalOverflow &&
        actionMetrics.flowSteps.find((step) => step.key === 'process')
          ?.current === 'step' &&
        actionMetrics.flowSteps.find((step) => step.key === 'result')?.state ===
          'locked' &&
        JSON.stringify(actionMetrics.footerButtons) ===
          JSON.stringify(['附件（1）', '确认完成本岗']) &&
        actionMetrics.documentScrollWidth <=
          actionMetrics.documentClientWidth + 1,
      `${scenarioName} 独立处理页动作或布局异常: ${JSON.stringify(actionMetrics)}`
    )
    await actionScreen.screenshot({
      path: path.join(outputDir, `${scenarioName}-multi-action.png`),
    })
    await page.getByLabel('返回任务详情').click()
    await page
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '选择处理方式', exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page.getByLabel('返回任务列表').click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '任务管理'
    })

    await gotoScenarioPath(page, '/m/all/tasks', {
      waitUntil: 'domcontentloaded',
    })
    await page.getByTestId('mobile-role-nav-messages').click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '风险'
    })
    const riskSearch = page.getByRole('searchbox').first()
    await submitMobileListSearch(page, riskSearch, '暗色任务验证')
    await expectText(page, '暗色任务验证')
    await page
      .getByRole('button', { name: /暗色任务验证/ })
      .first()
      .click()
    await page
      .locator('.mobile-role-tasks-page--detail')
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '选择处理方式', exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })
    await assertMobileTaskVisibleTextNoTechnicalFields(page, {
      scenarioName,
      scope: '跨岗位详情',
    })

    const crossRoleDetailMetrics = await page.evaluate(() => {
      const guidance = document.querySelector(
        '[data-testid="mobile-role-action-guidance"]'
      )
      return {
        guidanceText: guidance?.textContent?.replace(/\s+/g, ' ').trim() || '',
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })
    assert.equal(
      crossRoleDetailMetrics.guidanceText,
      '',
      `${scenarioName} 后端已授权的账号不应被移动端路径角色二次拦截: ${JSON.stringify(crossRoleDetailMetrics)}`
    )
    await page
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '选择处理方式', exact: true })
      .click()
    await page
      .getByTestId('mobile-task-action-screen')
      .waitFor({ state: 'visible', timeout: 10_000 })
    const crossRoleMetrics = await page.evaluate(() => ({
      actionChoices: Array.from(
        document.querySelectorAll(
          '[data-testid="mobile-task-action-screen"] label[data-action-key]'
        )
      ).map((choice) => ({
        text:
          choice
            .querySelector('strong')
            ?.textContent?.replace(/\s+/g, ' ')
            .trim() || '',
        disabled: choice.querySelector('input[type="radio"]')?.disabled ?? true,
      })),
      documentScrollWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
    }))
    assert(
      crossRoleMetrics.actionChoices.some(
        (choice) => choice.text === '标记阻塞' && !choice.disabled
      ) &&
        crossRoleMetrics.actionChoices.some(
          (choice) => choice.text === '完成本岗' && !choice.disabled
        ) &&
        crossRoleMetrics.actionChoices.some(
          (choice) => choice.text === '退回' && !choice.disabled
        ) &&
        crossRoleMetrics.actionChoices.some(
          (choice) => choice.text === '催办' && !choice.disabled
        ),
      `${scenarioName} 跨岗位处理页动作必须与后端授权投影一致: ${JSON.stringify(crossRoleMetrics)}`
    )
    assert(
      crossRoleMetrics.documentScrollWidth <=
        crossRoleMetrics.documentClientWidth + 1,
      `${scenarioName} 路径切换后任务详情造成横向溢出: ${JSON.stringify(crossRoleMetrics)}`
    )
    await page.getByRole('textbox', { name: '完成反馈', exact: true }).fill('暗色任务已完成并核对')
    await page
      .getByRole('button', { name: '确认完成本岗', exact: true })
      .click()
    const receiptScreen = page.getByTestId('mobile-task-receipt-screen')
    await receiptScreen.waitFor({ state: 'visible', timeout: 10_000 })
    await expectText(page, '任务办理已确认')
    const receiptMetrics = await receiptScreen.evaluate((screen) => {
      const steps = Array.from(
        screen.querySelectorAll(
          '[data-testid="mobile-task-flow-steps"] [data-step-key]'
        )
      ).map((step) => ({
        key: step.dataset.stepKey || '',
        current: step.getAttribute('aria-current') || '',
      }))
      const actionBar = screen.querySelector('.mobile-role-action-bar')
      const screenRect = screen.getBoundingClientRect()
      const actionBarRect = actionBar?.getBoundingClientRect()
      return {
        steps,
        actionButtons: Array.from(
          actionBar?.querySelectorAll('button') || []
        ).map(
          (button) => button.textContent?.replace(/\s+/g, ' ').trim() || ''
        ),
        handoffCount: screen.querySelectorAll(
          '[data-testid="mobile-task-receipt-handoff"]'
        ).length,
        screenBottom: screenRect.bottom,
        actionBarBottom: actionBarRect?.bottom || 0,
        text: screen.textContent?.replace(/\s+/g, ' ').trim() || '',
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })
    assert(
      receiptMetrics.steps.find((step) => step.key === 'result')?.current ===
        'step' &&
        receiptMetrics.text.includes('完成') &&
        receiptMetrics.text.includes('暗色任务已完成并核对') &&
        !receiptMetrics.text.includes('历史处理线索') &&
        receiptMetrics.handoffCount === 0 &&
        JSON.stringify(receiptMetrics.actionButtons) ===
          JSON.stringify(['附件（1）', '返回任务列表']) &&
        !['结果边界', '流程锚点', '未来分支', '领域单据', '审计记录'].some(
          (copy) => receiptMetrics.text.includes(copy)
        ) &&
        Math.abs(
          receiptMetrics.screenBottom - receiptMetrics.actionBarBottom
        ) <= 1.5 &&
        receiptMetrics.documentScrollWidth <=
          receiptMetrics.documentClientWidth + 1,
      `${scenarioName} 独立回执页的反馈或布局异常: ${JSON.stringify(receiptMetrics)}`
    )
    await receiptScreen.screenshot({
      path: path.join(outputDir, `${scenarioName}-receipt-copy-cleanup.png`),
    })
    await assertMobileFlowReferenceLayout(
      page,
      receiptScreen,
      'receipt',
      scenarioName
    )
    await receiptScreen
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '返回任务列表', exact: true })
      .click()
    await page.waitForFunction(() => {
      const heading = document.querySelector('.mobile-role-tasks-page h1')
      return heading?.textContent?.trim() === '风险'
    })

    await gotoScenarioPath(page, '/m/sales/tasks', {
      waitUntil: 'domcontentloaded',
    })
    await page.getByTestId('mobile-role-nav-tasks').click()
    await page
      .getByLabel('任务状态', { exact: true })
      .getByText('待办', { exact: true })
      .click()
    await page.getByTestId('mobile-role-filter-overdue').click()
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="mobile-role-scroll"]')
          ?.getAttribute('aria-busy') === 'false',
      undefined,
      { timeout: 10_000 }
    )
    const deepTaskName = '稀疏超时任务 30'
    const deepTaskButton = page
      .locator('[data-mobile-task-id]')
      .filter({ hasText: deepTaskName })
      .first()
    let expansionCount = 0
    while (!(await deepTaskButton.isVisible().catch(() => false))) {
      const before = await page.locator('[data-mobile-task-id]').count()
      expansionCount += 1
      assert(
        expansionCount <= 15,
        `${scenarioName} 未能通过分页找到深层任务 ${deepTaskName}`
      )
      await scrollMobileTaskListToEnd(page)
      await page.waitForFunction(
        (before) => document.querySelectorAll('[data-mobile-task-id]').length > before,
        before,
        { timeout: 10_000 }
      )
    }
    assert(expansionCount > 0, `${scenarioName} 深分页恢复场景没有触发列表扩展`)
    await deepTaskButton.scrollIntoViewIfNeeded()
    const deepTaskID = await deepTaskButton.getAttribute('data-mobile-task-id')
    const deepListScrollTop = await page.evaluate(
      () =>
        document.querySelector('.mobile-role-tasks-page__scroll')?.scrollTop ||
        0
    )
    assert(
      deepListScrollTop > 0,
      `${scenarioName} 深分页任务未形成可恢复的滚动位置`
    )
    await deepTaskButton.click()
    const deepDetail = page.getByTestId('mobile-task-detail-screen')
    await deepDetail.waitFor({ state: 'visible', timeout: 10_000 })
    await deepDetail
      .getByRole('heading', { name: deepTaskName, exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })
    const deepListHistory = await page.evaluate(() => ({
      visibleTodoLimit: Number(
        window.history.state?.mobileRoleTasksListLimits?.todo || 0
      ),
      loadedRiskCount: Number(
        window.history.state?.mobileRoleTasksLoadedCountsByView?.risk || 0
      ),
    }))
    assert(
      deepListHistory.visibleTodoLimit > 12 &&
        deepListHistory.loadedRiskCount >= 150,
      `${scenarioName} 进入详情时应保存真实的深分页列表: ${JSON.stringify(deepListHistory)}`
    )
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page
      .getByTestId('mobile-task-detail-screen')
      .waitFor({ state: 'visible', timeout: 20_000 })
    await page
      .getByRole('heading', { name: deepTaskName, exact: true })
      .waitFor({ state: 'visible', timeout: 20_000 })
    const restoredHistory = await page.evaluate(() => ({
      screen: window.history.state?.mobileRoleTasksScreen || '',
      taskID: String(window.history.state?.mobileRoleTasksTaskID || ''),
      visibleTodoLimit: Number(
        window.history.state?.mobileRoleTasksListLimits?.todo || 0
      ),
      loadedRiskCount: Number(
        window.history.state?.mobileRoleTasksLoadedCountsByView?.risk || 0
      ),
      activeFilter: window.history.state?.mobileRoleTasksFilter || '',
    }))
    assert(
      restoredHistory.screen === 'detail' &&
        restoredHistory.taskID === String(deepTaskID) &&
        restoredHistory.visibleTodoLimit === deepListHistory.visibleTodoLimit &&
        restoredHistory.loadedRiskCount >= deepListHistory.loadedRiskCount &&
        restoredHistory.activeFilter === 'overdue',
      `${scenarioName} 稀疏筛选深分页详情刷新后没有恢复任务、服务端批次与筛选: ${JSON.stringify(restoredHistory)}`
    )
    await page.getByLabel('返回任务列表').click()
    await page.getByTestId('mobile-role-bottom-nav').waitFor({
      state: 'visible',
      timeout: 10_000,
    })
    await page.waitForFunction(
      ({ expectedScrollTop, taskID }) => {
        const main = document.querySelector('.mobile-role-tasks-page__scroll')
        const focusedTask = document.activeElement?.closest?.(
          '[data-mobile-task-id]'
        )
        return (
          Math.abs((main?.scrollTop || 0) - expectedScrollTop) <= 2 &&
          focusedTask?.getAttribute('data-mobile-task-id') === taskID
        )
      },
      { expectedScrollTop: deepListScrollTop, taskID: String(deepTaskID) },
      { timeout: 10_000 }
    )

    let failureIssued = false
    let refreshListCalls = 0
    const deterministicFailureRoute = async (route) => {
      const requestBody = route.request().postDataJSON?.() || {}
      if (
        requestBody.method === 'complete_task_action' &&
        Number(requestBody.params?.task_id) === Number(deepTaskID) &&
        !failureIssued
      ) {
        failureIssued = true
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: requestBody.id,
            result: {
              code: 40010,
              message: '模拟确定失败',
            },
          }),
        })
        return
      }
      if (failureIssued && requestBody.method === 'list_role_tasks') {
        refreshListCalls += 1
      }
      await route.fallback()
    }
    await page.route('**/rpc/workflow', deterministicFailureRoute)
    try {
      await deepTaskButton.click()
      await page
        .locator('.mobile-role-action-bar')
        .getByRole('button', { name: '选择处理方式', exact: true })
        .click()
      const recoveryActionScreen = page.getByTestId('mobile-task-action-screen')
      await recoveryActionScreen.waitFor({
        state: 'visible',
        timeout: 10_000,
      })
      await recoveryActionScreen
        .getByRole('textbox', { name: '完成反馈', exact: true })
        .fill('深页任务已完成并核对')
      await recoveryActionScreen
        .getByRole('button', { name: '确认完成本岗', exact: true })
        .click()
      const failedReceipt = page.getByTestId('mobile-task-receipt-screen')
      await failedReceipt.waitFor({ state: 'visible', timeout: 10_000 })
      await expectText(page, '本次操作未完成')
      try {
        await failedReceipt
          .getByRole('button', { name: '重新确认结果', exact: true })
          .waitFor({ state: 'visible', timeout: 10_000 })
      } catch (error) {
        const recoveryMetrics = await failedReceipt.evaluate((screen) => ({
          buttons: Array.from(screen.querySelectorAll('button')).map(
            (button) => button.textContent?.replace(/\s+/g, ' ').trim() || ''
          ),
          historyState: window.history.state,
          text: screen.textContent?.replace(/\s+/g, ' ').trim() || '',
        }))
        throw new Error(
          `${scenarioName} 深分页失败回执未恢复重试入口: ${JSON.stringify(recoveryMetrics)}`,
          { cause: error }
        )
      }
      assert.equal(
        refreshListCalls,
        0,
        `${scenarioName} 确定失败后应保留深分页缓存，不应重扫任务队列`
      )
      await failedReceipt
        .getByRole('button', { name: '任务信息', exact: true })
        .waitFor({ state: 'visible', timeout: 10_000 })
    } finally {
      await page.unroute('**/rpc/workflow', deterministicFailureRoute)
    }
    await page
      .getByRole('button', { name: '重新确认结果', exact: true })
      .click()
    await expectText(page, '任务办理已确认')
    const confirmedReceipt = page.getByTestId('mobile-task-receipt-screen')
    await confirmedReceipt
      .getByRole('button', { name: '任务信息', exact: true })
      .click()
    const confirmedDetail = page.getByTestId('mobile-task-detail-screen')
    await confirmedDetail.waitFor({ state: 'visible', timeout: 10_000 })
    await confirmedDetail
      .getByRole('heading', { name: deepTaskName, exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(
      await confirmedDetail
        .locator('.mobile-role-action-bar')
        .getByRole('button', { name: '选择处理方式', exact: true })
        .count(),
      0,
      `${scenarioName} 终态回执详情必须只读，不能重新开放处理动作`
    )
    await expectText(page, '本次办理已经结束，当前按可信结果回执只读展示。')
    await confirmedDetail.locator('[data-step-key="result"]').click()
    await page
      .getByTestId('mobile-task-receipt-screen')
      .waitFor({ state: 'visible', timeout: 10_000 })
    await page
      .getByTestId('mobile-task-receipt-screen')
      .locator('.mobile-role-action-bar')
      .getByRole('button', { name: '返回任务列表', exact: true })
      .click()
    await page.getByTestId('mobile-role-bottom-nav').waitFor({
      state: 'visible',
      timeout: 10_000,
    })
    await page.waitForFunction(
      ({ completedTaskID, minimumVisibleTasks }) => {
        const scroll = document.querySelector(
          '[data-testid="mobile-role-scroll"]'
        )
        const visibleTasks = Array.from(
          document.querySelectorAll('[data-mobile-task-id]')
        ).filter((task) => task.getBoundingClientRect().height > 0)
        return (
          scroll?.getAttribute('aria-busy') === 'false' &&
          visibleTasks.length >= minimumVisibleTasks &&
          !visibleTasks.some(
            (task) =>
              task.getAttribute('data-mobile-task-id') === completedTaskID
          ) &&
          (scroll?.scrollTop || 0) > 0 &&
          document.activeElement?.getAttribute('data-testid') ===
            'mobile-role-list-heading'
        )
      },
      { completedTaskID: String(deepTaskID), minimumVisibleTasks: 24 },
      { timeout: 10_000 }
    )
  }

  async function assertMobileTaskInitialSkeleton(page, { scenarioName }) {
    const skeleton = page.getByTestId('mobile-role-task-skeleton')
    await skeleton.waitFor({ state: 'visible', timeout: 10_000 })

    const defaultMetrics = await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      const skeletonNode = document.querySelector(
        '[data-testid="mobile-role-task-skeleton"]'
      )
      const firstBlock = skeletonNode?.querySelector(
        '.mobile-role-skeleton__block'
      )
      const firstBlockStyle =
        firstBlock instanceof HTMLElement
          ? window.getComputedStyle(firstBlock)
          : null
      const list = skeletonNode
      const listRect = list?.getBoundingClientRect()
      const skeletonRect = skeletonNode?.getBoundingClientRect()
      return {
        scrollAriaBusy: scroll?.getAttribute('aria-busy') || '',
        ariaHidden: skeletonNode?.getAttribute('aria-hidden') || '',
        filterCount: document.querySelectorAll('[data-testid="mobile-role-task-filters"] .mobile-role-task-filter').length,
        rowCount: Number(skeletonNode?.dataset?.skeletonRowCount || 0),
        blockCount:
          skeletonNode?.querySelectorAll('.mobile-role-skeleton__block')
            .length || 0,
        descendantCount: skeletonNode?.querySelectorAll('*').length || 0,
        focusableCount:
          skeletonNode?.querySelectorAll('button,a,input,textarea,select')
            .length || 0,
        firstBlockStyle: {
          animationDuration: firstBlockStyle?.animationDuration || '',
          backgroundColor: firstBlockStyle?.backgroundColor || '',
          filter: firstBlockStyle?.filter || '',
          backdropFilter: firstBlockStyle?.backdropFilter || '',
        },
        skeletonRect: skeletonRect
          ? {
              width: skeletonRect.width,
              height: skeletonRect.height,
            }
          : null,
        list: listRect
          ? {
              width: listRect.width,
              height: listRect.height,
              clientWidth: list instanceof HTMLElement ? list.clientWidth : 0,
              scrollWidth: list instanceof HTMLElement ? list.scrollWidth : 0,
            }
          : null,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })

    assert.equal(
      defaultMetrics.scrollAriaBusy,
      'true',
      `${scenarioName} 首屏加载时滚动区应标记 aria-busy: ${JSON.stringify(defaultMetrics)}`
    )
    assert.equal(
      defaultMetrics.ariaHidden,
      'true',
      `${scenarioName} 骨架屏占位不应作为业务内容朗读: ${JSON.stringify(defaultMetrics)}`
    )
    assert.equal(
      defaultMetrics.rowCount,
      4,
      `${scenarioName} 首屏骨架任务行数量应固定为 4 行: ${JSON.stringify(defaultMetrics)}`
    )
    assert.equal(
      defaultMetrics.filterCount,
      4,
      `${scenarioName} 有审批权限时首屏应保留四项真实筛选，避免加载后跳动: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      defaultMetrics.blockCount > 0 && defaultMetrics.blockCount <= 40,
      `${scenarioName} 首屏骨架占位块数量应受控: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      defaultMetrics.descendantCount <= 72,
      `${scenarioName} 首屏骨架 DOM 节点过多: ${JSON.stringify(defaultMetrics)}`
    )
    assert.equal(
      defaultMetrics.focusableCount,
      0,
      `${scenarioName} 首屏骨架不应包含可聚焦假控件: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      defaultMetrics.skeletonRect &&
        defaultMetrics.skeletonRect.width >= 320 &&
        defaultMetrics.skeletonRect.height >= 420,
      `${scenarioName} 首屏骨架尺寸不足以稳定占位: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      defaultMetrics.list &&
        defaultMetrics.list.scrollWidth <= defaultMetrics.list.clientWidth + 1,
      `${scenarioName} 首屏骨架列表出现横向溢出: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      defaultMetrics.documentScrollWidth <=
        defaultMetrics.documentClientWidth + 1,
      `${scenarioName} 首屏骨架导致页面横向溢出: ${JSON.stringify(defaultMetrics)}`
    )
    assert(
      !isLightSurfaceColor(defaultMetrics.firstBlockStyle.backgroundColor) &&
        defaultMetrics.firstBlockStyle.filter === 'none' &&
        defaultMetrics.firstBlockStyle.backdropFilter === 'none',
      `${scenarioName} 暗色首屏骨架不应使用浅色块或高成本滤镜: ${JSON.stringify(defaultMetrics)}`
    )

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const reducedMotionMetrics = await page.evaluate(() => {
      const block = document.querySelector('.mobile-role-skeleton__row > .erp-task-card__content')
      const style =
        block instanceof HTMLElement ? window.getComputedStyle(block) : null
      return {
        animationName: style?.animationName || '',
        runningAnimations: block?.getAnimations().length || 0,
      }
    })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert(
      reducedMotionMetrics.animationName === 'none' && reducedMotionMetrics.runningAnimations === 0,
      `${scenarioName} reduced-motion 下骨架动画未降级: ${JSON.stringify(reducedMotionMetrics)}`
    )

    await skeleton.waitFor({ state: 'detached', timeout: 10_000 })
    await expectText(page, '当前筛选下暂无任务')
    const afterLoadMetrics = await page.evaluate(() => ({
      skeletonCount: document.querySelectorAll(
        '[data-testid="mobile-role-task-skeleton"]'
      ).length,
      scrollAriaBusy:
        document
          .querySelector('[data-testid="mobile-role-scroll"]')
          ?.getAttribute('aria-busy') || '',
      listItemCount: document.querySelectorAll('.erp-mobile-list-item').length,
      documentScrollWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
    }))
    assert.equal(
      afterLoadMetrics.skeletonCount,
      0,
      `${scenarioName} 首屏加载完成后不应残留骨架屏: ${JSON.stringify(afterLoadMetrics)}`
    )
    assert.equal(
      afterLoadMetrics.scrollAriaBusy,
      'false',
      `${scenarioName} 首屏加载完成后 aria-busy 应恢复: ${JSON.stringify(afterLoadMetrics)}`
    )
    assert.equal(
      afterLoadMetrics.listItemCount,
      0,
      `${scenarioName} 无数据加载完成后不应同时渲染真实任务行和骨架屏: ${JSON.stringify(afterLoadMetrics)}`
    )
    assert(
      afterLoadMetrics.documentScrollWidth <=
        afterLoadMetrics.documentClientWidth + 1,
      `${scenarioName} 首屏加载恢复态出现横向溢出: ${JSON.stringify(afterLoadMetrics)}`
    )
  }

  async function readMobileTaskLayoutMetrics(page) {
    return page.evaluate(() => {
      const shell = document.querySelector('.mobile-role-tasks-page')
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      const nav = document.querySelector(
        '[data-testid="mobile-role-bottom-nav"]'
      )
      const logout = document.querySelector(
        '[data-testid="mobile-role-logout-button"]'
      )
      const shellRect = shell?.getBoundingClientRect()
      const scrollRect = scroll?.getBoundingClientRect()
      const navRect = nav?.getBoundingClientRect()
      const logoutRect = logout?.getBoundingClientRect()
      const navBeforeStyle =
        nav instanceof HTMLElement
          ? window.getComputedStyle(nav, '::before')
          : null
      const activeNavItem = nav?.querySelector(
        '.mobile-role-bottom-nav__item--active'
      )
      const activeNavItemStyle =
        activeNavItem instanceof HTMLElement
          ? window.getComputedStyle(activeNavItem)
          : null
      const sectionHeadings = Array.from(
        document.querySelectorAll('.mobile-role-tasks-page h2')
      ).map((heading) => heading.textContent?.trim() || '')
      const pageText =
        document.body?.innerText?.replace(/\s+/g, ' ').trim() || ''
      const loadedSummaryText =
        pageText.match(
          /已加载\s+\d+\s+条(?:待处理|待我审批|已办|风险提醒)/u
        )?.[0] || ''
      const countTags = Array.from(
        document.querySelectorAll('.mobile-role-count-tag')
      ).map((tag) => {
        const rect = tag.getBoundingClientRect()
        const style =
          tag instanceof HTMLElement ? window.getComputedStyle(tag) : null
        return {
          testID:
            tag.getAttribute('data-testid') ||
            tag.closest('[data-testid]')?.getAttribute('data-testid') ||
            '',
          text: tag.textContent?.trim() || '',
          display: style?.display || '',
          whiteSpace: style?.whiteSpace || '',
          borderRadius: style?.borderRadius || '',
          backgroundColor: style?.backgroundColor || '',
          width: rect.width,
          height: rect.height,
          scrollWidth: tag instanceof HTMLElement ? tag.scrollWidth : 0,
          clientWidth: tag instanceof HTMLElement ? tag.clientWidth : 0,
        }
      })

      return {
        heading:
          document
            .querySelector('.mobile-role-tasks-page h1')
            ?.textContent?.trim() || '',
        sectionHeadings,
        loadedSummaryText,
        countTags,
        shell: shellRect
          ? {
              top: shellRect.top,
              bottom: shellRect.bottom,
              height: shellRect.height,
            }
          : null,
        scroll: scrollRect
          ? {
              top: scrollRect.top,
              bottom: scrollRect.bottom,
              height: scrollRect.height,
              scrollHeight: scroll?.scrollHeight || 0,
            }
          : null,
        nav: navRect
          ? {
              top: navRect.top,
              bottom: navRect.bottom,
              height: navRect.height,
            }
          : null,
        navButtonCount: nav?.querySelectorAll('button').length || 0,
        navClassName: nav?.className || '',
        activeNavText:
          activeNavItem?.textContent?.replace(/\s+/g, '').trim() || '',
        navThumbContent: navBeforeStyle?.content || '',
        navThumbTransitionDuration: navBeforeStyle?.transitionDuration || '',
        activeNavItemTransitionDuration:
          activeNavItemStyle?.transitionDuration || '',
        logoutVisible:
          Boolean(logout) &&
          Boolean(logoutRect) &&
          logoutRect.width > 0 &&
          logoutRect.height > 0,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        windowScrollY: window.scrollY,
      }
    })
  }

  async function readMobileTaskRiskFilterMetrics(page) {
    await page.locator('[data-testid="mobile-role-task-list"][aria-busy="false"] .mobile-role-message-section').waitFor({ state: 'visible' })
    return page.evaluate(() => {
      const filters = document.querySelector('[data-testid="mobile-role-risk-filters"]')
      const sections = Array.from(document.querySelectorAll('.mobile-role-message-section'))
      const list = document.querySelector('.mobile-role-messages')
      const firstCard = list?.querySelector('.mobile-role-message-card, .mobile-role-message-empty')
      const rect = filters.getBoundingClientRect()
      const items = Array.from(filters.querySelectorAll('button'))
      const activeFilter = items.find((item) => item.getAttribute('aria-pressed') === 'true')
      const label = (item) => item?.querySelector('.erp-filter-chip__label')?.textContent?.trim() || ''
      const sectionHeadings = Array.from(
        document.querySelectorAll('.mobile-role-tasks-page h2')
      ).map((heading) => heading.textContent?.trim() || '')
      const cards = Array.from(
        document.querySelectorAll('.mobile-role-message-card, .mobile-role-message-empty')
      ).map((card) => {
        const box = card.getBoundingClientRect()
        return {
          text: card.textContent?.replace(/\s+/g, ' ').trim() || '',
          left: box.left,
          width: box.width,
          height: box.height,
          clientWidth: card.clientWidth,
          scrollWidth: card.scrollWidth,
        }
      })
      return {
        activeFilter: label(activeFilter),
        filterItems: items.map((item) => ({
          label: label(item),
          count: item.querySelector('.erp-filter-chip__count')?.textContent?.trim() || '',
        })),
        sectionHeadings,
        sectionLabels: sections.map((section) => section.getAttribute('aria-label')),
        list: {
          paddingTop: parseFloat(getComputedStyle(list).paddingTop),
          firstCardInset: firstCard ? firstCard.getBoundingClientRect().top - sections[0].getBoundingClientRect().top : null,
        },
        filtersSticky: getComputedStyle(filters.closest('.mobile-task-list-toolbar')).position === 'sticky',
        filters: {
          left: rect.left,
          width: rect.width,
          height: rect.height,
          clientWidth: filters.clientWidth,
          scrollWidth: filters.scrollWidth,
          edgesVisible: Boolean(filters.querySelector(':scope > .app-scroll-edges:not([hidden])[data-left="true"],:scope > .app-scroll-edges:not([hidden])[data-right="true"]')),
        },
        cards,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })
  }

  async function assertMobileTaskFilterTabsSticky(page, { scenarioName }) {
    const scrollResult = await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      if (!(scroll instanceof HTMLElement)) return null
      const maxScrollTop = Math.max(
        0,
        scroll.scrollHeight - scroll.clientHeight
      )
      scroll.scrollTop = Math.min(640, maxScrollTop)
      return {
        maxScrollTop,
        scrollTop: scroll.scrollTop,
      }
    })
    assert(
      scrollResult && scrollResult.scrollTop > 0,
      `${scenarioName} 待办筛选 sticky 回归缺少可滚动长列表: ${JSON.stringify(scrollResult)}`
    )
    await page.waitForTimeout(80)

    const metrics = await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      const tabs = document.querySelector('.mobile-role-task-filters')
      const activeTab = Array.from(
        document.querySelectorAll('.mobile-role-task-filter')
      ).find((item) => item.getAttribute('aria-pressed') === 'true')
      const scrollRect = scroll?.getBoundingClientRect()
      const tabsRect = tabs?.getBoundingClientRect()
      const toolbarRect = tabs?.closest('.mobile-task-list-toolbar')?.getBoundingClientRect()
      const queryRect = document.querySelector('.mobile-role-task-query')?.getBoundingClientRect()
      const tabsStyle =
        tabs instanceof HTMLElement ? window.getComputedStyle(tabs) : null
      const filterItems = Array.from(
        tabs?.querySelectorAll('.mobile-role-task-filter') || []
      ).map((button) => {
        const content = button.querySelector('.erp-filter-chip__label')
        const label = button.querySelector('.erp-filter-chip__label')
        const count = button.querySelector('.erp-filter-chip__count')
        const contentStyle =
          content instanceof HTMLElement
            ? window.getComputedStyle(content)
            : null
        const contentRect = content?.getBoundingClientRect()
        const buttonRect = button.getBoundingClientRect()
        return {
          testID: button.getAttribute('data-testid') || '',
          ariaLabel: button.getAttribute('aria-label') || '',
          label: label?.textContent?.trim() || '',
          count: count?.textContent?.trim() || '',
          textOverflow: contentStyle?.textOverflow || '',
          whiteSpace: contentStyle?.whiteSpace || '',
          height: contentRect?.height || 0,
          countHeight: count?.getBoundingClientRect().height || 0,
          lineHeight: Number.parseFloat(contentStyle?.lineHeight || '0'),
          width: buttonRect.width,
          buttonHeight: buttonRect.height,
          scrollWidth: button.scrollWidth,
          clientWidth: button.clientWidth,
        }
      })
      return {
        activeLabel: activeTab?.textContent?.replace(/\s+/g, '').trim() || '',
        buttonCount: tabs?.querySelectorAll('button').length || 0,
        filterItems,
        tabsClassName: tabs?.className || '',
        tabsSticky: getComputedStyle(tabs.closest('.mobile-task-list-toolbar')).position === 'sticky',
        toolbarTop: toolbarRect?.top,
        queryBottom: queryRect?.bottom,
        gap: Number.parseFloat(tabsStyle?.columnGap || '0'),
        scroll: scrollRect
          ? {
              top: scrollRect.top,
              bottom: scrollRect.bottom,
              height: scrollRect.height,
              scrollTop: scroll instanceof HTMLElement ? scroll.scrollTop : 0,
            }
          : null,
        tabs: tabsRect
          ? {
              top: tabsRect.top,
              bottom: tabsRect.bottom,
              width: tabsRect.width,
              height: tabsRect.height,
              clientWidth: tabs instanceof HTMLElement ? tabs.clientWidth : 0,
              scrollWidth: tabs instanceof HTMLElement ? tabs.scrollWidth : 0,
            }
          : null,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    })

    assert(
      metrics.tabs,
      `${scenarioName} 缺少待办筛选 sticky tab: ${JSON.stringify(metrics)}`
    )
    assert.equal(
      metrics.buttonCount,
      4,
      `${scenarioName} 待办筛选 sticky tab 应保留四项: ${JSON.stringify(metrics)}`
    )
    const filterLabels = metrics.filterItems.map((item) => item.label)
    assert(
      filterLabels[0] === '全部' &&
        filterLabels[1] === '审批' &&
        ['风险', '跨岗风险'].includes(filterLabels[2]) &&
        filterLabels[3] === '超时',
      `${scenarioName} 待办筛选标签应按当前风险范围完整显示: ${JSON.stringify(metrics)}`
    )
    metrics.filterItems.forEach((item) => {
      assert.match(
        item.count,
        /^\d+$/u,
        `${scenarioName} ${item.label} 筛选应完整显示纯数字数量: ${JSON.stringify(metrics)}`
      )
      assert(
        item.ariaLabel.includes(item.label) &&
          item.whiteSpace === 'nowrap' &&
          item.textOverflow !== 'ellipsis' &&
          item.height <= Math.max(item.lineHeight, item.countHeight) + 1.5 &&
          item.scrollWidth <= item.clientWidth + 1,
        `${scenarioName} ${item.label} 筛选不应换行、裁切或显示省略号: ${JSON.stringify(metrics)}`
      )
    })
    const largeCountMetrics = await page.evaluate(() => {
      const count = document.querySelector('.erp-filter-chip__count')
      const content = count?.closest('.erp-filter-chip')
      if (
        !(count instanceof HTMLElement) ||
        !(content instanceof HTMLElement)
      ) {
        return null
      }
      const originalText = count.textContent
      count.textContent = '150'
      const countRect = count.getBoundingClientRect()
      const contentRect = content.getBoundingClientRect()
      const result = {
        countText: count.textContent,
        countWidth: countRect.width,
        countScrollWidth: count.scrollWidth,
        countClientWidth: count.clientWidth,
        contentHeight: contentRect.height,
        contentScrollWidth: content.scrollWidth,
        contentClientWidth: content.clientWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
      count.textContent = originalText
      return result
    })
    assert(
      largeCountMetrics &&
        largeCountMetrics.countText === '150' &&
        largeCountMetrics.countWidth >= 23 &&
        largeCountMetrics.countScrollWidth <=
          largeCountMetrics.countClientWidth + 1 &&
        largeCountMetrics.contentScrollWidth <=
          largeCountMetrics.contentClientWidth + 1 &&
        largeCountMetrics.documentScrollWidth <=
          largeCountMetrics.documentClientWidth + 1,
      `${scenarioName} 三位数筛选数量标签不应被裁切或导致横向溢出: ${JSON.stringify(largeCountMetrics)}`
    )
    await assertFilterAffordance(page.locator('.mobile-role-task-filter'), 34)
    assert(
      metrics.filterItems.every(
        (item) => item.width >= 44 && item.buttonHeight >= 34
      ) &&
        metrics.filterItems.reduce((sum, item) => sum + item.width, 0) +
          metrics.gap * (metrics.buttonCount - 1) <=
          metrics.tabs.clientWidth + 1.5,
      `${scenarioName} 四项筛选应完整显示并保留足够点击区域: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.activeLabel.includes('全部'),
      `${scenarioName} 待办筛选选中态错误: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.tabsSticky,
      `${scenarioName} 待办筛选 tab 未设置 sticky: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.scroll && Math.abs(metrics.toolbarTop - metrics.scroll.top) <= 2 && metrics.tabs.top >= metrics.queryBottom,
      `${scenarioName} 搜索与筛选应整体吸顶且互不覆盖: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.tabs.scrollWidth <= metrics.tabs.clientWidth + 1,
      `${scenarioName} 待办筛选 sticky tab 横向溢出: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.documentScrollWidth <= metrics.documentClientWidth + 1,
      `${scenarioName} 待办筛选 sticky tab 导致页面横向溢出: ${JSON.stringify(metrics)}`
    )

    await page.evaluate(() => {
      const scroll = document.querySelector(
        '[data-testid="mobile-role-scroll"]'
      )
      if (scroll instanceof HTMLElement) {
        scroll.scrollTop = 0
      }
    })
  }

  async function readMobileTaskVisibleListMetrics(page, itemSelector) {
    return page.evaluate((selector) => {
      const items = Array.from(document.querySelectorAll(selector)).map(
        (item) => {
          const rect = item.getBoundingClientRect()
          return {
            text: item.textContent?.replace(/\s+/g, ' ').trim() || '',
            width: rect.width,
            height: rect.height,
            clientWidth: item instanceof HTMLElement ? item.clientWidth : 0,
            scrollWidth: item instanceof HTMLElement ? item.scrollWidth : 0,
          }
        }
      )
      const toggle = document.querySelector('.mobile-role-list-control__button')
      const totalItemCount = Number(
        toggle?.dataset?.totalItemCount || items.length
      )
      return {
        itemCount: items.length,
        totalItemCount,
        items,
        toggleText: toggle?.textContent?.replace(/\s+/g, ' ').trim() || '',
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
      }
    }, itemSelector)
  }

  function assertMobileTaskBottomNavLayout(metrics, scenarioName) {
    assert(metrics.shell, `${scenarioName} 未找到岗位任务页容器`)
    assert(metrics.scroll, `${scenarioName} 未找到移动端正文滚动容器`)
    assert(metrics.nav, `${scenarioName} 未找到移动端底部导航`)
    assert.equal(
      metrics.navButtonCount,
      3,
      `${scenarioName} 无进度权限时底部导航应为任务、风险、我的三项: ${JSON.stringify(metrics)}`
    )
    assert(
      String(metrics.navClassName).includes('erp-sliding-tab-list') &&
        metrics.navThumbContent !== 'none' &&
        metrics.navThumbContent !== 'normal' &&
        String(metrics.navThumbTransitionDuration)
          .split(',')
          .some((part) => Number.parseFloat(part) > 0) &&
        String(metrics.activeNavItemTransitionDuration)
          .split(',')
          .some((part) => Number.parseFloat(part) > 0),
      `${scenarioName} 底部导航缺少平滑滑块选中态: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.shell.bottom <= metrics.viewport.height + 1,
      `${scenarioName} 任务页容器超出视口导致底部导航不固定: ${JSON.stringify(metrics)}`
    )
    assert(
      Math.abs(metrics.nav.bottom - metrics.shell.bottom) <= 1.5,
      `${scenarioName} 底部导航未贴住任务页容器底部: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.scroll.bottom <= metrics.nav.top + 1.5,
      `${scenarioName} 正文滚动区与底部导航发生覆盖: ${JSON.stringify(metrics)}`
    )
    assert(
      metrics.documentScrollWidth <= metrics.documentClientWidth + 1,
      `${scenarioName} 岗位任务页出现横向溢出: ${JSON.stringify(metrics)}`
    )
  }

  return {
    assertMobileTaskMainNavigation,
    assertMobileTaskInitialSkeleton,
    readVisibleMobileTaskListText,
    assertMobileTaskLoadedOverview,
    assertMobileTaskPrimaryFilterNavigation,
    assertMobileTaskBossDoneList,
    assertMobileMinePanelLayout,
    assertMobileTaskFilterSelected,
    assertMobileTaskListToggle,
    assertMobileTaskScrollTopControl,
    assertMobileTaskRiskFiltersSwitch,
    assertMobileTaskDarkMessagesReadable,
    assertMobileTaskDarkDetailReadable,
    readMobileTaskLayoutMetrics,
    readMobileTaskRiskFilterMetrics,
    assertMobileTaskFilterTabsSticky,
    readMobileTaskVisibleListMetrics,
    assertMobileTaskBottomNavLayout,
  }
}
