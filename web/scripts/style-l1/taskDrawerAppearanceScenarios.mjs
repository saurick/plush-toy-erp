import { writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import { expectSourceReflow } from './splitDividerAssertions.mjs'
import { openTaskData, returnFromTaskData } from './taskInformationActions.mjs'
import { openERPAppearance } from './themeAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { ERP_ACCENTS } from '../../src/common/theme/erpAppearance.mjs'

async function verifyRuleGraphReflow(page, outputDir, path) {
  await page.goto(new URL('/__dev/business-rules?view=states&flow=source.engineering_material_request', page.url()).href)
  const open = page.getByRole('button', { name: '打开全局搜索', exact: true })
  const graph = page.locator('[data-selected-flow="source.engineering_material_request"] [data-business-flow]')
  const diagram = graph.locator('.erp-markdown-mermaid')
  await waitForMermaidFit(page, diagram)
  await expect(graph.locator('[data-graph-node]')).toHaveCount(4)
  const width = async () => (await graph.boundingBox()).width
  const full = await width()
  await open.click()
  const panel = page.getByRole('dialog', { name: '全局搜索', exact: true })
  const grip = page.getByRole('slider', { name: '调整右侧面板宽度' })
  const input = panel.getByRole('searchbox', { name: '搜索控制台' })
  await input.fill('工程用料')
  const check = async () => {
    await expectSourceReflow(panel)
    await waitForMermaidFit(page, diagram)
    await expect.poll(() => graph.evaluate((node) => {
      const source = node.closest('.app-side-source')
      const edge = source.getBoundingClientRect().right
      const graphBox = node.getBoundingClientRect()
      const tables = source.querySelectorAll('.ant-table-content')
      const controls = source.querySelectorAll('.erp-dev-flow-definition-selector button, .erp-dev-flow-header')
      const nodes = node.querySelectorAll('[data-graph-node]')
      return graphBox.width > 0 && graphBox.right <= edge && nodes.length === 4 && tables.length > 0 &&
        [...tables].every((table) => table.getBoundingClientRect().right <= edge + 1 &&
          (table.scrollWidth <= table.clientWidth || ['auto', 'scroll'].includes(getComputedStyle(table).overflowX))) &&
        [...nodes].every((item) => {
          const box = item.getBoundingClientRect()
          return box.width > 0 && box.left >= graphBox.left - 1 && box.right <= graphBox.right + 1
        }) && [...controls].every((item) => item.getBoundingClientRect().right <= edge + 1)
    })).toBe(true)
    await expect(open).toBeInViewport()
    await expect(input).toHaveValue('工程用料')
  }
  await check()
  const initial = await width()
  expect(initial).toBeLessThan(full)
  const bar = await grip.boundingBox()
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 60)
  await page.mouse.down()
  try {
    await page.mouse.move(bar.x + bar.width / 2 - 80, bar.y + 60, { steps: 5 })
    await expect.poll(width).toBeCloseTo(initial - 80, 0)
    await check()
    await page.keyboard.press('Escape')
  } finally {
    await page.mouse.up()
  }
  await expect.poll(width).toBeCloseTo(initial, 0)
  await page.screenshot({ path: path.join(outputDir, 'rule-graph-reflow.png') })
  await page.setViewportSize({ width: 1024, height: 900 })
  await check()
  await page.setViewportSize({ width: 900, height: 900 })
  await expect(grip).toHaveCount(0)
  await expect(open).toBeHidden()
  await expect(input).toBeVisible()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await check()
  await input.press('Escape')
  await expect(panel).toBeHidden()
  await expect(open).toBeFocused()
  await expect.poll(width).toBeCloseTo(full, 0)
}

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
          const panel = element.closest('.app-side-content')?.getBoundingClientRect()
          return panel && rect.width > 0 && rect.height > 0 && rect.left >= -1 &&
            Math.abs(rect.right - panel.right) <= 1 && Math.abs(rect.width - panel.width) <= 1 &&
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
          const progressGroups = root.querySelectorAll('section[aria-label="本次流程"], section[aria-label="相关工作"]')
          const meta = [
            ...root.querySelectorAll(
              '.workflow-task-info-facts > div:first-child dd > *'
            ),
          ]
          const marker = '.erp-task-action-drawer__step--active > span'
          const primary = '.app-panel-footer .ant-btn-primary'
          const body = root.querySelector('.app-panel-body')
          return {
            drawerLeft: root.getBoundingClientRect().left,
            drawerRight: root.getBoundingClientRect().right,
            panelRight: root.closest('.app-side-content').getBoundingClientRect().right,
            viewportWidth: innerWidth,
            headerHeight: rect('.app-panel-header').height,
            stepHeight: rect('.erp-task-action-drawer__guide-steps').height,
            cardRadius: style(overview).borderRadius,
            recordRadius: style('.workflow-task-event-trail').borderRadius,
            titleSize: style('.erp-task-action-drawer__task-title').fontSize,
            closeRight: rect('.app-panel-close').right,
            closeWidth: rect('.app-panel-close').width,
            titleLeft: rect('.app-panel-header .erp-task-action-drawer__navigation').left,
            responsibility: meta.map((field) => field.textContent),
            responsibilityGap: meta[1].getBoundingClientRect().left - meta[0].getBoundingClientRect().right,
            markerBackground: style(marker).backgroundColor,
            markerForeground: style(marker).color,
            primaryBackground: style(primary).backgroundColor,
            chainNodes: root.querySelectorAll('.workflow-process-stage__marker').length,
            progress: [...progressGroups].map((group) => [group.getAttribute('aria-label'), group.textContent.trim()]),
            pageBackground: getComputedStyle(body).backgroundColor,
            expectedPageBackground: getComputedStyle(body)
              .getPropertyValue('--erp-surface-bg-soft')
              .trim(),
            bodyOverflow: body.scrollWidth - body.clientWidth,
          }
        })
        const context = `${themeMode}/${key}: ${JSON.stringify(geometry)}`
        assert(geometry.drawerLeft >= -1 && geometry.drawerRight <= geometry.viewportWidth && Math.abs(geometry.drawerRight - geometry.panelRight) <= 1, context)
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
        assert.deepEqual(geometry.progress.map(([title]) => title), ['本次流程'], context)
        assert.match(geometry.progress[0][1], /独立任务，无跨岗位流程/u, context)
        const reading = drawer.getByRole('tablist', { name: '任务查阅', exact: true })
        const readingBox = await reading.boundingBox()
        const widthOfPane = () => drawer.evaluate((node) => node.closest('.app-side-target').offsetWidth)
        const readWidth = await widthOfPane()
        const headerReturn = drawer.locator('.app-panel-close')
        const destination = await headerReturn.getAttribute('aria-label')
        assert.deepEqual(await reading.getByRole('tab').allTextContents(), ['任务追溯', '任务资料'], '无关联能力时没有空入口')
        await openTaskData(page)
        assert.equal(await headerReturn.getAttribute('aria-label'), destination, '切换资料保留原关闭目标')
        assert.equal(await drawer.getByRole('button', { name: '返回任务信息', exact: true }).count(), 0)
        assert.deepEqual(await reading.getByRole('tab').allTextContents(), ['任务追溯', '任务资料'])
        const dataBox = await reading.boundingBox()
        assert.ok(Math.abs(dataBox.y - readingBox.y) <= 1 && Math.abs(dataBox.height - readingBox.height) <= 1, JSON.stringify({ readingBox, dataBox }))
        const noteColor = await drawer.getByText('独立任务，无跨岗位流程', { exact: true }).filter({ visible: true }).evaluate((el) => getComputedStyle(el).color)
        assert(getContrastRatio(parseRgb(noteColor), parseRgb(geometry.pageBackground)) >= 4.5, context)
        await returnFromTaskData(page)
        const readTabs = '.erp-task-action-drawer [aria-label="任务查阅"]'
        await verifyMobileNavigationMotion(page, assert, readTabs, 1)
        await verifyMobileNavigationMotion(page, assert, readTabs, 0, true)
        assert.equal(await widthOfPane(), readWidth)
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
        assert(geometry.bodyOverflow <= 1, context)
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
            '.app-panel-footer .ant-btn-primary'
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
        // 两种分栏用途分别记宽。核对桌面实际占比和往返恢复，单栏下逐帧检查步骤条。
        const layout = page.locator('.app-side-layout[data-split-layout="right"]').filter({ has: drawer })
        const grip = layout.getByRole('slider', { name: '调整右侧面板宽度' })
        const available = (await layout.boundingBox()).width - (await grip.boundingBox()).width
        assert.equal(readWidth, Math.round(available * 0.45))
        const editWidth = Math.round(available * 0.6)
        assert.equal(await widthOfPane(), editWidth)
        const viewport = page.viewportSize()
        await page.setViewportSize({ width: 740, height: 820 })
        await waitForDrawer()
        await verifyMobileNavigationMotion(page, assert, tabs, 0)
        await verifyMobileNavigationMotion(page, assert, tabs, 1, true)
        await page.setViewportSize(viewport)
        await waitForDrawer()
        assert.equal(await widthOfPane(), editWidth)
        await drawer.getByRole('tab', { name: /任务信息/ }).click()
        await expect.poll(widthOfPane).toBe(readWidth)
        await drawer.getByRole('tab', { name: /任务办理/ }).click()
        await expect.poll(widthOfPane).toBe(editWidth)
        await drawer.locator('.app-panel-close').click()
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
      const blockAction = drawer.getByRole('button', { name: '标记任务受阻', exact: true })
      await blockAction.click()
      const collaboration = page.getByRole('dialog', { name: '标记任务受阻', exact: true })
      const submitBlock = collaboration.getByRole('button', { name: '标记受阻', exact: true })
      assert.equal(await submitBlock.isDisabled(), true)
      await collaboration.getByRole('radio', { name: '等材料到货', exact: true }).check()
      assert.equal(await submitBlock.isEnabled(), true)
      await page.keyboard.press('Escape')
      await collaboration.waitFor({ state: 'hidden' })
      await page.waitForFunction((node) => node === document.activeElement, await blockAction.elementHandle())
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
        const body = root.querySelector('.app-panel-body')
        const footer = root
          .querySelector('.app-panel-footer')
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
    {
      ...desktopScenarios[0],
      name: 'task-side-panel',
      workflowTaskFixtures: Array.from({ length: 50 }, (_, i) => ({
        ...fixture,
        id: fixture.id + i,
        task_code: `${fixture.task_code}-${i}`,
        task_name: `${taskName} ${i + 1}`,
      })),
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: `查看${taskName} 50详情`, exact: true })
        await page.evaluate(() => localStorage.setItem('plush_erp_side_panel_left', '360'))
        await trigger.click()
        const host = page.locator('.app-side-layout[data-split-layout=right]')
        const main = host.locator(':scope > .app-side-source')
        const grip = host.getByRole('slider', { name: '调整右侧面板宽度' })
        const panel = page.locator('.app-side-target .erp-task-action-drawer:visible')
        await page.locator('.erp-task-action-drawer:visible').waitFor()
        await expect(panel).toHaveAttribute('aria-modal', 'false')
        await expect(page.locator('.ant-drawer-mask')).toHaveCount(0)
        await expect(main).not.toHaveAttribute('inert', '')
        const original = await panel.elementHandle()
        const start = await panel.boundingBox()
        const handle = await grip.boundingBox()
        const available = (await host.boundingBox()).width - handle.width
        const panelWidth = () => host.locator(':scope > .app-side-target').evaluate((node) => node.offsetWidth)
        assert.equal(await panelWidth(), Math.round(available * 0.45), '任务信息不沿用旧的共用宽度')
        assert.equal(await grip.getAttribute('aria-valuemin'), '480')
        await page.screenshot({ path: path.join(outputDir, 'task-default.png') })
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
        await page.mouse.down()
        await panel.evaluate((element) => {
          const sample = { changes: [], delays: [], last: null }
          sample.move = () => { sample.last = performance.now() }
          sample.observer = new ResizeObserver(() => {
            if (sample.last === null) return
            sample.changes.push(element.getBoundingClientRect().width)
            sample.delays.push(performance.now() - sample.last)
            sample.last = null
          })
          window.addEventListener('pointermove', sample.move, true)
          sample.observer.observe(element)
          window.taskPanelSample = sample
        })
        // 先按帧投递，区别持续拖动与驱动同一帧内批量投递的事件。
        for (let step = 1; step <= 60; step++) {
          await page.mouse.move(handle.x + handle.width / 2 + step * 3, handle.y + handle.height / 2)
          await page.evaluate(() => new Promise(requestAnimationFrame))
        }
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(start.width - 180, 0)
        const paced = await page.evaluate(() => {
          const { changes, delays } = window.taskPanelSample
          return { changes: changes.splice(0), delays: delays.splice(0) }
        })
        await page.mouse.move(handle.x + handle.width / 2 - 180, handle.y + handle.height / 2, { steps: 60 })
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(start.width + 180, 0)
        const report = await page.evaluate(() => {
          const { changes, delays, move, observer } = window.taskPanelSample
          window.removeEventListener('pointermove', move, true)
          observer.disconnect()
          delete window.taskPanelSample
          return { changes, delays }
        })
        await page.mouse.up()
        await writeFile(path.join(outputDir, 'panel-drag.json'), JSON.stringify({ paced, burst: report }))
        assert(paced.changes.length >= 55, '按帧拖动时持续调宽')
        assert(paced.changes.every((width, i) => !i || width < paced.changes[i - 1]), '同向拖动不回跳')
        assert(report.changes.length > 1)
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(start.width + 180, 0)
        const left = await main.boundingBox()
        assert(left.x + left.width <= (await panel.boundingBox()).x)
        await page.screenshot({ path: path.join(outputDir, 'task-side-wide.png') })
        await grip.dblclick()
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(start.width, 0)
        await grip.press('Home')
        await expect.poll(panelWidth).toBe(480)
        await panel.getByRole('button', { name: '任务办理', exact: true }).click()
        await expect.poll(panelWidth).toBe(Math.round(available * 0.6))
        await expect(main).toHaveAttribute('inert', '')
        await grip.press('ArrowLeft')
        await expect.poll(panelWidth).toBe(Math.round(available * 0.6) + 20)
        await panel.getByRole('tab', { name: /任务信息/ }).click()
        await expect.poll(panelWidth).toBe(480)
        await grip.dblclick()
        await expect.poll(panelWidth).toBe(Math.round(available * 0.45))
        await panel.getByRole('tab', { name: /任务办理/ }).click()
        await expect.poll(panelWidth).toBe(Math.round(available * 0.6) + 20)
        await page.screenshot({ path: path.join(outputDir, 'task-action.png') })
        await panel.getByRole('radio', { name: /退回协同任务/ }).click()
        const reason = panel.locator('textarea')
        await reason.fill('核对齐套和交期')
        const selected = panel.locator('[role=radio][aria-checked=true]').first()
        await expect(selected).toBeVisible()
        await page.setViewportSize({ width: 740, height: 820 })
        await expect(grip).toHaveCount(0)
        await expect(selected).toBeVisible()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await expect(grip).toBeVisible()
        await expect(selected).toBeVisible()
        await expect(reason).toHaveValue('核对齐套和交期')
        assert(await panel.evaluate((node, initial) => node === initial, original))
        await original.dispose()
        await panel.getByRole('button', { name: '返回列表', exact: true }).click()
        await expect(panel).toBeHidden()
        await expect(trigger).toBeEnabled()
        await expect(trigger).toBeFocused()
        await expect(page.locator('.app-side-source[inert]')).toHaveCount(0)
      },
    },
    {
      name: 'dev-side-panel',
      path: '/__dev/docs?path=docs%2Fproduct%2FREADME.md',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const open = page.getByRole('button', { name: '打开全局搜索', exact: true })
        await open.click()
        const panel = page.getByRole('dialog', { name: '全局搜索', exact: true })
        const grip = page.getByRole('slider', { name: '调整右侧面板宽度' })
        const input = panel.getByRole('searchbox', { name: '搜索控制台' })
        await expect(input).toBeFocused()
        await input.fill('组件')
        await expect(panel).toHaveAttribute('aria-modal', 'false')
        await expect(page.locator('.ant-drawer-mask')).toHaveCount(0)
        const { width } = await panel.boundingBox()
        await grip.press('ArrowLeft')
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(width + 20, 0)
        await expect(input).toHaveValue('组件')
        await page.screenshot({ path: path.join(outputDir, 'docs-search.png') })
        await input.press('Escape')
        await expect(panel).toBeHidden()
        await expect(open).toBeFocused()
        await open.click()
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(width + 20, 0)
        await grip.press('Enter')
        await expect.poll(async () => (await panel.boundingBox()).width).toBeCloseTo(width, 0)
        await expectSourceReflow(panel)
        await input.press('Escape')
        await expect(open).toBeFocused()
        await verifyRuleGraphReflow(page, outputDir, path)
      },
    },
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
        assert.equal(await detail.getByRole('region', { name: /本次流程|相关工作/u }).count(), 0)
        await openTaskData(page)
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 844 })
          for (const status of ['未关联业务单据', '当前仅有本任务记录，尚无可核对的跨岗处理链。']) {
            const owner = status === '未关联业务单据' ? detail.getByRole('region', { name: '业务资料' }) : detail.getByTestId('mobile-task-process-context')
            const note = owner.getByText(status, { exact: true })
            await note.waitFor()
            const geometry = await note.evaluate((node) => ({
              height: node.getBoundingClientRect().height,
              overflow: node.scrollWidth - node.clientWidth,
            }))
            assert(geometry.height <= 64 && geometry.overflow <= 1, `${width}px ${status}: ${JSON.stringify(geometry)}`)
          }
        }
        await page.setViewportSize({ width: 390, height: 844 })
        await returnFromTaskData(page)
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
              .getPropertyValue('--erp-page-bg')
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
        const steps = page.getByRole('tablist', { name: '任务处理步骤' })
        await steps.getByRole('tab', { name: /任务办理/u }).click()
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
        await steps.getByRole('tab', { name: /任务信息/u }).click()
        await page.getByLabel('返回任务列表').click()
        await row.waitFor()
      },
    },
  ]
}
