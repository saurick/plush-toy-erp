import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createMobileSurfaceScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
  path,
}) {
  const assertSurface = async (locator, token, label) => {
    await locator.waitFor()
    const paint = await locator.evaluate((element, variable) => {
      const style = getComputedStyle(element)
      let surface = element
      while (
        surface.parentElement &&
        getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)'
      ) {
        surface = surface.parentElement
      }
      return {
        expected: style
          .getPropertyValue(variable)
          .trim()
          .replace(
            /^#([0-9a-f]{3})$/i,
            (_, digits) =>
              `#${[...digits].map((digit) => digit + digit).join('')}`
          ),
        background: getComputedStyle(surface).backgroundColor,
        color: style.color,
      }
    }, token)
    assert.deepEqual(
      parseRgb(paint.background),
      parseRgb(paint.expected),
      `${label}沿用所属层级底色: ${JSON.stringify(paint)}`
    )
    assert.ok(
      getContrastRatio(parseRgb(paint.color), parseRgb(paint.background)) >=
        4.5,
      `${label}文字保持可读`
    )
  }
  const shot = (page, name) =>
    page.screenshot({ path: path.join(outputDir, `${name}.png`) })

  return [
    ...['light', 'dark'].map((themeMode) => ({
      name: `mobile-surface-${themeMode}`,
      path: '/m/boss/tasks',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      hasTouch: true,
      themeMode,
      viewport: { width: 390, height: 844 },
      workflowTaskFixtures: Array.from({ length: 12 }, (_, index) => ({
        id: 8800 + index,
        version: 1,
        task_code: `TASK-SURFACE-${index + 1}`,
        task_name: `核对长名称材料采购订单的交期与到货说明 ${index + 1}`,
        task_group: 'material_check',
        owner_role_key: 'boss',
        task_status_key: index === 11 ? 'done' : 'blocked',
        source_type: 'sales_order',
        source_id: 1,
        source_no: 'SO-0001',
        created_at: 1788840000,
        payload: {},
        block_reason: '面料交期尚未确认，等待责任岗位补充到货日期',
      })),
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        const card = page.locator('.mobile-task-list-row').first()
        await card.waitFor()
        const canvas = () =>
          assertSurface(
            page.locator('.mobile-role-tasks-page:visible'),
            '--erp-page-bg',
            '移动页面'
          )
        const assertListLayout = async (navSelector, controlsSelector, firstItem) => {
          await assertSurface(page.locator(navSelector), '--erp-surface-bg', '导航区')
          await assertSurface(page.locator(controlsSelector), '--erp-surface-bg', '操作区')
          await assertSurface(firstItem, '--erp-surface-bg', '内容卡片')
          const layout = await firstItem.evaluate((first, [header, controls]) => {
            const nav = document.querySelector(header)
            const actions = document.querySelector(controls)
            const tabs = nav.getBoundingClientRect()
            const toolbar = actions.getBoundingClientRect()
            const divider = getComputedStyle(nav, '::after')
            const viewport = nav.closest('.mobile-role-tasks-page').getBoundingClientRect()
            const item = first.getBoundingClientRect()
            return {
              edges: [tabs, toolbar, item].map(({ left, right }) => [left - viewport.left, viewport.right - right]),
              gaps: [tabs.top - viewport.top, toolbar.top - tabs.bottom, item.top - toolbar.bottom],
              seam: [getComputedStyle(nav).borderBottomWidth, getComputedStyle(actions).borderTopWidth],
              divider: {
                width: parseFloat(divider.width),
                bounds: [divider.left, divider.right, divider.bottom],
                line: [divider.borderTopWidth, divider.borderTopStyle],
                opaque: divider.backgroundColor === getComputedStyle(nav).backgroundColor,
                passive: divider.pointerEvents === 'none',
              },
              navWidth: tabs.width,
              heights: [...nav.querySelectorAll('.erp-sliding-segmented'), ...actions.querySelectorAll('.erp-filter-chip, .mobile-filter-control, .mobile-list-view-trigger, .erp-sliding-segmented')].map((el) =>
                el.matches('.erp-filter-chip') ? parseFloat(getComputedStyle(el, '::before').height) : el.getBoundingClientRect().height
              ),
              touch: [...actions.querySelectorAll('.mobile-filter-trigger, .mobile-list-view-trigger, .ant-segmented-item-label')].map((el) => {
                const rect = el.getBoundingClientRect()
                const x = rect.left + rect.width / 2
                const y = rect.top + rect.height / 2
                return [-21.5, 21.5].every((dy) => el.contains(document.elementFromPoint(x, y + dy)))
              }),
              nextGap: first.nextElementSibling?.matches('.mobile-task-list-row, .mobile-progress-card')
                ? first.nextElementSibling.getBoundingClientRect().top - item.bottom
                : null,
            }
          }, [navSelector, controlsSelector])
          const [tabs, toolbar, item] = layout.edges
          assert.deepEqual(tabs, [0, 0], '手机导航两侧贴边')
          assert.deepEqual(toolbar, [0, 0], '手机操作区铺满页面宽度')
          assert.deepEqual(item, [6, 6], '列表卡片两侧各留 6px')
          assert.deepEqual(layout.gaps, [0, 0, 6], '顶部贴边，导航与操作连续，首张卡片留出 6px')
          assert.deepEqual(layout.seam, ['0px', '0px'], '导航和操作共用一个外框')
          assert.deepEqual(layout.divider, {
            width: layout.navWidth,
            bounds: ['0px', '0px', '-1px'],
            line: ['1px', 'solid'],
            opaque: true,
            passive: true,
          }, '顶栏内部只有一条通宽横线，下沿遮住滚动内容且不拦截点按')
          for (const height of layout.heights) assert.equal(height, 36, '列表控件可见高度统一为 36px')
          assert(layout.touch.every(Boolean), '控件上沿和下沿均可点按，保留 44px 触区')
          if (layout.nextGap !== null) assert.equal(layout.nextGap, 6, '卡片间距为 6px')
        }
        const assertTaskSurfaces = async () => {
          await canvas()
          await assertSurface(page.locator('.mobile-role-task-query'), '--erp-surface-bg', '任务查询')
          await assertSurface(page.locator('.mobile-task-results, .mobile-role-messages').first(), '--erp-page-bg', '卡片间隙')
          await assertSurface(
            page.getByTestId('mobile-role-bottom-nav'),
            '--erp-surface-bg',
            '底部导航'
          )
          await assertListLayout('.mobile-workspace-task-views', '.mobile-task-list-toolbar', card)
        }
        for (const width of [320, 375, 390, 430]) {
          await page.setViewportSize({ width, height: 844 })
          await waitForFiniteAnimations(page)
          await assertTaskSurfaces()
          const inline = await page.getByTestId('mobile-role-task-filters').evaluate((row) => {
            const fields = [...row.querySelectorAll('.erp-filter-chip__label, .erp-filter-chip__count')]
            const start = row.scrollLeft
            const pinned = [...row.parentElement.querySelectorAll('.mobile-filter-control, .mobile-list-view-trigger')]
            const positions = pinned.map((button) => button.getBoundingClientRect().left)
            if (!pinned[0]?.matches('.mobile-list-view-trigger') || !pinned[1]?.matches('.mobile-filter-control')) return false
            const original = fields.map((field) => field.textContent)
            if (fields.length !== 6) return false
            try {
              const example = ['全部', '1599', '审批', '220', '跨岗超时', '247']
              fields.forEach((field, i) => { field.textContent = example[i] })
              const area = row.getBoundingClientRect()
              if (area.height !== 44 || pinned.length !== 2) return false
              if (window.innerWidth === 320 && row.scrollWidth <= row.clientWidth) return false
              return [...row.querySelectorAll('button')].every((button) => {
                row.scrollLeft += button.getBoundingClientRect().left - area.left
                const box = button.getBoundingClientRect()
                const label = button.querySelector('.erp-filter-chip__label').getBoundingClientRect()
                const count = button.querySelector('.erp-filter-chip__count').getBoundingClientRect()
                return box.left >= area.left - 1 && box.right <= area.right + 1 &&
                  label.right <= count.left && Math.abs(label.top - count.top) <= 1 &&
                  pinned.every((el, i) => el.getBoundingClientRect().left === positions[i])
              })
            } finally {
              row.scrollLeft = start
              fields.forEach((field, i) => { field.textContent = original[i] })
            }
          })
          assert(inline, `${width}px 下名称和数量同行，每一项均可滚入视野，右侧工具固定`)
          await assertNoHorizontalOverflow(
            page,
            `mobile-surface-${themeMode}-${width}`
          )
        }
        await page.setViewportSize({ width: 390, height: 844 })
        await shot(page, `mobile-surface-${themeMode}-tasks`)
        await page.getByTestId('mobile-role-scroll').evaluate((node) => {
          node.scrollTop = 300
        })
        await waitForFiniteAnimations(page)
        const sticky = await page
          .getByTestId('mobile-task-list-toolbar')
          .evaluate((node) => ({
            background: getComputedStyle(node).backgroundColor,
            top: node.getBoundingClientRect().top,
            scrollTop: node
              .closest('.mobile-role-tasks-page__scroll')
              .getBoundingClientRect().top,
          }))
        assert.ok(
          Math.abs(sticky.top - sticky.scrollTop) <= 1,
          `筛选栏吸顶: ${JSON.stringify(sticky)}`
        )
        assert.ok(!sticky.background.includes('rgba'), '吸顶背景不透明')
        await assertSurface(
          page.getByTestId('mobile-task-list-toolbar'),
          '--erp-surface-bg',
          '吸顶筛选栏'
        )
        await page.getByTestId('mobile-role-scroll').evaluate((node) => {
          node.scrollTop = 0
        })

        await page.getByTestId('mobile-task-list-filter-trigger').click()
        const filters = page.getByRole('dialog', {
          name: '筛选任务',
          exact: true,
        })
        await assertSurface(filters, '--erp-surface-raised', '筛选浮层')
        await page.keyboard.press('Escape')
        await filters.waitFor({ state: 'hidden' })
        await card.click()
        await page.locator('.mobile-role-tasks-page--detail').waitFor()
        await canvas()
        await assertSurface(
          page.locator('.mobile-task-flow-header'),
          '--erp-surface-bg',
          '详情导航区'
        )
        await assertSurface(
          page.locator('.mobile-role-tasks-page__detail-main:visible'),
          '--erp-page-bg',
          '详情数据区'
        )
        await assertSurface(
          page.getByTestId('mobile-task-detail-screen').locator('.workflow-task-info-card[aria-label="任务信息"]'),
          '--erp-surface-bg',
          '详情卡片'
        )
        await assertSurface(
          page.locator('.workflow-task-processing:visible'),
          '--erp-surface-bg',
          '详情操作区'
        )
        await shot(page, `mobile-surface-${themeMode}-detail`)
        await page
          .getByRole('button', { name: '催办任务', exact: true })
          .click()
        const dialog = page.getByRole('dialog', { name: '催办任务', exact: true })
        await dialog.waitFor()
        await canvas()
        await assertSurface(
          page.locator('.mobile-role-tasks-page__detail-main:visible'),
          '--erp-page-bg',
          '办理数据区'
        )
        await assertSurface(
          page.locator('.workflow-task-processing:visible'),
          '--erp-surface-bg',
          '办理操作区'
        )
        await dialog.getByRole('button', { name: '关闭', exact: true }).last().click()
        await dialog.waitFor({ state: 'hidden' })
        await page.getByTestId('mobile-task-detail-screen').waitFor()
        await page.locator('.mobile-task-flow-back').click()
        await card.waitFor()

        await submitMobileListSearch(page, page.getByRole('searchbox'), '未匹配背景回归检查')
        await mobileSearchPage(page).getByText('没有找到符合条件的记录', { exact: true }).waitFor()
        await canvas()
        await assertSurface(
          mobileSearchPage(page),
          '--erp-page-bg',
          '无结果数据区'
        )
        await cancelMobileListSearch(page)
        await card.waitFor()
        await page
          .getByLabel('任务状态', { exact: true })
          .getByText('已办', { exact: true })
          .click()
        await page.locator('.mobile-task-history').waitFor()
        await canvas()
        await assertSurface(
          page.locator('.mobile-task-history'),
          '--erp-page-bg',
          '已办数据区'
        )
        await assertTaskSurfaces()
        await openMobileTaskView(page, '风险')
        await assertSurface(
          page.locator('.mobile-role-messages'),
          '--erp-page-bg',
          '风险数据区'
        )
        await assertTaskSurfaces()
        await page.getByTestId('mobile-role-nav-progress').click()
        await page.getByTestId('mobile-progress-panel').getByRole('tab', { name: '订单交付', exact: true }).click()
        await assertSurface(
          page.locator('.mobile-progress-controls'),
          '--erp-surface-bg',
          '进度操作区'
        )
        await assertSurface(
          page.locator('.mobile-progress-list'),
          '--erp-page-bg',
          '进度数据区'
        )
        await assertListLayout(
          '.mobile-progress-views',
          '.mobile-progress-controls',
          page.locator('.mobile-progress-list > :is(.mobile-progress-card, .ant-empty)').first()
        )
        await page.getByTestId('mobile-role-nav-workbench').click()
        const summary = page.locator('.mobile-task-workbench__navigation')
        const tabs = summary.getByRole('tablist', { name: '业务汇总视图' })
        const sales = page.getByRole('tabpanel', { name: '销售订单汇总', exact: true })
        const firstCard = sales.locator('.mobile-task-workbench__card').first()
        await assertSurface(summary, '--erp-surface-bg', '汇总导航与搜索')
        await assertSurface(firstCard, '--erp-surface-bg', '汇总明细')
        const [area, strip, search, first] = await Promise.all([
          summary.boundingBox(), tabs.boundingBox(), summary.getByTestId('mobile-list-search-toggle').boundingBox(), firstCard.boundingBox(),
        ])
        assert.equal(area.x, 0)
        assert.equal(area.width, page.viewportSize().width)
        assert.ok(search.height >= 44 && search.y + search.height <= strip.y + 1)
        assert.equal(first.x, 6)
        assert.equal(first.width, area.width - 12)
        assert.ok(Math.abs(first.y - area.y - area.height - 6) <= 1)
        const tabHeights = await tabs.getByRole('tab').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
        assert.equal(tabHeights.length, 3)
        assert.ok(tabHeights.every((height) => height >= 44))
        await assertNoHorizontalOverflow(page, '手机汇总页')
        await shot(page, `mobile-surface-${themeMode}-workbench`)
        await page.getByTestId('mobile-role-nav-mine').click()
        await canvas()
        await assertSurface(
          page.locator('.mobile-mine-card').first(),
          '--erp-surface-bg',
          '我的资料卡片'
        )
        await page.getByTestId('mobile-role-nav-tasks').click()
        await page
          .getByLabel('任务状态', { exact: true })
          .getByText('待办', { exact: true })
          .click()
        await card.waitFor()
        await assertTaskSurfaces()
      },
    })),
  ]
}
