import { openMobileTaskView } from './mobileTaskNavigation.mjs'
import { mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { createEmptyFeedbackScenarios } from './emptyFeedbackScenarios.mjs'

export function createEmptyStateScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
  path,
}) {
  async function inspectEmpty(page, description) {
    const snapshot = await page.waitForFunction((description) => {
      const node = [...document.querySelectorAll('.erp-empty')].find(
        (candidate) => candidate.textContent.includes(description)
      )
      if (!node || !node.getClientRects().length) return null
      const image = node.querySelector('.ant-empty-image')
      const text = node.querySelector('.ant-empty-description')
      if (!image || !text) return null
      let surface = node
      while (
        surface.parentElement &&
        getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)'
      ) {
        surface = surface.parentElement
      }
      return {
        font: getComputedStyle(text).fontSize,
        lineHeight: getComputedStyle(text).lineHeight,
        color: getComputedStyle(text).color,
        background: getComputedStyle(surface).backgroundColor,
        padding: getComputedStyle(node).padding,
        imageHeight: image.getBoundingClientRect().height,
        imageVisible: getComputedStyle(image).display !== 'none',
        overflow: node.scrollWidth - node.clientWidth,
      }
    }, description)
    const actual = await snapshot.jsonValue()
    await snapshot.dispose()
    assert.equal(actual.font, '14px')
    assert.equal(actual.lineHeight, '22px')
    assert.equal(actual.imageHeight, 40)
    assert.equal(actual.padding, '24px 16px')
    assert.ok(actual.imageVisible)
    assert.ok(actual.overflow <= 1)
    assert.ok(
      getContrastRatio(parseRgb(actual.color), parseRgb(actual.background)) >=
        4.5,
      `空状态文字对比度：${JSON.stringify(actual)}`
    )
    return actual
  }
  return [
    ...createEmptyFeedbackScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir, path }),
    ...['light', 'dark'].map((themeMode) => ({
      name: `empty-states-mobile-${themeMode}`,
      path: '/m/boss/tasks',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      workflowTaskFixtures: [],
      hasTouch: true,
      themeMode,
      viewport: { width: 390, height: 844 },
      verify: async (page) => {
        await page.getByTestId('mobile-role-nav-tasks').click()
        const todo = await inspectEmpty(page, '当前筛选下暂无任务')
        await page
          .getByLabel('任务状态', { exact: true })
          .getByText('已办', { exact: true })
          .click()
        assert.deepEqual(await inspectEmpty(page, '暂无已办任务'), todo)
        await openMobileTaskView(page, '风险')
        const risk = await inspectEmpty(page, '暂无风险任务')
        assert.equal(risk.color, todo.color)
        assert.equal(
          await page.locator('.mobile-role-message-section--warning').count(),
          0
        )
        await page.screenshot({
          path: path.join(outputDir, `empty-risk-${themeMode}.png`),
        })
        await page
          .getByRole('group', { name: '风险类别', exact: true })
          .getByRole('button', { name: /^超时，/ })
          .click()
        await inspectEmpty(page, '暂无超时任务')
        await page.getByTestId('mobile-role-nav-progress').click()
        await page.getByTestId('mobile-progress-panel').getByRole('tab', { name: '订单交付', exact: true }).click()
        await inspectEmpty(page, '当前范围暂无记录')
        for (const width of [320, 430]) {
          await page.setViewportSize({ width, height: 844 })
          await inspectEmpty(page, '当前范围暂无记录')
          await assertNoHorizontalOverflow(
            page,
            `empty-mobile-${themeMode}-${width}`
          )
        }
        await page.getByTestId('mobile-role-nav-tasks').click()
        await page
          .getByLabel('任务状态', { exact: true })
          .getByText('待办', { exact: true })
          .click()
        let fail = true
        await page.route('**/rpc/workflow', async (route) => {
          const body = route.request().postDataJSON()
          if (!fail || body.method !== 'list_role_tasks') {
            return route.fallback()
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { code: RpcErrorCode.INTERNAL, message: '模拟读取失败' },
            }),
          })
        })
        await submitMobileListSearch(page, page.getByRole('searchbox', { name: '搜索任务编号、订单、产品、物料或款号' }), '错误恢复样例')
        await page
          .getByRole('alert')
          .filter({ hasText: /模拟读取失败|搜索失败/u })
          .waitFor()
        assert.equal(
          await mobileSearchPage(page).getByText('没有找到符合条件的记录', { exact: true }).count(),
          0,
          '读取失败不能同时显示空结果'
        )
        fail = false
        await page
          .getByRole('button', { name: '重试', exact: true })
          .click()
        await inspectEmpty(page, '没有找到符合条件的记录')
      },
    })),
    {
      name: 'empty-states-desktop',
      path: '/erp/business-dashboard',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      workflowTaskFixtures: [],
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const orders = await inspectEmpty(page, '当前范围暂无记录')
        await page.getByRole('tab', { name: '生产执行', exact: true }).click()
        assert.deepEqual(await inspectEmpty(page, '当前范围暂无记录'), orders)
        await assertNoHorizontalOverflow(page, 'empty-desktop-progress')
        await page.screenshot({
          path: path.join(outputDir, 'empty-desktop.png'),
        })
      },
    },
  ]
}
