import { mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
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
        await page.getByTestId('mobile-role-nav-messages').click()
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
    {
      name: 'dev-ui-design-pressure-controls-desktop',
      path: '/__dev/ui-design?page=workbench',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
        await frame.locator('#sidebar').getByRole('button', { name: '测试验证', exact: true }).click()
        await frame.locator('#sidebar').getByRole('button', { name: '测试执行', exact: true }).click()
        await frame.getByRole('tab', { name: '专项检查', exact: true }).click()
        await frame.getByRole('button', { name: '压力测试示例', exact: true }).click()
        const load = frame.getByRole('combobox', { name: '负载档位示意' })
        await chooseSelectOption(load, 'capacity')
        assert.equal(await frame.locator('[data-action="dev-pressure-preview"]').count(), 1)
        await frame.getByText('尚未演示压力报告', { exact: true }).waitFor()
        await frame.getByRole('button', { name: '运行压测演示', exact: true }).click()
        await frame.getByText('容量样例', { exact: false }).waitFor()
        await chooseSelectOption(load, 'quick')
        await frame.getByRole('button', { name: '运行压测演示', exact: true }).click()
        await frame.getByText('短档样例', { exact: false }).waitFor()
        await assertNoHorizontalOverflow(page, '压测原型单一执行入口')
      },
    },
    {
      name: 'dev-ui-design-workbench',
      path: '/__dev/ui-design?page=workbench',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
        await frame
          .getByRole('heading', { name: '总览', level: 1, exact: true })
          .waitFor()
        assert.equal(
          await frame.locator('#topbar .crumb').count(),
          0,
          '效能工作台内容区拥有主标题时，顶栏不应重复当前页面名称'
        )
        const table = frame.getByRole('table', { name: '开发工具对照' })
        await table.waitFor()
        for (const title of ['客户配置', '数据库迁移', '版本发布', '安全与恢复']) {
          assert.equal(await table.getByRole('button', { name: title, exact: true }).count(), 1)
        }
        await table
          .getByRole('button', { name: '置顶质量门禁', exact: true })
          .click()
        await frame.getByRole('tab', { name: '常用工具', exact: true }).click()
        assert.equal(await table.locator('tbody tr').count(), 1)
        await table
          .getByRole('button', { name: '质量门禁', exact: true })
          .click()
        await frame
          .getByRole('dialog', { name: '质量门禁 · 证据详情' })
          .waitFor()
        await page.keyboard.press('Escape')
        assert.equal(await frame.locator(':focus').textContent(), '质量门禁')
        await table
          .getByRole('button', { name: '取消置顶质量门禁', exact: true })
          .click()
        await frame.getByText('没有匹配的工具', { exact: true }).waitFor()
        await frame.getByRole('tab', { name: '使用指南', exact: true }).click()
        await frame.getByRole('table', { name: '开发工具使用指南' }).waitFor()
        await frame.getByRole('tab', { name: '全部工具', exact: true }).click()
        await frame
          .getByRole('textbox', { name: '搜索工作台条目' })
          .fill('不存在的条目')
        await frame.getByRole('textbox', { name: '搜索工作台条目' }).press('Enter')
        await frame.getByText('没有匹配的工具', { exact: true }).waitFor()
        await frame
          .getByRole('button', { name: '清除筛选', exact: true })
          .click()
        await table
          .getByRole('button', { name: '权限关系', exact: true })
          .waitFor()
        await table.getByRole('button', { name: '业务链路', exact: true }).click()
        const observation = frame.locator('[data-dev-flow-preview]')
        await observation.getByRole('tab', { name: '实例跟踪' }).click()
        await observation.getByText('输入示例单号，定位关联任务。', { exact: true }).waitFor()
        await observation.getByRole('button', { name: '定位', exact: true }).click()
        await observation.getByRole('heading', { name: '异常分支 · 外发裁片' }).waitFor()
        await observation.getByRole('textbox', { name: '示例来源单号' }).fill('missing')
        await observation.getByRole('button', { name: '定位', exact: true }).click()
        assert.equal(await observation.locator('[data-flow-example]').isVisible(), false)
        await observation.locator('summary').filter({ hasText: '导出' }).click()
        await observation.getByRole('button', { name: '客户校对稿', exact: true }).click()
        await observation.getByRole('status').waitFor()
        await page.keyboard.press('Escape')
        await table.getByRole('button', { name: '业务规则', exact: true }).click()
        const rules = frame.locator('[data-dev-rule-preview]')
        const stateGraph = rules.getByRole('group', { name: '完整状态图示', exact: true })
        await stateGraph.waitFor()
        assert.equal(await rules.getByRole('group', { name: '状态转换筛选示例', exact: true }).count(), 0)
        assert.equal(await stateGraph.locator('.dev-rule-preview-edge').count(), 3)
        assert.equal(await rules.locator('[data-rule-panel="all"] section li').count(), 3)
        await page.keyboard.press('Escape')
        await table.getByRole('button', { name: '测试数据', exact: true }).click()
        await frame.getByRole('img', { name: '样例复用判断' }).waitFor()
        await frame.getByRole('img', { name: '样例模块依赖' }).waitFor()
        await page.keyboard.press('Escape')
        await table.getByRole('button', { name: '质量门禁', exact: true }).click()
        await frame.getByRole('img', { name: '样例阶段依赖' }).waitFor()
        await frame.getByRole('img', { name: '样例完整 Job 关系' }).waitFor()
        assert.equal(await frame.getByRole('heading', { name: /Job 依赖图/u }).isVisible(), true)
        await page.keyboard.press('Escape')
        const sidebar = frame.locator('#sidebar')
        await sidebar
          .getByRole('button', { name: '交付运维', exact: true })
          .click()
        for (const task of [
          { tool: '客户配置', expected: ['试跑与发布'] },
          { tool: '数据库迁移', expand: true, expected: ['运行检查'] },
          { tool: '版本发布', expand: true, expected: ['发布检查'] },
          { tool: '安全与恢复', expand: true, expected: ['安全核验', '恢复演练', '备份记录', '应急指引'] },
        ]) {
          await sidebar.getByRole('button', { name: task.tool, exact: true }).click()
          await frame.getByRole('heading', { name: task.tool, level: 1, exact: true }).waitFor()
          const taskTable = frame.getByRole('table', { name: '正式交付页面任务', exact: true })
          if (task.expand) {
            assert.equal(await taskTable.isVisible(), false, `${task.tool}任务说明默认收起`)
            await frame.locator('details:has(> table[aria-label="正式交付页面任务"]) > summary').click()
          }
          for (const label of task.expected) await taskTable.getByRole('rowheader', { name: label, exact: true }).waitFor()
        }
        await sidebar.getByRole('button', { name: '版本发布', exact: true }).click()
        assert.ok(
          await frame.getByRole('button', { name: '核对并准备' }).isDisabled()
        )
        await frame
          .locator('.dev-design-settings > summary')
          .filter({ hasText: '其他操作说明' })
          .click()
        const lockFlowTrigger = frame.getByRole('button', {
          name: '查看 Git 索引锁流程',
          exact: true,
        })
        await lockFlowTrigger.click()
        const lockFlowDialog = frame.getByRole('dialog', {
          name: 'Git 索引锁恢复流程',
          exact: true,
        })
        await lockFlowDialog.waitFor()
        await lockFlowDialog
          .getByRole('img', {
            name: 'Git index.lock 检查与恢复流程',
            exact: true,
          })
          .waitFor()
        await lockFlowDialog
          .getByText('owner 已结束且现场稳定？', { exact: true })
          .waitFor()
        await lockFlowDialog
          .getByRole('button', { name: '返回版本发布', exact: true })
          .click()
        await lockFlowDialog.waitFor({ state: 'hidden' })
        assert.equal(
          await frame.locator(':focus').getAttribute('data-action'),
          'dev-lock-flow'
        )
        await sidebar.getByRole('button', { name: '交付运维', exact: true }).click()
        const deliveryTabs = frame.getByRole('tablist', { name: '交付运维视图' })
        await deliveryTabs.getByRole('tab', { name: '环境证据', exact: true }).click()
        await frame.getByRole('table', { name: '环境证据样例' }).waitFor()
        const tabs = await deliveryTabs.elementHandle()
        const motion = tabs.evaluate(async (node) => {
          const samples = []
          const start = performance.now()
          while (performance.now() - start < 500) {
            await new Promise(requestAnimationFrame)
            const rect = node.getBoundingClientRect()
            samples.push({
              left: parseFloat(getComputedStyle(node, '::before').left),
              width: rect.width,
              height: rect.height,
              connected: node.isConnected,
            })
          }
          return samples
        })
        await deliveryTabs
          .getByRole('tab', { name: '交付任务', exact: true })
          .click()
        const samples = await motion
        const first = samples[0]
        const last = samples.at(-1)
        assert.ok(
          samples.every(
            (sample) =>
              sample.connected &&
              sample.width === first.width &&
              sample.height === first.height
          )
        )
        assert.ok(
          samples.some(
            (sample) =>
              sample.left > Math.min(first.left, last.left) + 1 &&
              sample.left < Math.max(first.left, last.left) - 1
          ),
          '滑块应经过真实中间位置'
        )
        assert.ok(
          await tabs.evaluate((node) => node.isConnected),
          '切换保留同一条页签'
        )
        await page.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(
          await tabs.evaluate(
            (node) => getComputedStyle(node, '::before').transitionProperty
          ),
          'none'
        )
        await deliveryTabs
          .getByRole('tab', { name: '交付任务', exact: true })
          .press('End')
        assert.equal(
          await deliveryTabs
            .getByRole('tab', { name: '环境证据', exact: true })
            .getAttribute('aria-selected'),
          'true'
        )
        await deliveryTabs
          .getByRole('tab', { name: '环境证据', exact: true })
          .press('ArrowLeft')
        assert.equal(
          await deliveryTabs
            .getByRole('tab', { name: '交付任务', exact: true })
            .getAttribute('aria-selected'),
          'true'
        )
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await sidebar
          .getByRole('button', { name: '测试验证', exact: true })
          .click()
        assert.equal(await frame.getByRole('button', { name: '开始验证', exact: true }).count(), 0)
        await sidebar.getByRole('button', { name: '测试执行', exact: true }).click()
        await frame.getByRole('tab', { name: '专项检查', exact: true }).click()
        await frame.getByRole('button', { name: '固定专项示例', exact: true }).click()
        await frame
          .getByRole('button', { name: '演示本轮验证', exact: true })
          .click()
        await frame.getByText('样例检查已完成；固定版本 CI 单独核对。', { exact: true }).waitFor()
        await frame.getByRole('tab', { name: '结果与证据', exact: true }).click()
        await frame.getByRole('button', { name: '覆盖报告示例', exact: true }).click()
        const coverageReport = frame.getByRole('table', { name: '覆盖报告关键结果样例', exact: true })
        await coverageReport.waitFor()
        assert.equal(await coverageReport.getByRole('cell', { name: '未采集', exact: true }).count(), 2, '验证演示不替代覆盖报告采集结果')
        await sidebar
          .getByRole('button', { name: '数据库迁移', exact: true })
          .click()
        assert.ok(
          await frame.getByRole('button', { name: '核对并准备' }).isDisabled()
        )
        await frame
          .getByRole('button', { name: '核对交付条件', exact: true })
          .click()
        await frame
          .getByRole('dialog', { name: '核对交付条件 · 演示' })
          .waitFor()
        await frame
          .getByRole('button', { name: '确认样例条件齐备', exact: true })
          .click()
        await frame.getByRole('button', { name: '核对并准备' }).click()
        await frame
          .getByRole('dialog', { name: '核对数据库迁移计划' })
          .waitFor()
        await frame.getByRole('button', { name: '取消', exact: true }).click()
        assert.equal(
          await frame.getByRole('button', { name: '读取演示结果' }).count(),
          0
        )
        await frame.getByRole('button', { name: '核对并准备' }).click()
        await frame
          .getByRole('button', { name: '确认演示', exact: true })
          .click()
        assert.ok(
          await frame.getByRole('button', { name: '核对并准备' }).isDisabled()
        )
        await sidebar
          .getByRole('button', { name: '安全与恢复', exact: true })
          .click()
        await frame.getByRole('button', { name: '读取演示结果' }).waitFor()
        await frame
          .locator('.dev-design-settings > summary')
          .filter({ hasText: '演示设置与边界' })
          .click()
        await chooseSelectOption(frame
          .getByRole('combobox', { name: '工作台状态预览' }), 'error')
        await frame.getByRole('alert').waitFor()
        assert.equal(
          await frame.getByText('当前范围暂无记录', { exact: true }).count(),
          0
        )
        await frame.getByRole('button', { name: '读取演示结果' }).waitFor()
        await frame
          .getByRole('button', { name: '重新读取', exact: true })
          .click()
        await sidebar.getByRole('button', { name: '总览', exact: true }).click()
        await frame.getByRole('button', { name: '读取演示结果' }).click()
        await frame.getByRole('dialog', { name: '演示操作回执' }).waitFor()
        await frame
          .getByRole('button', { name: '返回工作台', exact: true })
          .click()
        await assertNoHorizontalOverflow(page, 'dev-design-workbench')
        assert.ok(
          await frame
            .locator('body')
            .evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth
            )
        )
        await page.screenshot({
          path: path.join(outputDir, 'dev-ui-workbench.png'),
        })
      },
    },
    {
      name: 'dev-ui-design-purchase-heading',
      path: '/__dev/ui-design',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const frame = page.frameLocator('iframe[title="ERP 最新可交互设计"]')
        await frame
          .getByRole('button', { name: '采购管理', exact: true })
          .click()
        const heading = frame.getByRole('heading', {
          name: '采购订单',
          level: 1,
          exact: true,
        })
        await heading.waitFor()
        assert.equal(await heading.count(), 1)
        assert.equal(
          await frame.locator('#topbar .crumb').count(),
          0,
          '采购交互稿内容区拥有主标题时，顶栏不应重复当前页面名称'
        )
        await page.screenshot({
          path: path.join(outputDir, 'dev-ui-purchase-heading.png'),
        })
      },
    },
  ]
}
