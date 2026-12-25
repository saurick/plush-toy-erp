import { openMobileDisplaySettings, closeMobileDisplaySettings } from './mobileTaskThemeAssertions.mjs'
import { mobileListSearchToggle } from './mobileListSearchActions.mjs'
import { openERPAppearance } from './themeAssertions.mjs'
import { ERP_ACCENTS } from '../../src/common/theme/erpAppearance.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function mobileAppearanceScenario({
  assert,
  path,
  outputDir,
  effectiveSession,
}) {
  return {
    name: 'high-fidelity-mobile-appearance',
    path: '/m/boss/tasks',
    auth: 'admin',
    effectiveSession,
    visitsDevWorkbench: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    verify: async (page) => {
      await page.getByTestId('mobile-role-nav-mine').click()
      const entry = page.getByRole('button', { name: /^显示设置/u })
      await entry.waitFor()
      assert.equal(await page.locator('.mobile-task-display-settings').count(), 0)
      const settings = await openMobileDisplaySettings(page)
      assert.equal(
        await settings.getByText('表格密度', { exact: true }).count(),
        0
      )
      assert.equal(await settings.getByRole('radiogroup').count(), 1)
      assert.equal(
        await settings.getByText('表格线条', { exact: true }).count(),
        0
      )
      assert.equal(
        await settings.getByRole('button').count(),
        Object.keys(ERP_ACCENTS).length,
        '所有主题色直接可选'
      )
      for (const [mode, label] of [
        ['light', '浅色'],
        ['dark', '暗色'],
      ]) {
        await settings.getByText(label, { exact: true }).click()
        for (const [accent, { label: color }] of Object.entries(ERP_ACCENTS)) {
          const button = settings.getByRole('button', {
            name: color,
            exact: true,
          })
          await button.click()
          await page.waitForFunction(
            ({ mode, accent }) =>
              document.documentElement.dataset.erpTheme === mode &&
              document.documentElement.dataset.erpAccent === accent,
            { mode, accent }
          )
          await waitForFiniteAnimations(page)
          assert.equal(await button.getAttribute('aria-pressed'), 'true')
          const paint = await page
            .locator('.mobile-mine-card')
            .first()
            .evaluate((card) => {
              const css = getComputedStyle(card)
              const avatar = getComputedStyle(
                card.querySelector('.erp-account-avatar')
              )
              return {
                color: css.color,
                background: css.backgroundColor,
                avatar: avatar.color,
                avatarBackground: avatar.backgroundColor,
              }
            })
          assert.ok(
            getContrastRatio(
              parseRgb(paint.color),
              parseRgb(paint.background)
            ) >= 4.5,
            `${mode}/${color}资料文字可读`
          )
          assert.ok(
            getContrastRatio(parseRgb(paint.avatar), parseRgb(paint.avatarBackground)) >= 4.5,
            `${mode}/${color}账号固定头像文字可读`
          )
          await page.screenshot({
            path: path.join(
              outputDir,
              `mobile-appearance-${mode}-${accent}.png`
            ),
          })
        }
      }
      await page
        .locator('.erp-appearance-save-status')
        .waitFor({ state: 'hidden' })
      await page.reload()
      await settings.waitFor()
      assert.equal(await page.getByTestId('mobile-role-bottom-nav').isVisible(), false)
      assert.equal(
        await settings.getByText('表格密度', { exact: true }).count(),
        0
      )
      assert.equal(
        await settings
          .getByRole('radio', { name: '暗色', exact: true })
          .isChecked(),
        true
      )
      assert.equal(
        await settings
          .getByRole('button', { name: ERP_ACCENTS.purple.label, exact: true })
          .getAttribute('aria-pressed'),
        'true'
      )
      for (const width of [320, 430]) {
        await page.setViewportSize({ width, height: 844 })
        await waitForFiniteAnimations(page)
        const metric = await settings.evaluate((node) => ({
          width: node.clientWidth,
          scroll: node.scrollWidth,
          colors: [
            ...node.querySelectorAll('.erp-appearance-swatches button'),
          ].map((button) => button.getBoundingClientRect().toJSON()),
          labels: [
            ...node.querySelectorAll('.erp-appearance-swatches button span'),
          ].map((label) => ({
            width: label.clientWidth,
            scroll: label.scrollWidth,
          })),
        }))
        assert.ok(metric.scroll <= metric.width + 1, JSON.stringify(metric))
        assert.ok(
          metric.colors.every(
            (button) =>
              button.height >= 44 &&
              button.width >= 44 &&
              button.left >= 0 &&
              button.right <= width
          ),
          JSON.stringify(metric)
        )
        assert.equal(
          new Set(metric.colors.map((button) => button.y)).size,
          2,
          '主题色分两行保留触控尺寸'
        )
        assert.ok(
          metric.labels.every((label) => label.scroll <= label.width + 1),
          `主题色名称完整显示: ${JSON.stringify(metric.labels)}`
        )
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await settings.getByText('跟系统', { exact: true }).click()
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme })
        await page.waitForFunction(
          (mode) => document.documentElement.dataset.erpTheme === mode,
          colorScheme
        )
      }
      await settings.getByText('浅色', { exact: true }).click()
      await closeMobileDisplaySettings(page)
      await entry.getByText(`浅色 · ${ERP_ACCENTS.purple.label}`).waitFor()
      await page.getByTestId('mobile-role-nav-tasks').click()
      assert.equal(
        await page.getByRole('button', { name: /刷新任务|刷新进度/u }).count(),
        0
      )
      await page.getByTestId('mobile-task-list-filter-trigger').click()
      const filters = page.getByRole('dialog', {
        name: '筛选任务',
        exact: true,
      })
      await filters.waitFor()
      await waitForFiniteAnimations(page)
      await page.screenshot({
        path: path.join(outputDir, 'mobile-purple-task-filter.png'),
      })
      const searchToggle = mobileListSearchToggle(page)
      const searchBounds = await searchToggle.boundingBox()
      await page.mouse.click(
        searchBounds.x + searchBounds.width / 2,
        searchBounds.y + searchBounds.height / 2
      )
      await filters.waitFor({ state: 'hidden' })
      await waitForFiniteAnimations(page)
      assert.ok(
        await page
          .getByTestId('mobile-task-list-filter-trigger')
          .evaluate((node) => document.activeElement === node),
        '点搜索区域先关闭筛选，不穿透聚焦输入框'
      )
      await searchToggle.click()
      assert.ok(
        await page
          .getByRole('searchbox')
          .evaluate((node) => document.activeElement === node),
        '关闭筛选后再次点击搜索可正常输入'
      )

      for (const [url, surface, expectedAccent] of [
        ['/erp/sales/project-orders/sales-orders', '.erp-admin-sider', 'purple'],
        ['/__dev', '.erp-dev-workspace-nav', 'blue'],
      ]) {
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(new URL(url, page.url()).href)
        await page.locator(surface).waitFor()
        await waitForFiniteAnimations(page)
        assert.equal(
          await page.locator('html').getAttribute('data-erp-accent'),
          expectedAccent,
          '手机和桌面共用账号偏好，研发控制台使用独立的浏览器偏好'
        )
        await openERPAppearance(page)
        const dialog = page.getByRole('dialog', { name: '外观与密度' })
        await dialog.waitFor()
        await waitForFiniteAnimations(page)
        assert.equal(await dialog.getByRole('button', { name: ERP_ACCENTS[expectedAccent].label, exact: true }).getAttribute('aria-pressed'), 'true')
        await dialog.getByText('紧凑', { exact: true }).click()
        await dialog.getByText('网格', { exact: true }).click()
        assert.equal(
          await page.locator('html').getAttribute('data-erp-table-lines'),
          'grid'
        )
        assert.equal(
          await page.locator('html').getAttribute('data-erp-density'),
          'compact',
          '桌面和研发控制台仍可设置表格密度'
        )
        assert.equal(
          await dialog
            .getByRole('button', { name: ERP_ACCENTS[expectedAccent].label, exact: true })
            .getAttribute('aria-pressed'),
          'true'
        )
        await page.screenshot({
          path: path.join(
            outputDir,
            url === '/__dev'
              ? 'dev-blue-appearance.png'
              : 'desktop-purple-appearance.png'
          ),
        })
        await dialog
          .locator('.ant-modal-footer')
          .getByRole('button', { name: '关闭', exact: true })
          .click()
      }

      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(new URL('/m/boss/tasks', page.url()).href)
      await page.getByTestId('mobile-role-nav-mine').click()
      await openMobileDisplaySettings(page)
      assert.equal(
        await settings.getByText('表格密度', { exact: true }).count(),
        0
      )
      assert.equal(await settings.getByRole('button', { name: ERP_ACCENTS.purple.label, exact: true }).getAttribute('aria-pressed'), 'true', '从控制台返回仍使用原手机账号主题色')
      await settings.getByRole('button', { name: '蓝色', exact: true }).click()
      await settings.locator('.erp-appearance-save-status').waitFor({ state: 'hidden' })
      await page.reload()
      await settings.waitFor()
      assert.equal(await page.getByTestId('mobile-role-bottom-nav').isVisible(), false)
      assert.equal(
        await page.locator('html').getAttribute('data-erp-density'),
        'compact',
        '手机切换主题和刷新不覆盖桌面密度偏好'
      )
      assert.equal(await settings.getByRole('radiogroup').count(), 1)
      assert.equal(
        await settings.getByText('表格线条', { exact: true }).count(),
        0
      )
      assert.equal(
        await page.locator('html').getAttribute('data-erp-table-lines'),
        'grid',
        '手机修改主题和刷新不覆盖桌面网格偏好'
      )
      await waitForFiniteAnimations(page)
      await page.screenshot({
        path: path.join(outputDir, 'mobile-display-settings.png'),
      })
    },
  }
}
