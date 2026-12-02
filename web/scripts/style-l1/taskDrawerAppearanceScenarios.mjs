import { openERPAppearance } from './themeAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { ERP_ACCENTS } from '../../src/common/theme/erpAppearance.mjs'

export function createTaskDrawerAppearanceScenarios({
  assert,
  path,
  outputDir,
  customerRuntimeEffectiveSession,
  assertTaskActionDrawerLayout,
}) {
  const taskName = '核对优先订单排期'
  const effectiveSession = {
    ...customerRuntimeEffectiveSession,
    configRevision: 'style-l1-task-drawer-appearance',
    actions: [
      'workflow.task.read',
      'workflow.task.update',
      'workflow.task.complete',
      'workflow.task.reject',
    ],
    workflow_visible_owner_role_keys_by_capability: {
      'workflow.task.read': ['warehouse'],
      'workflow.task.update': ['warehouse'],
      'workflow.task.complete': ['warehouse'],
      'workflow.task.reject': ['warehouse'],
    },
  }
  const fixture = {
    id: 9410,
    task_code: 'STYLE-L1-TASK-APPEARANCE',
    task_group: 'trial_warehouse_work',
    task_name: taskName,
    source_type: 'shipping-release',
    source_id: 9410,
    source_no: 'OUT-20260926-005',
    task_status_key: 'ready',
    owner_role_key: 'warehouse',
    created_at: 1790085600,
    version: 1,
    payload: {
      product_name: '云朵小熊',
      product_code: '27001#',
      internal_style_no: 'YS-27001',
    },
  }

  const desktopScenarios = ['light', 'dark'].map((themeMode) => ({
    name: `task-drawer-appearance-${themeMode}`,
    path: '/erp/task-board',
    auth: 'admin',
    themeMode,
    effectiveSession,
    workflowTaskFixtures: [
      {
        ...fixture,
        payload: {
          ...fixture.payload,
          product_name:
            themeMode === 'dark'
              ? '云朵小熊组合礼盒（含加长产品名称、双色包装及分批交付补充说明）'
              : fixture.payload.product_name,
        },
      },
    ],
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const trigger = page.getByRole('button', {
        name: `查看${taskName}详情`,
        exact: true,
      })
      await trigger.waitFor()
      const openDrawer = () => trigger.click()
      const drawer = page.locator('.erp-task-action-drawer')
      const tabs = '.erp-task-action-drawer__guide-steps'
      const waitForDrawer = async () => {
        await drawer.waitFor({ state: 'visible' })
        await waitForFiniteAnimations(page)
        await page.waitForFunction(() => {
          const element = document.querySelector('.erp-task-action-drawer')
          if (!element) return false
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && rect.left >= -1 &&
            Math.abs(rect.right - innerWidth) <= 1 &&
            rect.top >= -1 && rect.bottom <= innerHeight + 1
        })
      }
      const shot = async (suffix) => {
        await waitForDrawer()
        await page.screenshot({
          path: path.resolve(
            outputDir,
            `task-drawer-${themeMode}-${suffix}.png`
          ),
        })
      }

      for (const key of ['blue', 'green', 'yellow', 'pink', 'orange', 'purple']) {
        await openERPAppearance(page)
        const appearance = page.getByRole('dialog', { name: '外观与密度' })
        await appearance
          .getByRole('button', { name: ERP_ACCENTS[key].label, exact: true })
          .click()
        await page.waitForFunction(
          (accent) => document.documentElement.dataset.erpAccent === accent,
          key
        )
        await appearance
          .locator('.ant-modal-footer')
          .getByRole('button', { name: '关闭', exact: true })
          .click()
        await appearance.waitFor({ state: 'hidden' })
        await openDrawer()
        await drawer.getByRole('region', { name: '处理记录' }).waitFor()
        await waitForDrawer()
        const geometry = await drawer.evaluate((root) => {
          const rect = (selector) =>
            root.querySelector(selector).getBoundingClientRect()
          const style = (selector) =>
            getComputedStyle(root.querySelector(selector))
          const overview = '.workflow-task-info-card[aria-label="任务信息"]'
          const flow = '.workflow-task-progress__row'
          const progress = 'section[aria-label="任务进度"]'
          const meta = [
            ...root.querySelectorAll(
              '.workflow-task-info-facts > div:first-child dd > *'
            ),
          ]
          const marker = '.erp-task-action-drawer__step--active > span'
          const primary = '.ant-drawer-footer .ant-btn-primary'
          const body = root.querySelector('.ant-drawer-body')
          return {
            drawerLeft: root.getBoundingClientRect().left,
            drawerRight: root.getBoundingClientRect().right,
            viewportWidth: innerWidth,
            headerHeight: rect('.ant-drawer-header').height,
            stepHeight: rect('.erp-task-action-drawer__guide-steps').height,
            cardRadius: style(overview).borderRadius,
            recordRadius: style('.workflow-task-event-trail').borderRadius,
            titleSize: style('.erp-task-action-drawer__task-title').fontSize,
            closeRight: rect('.ant-drawer-close').right,
            closeWidth: rect('.ant-drawer-close').width,
            titleLeft: rect('.erp-task-action-drawer__heading').left,
            responsibility: meta.map((field) => field.textContent),
            responsibilityGap: meta[1]?.getBoundingClientRect().left - meta[0]?.getBoundingClientRect().right,
            markerBackground: style(marker).backgroundColor,
            markerForeground: style(marker).color,
            primaryBackground: style(primary).backgroundColor,
            chainNodes: root.querySelectorAll('.workflow-process-stage__marker').length,
            noteColor: style(`${flow} .workflow-task-section-summary__status`).color,
            noteBackground: style(flow).backgroundColor,
            pageBackground: getComputedStyle(body).backgroundColor,
            expectedPageBackground: getComputedStyle(body)
              .getPropertyValue('--erp-surface-bg-soft')
              .trim(),
            flowHeight: rect(flow).height,
            progressHeight: rect(progress).height,
            bodyOverflow: body.scrollWidth - body.clientWidth,
          }
        })
        const context = `${themeMode}/${key}: ${JSON.stringify(geometry)}`
        assert(geometry.drawerLeft >= -1 && Math.abs(geometry.drawerRight - geometry.viewportWidth) <= 1, context)
        assert(
          geometry.headerHeight <= 56 && geometry.stepHeight <= 40,
          context
        )
        assert.equal(geometry.cardRadius, '12px', context)
        assert.equal(geometry.recordRadius, geometry.cardRadius, context)
        assert.equal(geometry.titleSize, '20px', context)
        assert(geometry.closeRight < geometry.titleLeft && geometry.closeWidth >= 44, context)
        assert.equal(geometry.responsibility.length, 2, context)
        assert(geometry.responsibilityGap >= 0 && geometry.responsibilityGap <= 12, context)
        assert.equal(
          geometry.markerBackground,
          geometry.primaryBackground,
          context
        )
        assert.equal(geometry.chainNodes, 0, context)
        assert(getContrastRatio(parseRgb(geometry.noteColor), parseRgb(geometry.noteBackground)) >= 4.5, context)
        assert.deepEqual(
          parseRgb(geometry.pageBackground),
          parseRgb(geometry.expectedPageBackground),
          context
        )
        assert(
          getContrastRatio(
            parseRgb(geometry.markerForeground),
            parseRgb(geometry.markerBackground)
          ) >= 4.5,
          context
        )
        assert(geometry.flowHeight <= 52 && geometry.progressHeight <= 52 && geometry.bodyOverflow <= 1, context)
        if (key === 'pink' || key === 'yellow') await shot(`${key}-context`)

        await drawer.getByRole('button', { name: '任务办理', exact: true }).click()
        const options = drawer.getByRole('radio')
        await options.first().click()
        await waitForFiniteAnimations(page)
        const choice = await drawer.evaluate((root) => {
          const items = [...root.querySelectorAll('[role="radio"]')]
          const selected = root.querySelector(
            '[role="radio"][aria-checked="true"]'
          )
          const primary = root.querySelector(
            '.ant-drawer-footer .ant-btn-primary'
          )
          return {
            columns: getComputedStyle(
              root.querySelector('.erp-task-action-drawer__action-options')
            ).gridTemplateColumns.split(' ').length,
            topDelta:
              items[0].getBoundingClientRect().y -
              items[1].getBoundingClientRect().y,
            selectedBorder: getComputedStyle(selected).borderTopColor,
            primaryBackground: getComputedStyle(primary).backgroundColor,
          }
        })
        assert.equal(choice.columns, 2, `${themeMode}/${key} 操作卡应为两列`)
        assert(Math.abs(choice.topDelta) < 1, JSON.stringify(choice))
        assert.equal(
          choice.selectedBorder,
          choice.primaryBackground,
          JSON.stringify(choice)
        )
        if (key === 'pink') await shot('pink-actions')
        if (key === 'blue') {
          assert.equal(await drawer.getByRole('radio').count(), 2)
          assert.equal(
            await drawer.getByRole('button', { name: /更多处理方式/ }).count(),
            0
          )
          const reject = drawer.getByRole('radio', { name: /退回协同任务/ })
          await reject.focus()
          assert.equal(
            await reject.evaluate((node) => node === document.activeElement),
            true
          )
          await reject.click()
          assert.equal(await drawer.getByRole('tab', { name: /结果回执/ }).isDisabled(), true)
          await drawer.getByRole('radio', { name: /完成任务/ }).click()
        }
        await verifyMobileNavigationMotion(page, assert, tabs, 0)
        await verifyMobileNavigationMotion(page, assert, tabs, 1, true)
        await drawer.locator('.ant-drawer-close').click()
        await drawer.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          (name) => document.activeElement?.getAttribute('aria-label') === name,
          `查看${taskName}详情`,
          { timeout: 3000 }
        )
        assert(
          await trigger.evaluate((node) => node === document.activeElement),
          '关闭后恢复任务入口焦点'
        )
      }

      await openDrawer()
      await waitForFiniteAnimations(page)
      await assertTaskActionDrawerLayout(page, {
        scenarioName: `task-drawer-appearance-${themeMode}-context`,
        expectedTaskText: taskName,
        expectReasonInput: false,
      })
      await drawer.getByRole('button', { name: '任务办理', exact: true }).click()
      const more = drawer.locator('.erp-task-secondary-actions')
      await more.click()
      await page.getByRole('menuitem', { name: '标记任务受阻', exact: true }).click()
      const collaboration = page.getByRole('dialog', { name: '标记任务受阻', exact: true })
      const submitBlock = collaboration.getByRole('button', { name: '标记受阻', exact: true })
      assert.equal(await submitBlock.isDisabled(), true)
      await collaboration.getByRole('radio', { name: '等材料到货', exact: true }).check()
      assert.equal(await submitBlock.isEnabled(), true)
      await page.keyboard.press('Escape')
      await collaboration.waitFor({ state: 'hidden' })
      await page.waitForFunction((node) => node === document.activeElement, await more.elementHandle())
      await drawer.getByRole('radio', { name: /退回协同任务/ }).click()
      assert(
        await drawer.getByRole('button', { name: '核对并确认', exact: true }).isDisabled(),
        '缺少原因时不可进入确认'
      )
      await drawer.locator('textarea').fill('等待核对材料齐套和交期。')
      await drawer
        .getByRole('button', { name: '核对并确认', exact: true })
        .click()
      await drawer.getByRole('button', { name: /提交退回$/u }).waitFor()
      await shot('confirmation')
      await drawer.getByRole('button', { name: '上一步', exact: true }).click()
      assert.equal(
        await drawer.locator('textarea').inputValue(),
        '等待核对材料齐套和交期。'
      )
      await page.setViewportSize({ width: 390, height: 844 })
      await waitForFiniteAnimations(page)
      const narrow = await drawer.evaluate((root) => {
        const choices = root.querySelector(
          '.erp-task-action-drawer__action-options'
        )
        const body = root.querySelector('.ant-drawer-body')
        const footer = root
          .querySelector('.ant-drawer-footer')
          .getBoundingClientRect()
        return {
          columns:
            getComputedStyle(choices).gridTemplateColumns.split(' ').length,
          overflow: body.scrollWidth - body.clientWidth,
          footerBottom: footer.bottom,
          screenHeight: innerHeight,
        }
      })
      assert.equal(narrow.columns, 1, '窄屏处理卡恢复单列')
      assert(
        narrow.overflow <= 1 && narrow.footerBottom <= narrow.screenHeight,
        JSON.stringify(narrow)
      )
      await shot('narrow-actions')
      await drawer.locator('textarea').press('Escape')
      await drawer.waitFor({ state: 'hidden' })
      await page.setViewportSize({ width: 1440, height: 900 })
    },
  }))
  return [
    ...desktopScenarios,
    {
      name: 'task-detail-shared-surfaces-mobile-dark',
      path: '/m/warehouse/tasks',
      auth: 'admin',
      themeMode: 'dark',
      viewport: { width: 390, height: 844 },
      effectiveSession: {
        ...effectiveSession,
        actions: [...effectiveSession.actions, 'mobile.warehouse.access'],
      },
      workflowTaskFixtures: [{ ...fixture, source_type: '', source_id: 0, source_no: '' }],
      verify: async (page) => {
        const row = page
          .locator('.erp-mobile-list-item')
          .filter({ hasText: taskName })
        await row.waitFor()
        await clickTaskCardContent(
          row,
          row.getByText(taskName, { exact: true })
        )
        const detail = page.getByTestId('mobile-task-detail-screen')
        const history = page.getByTestId('workflow-task-event-trail')
        await history.waitFor()
        await waitForFiniteAnimations(page)
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          for (const [name, status] of [
            ['业务资料', '未关联业务单据'],
            ['本次流程', '当前仅有本任务记录，尚无可核对的跨岗处理链。'],
            ['任务进度', '此类任务未提供任务进度'],
          ]) {
            const row = detail.getByRole('region', { name, exact: true })
            const text = row.getByText(status, { exact: true })
            await text.waitFor()
            const geometry = await row.evaluate((node) => ({
              height: node.getBoundingClientRect().height,
              overflow: node.scrollWidth - node.clientWidth,
            }))
            const maxHeight = name === '本次流程' && width === 320 ? 72 : 64
            assert(geometry.height <= maxHeight && geometry.overflow <= 1, `${width}px ${name}: ${JSON.stringify(geometry)}`)
          }
        }
        await page.setViewportSize({ width: 390, height: 844 })
        const paint = await history.evaluate((root) => {
          const style = getComputedStyle(root)
          const title = getComputedStyle(root.querySelector('h3'))
          const surface = getComputedStyle(root.closest('.mobile-detail-content'))
          return {
            radius: style.borderRadius,
            peerRadius: getComputedStyle(
              document.querySelector('.workflow-task-info-card[aria-label="任务信息"]')
            ).borderRadius,
            foreground: title.color,
            background: surface.backgroundColor,
            expectedBackground: style
              .getPropertyValue('--erp-surface-bg-soft')
              .trim(),
            overflow: root.scrollWidth - root.clientWidth,
          }
        })
        assert.equal(
          paint.radius,
          paint.peerRadius,
          '共享记录卡应与手机端详情卡保持同一圆角'
        )
        assert.deepEqual(
          parseRgb(paint.background),
          parseRgb(paint.expectedBackground)
        )
        assert(
          getContrastRatio(
            parseRgb(paint.foreground),
            parseRgb(paint.background)
          ) >= 4.5
        )
        assert(paint.overflow <= 1)
        await detail.screenshot({
          path: path.join(outputDir, 'task-detail-shared-mobile-dark.png'),
        })
        await detail.locator('.mobile-role-action-bar').getByRole('button', { name: '选择处理方式', exact: true }).click()
        const action = page.getByTestId('mobile-task-action-screen')
        await action.waitFor()
        assert.deepEqual(
          await action.locator('input[type="radio"]').evaluateAll((nodes) =>
            nodes.map((node) => node.value)
          ),
          ['done', 'rejected']
        )
        assert.equal(await action.locator('details').count(), 0)
        await action.locator('input[value="rejected"]').check()
        assert.equal(await action.locator('input[value="rejected"]').isChecked(), true)
        await action.locator('button[type="submit"]').click()
        assert.match(await action.innerText(), /退回原因为必填项/)
        await action.screenshot({ path: path.join(outputDir, 'mobile-task-actions-dark.png') })
        await page.getByRole('button', { name: '返回任务详情', exact: true }).click()
        await page.getByLabel('返回任务列表').click()
        await row.waitFor()
      },
    },
  ]
}
