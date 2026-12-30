import { chooseUIDesignMode, chooseUIDesignReading } from './devUIDesignNavigation.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'
import { DESIGN_TASKS, WORK_CENTER_DESIGN_TOPICS } from '../../src/dev-workbench/config/devWorkCenterDesign.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'

export function createDevWorkCenterDesignScenarios({ assert, assertNoHorizontalOverflow }) {
  const businessRequests = new WeakMap()
  const watchBusinessRequests = async (page) => {
    const requests = []
    businessRequests.set(page, requests)
    page.on('request', (request) => {
      if (/\/(?:rpc|jsonrpc)(?:\/|\?|$)/u.test(request.url())) requests.push(new URL(request.url()).pathname)
    })
  }
  return [
    {
      name: 'dev-ui-design-work-center-explanations',
      path: '/__dev/ui-design?view=specification&topic=task-cards',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: watchBusinessRequests,
      verify: async (page) => {
        const guide = page.getByRole('region', { name: '工作中心界面说明', exact: true })
        await guide.waitFor()
        const headerTabs = page.locator('.erp-dev-ui-design-header').getByRole('tablist').getByRole('tab')
        assert.deepEqual(await headerTabs.allTextContents(), ['组件样例', '设计规范', '可交互设计'])
        assert.equal(await page.getByRole('tab', { name: '字段图解', exact: true }).count(), 0)
        assert.equal(await page.locator('iframe').count(), 0)
        const topics = page.getByLabel('工作中心主题', { exact: true })
        const labels = ['任务卡片', '办理信息', '进度数字', '流程跟踪', '异常', '办理结果', '待办日历', '岗位与换端']
        assert.equal(labels.length, WORK_CENTER_DESIGN_TOPICS.length)
        for (const [index, topic] of WORK_CENTER_DESIGN_TOPICS.entries()) {
          await topics.getByText(labels[index], { exact: true }).click()
          await guide.getByRole('heading', { name: topic.title, exact: true }).waitFor()
          await guide.locator(`[data-design-point="${topic.points[0].key}"].is-selected`).first().waitFor()
          const preview = guide.getByRole('figure', { name: '界面信息示意' })
          const explanation = guide.getByRole('complementary', { name: '当前界面解释' })
          const usage = page.getByRole('group', { name: '适用范围与核对入口' })
          await usage.getByText('ERP 业务 · 讲解示意', { exact: true }).waitFor()
          if (topic.key === 'work-progress') {
            const destination = new URL(await usage.getByRole('link').getAttribute('href'), page.url())
            assert.equal(destination.searchParams.get('erp'), '/erp/business-dashboard')
            await explanation.getByText(/独立的状态列/u).waitFor()
            assert.doesNotMatch(await explanation.innerText(), /手机顶部/u)
            const order = preview.locator('section').filter({ hasText: '订单交付' })
            const production = preview.locator('section').filter({ hasText: '生产执行' })
            for (const text of ['订购 1000 只', '已出 720 只', '待交 280 只', '明细交齐 66.7%', '关联待核对']) {
              await order.getByText(text, { exact: true }).waitFor()
            }
            assert.equal(await order.getByRole('progressbar').count(), 2, '缺少条数或关联待核对时不画比例')
            assert.equal(await order.getByRole('progressbar', { name: '实际出货比例' }).getAttribute('aria-valuenow'), '72')
            assert.equal(await production.getByRole('progressbar', { name: '有效完工比例' }).getAttribute('aria-valuenow'), '80')
            await production.getByText('当前工序 · 车缝', { exact: true }).waitFor()
            const codes = preview.locator('.erp-business-copy-field__text')
            const lines = await codes.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight)))
            assert(lines.length >= 4 && lines.every((n) => n <= 1.1), `单号应完整单行可读 ${lines}`)
          }
          if (topic.key === 'mobile-entry') {
            assert.deepEqual(await preview.locator('.erp-wc-profile-row').evaluateAll((rows) =>
              rows.map((row) => row.firstElementChild?.textContent || row.textContent)
            ), ['任务查看范围', '登录手机号', '修改密码', '登录设备', '显示设置', '隐私与使用规则', '关于系统', '切换至电脑版', '退出登录'])
          }
          if (topic.key === 'work-tracking') {
            const flow = preview.locator('[data-design-point="flow"]')
            assert.deepEqual(await flow.locator('ol li').allTextContents(), ['出货财务审批 · 已完成', '财务放行 · 已完成'])
            await flow.getByText('本次流程 · 出货财务放行 · 正常结束', { exact: true }).waitFor()
            await flow.getByText('相关工作 · 待办 1 · 受阻 0 · 已处理 0', { exact: true }).waitFor()
            await flow.getByText('当前账号可见', { exact: true }).waitFor()
            await flow.getByText('发货办理 · 业务 · 未指派', { exact: true }).waitFor()
          }
          assert.equal(await explanation.getByRole('heading', { level: 3 }).count(), 1)
          assert.equal(await preview.locator('input:not([type="radio"]), textarea, select').count(), 0, '说明不另造一张表单')
          for (const [index, point] of topic.points.entries()) {
            const name = `${index + 1} ${point.title}`
            await preview.getByRole('button', { name, exact: true }).click()
            await explanation.getByRole('heading', { name, exact: true }).waitFor()
            await explanation.getByText(point.shows, { exact: true }).waitFor()
            await explanation.getByText(point.when, { exact: true }).waitFor()
            await chooseUIDesignReading(page, '设计依据')
            await explanation.getByText(point.why, { exact: true }).waitFor()
            assert.equal(await explanation.getByText(point.shows, { exact: true }).count(), 0)
            await chooseUIDesignReading(page, '设计说明')
            await explanation.getByText(point.shows, { exact: true }).waitFor()
          }
          await explanation.getByRole('button').first().click()
          await preview.locator(`[data-design-point="${topic.points[0].key}"].is-selected`).first().waitFor()
          if (topic.devices.length > 1) {
            await guide.getByText('手机版', { exact: true }).click()
            await guide.locator('.erp-wc-figure.is-mobile').waitFor()
            await assertNoHorizontalOverflow(page, `${topic.key}-mobile`)
            if (topic.key === 'work-tracking') {
              const footer = preview.locator('[data-design-point="footer"]')
              const scroll = preview.getByRole('region', { name: '流程进度与记录' })
              const refresh = footer.getByRole('button', { name: '刷新进度' })
              const before = await refresh.boundingBox()
              assert(before.height >= 44)
              assert(await scroll.evaluate((node) => { node.scrollTop = node.scrollHeight; return node.scrollTop > 0 }))
              assert.equal((await refresh.boundingBox()).y, before.y)
              await refresh.click()
              await footer.getByText('示例进度已刷新 1 次').waitFor()
              await preview.getByRole('button', { name: '返回列表' }).click()
              await preview.getByRole('button', { name: /出货资料核对与发货安排/u }).click()
              const access = preview.getByLabel('当前任务权限', { exact: true })
              await access.getByText('可办理', { exact: true }).waitFor()
              const action = footer.getByRole('button', { name: /^去处理/u })
              await scroll.evaluate((node) => { node.scrollTop = 78 })
              const savedTop = await scroll.evaluate((node) => node.scrollTop)
              assert(savedTop > 0)
              await action.click()
              await preview.getByRole('button', { name: '返回流程' }).click()
              assert(await action.evaluate((node) => document.activeElement === node))
              assert.equal(await scroll.evaluate((node) => node.scrollTop), savedTop)
              await access.getByText('仅查看', { exact: true }).click()
              await footer.getByRole('button', { name: '查看任务' }).waitFor()
              assert.equal(await action.count(), 0)
              await preview.getByRole('button', { name: '返回列表' }).click()
              const selected = preview.getByRole('button', { name: /出货资料核对与发货安排/u })
              assert.equal(await selected.getAttribute('aria-current'), 'true')
              await selected.click()
              await preview.getByText('从任务进入', { exact: true }).click()
              await preview.getByRole('button', { name: '返回任务' }).click()
              await preview.getByText('来源任务 · 待处理', { exact: true }).waitFor()
              await preview.getByText('出货资料核对与发货安排 · DEMO-LC-002', { exact: true }).filter({ visible: true }).waitFor()
              const reopen = preview.getByRole('button', { name: '查看流程详情', exact: true })
              assert(await reopen.evaluate((node) => document.activeElement === node))
              await reopen.press('Enter')
              await scroll.waitFor()
              assert(await preview.getByRole('button', { name: '返回任务' }).evaluate((node) => document.activeElement === node))
              await access.getByText('仅摘要', { exact: true }).click()
              assert.equal(await footer.getByRole('button').count(), 2, '手机仅摘要时只保留刷新和图解标注')
              assert.equal((await refresh.boundingBox()).width, before.width)
            }
            if (topic.key === 'task-cards') {
              const common = DESIGN_TASKS.filter((task) => task.group === 'common')
              assert.equal(await guide.locator('[data-design-task-case]').count(), 5)
              assert.deepEqual(await guide.locator('.erp-wc-task-title').allTextContents(), common.map((task) => task.task_name))
              const noObject = guide.locator('[data-design-task-case="task"]')
              await noObject.getByText('未关联产品／物料', { exact: true }).waitFor()
              assert.match(await noObject.locator('.erp-wc-card-footer').innerText(), /财务 · 未指定办理人/u)
              await noObject.getByText('未设置截止', { exact: true }).waitFor()
              assert.equal(await noObject.locator('.erp-task-identity__code').count(), 0)
              const boxes = await guide.locator('.erp-wc-task-card').evaluateAll((cards) => cards.map((card) => {
                const rect = card.getBoundingClientRect()
                const offset = (selector) => card.querySelector(selector).getBoundingClientRect().top - rect.top
                return { height: rect.height, imageSize: card.querySelector('.erp-business-image-thumbnail').getBoundingClientRect().width, association: card.querySelector('.erp-task-identity__card-body').getBoundingClientRect().height, source: offset('.erp-wc-source'), footer: offset('.erp-wc-card-footer') }
              }))
              for (const key of ['height', 'source', 'footer']) assert(Math.max(...boxes.map((box) => box[key])) - Math.min(...boxes.map((box) => box[key])) <= 1, `控制台 ${key} 保持一致：${JSON.stringify(boxes)}`)
              assert(boxes.every((box) => box.association >= 64 && box.imageSize === 64))
              await guide.locator('[data-design-task-case="multi"]').getByRole('button', { name: '查看3 款产品', exact: true }).click()
              const dialog = page.getByRole('dialog', { name: '关联产品', exact: true })
              await dialog.getByText('示例草莓小熊', { exact: true }).waitFor()
              assert.equal(await dialog.locator('.erp-task-identity__row').count(), 3)
              await assertTaskCopy(page, dialog.getByRole('button', { name: '复制产品编号', exact: true }).first(), 'DEMO-CP-001')
              await page.waitForFunction(() => document.activeElement?.closest('.ant-modal-wrap')?.querySelector('.erp-task-linked-items-modal'), null, { timeout: 5000 })
              await page.keyboard.press('Escape')
              await dialog.waitFor({ state: 'hidden' })
              await guide.getByText('异常与缺值', { exact: true }).click()
              await guide.locator('[data-design-task-case="blocked"]').getByText('产品编号未填写', { exact: true }).waitFor()
              await guide.locator('[data-design-task-case="customer"]').getByText('产品名称未填写', { exact: true }).waitFor()
              assert.match(await guide.locator('[data-design-task-case="customer"]').innerText(), /已指定办理人/u)
              assert.equal(await guide.locator('[data-design-task-case="unavailable"]').getByText('关联单据已不可用', { exact: true }).count(), 1)
              const ended = guide.locator('[data-design-task-case="ended-undated"]')
              await ended.getByText('结束时间未记录', { exact: true }).waitFor()
              assert.equal(await ended.locator('time, .erp-task-timing__row--danger').count(), 0)
              await guide.locator('[data-design-task-case="invalid-date"]').getByText('时间待核对', { exact: true }).waitFor()
              const colors = await guide.evaluate((node) => ({ danger: getComputedStyle(node.querySelector('.erp-wc-danger')).color, normal: getComputedStyle(node.querySelector('.erp-wc-secondary')).color }))
              assert.notEqual(colors.danger, colors.normal)
              await guide.getByText('常规条目', { exact: true }).click()
            }
            if (topic.key === 'work-progress') {
              await usage.getByRole('link', { name: '预览手机岗位' }).waitFor()
              await explanation.getByText(/手机顶部/u).waitFor()
              assert.doesNotMatch(await explanation.innerText(), /独立的状态列/u)
              const missing = guide.locator('.erp-wc-progress-card').last()
              for (const label of ['未关联产品／物料', '单据编号未提供', '未定交期', '关联待核对', '业务负责人未提供']) await missing.getByText(label, { exact: true }).waitFor()
              assert.match(await missing.locator('.erp-progress-customer').innerText(), /^客户未填写/u)
              const gaps = await guide.locator('.erp-wc-progress-card').evaluateAll((cards) => cards.map((card) => card.querySelector('.mobile-progress-task-entry').getBoundingClientRect().top - card.querySelector('.erp-progress-delivery').getBoundingClientRect().bottom))
              assert(gaps.every((gap) => gap >= 0 && gap <= 4.5), `控制台使用同一紧凑间距：${JSON.stringify(gaps)}`)
            }
            await guide.getByText('电脑版', { exact: true }).click()
            await page.locator('[data-design-device="desktop"]').waitFor()
          }
          await assertNoHorizontalOverflow(page, topic.key)
        }
        await page.getByRole('navigation', { name: '设计阅读目录' }).getByRole('button', { name: '工作中心', exact: true }).click()
        await guide.getByText('手机版', { exact: true }).click()
        await guide.getByRole('figure').getByRole('button', { name: '2 产品、编号和关联数量怎样读？', exact: true }).click()
        await guide.getByRole('complementary', { name: '当前界面解释' }).getByRole('button').first().click()
        await page.goto(new URL('/__dev/ui-design?page=controls&control=mobile-picker', page.url()).href)
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const trigger = stage.getByRole('button', { name: /^任务查看范围/u })
        await trigger.click()
        const picker = page.getByRole('dialog', { name: '任务查看范围' })
        await picker.getByRole('button', { name: '仓库' }).click()
        await picker.waitFor({ state: 'hidden' })
        await trigger.getByText('仓库').waitFor()
        await trigger.click()
        await picker.getByRole('button', { name: '仓库', pressed: true }).waitFor()
        await picker.getByRole('button', { name: '关闭' }).click()
        await picker.waitFor({ state: 'hidden' })
        await trigger.getByText('仓库').waitFor()
        assert.deepEqual(businessRequests.get(page), [], '初始加载、切换、岗位单选样例和关联清单不请求业务数据')
      },
    },
    {
      name: 'dev-ui-design-work-center-reading',
      path: '/__dev/ui-design?page=mobile-tasks&view=specification&topic=task-cards',
      viewport: { width: 1440, height: 1000 },
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
      beforeNavigate: watchBusinessRequests,
      verify: async (page) => {
        const guide = page.getByRole('region', { name: '工作中心界面说明', exact: true })
        await guide.waitFor()
        const taskGroup = guide.getByRole('group', { name: '任务样例分组', exact: true })
        await taskGroup.getByRole('button', { name: '异常与缺值', exact: true }).click()
        await taskGroup.getByRole('button', { name: '异常与缺值', exact: true, pressed: true }).waitFor()
        await guide.locator('[data-design-task-case="blocked"]').waitFor()
        await taskGroup.getByRole('button', { name: '常规条目', exact: true }).click()
        await taskGroup.getByRole('button', { name: '常规条目', exact: true, pressed: true }).waitFor()
        await guide.locator('[data-design-task-case="blocked"]').waitFor({ state: 'detached' })
        const explanation = guide.getByRole('complementary', { name: '当前界面解释' })
        await explanation.getByRole('button', { name: '4 任务状态、受阻原因和期限怎样区分？', exact: true }).click()
        await page.reload()
        await guide.locator('[data-design-point="attention"].is-selected').first().waitFor()
        await page.waitForURL((url) => url.searchParams.get('page') === 'mobile-tasks' && url.searchParams.get('point') === 'attention')
        await explanation.getByRole('button').first().click()
        await page.goBack()
        await guide.locator('[data-design-point="attention"].is-selected').first().waitFor()
        await page.goForward()
        await guide.locator('[data-design-point="identity"].is-selected').first().waitFor()
        await chooseUIDesignReading(page, '设计依据')
        await page.getByRole('region', { name: '设计依据', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('page'), 'mobile-tasks', '依据阅读保留原设备上下文')
        await page.goBack()
        await guide.waitFor()
        assert.equal(await guide.getAttribute('data-design-device'), 'mobile')
        await page.getByRole('tab', { name: '可交互设计', exact: true }).click()
        await page.getByLabel('设计预览界面', { exact: true }).getByRole('radio', { name: '手机版', exact: true, checked: true }).waitFor({ state: 'attached' })
        await page.frameLocator('iframe.erp-dev-erp-design-frame').getByTestId('mobile-role-nav-tasks').waitFor()
        await chooseUIDesignMode(page, '桌面 ERP')
        await chooseUIDesignReading(page, '设计说明')
        await page.getByRole('navigation', { name: '设计阅读目录' }).getByRole('button', { name: '工作中心', exact: true }).click()
        await guide.getByText('手机版', { exact: true }).click()
        await guide.locator('.erp-wc-figure.is-mobile').waitFor()
        const header = '[aria-label="设计与组件视图"]'
        const titles = await page.locator(header).getByRole('tab').allTextContents()
        for (const name of ['可交互设计', '设计规范']) {
          const index = titles.indexOf(name)
          assert(index >= 0, `页头应提供「${name}」页签`)
          await verifyMobileNavigationMotion(page, assert, header, index)
          await page.getByRole('tab', { name, exact: true, selected: true }).waitFor()
        }
        await guide.waitFor()
        assert.equal(await guide.getAttribute('data-design-device'), 'mobile')
        await guide.locator('[data-design-point="identity"].is-selected').first().waitFor()
        await assertNoHorizontalOverflow(page, '界面说明恢复阅读')
        const usage = page.getByRole('group', { name: '适用范围与核对入口' })
        const frame = page.frameLocator('iframe.erp-dev-erp-design-frame')
        await page.getByLabel('工作中心主题', { exact: true }).getByText('进度数字', { exact: true }).click()
        await guide.getByText('电脑版', { exact: true }).click()
        const board = usage.getByRole('link', { name: '预览交付进度' })
        await board.click()
        const delivery = frame.getByRole('table', { name: '订单交付紧凑总览' }).getByRole('columnheader', { name: '交付进度 按待交量', exact: true })
        assert.match(await delivery.innerText({ timeout: 12000 }), /交付进度/u)
        await frame.getByRole('tab', { name: '生产进度', exact: true }).click()
        await frame.getByRole('columnheader', { name: /有效完工 \/ 计划/u }).waitFor()
        await page.goBack()
        await frame.getByRole('tab', { name: '订单交付', selected: true }).waitFor({ timeout: 6000 })
        await page.goBack()
        await board.waitFor({ timeout: 6000 })
        assert.equal(await guide.getAttribute('data-design-device'), 'desktop')
        await guide.getByText('手机版', { exact: true }).click()
        const phone = usage.getByRole('link', { name: '预览手机岗位' })
        await phone.click()
        await frame.getByTestId('mobile-role-nav-tasks').waitFor()
        await frame.getByTestId('mobile-role-nav-progress').click({ timeout: 8000 })
        const progress = frame.getByLabel('手机交付进度', { exact: true })
        await progress.waitFor({ timeout: 8000 })
        await progress.getByRole('tab', { name: '生产进度', exact: true }).click()
        await progress.getByRole('tab', { name: '生产进度', exact: true, selected: true }).waitFor()
        await page.goBack()
        await phone.waitFor()
        assert.equal(await guide.getAttribute('data-design-device'), 'mobile')
        assert.deepEqual(businessRequests.get(page), [], '刷新与前进后退不请求业务数据')
      },
    },
  ]
}
