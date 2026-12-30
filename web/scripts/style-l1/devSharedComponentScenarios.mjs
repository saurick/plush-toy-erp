import { readFile, writeFile } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { assertReadingView } from './diagramViewControlsAssertions.mjs'
import { canPlaySimulation, localSimulationChecks, simulationTopics } from '../../src/dev-workbench/config/devControlSimulation.mjs'
import { assertStraightWires } from './diagramRoutingAssertions.mjs'
import { chooseUIDesignReading } from './devUIDesignNavigation.mjs'
import { dateFilterButton, manualDateInputs, openDateFilter } from './dateFilterActions.mjs'
import { BusinessTextPolicy } from '../../src/common/consts/policies.generated.mjs'
import { assertControlPreviewThemeIsolation } from './controlThemeAssertions.mjs'
import { assertBoxedTabAffordance, assertContentTabAffordance } from './controlAffordanceAssertions.mjs'
import { createDevPaginationScenarios } from './devPaginationScenarios.mjs'
import { createDevBusinessComponentScenarios } from './devBusinessComponentScenarios.mjs'
import { createDevToolbarExampleScenarios } from './devToolbarExampleScenarios.mjs'
import { createSelectOverflowScenarios } from './selectOverflowScenarios.mjs'
import { createGroupedSelectScenarios } from './groupedSelectScenarios.mjs'
import { verifyColumnDivider, verifyLegendDivider } from './splitDividerAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { getContrastRatio, isAcceptedFocusBorder, parseRgb } from './colorAssertions.mjs'
import { assertSampleUsageCatalog, assertSampleUsagePaint, usageRow } from './devSampleUsageAssertions.mjs'
import { measureSampleOutline, missingOutlineEdges, waitForSampleOutlineGeometry } from './devSampleOutlineAssertions.mjs'
import { assertMermaidDefaultView, assertMermaidZoomMode, switchMermaidLayout } from './mermaidViewerAssertions.mjs'
import {
  findUIDesignChapter,
  readUIDesignChapters,
} from '../../src/dev-workbench/config/devUIDesignReading.mjs'

async function chooseSampleMode(page, label) {
  const mode = page.getByRole('radiogroup', { name: '样例模式', exact: true })
  await mode.getByText(label, { exact: true }).click()
  await expect(mode.getByRole('radio', { name: label, exact: true })).toBeChecked()
  // 点击下一项会自动滚动。先确认刚切换时整个模式栏仍在可视区域内。
  await expect(mode).toBeInViewport({ ratio: 1 })
}

async function verifyQuickDividerDrag(page, grip) {
  await grip.scrollIntoViewIfNeeded()
  const initial = (await grip.boundingBox()).x
  const position = async () => (await grip.boundingBox()).x
  // 指针捕获会让连续两次按下、拖动、松手仍命中同一手柄。
  const drag = async (dx, clickCount) => {
    const box = await grip.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    await page.mouse.move(x, y)
    await page.mouse.down({ clickCount })
    if (dx) await page.mouse.move(x + dx, y)
    await page.mouse.up({ clickCount })
    await expect.poll(position).toBeCloseTo(box.x + dx, 0)
  }
  await drag(60, 1)
  await drag(-35, 2)
  await drag(20, 1)
  await drag(0, 2)

  // 直接指定松手坐标，覆盖浏览器未派发最后一次移动的情形。
  if (page.context().browser().browserType().name() === 'chromium') {
    const client = await page.context().newCDPSession(page)
    try {
      const box = await grip.boundingBox()
      const x = Math.round(box.x + box.width / 2)
      const y = Math.round(box.y + box.height / 2)
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x - 70, y, button: 'left', buttons: 0, clickCount: 1 })
      await expect.poll(position).toBeCloseTo(box.x - 70, 0)
    } finally {
      await client.detach()
    }
  }
  await grip.dblclick()
  await expect.poll(position).toBeCloseTo(initial, 0)
}

async function assertEmbeddedSheet(page, sheet) {
  await sheet.waitFor()
  await waitForFiniteAnimations(page)
  const stage = page.locator('.erp-control-library-stage:visible')
  await expect(sheet).toHaveAttribute('aria-modal', 'false')
  await expect(stage.getByRole('dialog')).toBeVisible()
  const bounds = await stage.boundingBox()
  const box = await sheet.boundingBox()
  for (const selector of ['.ant-modal-mask', '.ant-modal-wrap']) {
    const layer = await stage.locator(selector).boundingBox()
    for (const edge of ['x', 'y', 'width', 'height']) {
      expect(Math.abs(layer[edge] - bounds[edge]), `${selector} 的 ${edge} 限于交互样例内容区`).toBeLessThanOrEqual(1)
    }
  }
  expect(Math.abs(box.y + box.height - bounds.y - bounds.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(box.x + box.width / 2 - bounds.x - bounds.width / 2)).toBeLessThanOrEqual(1)
  expect(box.width).toBeLessThanOrEqual(bounds.width + 1)
  await page.getByLabel('搜索组件设计', { exact: true }).click({ trial: true })
}

async function verifyControlDevices(page, assert, assertNoHorizontalOverflow) {
  const directory = page.getByRole('navigation', { name: '组件设计目录' })
  const buttons = directory.locator('[data-control-group] button[data-control-entry]')
  const selectDevice = (label) => page.getByLabel('样例适用端', { exact: true }).getByText(label, { exact: true }).click()
  const entry = (title) => directory.getByRole('button', { name: title, exact: true })
  const catalog = page.getByRole('document', { name: '组件使用指南', exact: true })
  const stage = page.getByRole('region', { name: '交互样例', exact: true })
  const checkGroupCounts = async () => {
    const groups = directory.locator('[data-control-group]')
    await expect(groups.locator('button[aria-expanded="true"]')).toHaveCount(await groups.count())
    for (const group of await groups.all()) {
      const count = await group.locator('button[data-control-entry]').count()
      assert(count > 0)
      await expect(group.locator('.erp-control-match-count')).toHaveText(String(count))
    }
  }
  await checkGroupCounts()
  const devices = await buttons.evaluateAll((nodes) => nodes.map((node) => ({
    name: node.getAttribute('aria-label'),
    scope: node.querySelector('[data-device]')?.textContent,
  })))
  assert(devices.every(({ scope }) => ['手机', '电脑', '通用'].includes(scope)))
  const labels = await directory.locator('.erp-control-device').evaluateAll((tags) => tags.map((tag) => {
    const list = tag.closest('.erp-control-library-groups')
    const style = getComputedStyle(tag)
    return {
      device: tag.dataset.device,
      gap: list.getBoundingClientRect().left + list.clientWidth - tag.getBoundingClientRect().right,
      color: style.color,
      background: style.backgroundColor,
    }
  }))
  assert(labels.every(({ gap }) => gap >= 16), '覆盖式滚动条应避开适用端标签')
  const paints = new Map(labels.map((label) => [label.device, label]))
  assert.equal(new Set([...paints.values()].map(({ background }) => background)).size, 3)
  for (const [device, { color, background }] of paints) {
    const ink = parseRgb(color)
    if (device === 'desktop') assert(ink[1] > Math.max(ink[0], ink[2]), '电脑使用绿色')
    if (device === 'mobile') assert(ink[2] > Math.max(ink[0], ink[1]), '手机使用蓝色')
    assert(getContrastRatio(ink, parseRgb(background)) >= 4.5, `${device} 标签文字应清晰可读`)
  }
  const scopes = page.getByRole('group', { name: '样例适用范围', exact: true })
  const scopeButton = (label, count) => scopes.getByRole('button', { name: `${label} ${count}`, exact: true })
  const sharedNames = devices.filter(({ scope }) => scope === '通用').map(({ name }) => name)
  const shared = scopeButton('两端通用', sharedNames.length)
  const checkScope = async (names) => {
    await expect(buttons).toHaveCount(names.length)
    await expect(page.getByText(`共 ${names.length} 个样例`, { exact: true })).toBeVisible()
    await checkGroupCounts()
    assert.deepEqual(await buttons.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), names)
    assert.deepEqual((await catalog.getByRole('link', { name: /^操作.+示例$/u }).allTextContents()).sort(), [...names].sort())
  }
  const singleNames = devices.filter(({ scope }) => scope !== '通用').map(({ name }) => name)
  await scopeButton('单端专用', singleNames.length).click()
  await checkScope(singleNames)
  await shared.press('Enter')
  await checkScope(sharedNames)
  await expect(catalog.getByRole('heading', { name: '日期控件选用' })).toHaveCount(0)
  for (const label of ['电脑', '手机']) {
    await selectDevice(`${label}版`)
    const names = devices.filter(({ scope }) => scope === label || scope === '通用').map(({ name }) => name)
    await checkScope(names)
    await expect(shared).toHaveAttribute('aria-pressed', 'false')
    assert.equal(new URL(page.url()).searchParams.has('controlScope'), false)
    assert.equal(await catalog.getByRole('heading', { name: '日期控件选用' }).count(), Number(label === '电脑'))
    await expect(entry('下拉选择')).toBeVisible()
    assert.equal(await entry('数据表格').count(), Number(label === '电脑'))
    await expect(entry('业务卡片')).toBeVisible()
    assert.equal(await entry('手机长列表续读').count(), Number(label === '手机'))
    const exclusive = devices.filter(({ scope }) => scope === label).map(({ name }) => name)
    const only = scopeButton(`${label}专用`, exclusive.length)
    await only.click()
    await checkScope(exclusive)
    await expect(only).toHaveAttribute('aria-pressed', 'true')
    await expect(shared).toBeVisible()
    await only.click()
    await checkScope(names)
  }
  await expect(catalog.getByRole('row').filter({ has: page.getByRole('link', { name: '操作下拉选择示例' }) })).toContainText('手机岗位入口')
  const menu = catalog.getByRole('link', { name: '操作手机菜单行示例' })
  const mobileOnly = scopeButton('手机专用', devices.filter(({ scope }) => scope === '手机').length)
  await mobileOnly.click()
  await expect(mobileOnly).toHaveAttribute('aria-pressed', 'true')
  assert.equal(new URL(await menu.getAttribute('href'), page.url()).searchParams.get('controlDevice'), 'mobile')
  assert.equal(new URL(await menu.getAttribute('href'), page.url()).searchParams.get('controlScope'), 'single')
  await page.reload()
  await expect(mobileOnly).toHaveAttribute('aria-pressed', 'true')
  await menu.click()
  const rows = stage.locator('[data-sample-part="mobile-menu-item"]')
  const action = rows.getByRole('button', { name: '修改密码', exact: true })
  const devicesRow = rows.getByRole('button', { name: /登录设备.*2 个登录/u })
  const warning = rows.getByRole('button', { name: /显示设置.*保存失败，需重试/u })
  await expect(rows.getByRole('button')).toHaveCount(3)
  await expect(rows.locator('[aria-haspopup]')).toHaveCount(0)
  await expect(warning.locator('[data-warning]')).toBeVisible()
  const menuURL = page.url()
  for (const [target, label] of [
    [action.getByText('修改密码'), '修改密码'],
    [devicesRow.getByText('2 个登录'), '登录设备'],
    [action.locator('.anticon-right'), '修改密码'],
    [warning, '显示设置'],
  ]) {
    await target.click()
    await expect(rows.getByRole('status')).toHaveText(`已点击「${label}」`)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    assert.equal(page.url(), menuURL, '菜单行只反馈入口，不跳转或打开底部单选')
  }
  await page.goBack()
  await menu.waitFor()
  await expect(menu).toBeFocused()
  await expect(mobileOnly).toHaveAttribute('aria-pressed', 'true')
  await mobileOnly.click()
  await entry('手机二级页面').click()
  const about = stage.getByRole('button', { name: '关于系统' })
  for (const useKeyboard of [true, false]) {
    await about.click()
    await stage.getByRole('heading', { name: '系统版本' }).waitFor()
    if (useKeyboard) await page.keyboard.press('Escape')
    else await stage.getByRole('button', { name: '返回我的' }).click()
    await expect(about).toBeFocused()
  }
  await entry('任务详情页签').click()
  await stage.getByTestId('mobile-task-flow-steps').waitFor()
  await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '原位置顶回执').click()
  await stage.locator('[data-part="task-receipt"][data-sample-usage-highlight]').waitFor()
  await selectDevice('电脑版')
  await stage.locator('[data-step-key="history"]').waitFor()
  await entry('页面状态').click()
  await stage.getByRole('region', { name: '电脑切页样例' }).waitFor()
  await selectDevice('手机版')
  await stage.getByRole('region', { name: '手机页面状态样例' }).waitFor()
  await entry('搜索与筛选联动').click()
  await stage.locator('.erp-control-filter-preview--mobile').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await waitForFiniteAnimations(page)
  assert(await stage.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '窄屏筛选样例应完整露出搜索和筛选按钮')
  await page.setViewportSize({ width: 1440, height: 900 })
  await selectDevice('电脑版')
  const sampleSearch = stage.getByRole('textbox', { name: '演示搜索', exact: true })
  await sampleSearch.fill('未提交的查询词')
  await selectDevice('手机版')
  await stage.locator('.erp-control-filter-preview--mobile').waitFor()
  await selectDevice('电脑版')
  await expect(sampleSearch).toHaveValue('未提交的查询词')
  const search = page.getByLabel('搜索组件设计', { exact: true })
  await search.fill('MobilePicker')
  await search.press('Enter')
  await directory.getByText('没有匹配的组件或样例').waitFor()
  await selectDevice('手机版')
  await expect(buttons).toHaveCount(1)
  await scopeButton('两端通用', 0).click()
  await expect(buttons).toHaveCount(0)
  await expect(directory.getByRole('button', { name: '清除筛选' })).toBeVisible()
  await expect(search).toHaveValue('MobilePicker')
  await scopeButton('手机专用', 1).press('Space')
  await expect(buttons).toHaveCount(1)
  await entry('手机底部单选').click()
  await stage.getByRole('button', { name: /^任务查看范围/u }).waitFor()
  await page.reload()
  await expect(search).toHaveValue('MobilePicker')
  await expect(scopeButton('手机专用', 1)).toHaveAttribute('aria-pressed', 'true')
  await expect(entry('手机底部单选')).toHaveAttribute('aria-current', 'page')
  await selectDevice('电脑版')
  await directory.getByText('没有匹配的组件或样例').waitFor()
  await expect(stage).toHaveCount(0)
  await page.goBack()
  await stage.getByRole('button', { name: /^任务查看范围/u }).waitFor()
  await scopeButton('手机专用', 1).click()
  await search.fill('MobileBottomSheet')
  await search.press('Enter')
  const sheetResult = page.getByRole('button', { name: '查看样例：手机底部单选', exact: true })
  await expect(sheetResult).toContainText('MobileBottomSheet')
  await expect(page.getByRole('button', { name: '查看用法：手机底部弹层与单选', exact: true })).toBeVisible()
  await sheetResult.click()
  const sheetTrigger = stage.getByRole('button', { name: /^任务查看范围/u })
  await sheetTrigger.click()
  const roleSheet = page.getByRole('dialog', { name: '任务查看范围' })
  await roleSheet.locator('.mobile-bottom-sheet-handle').waitFor()
  await assertEmbeddedSheet(page, roleSheet)
  await roleSheet.getByRole('button', { name: '关闭', exact: true }).click()
  await roleSheet.waitFor({ state: 'hidden' })
  await expect(sheetTrigger).toBeFocused()
  await sheetTrigger.press('Enter')
  await assertEmbeddedSheet(page, roleSheet)
  await stage.locator('.ant-modal-wrap').click({ position: { x: 8, y: 8 } })
  await roleSheet.waitFor({ state: 'hidden' })
  await expect(sheetTrigger).toBeFocused()
  await search.fill('')
  await search.press('Enter')
  await entry('手机菜单行').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await mobileOnly.click()
  await expect(mobileOnly).toHaveAttribute('aria-pressed', 'true')
  await assertNoHorizontalOverflow(page, '手机版组件目录')
  await selectDevice('全部')
  await expect(buttons).toHaveCount(devices.length)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await entry('组件使用指南').click()
  await catalog.waitFor()
}

export function createDevSharedComponentScenarios({
  assert,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
  outputDir,
}) {
  const assertDatePopup = async (trigger, panel, above = false) => {
    await panel.waitFor()
    const page = trigger.page()
    await waitForFiniteAnimations(page)
    const [input, popup] = await Promise.all([trigger.boundingBox(), panel.boundingBox()])
    assert(input && popup, '日期入口和日历面板均可见')
    const gap = above ? input.y - popup.y - popup.height : popup.y - input.y - input.height
    const { width, height } = page.viewportSize()
    assert(
      Math.abs(popup.x - input.x) <= 1 && gap >= 0 && gap <= 12 &&
        popup.y >= 0 && popup.y + popup.height <= height && popup.x + popup.width <= width,
      `日历应在日期框${above ? '上' : '下'}方左对齐并留在窗口内 ${JSON.stringify({ input, popup })}`
    )
  }
  const assertSelectedRule = async (usage, name) => {
    const row = usage.locator('tr[data-usage-selected]')
    assert.equal(await row.count(), 1, `「${name}」应是唯一选中的规则`)
    assert.equal(await row.locator(':scope > th').innerText(), name)
    const { cells, unselected } = await row.evaluate((element) => ({
      cells: [...element.cells].map((cell) => getComputedStyle(cell).backgroundColor),
      unselected: getComputedStyle(element.parentElement.querySelector('tr:not([data-usage-selected]) td')).backgroundColor,
    }))
    assert(cells.every((color) => color === cells[0]), `「${name}」应整行填色`)
    assert.notEqual(cells[0], unselected, `「${name}」选中底色应区别于相邻行`)
  }
  const assertMarkedTarget = async (target) => {
    await target.waitFor({ timeout: 5000 })
    const { outline, focused, shadow, compactFrame } = await target.evaluate(async (element) => {
      // The selected control may be transitioning from its unfocused shadow.
      const fillTransitions = element.getAnimations().filter((animation) => animation.transitionProperty === 'box-shadow')
      await Promise.allSettled(fillTransitions.map((animation) => animation.finished))
      const style = getComputedStyle(element)
      let compactFrame
      if (element.matches('.erp-control-example-compact, [data-chain-picker-example] > .erp-choice-popover')) {
        const bounds = element.getBoundingClientRect()
        const children = [...element.children].map((child) => child.getBoundingClientRect()).filter((box) => box.width > 0)
        compactFrame = {
          rightGap: bounds.right - Math.max(...children.map((box) => box.right)),
          topGap: Math.min(...children.map((box) => box.top)) - bounds.top,
          radius: parseFloat(style.borderRadius),
          oneRow: Math.max(...children.map((box) => box.top)) < Math.min(...children.map((box) => box.bottom)),
        }
      }
      return {
        outline: style.outlineStyle,
        focused: element.matches(':focus-visible'),
        shadow: style.boxShadow,
        compactFrame,
      }
    })
    assert(outline === 'dashed' || focused, '样例目标应有虚线标注，键盘焦点仍由控件绘制')
    assert(!(shadow.includes('inset') && /\d{4}px/.test(shadow)), '样例标注不应覆盖控件的背景和阴影')
    if (compactFrame) {
      const { rightGap, topGap, radius, oneRow } = compactFrame
      assert(rightGap >= 4 && (!oneRow || rightGap <= 10) && topGap >= 3 && radius > 0,
        `紧凑控件组应收宽并在圆角内留空：${JSON.stringify(compactFrame)}`)
    }
  }
  return [
    ...['light', 'dark'].map((themeMode) => ({
      name: `shared-input-error-focus-${themeMode}`,
      path: '/__dev/ui-design?page=controls&control=input&example=fields',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      themeMode,
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        await stage.getByLabel('产品名称', { exact: true }).waitFor()
        await page.getByLabel('组件样例主题', { exact: true })
          .getByText(themeMode === 'dark' ? '深色' : '浅色', { exact: true }).click()
        const error = stage.getByRole('radio', { name: '错误', exact: true })
        await error.locator('..').click()
        const readFocus = (input) => input.evaluate((node) => {
          const owner = node.closest('.ant-input-affix-wrapper') || node
          const style = getComputedStyle(owner)
          const box = owner.getBoundingClientRect()
          const inputBox = node.getBoundingClientRect()
          return {
            borderColor: style.borderColor,
            expectedFocusBorder: style.getPropertyValue('--erp-control-focus-border').trim(),
            boxShadow: style.boxShadow,
            error: owner.classList.contains('ant-input-status-error'),
            contained: inputBox.left >= box.left - 1 && inputBox.right <= box.right + 1,
          }
        })
        const evidence = []
        for (const label of ['产品名称']) {
          const input = stage.getByLabel(label, { exact: true })
          await input.focus()
          await waitForFiniteAnimations(page)
          const focused = await readFocus(input)
          assert(focused.error, `${label} 保留错误状态`)
          assert(isAcceptedFocusBorder(focused), `${label} 错误时仍使用主题焦点边框：${JSON.stringify(focused)}`)
          assert(focused.boxShadow.includes('inset'), `${label} 错误时的焦点环应在控件内：${JSON.stringify(focused)}`)
          assert(focused.contained, `${label} 输入框不能撑出焦点外框`)
          await error.focus()
          await waitForFiniteAnimations(page)
          const blurred = await readFocus(input)
          assert(blurred.error, `${label} 失焦后保留错误状态`)
          assert.notEqual(blurred.borderColor, focused.borderColor, `${label} 失焦后恢复错误边框`)
          evidence.push({ label, focused, blurred })
        }
        await stage.getByLabel('产品名称', { exact: true }).focus()
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: `${outputDir}/input-error-focus-${themeMode}-4k.png` })
        await writeFile(`${outputDir}/input-error-focus-${themeMode}.json`, JSON.stringify(evidence, null, 2))
        await stage.getByRole('radio', { name: '正常', exact: true }).locator('..').click()
        assert.equal(await stage.locator('.ant-input-status-error').count(), 0, '恢复正常后清除错误外观')
        await stage.getByRole('radio', { name: '禁用', exact: true }).locator('..').click()
        assert(await stage.getByLabel('产品名称', { exact: true }).isDisabled())
        await assertNoHorizontalOverflow(page, `shared-input-error-focus-${themeMode}`)
      },
    })),
    {
      name: 'dev-ui-compact-directory-action',
      path: '/__dev/ui-design?page=controls&control=directory',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        const directory = page.getByRole('navigation', { name: '目录导航样例' })
        const toggle = (scope) => scope.getByRole('button', { name: /^全部(收起|展开)$/u })
        const height = async (button) => {
          await expect(button).toBeVisible()
          return button.evaluate((element) => element.getBoundingClientRect().height)
        }
        const compactHeight = await height(toggle(directory))
        assert.equal(compactHeight, 28)
        await page.getByLabel('样例变体', { exact: true }).getByText('一级目录', { exact: true }).click()
        await expect(toggle(directory)).toHaveCount(0)
        await usageRow(usage, '组件内辅助按钮').click()
        await expect(toggle(directory)).toHaveAttribute('data-sample-usage-highlight', '')
        await toggle(directory).press('Enter')
        await expect(directory.getByRole('link')).toHaveCount(0)
        await toggle(directory).click()
        await expect(directory.getByRole('link')).toHaveCount(7)

        await page.goto(new URL('/__dev/ui-design?page=controls&control=actions', page.url()).href)
        const demo = page.getByRole('region', { name: '按钮用法示例' })
        const save = page.locator('[data-sample-part="action-save"]')
        assert.equal(await height(save), 36)
        assert.equal(await height(toggle(demo)), compactHeight)
        await usageRow(usage, '组件内辅助按钮').click()
        await expect(toggle(demo)).toHaveAttribute('data-sample-usage-highlight', '')
        await toggle(demo).press('Enter')
        await expect(demo.locator('[aria-expanded="false"]')).toHaveCount(2)
        await expect(toggle(demo)).toHaveAccessibleName('全部展开')
        await expect(toggle(demo)).toBeFocused()
        await expect(save).toBeEnabled()
        await expect(page.getByRole('navigation', { name: '组件设计目录' }).getByRole('button', { name: '按钮', exact: true })).toBeVisible()
        await toggle(demo).click()
        await expect(demo.locator('[aria-expanded="true"]')).toHaveCount(2)
        await page.setViewportSize({ width: 390, height: 844 })
        await toggle(demo).click()
        await expect(toggle(demo)).toHaveAccessibleName('全部展开')
        await toggle(demo).click()
        await expect(demo.locator('[aria-expanded="true"]')).toHaveCount(2)
        await assertNoHorizontalOverflow(page, '窄屏组件内辅助按钮')
        await page.setViewportSize({ width: 1920, height: 1080 })
        await expect(toggle(demo)).toBeInViewport()
      },
    },
    {
      name: 'dev-ui-local-theme-isolation',
      path: '/__dev/ui-design?page=controls&control=actions',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const examples = page.locator('button[data-sample-part^="action-"]')
        await expect(examples).toHaveCount(5)
        const buttons = examples.or(page.getByRole('button', { name: '重置演示', exact: true }))
        await expect(buttons).toHaveCount(6)
        for (const button of await buttons.all()) {
          await expect(button).toHaveClass(/erp-business-toolbar-button/u)
          await expect(button).toHaveCSS('height', '36px')
        }
        await expect(examples.and(page.locator('.ant-btn-primary'))).toHaveCount(1)
        await expect(examples.and(page.locator('.ant-btn-default'))).toHaveCount(4)
        const evidence = await assertControlPreviewThemeIsolation(page)
        await assertNoHorizontalOverflow(page, '组件样例内外主题隔离')
        await writeFile(`${outputDir}/control-preview-theme.json`, JSON.stringify(evidence, null, 2))
      },
    },
    ...createSelectOverflowScenarios({ assert, assertNoHorizontalOverflow, outputDir }),
    ...createGroupedSelectScenarios({ assert, assertNoHorizontalOverflow, outputDir }),
    ...createDevPaginationScenarios({ assert, assertNoHorizontalOverflow, outputDir }),
    ...createDevBusinessComponentScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession }),
    ...createDevToolbarExampleScenarios({ assert, assertNoHorizontalOverflow, outputDir }),
    {
      name: 'dev-ui-document-status-history',
      path: '/__dev/ui-design?page=controls',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const layout = page.getByRole('region', { name: '组件设计', exact: true })
        const directory = layout.getByRole('navigation', { name: '组件设计目录', exact: true })
        const search = layout.getByRole('textbox', { name: '搜索组件设计' })
        for (const [query, label] of [
          ['DocumentStatusHistory', '单据状态记录'], ['BusinessDetailsModal', '单据状态记录'],
          ['DocumentStatusTimeline', '单据状态记录'], ['DocumentAction', '单据状态记录'],
          ['BusinessEventMark', '业务动作与状态'], ['BusinessStatusTag', '业务动作与状态'],
          ['BusinessStateText', '业务动作与状态'],
          ['BusinessDetailsReading', '单据状态记录'], ['WorkflowTaskEventTrail', '当前单据的流程进度'],
          ['WorkflowTrackingDrawer', '当前单据的流程进度'],
        ]) {
          await search.fill(query)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === query)
          await directory.getByRole('button', { name: label, exact: true }).click()
          await expect(layout.locator('[data-control-guide-match]')).toContainText(query)
        }
      },
    },
    {
      name: 'dev-ui-content-composition',
      path: '/__dev/ui-design?page=controls&control=workbench-layout&example=composition',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const sample = page.getByRole('region', { name: '内容组合样例' })
        const button = (name) => sample.getByRole('button', { name, exact: true })
        const pick = async (label) => {
          await sample.getByRole('button', { name: /^内容组合：/u }).click()
          await page.getByRole('dialog', { name: '选择内容组合' }).getByRole('button', { name: label, exact: true }).click()
          await expect(button(`内容组合：${label}`)).toBeVisible()
        }
        const radio = (name) => sample.locator('.ant-segmented-item').filter({ has: page.getByRole('radio', { name, exact: true }) }).click()
        const tables = sample.getByRole('table')
        const narrow = async () => page.setViewportSize({ width: 820, height: 900 })
        const wide = async () => page.setViewportSize({ width: 1920, height: 1080 })
        await expect(tables.locator('tbody tr')).toHaveCount(4)
        await radio('80 笔')
        await button('数量不符 20').click()
        await expect(sample).toContainText('数量不符 · 20 笔')
        await button('下一页').click()
        await expect(tables).toContainText('CG-127')
        await button('模拟读取失败').click()
        await expect(tables).toHaveCount(0)
        await button('重试').click()
        await expect(tables).toContainText('CG-127')
        await page.screenshot({ path: `${outputDir}/composition-chart.png` })
        await pick('流程查证')
        const station = sample.locator('[data-station="receive"]')
        await expect(sample.locator('svg g[data-graph-edge]')).toHaveCount(2)
        await station.click()
        await expect(sample).toContainText('到货签收 · 60 笔')
        await narrow()
        await radio('明细')
        await expect(station).toBeHidden()
        await expect(tables).toContainText('CG-102')
        await wide()
        await expect(station).toBeVisible()
        await expect(station).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(() => tables.evaluate((table) => table.parentElement.scrollWidth - table.parentElement.clientWidth)).toBe(0)
        await page.screenshot({ path: `${outputDir}/composition-flow.png` })
        await pick('双表对照')
        await expect(tables).toHaveCount(2)
        await button('只看实收差异').click()
        await button('交换顺序').click()
        await button('下一页').click()
        for (const table of [tables.first(), tables.last()]) await expect(table).toContainText('CG-127')
        await narrow()
        await expect(tables).toHaveCount(1)
        await expect(tables.getByRole('columnheader')).toHaveText(['采购单号', '材料', '实收量（米）', '采购量（米）'])
        await wide()
        await pick('列表与详情')
        await expect(sample.getByRole('complementary')).toHaveCount(0)
        await sample.getByRole('button', { name: /CG-018/u }).press('Space')
        await expect(sample.getByRole('complementary')).toBeVisible()
        await pick('独立双栏')
        await expect(sample.getByRole('searchbox')).toHaveCount(1)
        await button('打开收货记录').click()
        await expect(sample.getByRole('searchbox')).toHaveCount(2)
        await pick('独立清单')
        await button('下一页').click()
        await radio('收货')
        await expect(tables).toContainText('SH-102')
        await radio('采购')
        await expect(tables).toContainText('CG-107')
        await sample.locator('.ant-pagination-options-size-changer .ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('12 条/页', { exact: true }).click()
        await expect(tables.locator('tbody tr')).toHaveCount(12)
        await expect(tables).toContainText('CG-101')
        await radio('收货')
        await expect(tables.locator('tbody tr')).toHaveCount(6)
        await radio('采购')
        await expect(tables.locator('tbody tr')).toHaveCount(12)
        await pick('同类分组')
        await expect(tables).toHaveCount(1)
        await expect(tables.locator('tbody')).toHaveCount(3)
        await pick('独立图形')
        await radio('收货流程')
        await station.click()
        await radio('到货分布')
        await expect(station).toHaveCount(0)
        await radio('收货流程')
        await expect(station).toHaveAttribute('aria-pressed', 'true')
        await pick('固定摘要')
        await expect(tables.locator('tbody tr')).toHaveCount(4)
        await expect(sample).toContainText('已到货 3 笔')
      },
    },
    {
      name: 'dev-ui-split-divider',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录' })
        const search = page.getByRole('textbox', { name: '搜索组件设计' })
        const sample = page.getByRole('region', { name: '交互样例' })
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        const variants = [
          ['docs', '可拖动分栏', 'SplitDivider', ['目录与正文', '当前篇目', '初始栏宽', '拖动与取消', '键盘与复位', '宽度记忆', '窄栏排列']],
          ['fixed', '固定分栏', 'SplitLayout', ['并排条件', '等宽与间距', '目录选择', '正文对照', '窄栏顺序']],
          ['records', '列表与详情', 'RecordDetailLayout', ['记录入口', '单号与详情', '逐条核对', '详情宽度', '关闭与返回', '单条查阅']],
          ['workspace', '页头分栏', 'WorkspaceSplitter', ['独立页面', '分栏搜索', '当前单号', '无匹配与清空', '工作区比例', '窄窗与收起']],
        ]
        const open = async (query, variant) => {
          await search.fill(query)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === query)
          const entry = directory.locator('[data-control-entry="directory:split-divider"]')
          await expect(entry).toHaveCount(1)
          await entry.click()
          await page.waitForURL((url) => url.searchParams.get('control') === 'split-divider')
          const [, , component, names] = variants.find(([, label]) => label === variant)
          await expect(page.locator('.erp-control-library-heading code')).toHaveText(component)
          await expect(sample.getByRole('radio', { name: variant, exact: true })).toBeChecked()
          await expect(usage.getByRole('heading')).toHaveText(`用法要求 · ${variant}`)
          await expect(usage.getByRole('rowheader')).toHaveText(names)
        }
        await directory.getByRole('region', { name: '导航与视图' }).getByRole('button', { name: '左右分栏' }).waitFor()
        for (const word of ['左右分栏', '拖动分栏', '目录与正文', '分隔条', 'SplitDivider', 'SplitLayout', '分栏']) await open(word, '可拖动分栏')
        const divider = sample.getByRole('slider', { name: '调整文档列表宽度' })
        const docs = sample.getByRole('group', { name: '文档目录' })
        const body = sample.getByRole('article', { name: '文档正文' })
        await docs.getByRole('button', { name: '架构边界' }).click()
        const outer = page.getByRole('slider', { name: '调整组件目录宽度', exact: true })
        const catalogWidth = async () => (await page.locator('.erp-control-library-directory').boundingBox()).width
        const baseWidth = await catalogWidth()
        const outerBox = await outer.boundingBox()
        const outerSpace = await outer.evaluate((node) => node.parentElement.clientWidth - node.offsetWidth)
        assert(Math.abs(baseWidth - Math.min(420, Math.round(outerSpace / 4))) <= 1, '组件目录按可用宽度的四分之一打开')
        const x = outerBox.x + outerBox.width / 2
        const y = outerBox.y + outerBox.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x - 70, y, { steps: 8 })
        await expect.poll(catalogWidth).toBeCloseTo(baseWidth - 70, 0)
        await page.mouse.up()
        await expect(body).toContainText('业务与系统职责')
        const initial = await divider.evaluate((node) => Math.round((node.parentElement.clientWidth - node.offsetWidth) / 4))
        await expect(divider).toHaveAttribute('aria-valuenow', String(initial))
        const box = await divider.boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 8 })
        await expect.poll(async () => (await docs.boundingBox()).width).toBeCloseTo(initial - 60, 0)
        await page.keyboard.press('Escape')
        await page.mouse.up()
        await expect.poll(async () => (await docs.boundingBox()).width).toBeCloseTo(initial, 0)
        await divider.press('ArrowRight')
        await expect(divider).toHaveAttribute('aria-valuenow', String(initial + 20))
        await divider.dblclick()
        await expect(divider).toHaveAttribute('aria-valuenow', String(initial))
        await verifyQuickDividerDrag(page, divider)
        await expect(body).toContainText('业务与系统职责')
        await page.screenshot({ path: `${outputDir}/split-divider-docs.png` })
        await page.setViewportSize({ width: 820, height: 900 })
        await expect(divider).toBeHidden()
        await expect(body).toBeVisible()
        assert(await sample.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
        await page.setViewportSize({ width: 1920, height: 1080 })
        await expect(divider).toBeVisible()
        await expect.poll(catalogWidth).toBeCloseTo(baseWidth - 70, 0)
        await usageRow(usage, '当前篇目').click()
        await expect(body.locator('h3[data-sample-usage-highlight]')).toHaveText('架构边界')
        await sample.getByText('固定分栏', { exact: true }).click()
        await expect(usage.getByRole('rowheader')).toHaveText(variants[1][3])
        await expect(sample.locator('[data-sample-usage-highlight]')).toHaveCount(0)
        await open('固定分栏', '固定分栏')
        await page.reload()
        await expect(sample.getByRole('radio', { name: '固定分栏', exact: true })).toBeChecked()
        await expect.poll(catalogWidth).toBeCloseTo(baseWidth - 70, 0)
        await expect(sample.getByRole('slider')).toHaveCount(0)
        await outer.press('Enter')
        await expect.poll(catalogWidth).toBeCloseTo(baseWidth, 0)
        assert((await docs.boundingBox()).x < (await body.boundingBox()).x, '固定分栏并排显示')
        await docs.getByRole('button', { name: '架构边界' }).click()
        await expect(body).toContainText('业务与系统职责')
        await page.setViewportSize({ width: 580, height: 900 })
        await expect.poll(async () => (await body.boundingBox()).y > (await docs.boundingBox()).y).toBe(true)
        await expect(body).toContainText('业务与系统职责')
        await page.setViewportSize({ width: 1920, height: 1080 })
        await open('逐条核对', '列表与详情')
        await open('RecordDetailLayout', '列表与详情')
        const detail = sample.getByRole('complementary', { name: '采购记录' })
        const firstRecord = sample.getByRole('button', { name: /CG-018/u })
        await expect(firstRecord).toHaveAttribute('aria-pressed', 'false')
        await firstRecord.focus()
        await expect(detail).toHaveCount(0)
        await expect(sample.getByRole('slider')).toHaveCount(0)
        await firstRecord.press('Enter')
        await expect(detail).toContainText('已收齐，核对收货单。')
        await detail.getByRole('button', { name: '下一条' }).click()
        await verifyColumnDivider(page, detail)
        const recordBox = await sample.locator('.erp-record-layout:visible').boundingBox()
        const detailBox = await detail.boundingBox()
        assert(detailBox.y + detailBox.height <= recordBox.y + recordBox.height + 1, '详情应完整显示在样例区内')
        await page.screenshot({ path: `${outputDir}/split-divider-records.png` })
        await expect(detail).toContainText('规格调整，原单停止采购。')
        await detail.getByRole('button', { name: '下一条' }).click()
        await expect(detail.getByRole('button', { name: '下一条' })).toBeDisabled()
        await detail.getByRole('button', { name: '关闭详情' }).press('Escape')
        await expect(sample.getByRole('button', { name: /CG-020/u })).toBeFocused()
        await expect(detail).toHaveCount(0)
        await expect(sample.getByRole('slider')).toHaveCount(0)
        await usageRow(usage, '详情宽度').click()
        await expect(sample.locator('[data-row-key="CG-018"]')).toHaveAttribute('data-sample-usage-highlight', '')
        await sample.getByRole('button', { name: /CG-018/u }).click()
        await expect(sample.getByRole('slider')).toHaveAttribute('data-sample-usage-highlight', '')
        await open('分栏搜索', '页头分栏')
        await open('WorkspaceSplitter', '页头分栏')
        const workspace = sample.getByRole('separator', { name: '调整工作区左栏宽度' })
        await sample.getByRole('searchbox', { name: '搜索采购订单' }).fill('填充棉')
        await verifyQuickDividerDrag(page, workspace.locator('.ant-splitter-bar-dragger'))
        await expect(sample.getByRole('searchbox', { name: '搜索采购订单' })).toHaveValue('填充棉')
        await workspace.press('ArrowLeft')
        await expect(workspace).toHaveAttribute('aria-valuenow', '49')
        await expect(sample.getByRole('searchbox', { name: '搜索收货记录' })).toHaveValue('')
        await workspace.press('Enter')
        await expect(workspace).toHaveAttribute('aria-valuenow', '50')
        await sample.getByRole('button', { name: /CG-020/u }).click()
        const receiptsQuery = sample.getByRole('searchbox', { name: '搜索收货记录' })
        await receiptsQuery.fill('无此单')
        await expect(sample.getByText('没有匹配记录，请清除搜索条件')).toBeVisible()
        await receiptsQuery.clear()
        await sample.getByRole('button', { name: /SH-103/u }).click()
        await expect(sample.getByRole('status')).toHaveText(['当前单号 CG-020', '当前单号 SH-103'])
        await page.setViewportSize({ width: 820, height: 900 })
        await expect(workspace.locator('.ant-splitter-bar-dragger')).toBeHidden()
        await usageRow(usage, '工作区比例').click()
        await expect(sample.locator('strong[data-sample-usage-highlight]:visible')).toHaveText('采购订单')
        await expect(receiptsQuery).toBeHidden()
        await sample.getByText('收货记录', { exact: true }).filter({ visible: true }).click()
        await expect(receiptsQuery).toBeVisible()
        await expect(sample.getByRole('status')).toHaveText('当前单号 SH-103')
        await sample.getByRole('button', { name: '收起第二页' }).click()
        await expect(sample.getByRole('status')).toHaveText('当前单号 CG-020')
        await sample.getByRole('button', { name: '打开收货记录' }).click()
        await expect(sample.getByRole('status')).toHaveText('当前单号 SH-103')
        await page.setViewportSize({ width: 1920, height: 1080 })
        await expect(workspace.locator('.ant-splitter-bar-dragger')).toBeVisible()
        await expect(sample.getByRole('status')).toHaveText(['当前单号 CG-020', '当前单号 SH-103'])
        const receipts = await assertSampleUsageCatalog(page, assert, variants.map(([variant, , , names]) => ({
          control: 'split-divider',
          variant,
          href: `/__dev/ui-design?page=controls&control=split-divider&controlSection=usage&example=${variant}`,
          names,
        })))
        assert(receipts.every(({ destination }) => !destination), '检查项只定位当前分栏')
        await writeFile(`${outputDir}/split-divider-usage.json`, JSON.stringify(receipts, null, 2))
        assertSampleUsagePaint(assert, receipts)
      },
    },
    {
      name: 'dev-ui-erp-detail-tabs',
      path: '/__dev/ui-design?page=controls',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录' })
        const search = page.getByRole('textbox', { name: '搜索组件设计' })
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const orders = stage.getByRole('tablist', { name: '订单进度样例' })
        const production = stage.getByRole('tablist', { name: '关联生产单样例' })
        for (const query of ['PageTabContent', 'PageViewTabs']) {
          await search.fill(query)
          await search.press('Enter')
          const result = directory.getByRole('button', { name: '受控页签条 · ERP 详情', exact: true })
          await result.click()
          await expect(page).toHaveURL(/example=erp-detail/u)
          await expect(orders).toBeVisible()
          await expect(production).toBeVisible()
          if (query === 'PageTabContent') {
            await directory.getByRole('button', { name: '组件使用指南', exact: true }).click()
            await expect(search).toHaveValue(query)
            await expect(result).toBeFocused()
          }
        }
        await assertContentTabAffordance(orders)
        await assertBoxedTabAffordance(production)
        await production.getByRole('tab', { name: '领料' }).click()
        const materials = stage.getByRole('tabpanel', { name: '领料', exact: true })
        await expect(materials).toContainText('已领 40 米')
        await orders.getByRole('tab', { name: '业务追溯' }).press('ArrowRight')
        await expect(stage.getByRole('tabpanel', { name: '本单任务' })).toContainText('补发短毛绒面料 20 米')
        await expect(production).toHaveCount(0)
        await orders.getByRole('tab', { name: '本单任务' }).press('Home')
        await expect(production.getByRole('tab', { selected: true })).toHaveText('领料')
        await expect(materials).toContainText('已领 40 米')
        const variants = page.getByRole('radiogroup', { name: '样例变体' })
        await variants.getByText('控制台专题', { exact: true }).click()
        await expect(stage.getByRole('combobox', { name: '进度内容' })).toBeVisible()
        await expect(orders).toHaveCount(0)
        await variants.getByText('ERP 详情', { exact: true }).click()
        await expect(orders).toBeVisible()
        const rules = page.getByRole('region', { name: '用法要求', exact: true })
        for (const [label, target] of [['详情首层', orders], ['正文层级', stage.locator('[data-sample-part="order-content"]')], ['切回原单', stage.locator('[data-sample-part="order-identity"]')]]) {
          await usageRow(rules, label).click()
          await expect(target).toHaveAttribute('data-sample-usage-highlight', '')
        }
      },
    },
    {
      name: 'dev-ui-component-directory-search',
      path: '/__dev/ui-design?page=controls',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const layout = page.getByRole('region', { name: '组件设计', exact: true })
        const directory = layout.getByRole('navigation', { name: '组件设计目录', exact: true })
        const search = layout.getByRole('textbox', { name: '搜索组件设计' })
        const guide = directory.getByRole('button', { name: '组件使用指南', exact: true })
        const heading = (name) => layout.getByRole('heading', { name, exact: true, level: 2 })
        const entry = (name) => directory.getByRole('button', { name, exact: true })
        const usage = layout.getByRole('region', { name: '用法要求', exact: true })
        const stage = layout.getByRole('region', { name: '交互样例', exact: true })
        const submit = async (value) => {
          await search.fill(value)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === value)
        }
        const returnToResults = async (result, query) => {
          await guide.click()
          await heading('组件搜索结果').waitFor()
          await expect(search).toHaveValue(query)
          await expect(result).toBeFocused()
        }
        const openResult = async (query, label, control, variant = null) => {
          await submit(query)
          const result = entry(label)
          await result.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('control') === control && url.searchParams.get('example') === variant)
          await expect(result).toHaveAttribute('aria-current', 'page')
          return result
        }

        await heading('组件使用指南').waitFor()
        await expect(directory).toBeVisible()
        const device = layout.getByRole('radiogroup', { name: '样例适用端' })
        const hint = page.getByRole('tooltip').filter({ hasText: '可搜索：组件代码名' })
        const originalEntry = entry('单行输入')
        await originalEntry.click()
        await heading('单行输入').waitFor()
        await page.goBack()
        await expect(originalEntry).toBeFocused()
        // 记录短暂抢焦点，避免只检查动画结束后的浮层。
        const firstFocus = await search.evaluateHandle((input) => {
          const events = []
          input.addEventListener('focus', () => events.push(location.search), { once: true })
          return events
        })
        for (const label of ['电脑版', '手机版', '全部']) {
          await device.getByText(label, { exact: true }).click()
          await expect(device.getByRole('radio', { name: label, exact: true })).toBeChecked()
          await expect(hint).toBeHidden()
        }
        await expect(originalEntry).not.toBeFocused()
        await guide.press('Enter')
        await expect(guide).toBeFocused()
        await page.goBack()
        await expect(device.getByRole('radio', { name: '手机版' })).toBeChecked()
        await page.goForward()
        await expect(device.getByRole('radio', { name: '全部' })).toBeChecked()
        await expect(originalEntry).not.toBeFocused()
        assert.deepEqual(await firstFocus.jsonValue(), [], '切换适用端、重复打开指南和浏览筛选历史都不聚焦搜索')
        await firstFocus.dispose()
        assert.equal(await directory.locator('[data-control-group]').count(), 7)
        const dispatch = page.getByRole('tab', { name: '组件样例', exact: true, selected: true })
        await dispatch.waitFor()
        assert.equal(await layout.getByRole('tablist').count(), 0, '默认目录直接使用组件样例外层页签')
        for (const title of ['可交互设计', '设计规范']) {
          await page.getByRole('tab', { name: title, exact: true }).waitFor()
        }

        for (const query of ['BusinessCard', 'BusinessCard.Heading', 'BusinessCard.Body', 'BusinessCard.Footer', '卡片', '业务卡片', '手机卡片', '任务卡片', '进度卡片', '流程跟踪卡片']) {
          const result = await openResult(query, '业务卡片', 'business-card')
          const cards = stage.getByRole('region', { name: '业务卡片样例' })
          await expect(cards.locator('.erp-business-card')).toHaveCount(3)
          if (query === 'BusinessCard') {
            const insets = await cards.locator('.erp-business-card').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).padding))
            assert.deepEqual(insets, ['6px 10px', '8px 10px', '8px 10px'])
            await usageRow(usage, '手机内边距').click()
            await expect(cards.locator('[data-sample-part="card-order"]')).toHaveAttribute('data-sample-usage-highlight', '')
            const order = cards.getByRole('button', { name: '选择订单进度卡片' })
            await order.press('Space')
            await expect(cards.getByRole('status')).toHaveText('当前选择：订单进度卡片')
            await usageRow(usage, '独立操作').click()
            const materials = cards.getByRole('button', { name: '查看2 种物料' })
            await expect(materials).toHaveAttribute('data-sample-usage-highlight', '')
            await materials.click()
            const list = page.getByRole('dialog', { name: '关联物料' })
            await expect(list).toContainText('米白织带')
            await expect.poll(() => list.evaluate((node) => node.contains(document.activeElement))).toBe(true)
            await page.keyboard.press('Escape')
            await expect(list).toBeHidden()
            await expect(materials).toBeFocused()
            await expect(cards.getByRole('status')).toHaveText('当前选择：订单进度卡片')
            await cards.getByRole('button', { name: '选择流程跟踪卡片' }).click()
            await expect(cards.getByRole('status')).toHaveText('当前选择：流程跟踪卡片')
          }
          await returnToResults(result, query)
        }

        const columns = page.getByRole('dialog', { name: /列设置/u })
        const expectColumnsReady = async () => {
          await columns.waitFor()
          await waitForFiniteAnimations(page, { selector: '.erp-business-action-modal--columns' })
          await expect.poll(() => columns.evaluate((node) => node.contains(document.activeElement))).toBe(true)
          await expect(hint).toBeHidden()
        }
        for (const query of ['调整表格列', '列设置']) {
          const result = await openResult(query, '业务工具栏', 'business-toolbar')
          await expectColumnsReady()
          if (query === '调整表格列') await page.keyboard.press('Escape')
          else await columns.getByRole('button', { name: '取消', exact: true }).click()
          await columns.waitFor({ state: 'hidden' })
          const columnTools = layout.getByRole('region', { name: '四业务工具栏组合', exact: true })
            .getByRole('group', { name: '列表工具', exact: true })
            .getByRole('button', { name: '表格工具', exact: true })
          await expect(columnTools).toBeFocused()
          await expect(columnTools).toBeInViewport()
          if (query === '列设置') {
            await columnTools.press('Enter')
            await page.getByRole('menuitem', { name: /列设置/u }).click()
            await expectColumnsReady()
            await columns.getByRole('button', { name: '取消', exact: true }).click()
            await columns.waitFor({ state: 'hidden' })
            await expect(columnTools).toBeFocused()
            await expect(columnTools).toBeInViewport()
          }
          await returnToResults(result, query)
        }

        const dateResult = await openResult('行交期沿用整单', '整单与行交期', 'inherited-date')
        await usage.getByText('清空单独日期后，重新沿用当前整单交期。', { exact: true }).waitFor()
        const comparison = usage.getByRole('region', { name: '日期控件选用', exact: true })
        await comparison.waitFor()
        const comparisonText = await comparison.locator('tbody tr').allTextContents()
        assert.equal(comparisonText.length, 4)
        await page.goBack()
        await heading('组件搜索结果').waitFor()
        await expect(search).toHaveValue('行交期沿用整单')
        await expect(dateResult).toBeFocused()
        await page.goForward()
        await heading('整单与行交期').waitFor()
        await returnToResults(dateResult, '行交期沿用整单')

        for (const [query, label, control, variant, ready] of [
          ['BusinessLineItemsFooter', '空提示', 'app-empty', null, () => stage.locator('[data-empty-demo="form"] .erp-line-items-form__footer:visible').first()],
          ['BusinessRowItemCards', '数据表格 · 单项与整组复制', 'table', 'copy', () => stage.getByRole('button', { name: '复制明细物流单号', exact: true })],
          ['AppReadTable', '数据表格 · 只读表', 'table', 'read', () => stage.getByRole('table', { name: '材料对照示例' })],
          ['AppMatrixTable', '数据表格 · 矩阵表', 'table', 'matrix', () => stage.getByRole('table', { name: '场景核对示例' })],
          ['复制单号或收货信息', '数据表格 · 单项与整组复制', 'table', 'copy', () => stage.getByRole('button', { name: '复制物流单号', exact: true }).first()],
          ['单选供应商', '来源选择 · 单选供应商', 'source-picker', 'supplier', () => stage.getByRole('combobox', { name: '演示供应商', exact: true })],
          ['批量选料', '来源选择 · 批量选料', 'source-picker', 'materials', () => stage.getByRole('button', { name: '选择演示材料', exact: true })],
          ['SearchMatch', '搜索与筛选联动', 'filters', null, () => heading('搜索与筛选联动')],
          ['MobileListSearchHost', '搜索与筛选联动', 'filters', null, () => heading('搜索与筛选联动')],
        ]) {
          const result = await openResult(query, label, control, variant)
          await ready().waitFor()
          if (control === 'table' && ['read', 'matrix'].includes(variant)) {
            const table = ready()
            await expect(table).toHaveAttribute('data-table-kind', variant)
            await expect(table).toHaveAttribute('data-table-lines', 'appearance')
            await expect(table.getByRole('columnheader').first()).toHaveCSS('font-weight', '650')
            if (variant === 'matrix') {
              const pending = table.getByRole('button', { name: '检验 · 无权限 · 待补证据' })
              await pending.press('Enter')
              await expect(pending).toHaveAttribute('aria-pressed', 'true')
              await expect(stage.getByRole('status')).toHaveText('检验 · 无权限 · 暂无执行记录')
            } else {
              await expect(table.getByRole('row', { name: /白色填充棉/u })).toContainText('DEMO-001')
            }
          }
          await returnToResults(result, query)
        }

        const mermaidResult = await openResult('DiagramViewer', '图形查看器', 'diagram-viewer')
        const mermaid = stage.locator('[data-mermaid-status]')
        await assertMermaidDefaultView(page, mermaid, assert)
        await expect(mermaid.locator('.erp-markdown-mermaid__inline-inspection')).toHaveCount(0)
        await expect(mermaid).toHaveAttribute('data-mermaid-direction', 'LR')
        await expect(mermaid.locator('[data-line-kind="exception"]')).toContainText('异常分支 2')
        const exception = mermaid.locator('[data-line-kind="exception"]')
        const selectedWire = mermaid.locator('path[data-graph-wire][data-connection-focus="lit"]')
        await exception.click()
        await expect(selectedWire).toHaveCount(2)
        await expect(mermaid.locator('.erp-connections__detail')).toHaveCount(0)
        await exception.press('ArrowRight')
        await expect(selectedWire).toHaveAttribute('data-graph-wire', 'rejected')
        await exception.press('ArrowLeft')
        await expect(selectedWire).toHaveAttribute('data-graph-wire', 'stopped')
        await exception.press('Escape')
        await expect(selectedWire).toHaveCount(2)
        await mermaid.locator('path[data-graph-wire="rejected"]').press('ArrowRight')
        await expect(selectedWire).toHaveAttribute('data-graph-wire', 'stopped')
        await expect(selectedWire).toBeFocused()
        await expect(selectedWire).toHaveCSS('outline-style', 'none')
        await expect(selectedWire).toHaveCSS('stroke-width', '3px')
        await page.keyboard.press('Escape')
        await expect(selectedWire).toHaveCount(2)
        await mermaid.getByRole('button', { name: '清除', exact: true }).click()
        await expect(mermaid.locator('.erp-connections__legend')).toBeVisible()
        await expect(mermaid.getByRole('slider', { name: '调整图例宽度' })).toHaveCount(0)
        await page.setViewportSize({ width: 1920, height: 1080 })
        await waitForFiniteAnimations(page)
        // 目录和核对步骤之间不足 960px，仍能同时放下原图和图例。
        const frameWidth = () => mermaid.locator('.erp-connections__frame').evaluate((frame) => frame.clientWidth)
        await expect.poll(frameWidth).toBeLessThanOrEqual(960)
        await expect(mermaid.getByRole('slider', { name: '调整图例宽度' })).toBeVisible()
        const sample = mermaid.locator('.erp-markdown-mermaid__canvas > svg')
        await expect.poll(() => sample.evaluate((svg) => svg.getBoundingClientRect().width / svg.viewBox.baseVal.width)).toBeCloseTo(1, 2)
        await page.setViewportSize({ width: 2160, height: 1080 })
        await waitForFiniteAnimations(page)
        await expect.poll(frameWidth).toBeGreaterThan(960)
        await expect(mermaid.getByRole('slider', { name: '调整图例宽度' })).toBeVisible()
        await verifyLegendDivider(page, mermaid, { mermaid: true })
        try {
          await page.emulateMedia({ media: 'print' })
          await expect(mermaid.locator('.app-split-divider')).toHaveCSS('display', 'none')
          await expect(mermaid.locator('.erp-connections__legend')).toHaveCSS('display', 'none')
        } finally {
          await page.emulateMedia({ media: 'screen' })
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await expect(mermaid.getByRole('slider', { name: '调整图例宽度' })).toHaveCount(0)
        const detailRule = usageRow(usage, '交互图与详细样式')
        const checkDiagramDetails = async () => {
          const pair = await assertStraightWires(
            mermaid.locator('g.edgePaths path:is([data-id="rejected"], [data-id="resubmit"])'),
            await mermaid.getAttribute('data-mermaid-direction'),
            2
          )
          assert(pair[0].span * pair[1].span < 0 && Math.abs(pair[0].track - pair[1].track) >= 5,
            '退回和重新提交应分轨并且方向相反')
          await assertSelectedRule(usage, '交互图与详细样式')
          const node = mermaid.locator('[data-mermaid-node-id="review"][data-sample-usage-highlight]')
          const label = mermaid.locator('g.edgeLabel[data-sample-usage-highlight]')
          await expect(node.locator('.erp-mermaid-node-caption')).toHaveText('审核岗')
          await expect(label).toHaveText('通过')
          await assertMarkedTarget(node)
          await assertMarkedTarget(label)
        }
        const detailRow = usage.getByRole('row', { name: /^交互图与详细样式/u })
        await detailRow.getByRole('cell').last().click()
        await checkDiagramDetails()
        await switchMermaidLayout(page, mermaid, assert)
        await expect(mermaid).toHaveAttribute('data-mermaid-direction', 'TB')
        await checkDiagramDetails()
        await detailRule.press('Enter')
        await expect(detailRule).toHaveAttribute('aria-current', 'false')
        await expect(mermaid.locator('[data-sample-usage-highlight]')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '图形查看器样例')
        await mermaid.locator('[data-diagram-zoom-action="fit"]').click()
        await assertMermaidZoomMode(mermaid, assert, 'fit')
        const canvas = mermaid.locator('[data-mermaid-zoom]')
        const zoom = async () => Number(await canvas.getAttribute('data-mermaid-zoom'))
        const fittedZoom = await zoom()
        await mermaid.locator('[data-diagram-zoom-action="zoom-in"]').click()
        await expect.poll(zoom).toBeGreaterThan(fittedZoom)
        await assertMermaidZoomMode(mermaid, assert, null)
        await mermaid.locator('[data-diagram-zoom-action="reset"]').click()
        await expect(canvas).toHaveAttribute('data-mermaid-zoom', '100')

        const fullscreen = mermaid.getByRole('button', { name: '全屏查看示例审核流程', exact: true })
        await fullscreen.click()
        const whole = stage.getByRole('dialog', { name: '示例审核流程全屏查看' })
        await expect(whole).toBeVisible()
        await verifyLegendDivider(page, mermaid, { mermaid: true })
        await expect(whole).toBeVisible()
        await mermaid.getByRole('button', { name: '退出示例审核流程全屏', exact: true }).press('Escape')
        await expect(fullscreen).toBeFocused()
        await assertReadingView(mermaid.locator('[data-diagram-zoom-action="fit-all"]'))

        const exportButton = mermaid.getByRole('button', { name: '导出 SVG', exact: true })
        await usageRow(usage, '导出 SVG').click()
        await expect(exportButton).toHaveAttribute('data-sample-usage-highlight', '')
        const [svgDownload] = await Promise.all([page.waitForEvent('download'), exportButton.click()])
        assert.equal(svgDownload.suggestedFilename(), '示例审核流程.svg')
        const svg = await readFile(await svgDownload.path(), 'utf8')
        assert.match(svg, /<svg\b/u)
        assert.match(svg, /补充资料/u)
        await returnToResults(mermaidResult, 'DiagramViewer')
        for (const query of ['Mermaid', '流程图']) {
          await submit(query)
          await expect(entry('图形查看器')).toBeVisible()
        }

        const noteResult = await openResult('编辑备注', '多行文本', 'text-area')
        const note = stage.getByRole('textbox', { name: '备注', exact: true })
        await note.fill('保留第一行\n保留第二行')
        await chooseUIDesignReading(page, '设计说明')
        await page.waitForURL((url) => url.searchParams.get('view') === 'specification')
        await page.getByRole('tab', { name: '组件样例', exact: true }).click()
        await expect(note).toHaveValue('保留第一行\n保留第二行')
        await page.getByRole('button', { name: '重置演示', exact: true }).click()
        await expect(note).toHaveValue('')
        await returnToResults(noteResult, '编辑备注')

        for (const [query, title, text] of [
          ['维护仓库', '公司共用资料目录的维护操作', '仓库设置及付款方式'],
          ['维护付款方式', '公司共用资料目录的维护操作', '仓库设置及付款方式'],
          ['MaintenanceSelectionBar', '公司共用资料目录的维护操作', 'MaintenanceSelectionBar'],
          ['MainSidebarShell', '主菜单外壳', 'MainSidebarShell.jsx'],
          ['PrintEditableText', '打印纸面文本编辑及采购合同元信息', 'PrintEditableText'],
        ]) {
          await submit(query)
          const result = entry(title)
          await result.press('Enter')
          const row = layout.locator('tr[data-control-guide-match]')
          await expect(row).toContainText(text)
          await expect(row).toBeFocused()
          if (query === 'MainSidebarShell') {
            await expect(row.getByRole('link', { name: '研发控制台', exact: true })).toHaveAttribute('href', '/__dev')
            await expect(row).toContainText('登录 ERP 后从桌面业务汇总打开模块和账号菜单')
          }
          await returnToResults(result, query)
        }

        await submit('没有此组件QZ942')
        await directory.getByText('没有匹配的组件或样例', { exact: true }).waitFor()
        await directory.getByRole('button', { name: '清除搜索', exact: true }).click()
        await heading('组件使用指南').waitFor()
        await expect(search).toHaveValue('')
        await expect(search).toBeFocused()
        assert.equal(await directory.locator('[data-control-group]').count(), 7)
        const catalog = layout.getByRole('document', { name: '组件使用指南', exact: true })
        const dates = catalog.getByRole('region', { name: '日期控件选用', exact: true })
        assert.deepEqual(await dates.locator('tbody tr').allTextContents(), comparisonText, '样例旁与指南共用日期选择规则')
        const pane = layout.locator('.erp-control-library-content')
        const dateLink = dates.getByRole('link', { name: '操作日期输入示例', exact: true })
        await pane.evaluate((element) => { element.scrollTop = 96 })
        await dateLink.scrollIntoViewIfNeeded()
        const scrollTop = await pane.evaluate((element) => element.scrollTop)
        assert(scrollTop > 0, '从已滚动的指南位置打开样例')
        await dateLink.click()
        await heading('日期输入').waitFor()
        await page.goBack()
        await expect(dateLink).toBeFocused()
        const restoredScrollTop = await pane.evaluate((element) => element.scrollTop)
        assert(Math.abs(restoredScrollTop - scrollTop) <= 1, `指南滚动位置应从 ${scrollTop} 恢复，实际为 ${restoredScrollTop}`)

        await page.setViewportSize({ width: 390, height: 844 })
        const narrowResult = await openResult('编辑备注', '多行文本', 'text-area')
        await note.fill('窄屏备注')
        await returnToResults(narrowResult, '编辑备注')
        await expect(narrowResult).toBeInViewport()

        await page.setViewportSize({ width: 1024, height: 900 })
        const formResult = await openResult('业务表单与明细', '业务表单与明细', 'business-form')
        const editor = stage.getByRole('region', { name: '演示采购草稿', exact: true })
        const draft = editor.getByLabel('草稿名称', { exact: true })
        await expect(draft).toHaveValue('毛绒材料采购')
        await draft.fill('待继续编辑的演示草稿')
        await guide.click()
        const discard = page.getByRole('dialog').filter({ hasText: '放弃未保存的修改？' })
        await discard.getByRole('button', { name: '继续编辑', exact: true }).click()
        await expect(draft).toHaveValue('待继续编辑的演示草稿')
        assert.equal(new URL(page.url()).searchParams.get('control'), 'business-form')
        await guide.click()
        await discard.getByRole('button', { name: '放弃修改', exact: true }).click()
        await expect(editor).toBeHidden()
        await heading('组件搜索结果').waitFor()
        await expect(formResult).toBeFocused()
        await page.goBack()
        await expect(draft).toHaveValue('毛绒材料采购')
        await expect(draft).toBeEditable()
        await assertNoHorizontalOverflow(page)

        await page.setViewportSize({ width: 1440, height: 900 })
        await openResult('明细补充区', '业务表单与明细 · 明细补充区', 'business-form', 'adaptive-details')
        const fields = stage.locator('.erp-line-item-details__fields[data-field-layout="adaptive"]:visible')
        const color = fields.getByRole('textbox', { name: '下单颜色', exact: true })
        await expect(fields.getByRole('textbox', { name: '下单材料名称', exact: true })).toBeVisible()
        await color.fill('雾粉')
        const lineName = stage.getByRole('textbox', { name: '第 1 条材料名称', exact: true })
        await lineName.fill('')
        await stage.getByRole('button', { name: '保存', exact: true }).click()
        await expect(stage.getByText('请填写材料名称', { exact: true })).toBeVisible()
        await expect(lineName).toBeFocused()
        await lineName.fill('演示毛绒')
        await stage.getByRole('button', { name: '保存', exact: true }).click()
        await expect(stage.getByText(/上次保存成功/u)).toBeVisible()
        await expect(color).toHaveValue('雾粉')
        await fields.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${outputDir}/dev-ui-adaptive-details.png` })
      },
    },
    {
      name: 'dev-ui-business-field-examples',
      path: '/__dev/ui-design?page=controls&control=inherited-date',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: (page) => page.addInitScript(() => {
        window.sampleClipboard = []
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async (text) => { window.sampleClipboard.push(text) } },
        })
      }),
      verify: async (page) => {
        await page.locator('.erp-control-library-heading')
          .getByRole('heading', { name: '整单与行交期', exact: true }).waitFor()
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.url())
        })
        const inherited = (day) => stage.getByRole('button', { name: new RegExp(`第 1 行交期.*11/${day}`, 'u') })
        const calendar = page.locator('.ant-picker-dropdown:visible')
        const choose = async (date) => {
          await calendar.locator(`[title="${date}"]`).click()
          await calendar.waitFor({ state: 'hidden' })
        }
        await inherited('08').waitFor()
        await stage.getByLabel('整单交期', { exact: true }).click()
        await assertDatePopup(stage.locator('[data-sample-part="delivery-header"] .ant-picker'), calendar.locator('.ant-picker-panel-container'))
        await choose('2026-11-10')
        await inherited('10').waitFor()
        const second = stage.locator('[data-sample-part="delivery-override"] input')
        assert.equal(await second.inputValue(), '2026/11/12')
        await inherited('10').click()
        const first = stage.locator('[data-sample-part="delivery-inherited"] .ant-picker')
        await assertDatePopup(first, calendar.locator('.ant-picker-panel-container'))
        await choose('2026-11-16')
        await expect(first.locator('input')).toHaveValue('2026/11/16')
        assert.equal(await second.inputValue(), '2026/11/12')
        await first.hover()
        await first.locator('.ant-picker-clear').click()
        await inherited('10').waitFor()
        assert.equal(await second.inputValue(), '2026/11/12')

        await page.goto(new URL('/__dev/ui-design?page=controls&control=table', page.url()).href)
        await page.setViewportSize({ width: 1280, height: 720 })
        await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '排序、选行与分页').click()
        const marker = stage.locator('.ant-table-column-sorters[data-sample-usage-highlight]')
        const outlineFits = await marker.evaluate((element) => {
          const content = element.closest('.erp-control-library-content').getBoundingClientRect()
          const box = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          const outline = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
          return box.top - content.top >= outline - 1 && box.left - content.left >= outline - 1
        })
        assert(outlineFits, '定位后给表头标注的完整描边保留空间')
        const selectedMaterial = stage.getByRole('row').filter({ hasText: 'DEMO-003' })
        await selectedMaterial.getByRole('checkbox').check()
        await stage.getByRole('columnheader', { name: '编码', exact: true }).click()
        const materialCodes = stage.locator('tbody tr[data-row-key] td:nth-child(2)')
        assert.deepEqual(await materialCodes.allTextContents(), ['DEMO-001', 'DEMO-002'])
        await stage.getByRole('button', { name: '下一页', exact: true }).click()
        assert.deepEqual(await materialCodes.allTextContents(), ['DEMO-003'])
        assert(await selectedMaterial.getByRole('checkbox').isChecked())

        await page.goto(new URL('/__dev/ui-design?page=controls&control=table&example=copy', page.url()).href)
        await page.setViewportSize({ width: 1440, height: 900 })
        const nextRow = stage.getByRole('row').filter({ hasText: 'SH-DEMO-02' })
        await nextRow.getByRole('button', { name: '复制物流单号', exact: true }).click()
        await page.getByText('物流单号已复制', { exact: true }).waitFor()
        await nextRow.getByRole('button', { name: '复制收货信息', exact: true }).click()
        await page.getByText('收货信息已复制', { exact: true }).waitFor()
        const writes = await page.evaluate(() => window.sampleClipboard)
        assert.deepEqual(writes, ['WL-DEMO-02', '收货人：样例收货人\n收货电话：010-00000000\n收货地址：样例工业园 2 号'])
        assert.equal(await stage.getByLabel('当前选中出货单').innerText(), 'SH-DEMO-01')
        const noTracking = stage.getByRole('row').filter({ hasText: 'SH-DEMO-03' })
        assert.equal(await noTracking.getByRole('button').count(), 0)
        await noTracking.getByRole('radio').check()
        const card = stage.locator('.erp-business-row-item-card:visible')
        await expect(card).toContainText('SH-DEMO-03')
        await expect(card.getByRole('button', { name: '复制明细物流单号' })).toHaveCount(0)
        await expect(card.getByRole('button', { name: '复制出货单号' })).toBeVisible()

        await page.goto(new URL('/__dev/ui-design?page=controls&control=source-picker&example=supplier', page.url()).href)
        const supplier = stage.getByRole('combobox', { name: '演示供应商', exact: true })
        await supplier.press('ArrowDown')
        await supplier.fill('云帆')
        await page.locator('.ant-select-dropdown:visible').getByText('云帆织造', { exact: true }).click()
        assert.equal(await stage.getByLabel('供应商选择结果').innerText(), '云帆织造')
        await stage.locator('.ant-select:visible').hover()
        await stage.locator('.ant-select-clear').click()
        assert.equal(await stage.getByLabel('供应商选择结果').innerText(), '尚未选择供应商')
        await stage.getByRole('radio', { name: '批量选料', exact: true }).locator('..').click()
        // 弹窗打开后背景会从可访问树隐藏，仍需核对触发行的定位状态。
        const searchRule = usageRow(page.locator('.erp-control-usage[aria-label="用法要求"]'), '搜索与分页')
        const dialog = page.getByRole('dialog', { name: /从演示材料库添加/u })
        for (let index = 0; index < 2; index += 1) {
          await searchRule.click()
          await dialog.waitFor()
          await expect(searchRule).toHaveAttribute('aria-current', 'true')
          await dialog.getByRole('button', { name: '取消', exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
          await expect(searchRule).toHaveAttribute('aria-current', 'false')
          assert.equal(await searchRule.getAttribute('data-usage-selected'), null)
        }
        assert.deepEqual(requests, [])
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-simulation-modes',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await page.route('**/rpc/**', (route) => route.abort())
      },
      verify: async (page) => {
        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.method())
        })
        const search = page.getByLabel('搜索组件设计', { exact: true })
        await search.waitFor()
        await expect(page.getByRole('radiogroup', { name: '样例模式' })).toHaveCount(0)
        // 从未筛选的目录取分母，登记和搜索同时漏掉某个样例也必须失败。
        const directory = page.locator('[data-control-entry^="directory:"]')
        await expect(page.locator('[data-control-entry="directory:components"]')).toBeVisible()
        const keys = await directory.evaluateAll((nodes) => nodes
          .map((node) => node.dataset.controlEntry.slice('directory:'.length))
          .filter((key) => key !== 'components'))
        assert.deepEqual(keys.sort(), [...Object.keys(localSimulationChecks), ...Object.keys(simulationTopics)].sort())
        await search.fill('状态模拟')
        await search.press('Enter')
        const results = page.locator('[data-control-entry^="result:"]')
        await expect(results).toHaveCount(keys.length)
        const matches = await results.evaluateAll((nodes) => nodes.map((node) => node.dataset.controlEntry.slice(7)))
        assert.deepEqual(matches.sort(), keys.sort())
        const stage = page.locator('.erp-control-library-stage')
        const states = stage.getByRole('group', { name: '模拟状态', exact: true })
        const state = (name) => states.getByRole('button', { name, exact: true })
        const reset = page.getByRole('button', { name: '重置演示', exact: true })
        for (const key of keys) {
          await page.locator(`[data-control-entry="result:${key}"]`).click()
          const mode = page.getByRole('radiogroup', { name: '样例模式' })
          await expect(mode.getByRole('radio', { name: '状态模拟' })).toBeChecked()
          await expect(mode, key).toBeInViewport({ ratio: 1 })
          await expect(states, key).toBeVisible()
          await expect(states.locator('[aria-pressed="true"]'), key).toHaveCount(1)
          await expect(stage.locator('[data-sample-part="simulation-play"]'), key).toHaveCount(canPlaySimulation(key) ? 1 : 0)
          const selected = async (label) => expect(state(label), key).toHaveAttribute('aria-pressed', 'true')
          if (key === 'split-divider') {
            const handle = stage.getByRole('slider', { name: '调整文档列表宽度' })
            await expect(handle).toBeVisible()
            await stage.getByRole('button', { name: '实施手册', exact: true }).click()
            await state('固定分栏').click()
            await expect(handle).toHaveCount(0)
            await expect(stage.getByLabel('文档正文')).toContainText('实施手册')
            await reset.click()
            await expect(handle).toBeVisible()
            await expect(stage.getByLabel('文档正文')).toContainText('产品与路线')
          }
          if (key === 'workbench-layout') {
            const operations = stage.locator('[data-demo-workbench-area="operations"]')
            await state('核对生产用料').click()
            await expect(operations).toContainText('核对生产用料')
            await expect(stage.locator('[data-demo-workbench-area="content"]')).toContainText('已核对的用料清单')
            await stage.getByRole('button', { name: /3 · 下达生产订单/u }).click()
            await selected('下达生产订单')
            await reset.click()
            await selected('创建生产订单草稿')
          }
          if (key === 'directory') {
            const menu = stage.getByRole('navigation', { name: '目录导航样例' })
            await menu.getByRole('button', { name: '全部收起' }).click()
            await state('缺件处理').click()
            await expect(menu.locator('[aria-current="location"]')).toHaveText('缺件处理')
            await expect(menu.locator('[aria-current="location"]')).toBeVisible()
            await expect(stage.getByRole('heading', { name: '缺件处理' })).toBeInViewport()
            await menu.getByText('核对清单', { exact: true }).click()
            await selected('核对清单')
            await reset.click()
            await selected('交接总览')
          }
          if (key === 'chain-view-picker') {
            await state('业务全流程地图').click()
            await stage.getByLabel('流程范围：业务全流程地图', { exact: true }).click()
            await page.getByLabel('选择流程范围', { exact: true }).getByRole('button', { name: '采购下单到入库应付' }).click()
            await selected('采购下单到入库应付')
            await reset.click()
            await selected('委外发料到回货应付')
          }
          if (key === 'help') {
            const empty = stage.locator('[data-sample-part="lineage-empty"]')
            await state('筛选无结果').click()
            await expect(empty).toContainText('当前筛选条件下无匹配记录')
            await empty.getByRole('button', { name: '清空筛选' }).click()
            await selected('暂无记录')
            await expect(empty).toContainText('数据来源')
            await state('筛选无结果').click()
            await reset.click()
            await selected('暂无记录')
          }
          if (key === 'diagram-viewer') {
            const node = stage.locator('[data-mermaid-node-id="revise"]')
            await state('补充资料').click()
            await expect(node).toHaveAttribute('aria-pressed', 'true')
            await node.press('Enter')
            await selected('未选节点')
            await reset.click()
            await selected('确认完成')
            await expect(stage.locator('[data-mermaid-node-id="complete"]')).toHaveAttribute('aria-pressed', 'true')
          }
          if (key === 'inherited-date') {
            await state('沿用整单').click()
            await stage.getByRole('button', { name: /第 1 行交期.*11\/08/u }).click()
            await page.locator('.ant-picker-dropdown:visible [title="2026-11-16"]').click()
            await selected('单行改期')
            await state('沿用整单').click()
            await expect(stage.getByRole('button', { name: /第 1 行交期.*11\/08/u })).toBeVisible()
          }
          if (key === 'select') {
            const save = stage.getByRole('button', { name: '保存样例', exact: true })
            await save.click()
            await expect(stage.getByText('已保存样例', { exact: true })).toBeVisible()
            await state('错误').click()
            await expect(stage.getByRole('alert')).toBeVisible()
            await expect(save).toBeDisabled()
            await expect(stage.getByText('已保存样例', { exact: true })).toHaveCount(0)
            await state('正常').click()
            await expect(save).toBeEnabled()
          }
          if (key === 'date-time') {
            await state('错误').click()
            await expect(stage.getByRole('alert')).toContainText('截止时间')
            await state('正常').click()
            await expect(stage.getByRole('alert')).toHaveCount(0)
          }
          if (key === 'input') {
            const input = stage.getByLabel('产品名称', { exact: true })
            await input.fill('保留我的输入')
            await state('禁用').click()
            await expect(input).toBeDisabled()
            await state('错误').click()
            await expect(stage.getByRole('alert')).toBeVisible()
            await state('正常').click()
            await expect(input).toHaveValue('保留我的输入')
            await reset.click()
            await expect(input).toHaveValue('布偶熊')
            await chooseSampleMode(page, '基础样例')
            await expect(states).toHaveCount(0)
            await chooseSampleMode(page, '状态模拟')
          }
          if (key === 'actions') {
            await state('禁用').click()
            await expect(stage.locator('[data-sample-part="action-save"]')).toBeDisabled()
          }
          if (key === 'business-card') {
            const card = stage.locator('.erp-business-card')
            const order = card.getByRole('button', { name: /云朵小熊/u })
            const attachment = card.getByRole('button', { name: '查看订单附件' })
            const image = card.getByRole('img', { name: '云朵小熊工艺参考图' })
            await expect(card).toHaveCSS('padding', '8px 10px')
            await state('紧凑卡片').click()
            await expect(card).toHaveCSS('padding', '6px 10px')
            await state('普通卡片').click()
            await order.click()
            await expect(state('展开有附件')).toHaveAttribute('aria-pressed', 'true')
            await waitForFiniteAnimations(page)
            const gaps = await attachment.evaluate((button) => {
              const root = button.closest('.erp-business-card')
              const box = button.getBoundingClientRect()
              return [
                box.top - root.querySelector('dl').getBoundingClientRect().bottom,
                root.getBoundingClientRect().bottom - root.clientTop - box.bottom,
              ]
            })
            assert.deepEqual(gaps, [8, 8])
            await attachment.click()
            await expect(image).toBeVisible()
            await state('展开无操作').click()
            await expect(image).toHaveCount(0)
            await expect(card.getByRole('button', { name: /订单附件/u })).toHaveCount(0)
            assert.equal(await card.evaluate((root) => root.getBoundingClientRect().bottom -
              root.clientTop - root.querySelector('dl').getBoundingClientRect().bottom), 8)
            await order.click()
            await expect(card.locator('dl')).toHaveCount(0)
            for (const label of ['图片铺满', '分隔线铺满', '表格铺满']) {
              await state(label).click()
              const strip = card.locator('[data-card-bleed]')
              await expect(strip).toBeVisible()
              const bounds = await strip.evaluate((node) => {
                const root = node.closest('.erp-business-card')
                const outer = root.getBoundingClientRect()
                const inner = node.getBoundingClientRect()
                return [inner.left - outer.left - root.clientLeft, outer.right - inner.right - root.clientLeft, root.scrollWidth - root.clientWidth]
              })
              assert.deepEqual(bounds, [0, 0, 0], label)
            }
            const table = card.getByRole('region', { name: '订单用料' })
            assert.ok(await table.evaluate((node) => {
              node.scrollLeft = node.scrollWidth
              return node.scrollLeft > 0
            }))
            await reset.click()
            await expect(state('普通卡片')).toHaveAttribute('aria-pressed', 'true')
            await expect(table).toHaveCount(0)
          }
          if (key === 'mobile-menu-item') {
            const display = stage.getByRole('button', { name: /^显示设置/u })
            await state('正常').click()
            await expect(display).toContainText('浅色 · 藕紫')
            await expect(display.locator('[data-warning]')).toHaveCount(0)
            await state('保存失败').click()
            await expect(display.locator('[data-warning]')).toHaveText('保存失败，需重试')
            await display.press('Enter')
            await expect(stage.getByRole('status')).toHaveText('已点击「显示设置」')
            await expect(page.getByRole('dialog')).toHaveCount(0)
          }
          if (key === 'app-modal') {
            await state('打开').click()
            const dialog = page.getByRole('dialog', { name: '共享标准弹窗' })
            await expect(dialog).toBeVisible()
            await waitForFiniteAnimations(page, { selector: '.ant-modal-root' })
            await dialog.getByRole('button', { name: '关闭', exact: true }).last().press('Escape')
            await expect(dialog).toBeHidden()
            await expect(state('已关闭')).toHaveAttribute('aria-pressed', 'true')
          }
          if (key === 'pagination') {
            await state('加载失败').click()
            await stage.getByRole('button', { name: '重试', exact: true }).click()
            await expect(state('正常')).toHaveAttribute('aria-pressed', 'true')
          }
          await page.getByRole('navigation', { name: '组件设计目录' }).getByRole('button', { name: '组件使用指南', exact: true }).click()
          await expect(results).toHaveCount(keys.length)
        }
        assert.deepEqual(requests, [], '切换模拟模式不得访问业务接口')
      },
    },
    {
      name: 'dev-ui-control-simulation',
      path: '/__dev/ui-design?page=controls&control=business-form',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/**', (route) => route.abort())
      },
      verify: async (page) => {
        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.method())
        })
        const stage = page.locator('.erp-control-simulation')
        const tabs = stage.getByRole('tablist', { name: '业务状态样例' })
        const tab = (name) => tabs.getByRole('tab', { name, exact: true })
        const button = (name) => stage.getByRole('button', { name, exact: true })
        const state = (name) => stage.getByRole('group', { name: '模拟状态' }).getByRole('button', { name, exact: true })
        const text = (name) => stage.getByText(name, { exact: true })
        const reset = page.getByRole('button', { name: '重置演示', exact: true })
        const checkState = async (name) => expect(state(name)).toHaveAttribute('aria-pressed', 'true')
        await chooseSampleMode(page, '状态模拟')
        await checkState('保存失败')
        await expect(tabs.getByRole('tab')).toHaveCount(4)
        await page.screenshot({ path: `${outputDir}/control-simulation-form.png` })
        const quantity = stage.getByLabel('浅灰短毛绒采购数量')
        const initialQuantity = await quantity.inputValue()
        for (const value of ['-1', '0', '', '33']) {
          await state('编辑中').click()
          await quantity.fill(value)
          await state('校验错误').click()
          await expect(text('请填写正数')).toBeVisible()
          await state('待确认').click()
          await button('查询结果').click()
          await checkState('已保存')
          await expect(quantity).toHaveValue(value === '33' ? value : initialQuantity)
        }
        await reset.click()
        await checkState('保存失败')
        await button('重试保存').click()
        await checkState('保存中')
        await tab('来源选择').click()
        await expect(button('确认带入（1）')).toBeEnabled()
        await button('确认带入（1）').click()
        await expect(text('深蓝织带')).toBeVisible()
        await state('校验错误').click()
        await expect(text('请填写正数')).toBeVisible()
        await stage.getByLabel('浅灰短毛绒采购数量').fill('36')
        await stage.getByLabel('草稿名称').fill('首批材料')
        await button('保存草稿').click()
        await checkState('已保存')
        await state('待确认').click()
        await expect(button('保存草稿')).toHaveCount(0)
        await button('查询结果').click()
        await checkState('已保存')
        await state('只读').click()
        await tab('来源选择').click()
        await expect(button('确认带入（0）')).toBeDisabled()
        await button('取消').click()
        await state('编辑中').click()
        await expect(stage.getByLabel('草稿名称')).toHaveValue('首批材料')
        await button('从材料库添加').click()
        const search = stage.getByRole('searchbox', { name: '搜索材料' })
        await search.fill('绒布')
        await state('读取失败').click()
        await button('重新加载').click()
        await checkState('已选中')
        await expect(search).toHaveValue('绒布')
        await expect(stage.getByLabel('选择DEMO-004')).toBeChecked()
        await state('已停用').click()
        await expect(stage.getByLabel('选择DEMO-006')).toBeDisabled()
        await state('正常').click()
        await expect(stage.getByLabel('选择DEMO-002')).toBeDisabled()
        await button('下一页').click()
        await stage.getByLabel('选择DEMO-004').check()
        await button('上一页').click()
        await button('确认带入（1）').click()
        await expect(text('米白绒布')).toBeVisible()
        await expect(stage.getByLabel('浅灰短毛绒采购数量')).toHaveValue('36')
        await button('从材料库添加').click()
        await button('确认带入（1）').click()
        await expect(text('浅粉缎带')).toBeVisible()
        await tab('来源选择').click()
        const exhausted = text('所有可用材料均已带入')
        await state('已选中').click()
        await expect(exhausted).toBeVisible()
        await expect(button('确认带入（0）')).toBeDisabled()
        await button('播放流程').click()
        await expect(button('定格演示')).toBeVisible()
        await expect(exhausted).toBeHidden()
        await expect(exhausted).toBeVisible({ timeout: 10000 })
        await expect(button('播放流程')).toBeVisible()
        await expect(button('确认带入（0）')).toBeDisabled()
        await button('返回业务表单').click()
        await button('移除浅粉缎带').click()
        await button('从材料库添加').click()
        await checkState('已选中')
        await expect(exhausted).toHaveCount(0)
        await expect(stage.getByLabel('选择DEMO-005')).toBeChecked()
        await button('确认带入（1）').click()
        await expect(text('浅粉缎带')).toHaveCount(1)
        await tab('数据表格').click()
        await expect(tab('数据表格')).toHaveAttribute('aria-selected', 'true')
        await stage.getByLabel('选中DEMO-001').check()
        await expect(stage.getByLabel('选中DEMO-001')).toBeChecked()
        const codeColumn = stage.locator('th').filter({ hasText: '编码' })
        await codeColumn.click()
        await expect(codeColumn).toHaveAttribute('aria-sort', 'ascending')
        await expect(stage.getByLabel('选中DEMO-001')).toBeChecked()
        await state('刷新失败').click()
        await expect(text('刷新失败，仍显示上次结果')).toBeVisible()
        await button('重试').click()
        await checkState('正常')
        await expect(stage.getByLabel('选中DEMO-001')).toBeChecked()
        await expect(stage.getByLabel('选中DEMO-003')).toBeChecked()
        await expect(stage.locator('tbody tr.ant-table-row').first()).toContainText('DEMO-001')
        await state('无权限').click()
        await expect(stage.locator('table')).toHaveCount(0)
        await tab('审批任务').click()
        await expect(stage.getByRole('tab', { name: /结果回执/u })).toHaveCount(0)
        await button('退回').click()
        await button('确认退回').click()
        await expect(text('请填写退回原因')).toBeVisible()
        await stage.getByLabel('处理意见').fill('请补充材料色卡')
        await button('确认退回').click()
        await expect(text('材料申请已退回')).toBeVisible()
        await expect(stage.locator('.erp-sim-receipt')).toContainText('请补充材料色卡')
        await stage.getByRole('tab', { name: '处理记录' }).click()
        await expect(text('材料申请已退回')).toBeVisible()
        await expect(stage.locator('.erp-sim-receipt')).toContainText('请补充材料色卡')
        await state('待确认').click()
        await button('查询结果').click()
        await expect(text('材料申请已通过')).toBeVisible()
        await state('待审批').click()
        await stage.getByRole('tab', { name: '同单关联' }).press('ArrowLeft')
        await expect(button('前往办理')).toHaveCount(0)
        await stage.getByRole('tab', { name: '任务详情' }).click()
        await button('通过').click()
        await button('确认通过').click()
        await checkState('提交中')
        await expect(text('材料申请已通过')).toBeVisible()
        await expect(button('返回任务信息')).toHaveCount(0)
        await stage.getByRole('tab', { name: '任务详情' }).click()
        await expect(button('查看结果回执')).toHaveCount(0)
        await stage.getByRole('tab', { name: '处理记录' }).click()
        await expect(text('材料申请已通过')).toBeVisible()
        await expect(stage.locator('.erp-sim-receipt')).toContainText('SQ-1221-06')
        await state('只读').click()
        await expect(stage.getByRole('tab', { name: /任务办理/u })).toHaveCount(0)
        await expect(button('通过')).toHaveCount(0)
        await page.getByRole('radiogroup', { name: '组件样例主题' }).getByText('深色', { exact: true }).click()
        await page.setViewportSize({ width: 390, height: 844 })
        for (const name of ['业务表单', '来源选择', '数据表格', '审批任务']) {
          await tab(name).click()
          await expect(tab(name)).toHaveAttribute('aria-selected', 'true')
          await waitForFiniteAnimations(page, { selector: '.erp-sim-tabs' })
          await button('播放流程').evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await button('播放流程').click()
          await button('定格演示').click()
          await expect(button('继续播放')).toBeVisible()
          await button('继续播放').click()
          await reset.click()
          await expect(button('播放流程')).toBeVisible()
          for (const chip of await stage.getByRole('group', { name: '模拟状态' }).getByRole('button').all()) {
            await chip.click()
            await expect(chip).toHaveAttribute('aria-pressed', 'true')
            assert(await stage.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), name)
          }
        }
        await assertNoHorizontalOverflow(page, '四类业务状态模拟')
        await chooseSampleMode(page, '基础样例')
        await expect(stage).toHaveCount(0)
        await expect(page.getByText('样例任务：核对采购资料', { exact: true })).toBeVisible()
        await page.setViewportSize({ width: 1440, height: 900 })
        const directorySearch = page.getByLabel('搜索组件设计', { exact: true })
        await directorySearch.fill('播放流程')
        await directorySearch.press('Enter')
        const results = page.locator('[data-control-entry^="result:"]')
        await expect(results).toHaveCount(5)
        await expect(page.getByRole('button', { name: '查看样例：附件上传', exact: true })).toBeVisible()
        await page.getByRole('button', { name: '查看样例：任务详情页签', exact: true }).click()
        await checkState('待审批')
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        await usageRow(usage, '模拟状态').click()
        await expect(stage.locator('[data-sample-part="simulation-controls"]')).toHaveAttribute('data-sample-usage-highlight', '')
        await button('播放流程').click()
        await expect(text('材料申请已通过')).toBeVisible({ timeout: 12000 })
        await checkState('已通过')
        assert.deepEqual(requests, [], '模拟场景不得接触 ERP 业务接口')
      },
    },
    {
      name: 'dev-ui-attachment-upload',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/**', (route) => route.abort())
      },
      verify: async (page) => {
        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.method())
        })
        const search = page.getByLabel('搜索组件设计', { exact: true })
        const submit = async (query) => {
          await search.fill(query)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === query)
        }
        const result = (title) => page.getByRole('button', { name: `查看样例：${title}`, exact: true })
        for (const term of ['说明标题', '保存说明']) {
          await submit(term)
          await expect(result('业务编辑弹窗')).toContainText(term)
        }
        for (const term of ['工艺参考图', '模拟图片', '上传附件', '文件上传', '选择文件', '添加附件', '拖拽上传', '上传 进度', 'Upload', 'BusinessAttachmentPanel', '加入示例文件', '播放进度', '附件 待确认', '上传']) {
          await submit(term)
          await expect(result('附件上传')).toBeVisible()
        }
        await page.getByRole('button', { name: '查看用法：业务附件展示与办理', exact: true }).click()
        const row = page.locator('[data-control-guide-match]')
        await expect(row).toBeFocused()
        const centered = await row.evaluate((item) => {
          const box = item.getBoundingClientRect()
          const pane = item.closest('.erp-control-library-content').getBoundingClientRect()
          return Math.abs(box.top + box.height / 2 - pane.top - pane.height / 2) < pane.height / 5
        })
        assert(centered, '匹配用法应在阅读区中部')
        await page.goBack()
        await expect(search).toHaveValue('上传')
        await result('附件上传').click()
        await expect(page.getByRole('button', { name: '加入示例文件', exact: true })).toBeVisible()
        await expect(page.getByRole('group', { name: '模拟状态', exact: true })).toHaveCount(0)
        const samples = page.getByRole('region', { name: '交互样例', exact: true })
        for (const [file, width, height] of [
          ['工艺参考图.jpg', 627, 627],
          ['产品参考图.jpg', 1280, 1280],
          ['物料参考图.jpg', 1200, 675],
        ]) {
          const row = samples.locator('.business-attachment-panel__row').filter({ hasText: file })
          await row.getByRole('button', { name: '预览附件' }).click()
          const dialog = page.getByRole('dialog', { name: file, exact: true })
          const img = dialog.locator('img')
          await expect(img).toBeVisible()
          const result = await img.evaluate(async (image) => {
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = 104
            canvas.height = 40
            const ctx = canvas.getContext('2d')
            const unit = Math.min(image.naturalWidth, image.naturalHeight) / 600
            ctx.drawImage(image, 16 * unit, 16 * unit, 104 * unit, 40 * unit, 0, 0, 104, 40)
            const pixels = ctx.getImageData(0, 0, 104, 40).data
            let ink = 0
            let paper = 0
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i] < 75 && pixels[i + 1] > pixels[i] + 25) ink++
              if (pixels[i] > 225 && pixels[i + 1] > 225 && pixels[i + 2] > 225) paper++
            }
            const bytes = await (await fetch(image.src)).arrayBuffer()
            const digest = await crypto.subtle.digest('SHA-256', bytes)
            return { width: image.naturalWidth, height: image.naturalHeight, ink, paper, digest: Array.from(new Uint8Array(digest)) }
          })
          assert.deepEqual([result.width, result.height], [width, height], file)
          assert(result.ink > 2000 && result.paper > 200, `${file} 应在图片内保留参考图角标与文字`)
          await waitForFiniteAnimations(page)
          await dialog.locator('.ant-modal-close').press('Escape')
          await expect(dialog).toBeHidden()
          const waiting = page.waitForEvent('download')
          await row.getByRole('button', { name: '下载附件' }).click()
          const download = await waiting
          assert.equal(download.suggestedFilename(), file)
          const bytes = await readFile(await download.path())
          assert.deepEqual(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))), result.digest, file)
        }
        await chooseSampleMode(page, '状态模拟')
        await chooseSampleMode(page, '基础样例')
        await expect(page.getByRole('group', { name: '模拟状态', exact: true })).toHaveCount(0)
        await chooseSampleMode(page, '状态模拟')
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const add = stage.getByRole('button', { name: '加入示例文件', exact: true })
        const send = stage.getByRole('button', { name: '上传 2 个文件', exact: true })
        const reset = page.getByRole('button', { name: '重置演示' })
        const rows = stage.locator('.business-attachment-panel__row')
        const states = stage.getByRole('group', { name: '模拟状态', exact: true })
        const state = (name) => states.getByRole('button', { name, exact: true })
        const play = stage.getByRole('button', { name: '播放流程', exact: true })
        const resume = stage.getByRole('button', { name: '继续播放', exact: true })
        const freeze = stage.getByRole('button', { name: '定格演示', exact: true })
        const progress = stage.getByRole('progressbar')
        const uploaded = rows.getByText('已上传', { exact: true })
        await expect(states.getByRole('button')).toHaveCount(8)
        await expect(state('无附件')).toHaveAttribute('aria-pressed', 'true')
        await state('待上传').click()
        await expect(rows).toHaveCount(2)
        await expect(send).toBeEnabled()
        await state('上传中').click()
        await expect(progress).toHaveAttribute('aria-valuenow', '60')
        await expect(uploaded).toHaveCount(1)
        await expect(rows.getByText('等待上传', { exact: true })).toHaveCount(1)
        await stage.screenshot({ path: `${outputDir}/upload-scenes-sending.png` })
        await resume.click()
        // 先在实际处理阶段定格，再核对进度和回执，避免在两次轮询之间错过短暂状态。
        await rows.getByText('服务端处理中', { exact: true }).waitFor()
        await freeze.click()
        await expect(state('处理中')).toHaveAttribute('aria-pressed', 'true')
        await expect(progress).toHaveCount(0)
        await expect(rows.getByText('服务端处理中', { exact: true })).toBeVisible()
        await expect(uploaded).toHaveCount(1)
        await state('已上传').click()
        await expect(uploaded).toHaveCount(2)
        await state('处理中').click()
        await expect(rows.getByText('服务端处理中', { exact: true })).toBeVisible()
        await expect(resume).toBeVisible()
        await expect(progress).toHaveCount(0)
        await state('部分失败').click()
        await expect(rows.getByText('上传失败', { exact: true })).toHaveCount(1)
        await rows.getByRole('button', { name: '重试附件 工艺说明.txt' }).click()
        await expect(uploaded).toHaveCount(2)
        await expect(rows).toHaveCount(2)
        await state('待确认').click()
        const uncertain = rows.filter({ hasText: '结果待确认' })
        await expect(uncertain.getByRole('button', { name: /重试/u })).toHaveCount(0)
        await uncertain.getByRole('button', { name: '重新核对' }).click()
        await expect(uploaded).toHaveCount(2)
        await expect(uncertain).toHaveCount(1)
        await uncertain.getByRole('button', { name: '移除待上传附件' }).click()
        await expect(rows).toHaveCount(2)
        await expect(state('已上传')).toHaveAttribute('aria-pressed', 'true')
        await state('只读').click()
        await expect(stage.locator('input[type="file"]')).toHaveCount(0)
        await expect(rows.getByRole('button', { name: '下载附件' })).toHaveCount(2)
        await expect(rows.getByRole('button', { name: /撤销附件|移除待上传附件/u })).toHaveCount(0)
        await rows.getByRole('button', { name: '预览附件' }).click()
        const preview = page.getByRole('dialog', { name: '工艺参考图.jpg' })
        await expect(preview.locator('img')).toBeVisible()
        await waitForFiniteAnimations(page)
        assert(await preview.locator('img').evaluate((image) => image.complete && image.naturalWidth === 627 && image.naturalHeight === 627))
        await preview.locator('.ant-modal-close').press('Escape')
        await expect(preview).toBeHidden()
        const download = page.waitForEvent('download')
        await rows.filter({ hasText: '工艺说明.txt' }).getByRole('button', { name: '下载附件' }).click()
        assert.equal((await download).suggestedFilename(), '工艺说明.txt')
        await state('无附件').click()
        await expect(rows).toHaveCount(0)
        await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '排队与进度').click()
        await expect(add).toHaveAttribute('data-sample-usage-highlight', '')
        await add.click()
        await expect(rows).toHaveCount(2)
        await expect(send).toHaveAttribute('data-sample-usage-highlight', '')
        await send.click()
        await expect(stage.locator('.business-attachment-panel__summary')).toHaveAttribute('data-sample-usage-highlight', '')
        await expect(stage.getByText('等待上传', { exact: true })).toBeVisible()
        await stage.getByRole('progressbar').first().waitFor()
        const issue = page.getByRole('dialog', { name: '部分附件上传失败', exact: true })
        await issue.waitFor()
        await expect(issue).toContainText('工艺说明.txt')
        await expect(issue).not.toContainText('材料清单.txt')
        await issue.getByRole('button', { name: '重试失败项（1）', exact: true }).click()
        await expect(rows.getByText('已上传', { exact: true })).toHaveCount(2)
        await expect(rows).toHaveCount(2)
        await reset.click()
        await expect(rows).toHaveCount(0)
        await page.setViewportSize({ width: 390, height: 844 })
        await stage.getByText('全部成功', { exact: true }).click()
        const input = stage.locator('input[type="file"][multiple]').first()
        await input.setInputFiles({ name: '本地说明.txt', mimeType: 'text/plain', buffer: Buffer.from('local') })
        await expect(rows).toHaveCount(1)
        await stage.getByRole('button', { name: '上传 1 个文件', exact: true }).click()
        await expect(rows.getByText('已上传', { exact: true })).toHaveCount(1)
        await assertNoHorizontalOverflow(page, '手机附件演示')
        await state('上传中').click()
        await expect(progress).toHaveAttribute('aria-valuenow', '60')
        await assertNoHorizontalOverflow(page, '手机附件场景切换')
        await expect(states.getByRole('button')).toHaveCount(8)
        assert(await states.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
        await stage.screenshot({ path: `${outputDir}/upload-scenes-mobile.png` })
        await reset.click()
        await expect(rows).toHaveCount(0)
        await play.click()
        await expect(uploaded).toHaveCount(3, { timeout: 20000 })
        await expect(state('已上传')).toHaveAttribute('aria-pressed', 'true')
        await reset.click()
        await add.click()
        await send.click()
        await stage.getByRole('progressbar').first().waitFor()
        await reset.click()
        await expect(rows).toHaveCount(0)
        await expect(issue).toBeHidden()
        assert.deepEqual(requests, [], '演示不能请求业务数据')
      },
    },
    {
      name: 'dev-ui-shared-component-catalog',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        const catalog = page.getByRole('document', {
          name: '组件使用指南',
          exact: true,
        })
        await catalog.waitFor()
        await page.getByRole('heading', { name: '组件使用指南', exact: true }).waitFor()
        for (const title of ['日期控件选用', '操作样例与真实页面', '正式组件选用说明']) {
          await catalog.getByRole('heading', { name: title, exact: true }).waitFor()
        }
        assert.equal(await page.getByRole('button', { name: /重置演示/u }).count(), 0, '指南不显示演示重置动作')
        const source = await readFile(
          new URL(
            '../../../docs/engineering/前端实现与交互约定.md',
            import.meta.url
          ),
          'utf8'
        )
        const chapter = findUIDesignChapter(
          readUIDesignChapters(source),
          '组件复用与使用入口--shared-component-entrypoints'
        )
        const rows = chapter.content
          .split(/\n\s*\n/u)
          .filter((block) => block.startsWith('| '))
          .flatMap((block) => block.split('\n').filter((line) => line.startsWith('| ')).slice(2))
        assert.equal(
          await catalog.locator('.erp-control-library-reference tbody tr').count(),
          rows.length,
          '选用表直接呈现正式文档全部入口'
        )
        for (const name of [
          'DateInput',
          'DateTimeInput',
          'DateRangeFilter',
          'common/components/diagram/DiagramViewer.jsx',
          'PrintEditableText',
          'MaterialContractMetaPair',
        ]) {
          await catalog.locator('tbody td:nth-child(2)').filter({ hasText: name }).waitFor()
        }
        const sampleLinks = catalog.getByRole('region', { name: '组件样例与真实页面', exact: true })
        await expect(sampleLinks.getByRole('row', { name: /图形查看器/u })).toContainText('业务规则 · 状态流转')
        for (const row of await sampleLinks.locator('tbody tr').all()) {
          const sample = row.getByRole('link', { name: /^操作.+示例$/u })
          assert.equal(await sample.count(), 1, '目录提供当前组件样例入口')
          const target = await sample.getAttribute('href')
          assert(target.startsWith('/__dev/ui-design?page=controls&control='))
          assert.equal(await row.getByRole('link').count(), 1, '组件目录每行只保留一个样例与用法入口')
          assert.equal(await row.locator('[data-usage-variant]').count(), 0, '在样例内切换变体')
          const consumer = row.locator('td').nth(1)
          assert.ok((await consumer.locator('span').first().innerText()).trim(), '保留真实消费者名称')
          assert.ok((await consumer.locator('p').innerText()).trim(), '保留对应业务核对任务')
        }
        assert.equal(await catalog.locator('a[href^="/erp/"], a[target="_blank"]').count(), 0, '设计目录沿用控制台规范，不附加业务快捷跳转')
        const designLink = catalog.getByRole('link', { name: '下拉选择与清空', exact: true })
        assert((await designLink.getAttribute('href')).startsWith('/__dev/docs?path='), '嵌入文档沿用项目阅读器解析相对链接')
        const search = page.getByLabel('搜索组件设计', { exact: true })
        const directory = page.getByRole('navigation', {
          name: '组件设计目录',
          exact: true,
        })
        const catalogEntry = directory.getByRole('button', { name: '组件使用指南', exact: true })
        const inputGroup = directory.getByRole('region', { name: '录入与选值', exact: true })
        const filterGroup = directory.getByRole('region', { name: '搜索与筛选', exact: true })
        const tableGroup = directory.getByRole('region', { name: '表格与分页', exact: true })
        const navigationGroup = directory.getByRole('region', { name: '导航与视图', exact: true })
        const compositionGroup = directory.getByRole('region', { name: '页面布局与组合', exact: true })
        const paginationEntry = tableGroup.getByRole('button', { name: '分页', exact: true })
        const selectEntry = inputGroup.getByRole('button', { name: '下拉选择', exact: true })
        const componentName = page.locator('.erp-control-library-heading code')
        const groupTitles = ['录入与选值', '搜索与筛选', '表格与分页', '导航与视图', '弹窗与详情分栏', '操作与反馈', '页面布局与组合']
        const submitSearch = async (query) => {
          await search.fill(query)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === query)
        }
        await directory.locator('.erp-directory-header').getByText('组件目录', { exact: true }).waitFor()
        assert.equal(await directory.locator('.erp-directory-item').first().innerText(), '组件使用指南', '指南固定在目录首项')
        assert.deepEqual(await directory.locator('[data-control-group] > button[aria-expanded] > span:first-child').allTextContents(), groupTitles)
        const entries = await directory.locator('.erp-directory-branch button > span:first-child').allTextContents()
        const branchLayout = await inputGroup.evaluate((group) => {
          const branch = group.querySelector('.erp-directory-branch')
          const parentLabel = group.querySelector(':scope > button[aria-expanded] > span:first-child')
          const childLabel = branch.querySelector('button > span:first-child')
          return {
            indent: childLabel.getBoundingClientRect().left - parentLabel.getBoundingClientRect().left,
            guideWidth: getComputedStyle(branch).borderInlineStartWidth,
          }
        })
        assert.deepEqual(branchLayout, { indent: 16, guideWidth: '1px' }, '组件分组使用共用缩进与引导线')
        assert.equal(entries.length, new Set(entries).size, '每个样例在目录中只有一个入口')
        const guideEntries = await catalog.getByRole('link', { name: /^操作.+示例$/u }).allTextContents()
        assert.deepEqual(entries.sort(), guideEntries.sort(), '分组完整覆盖选用页的样例入口')
        assert.equal(await directory.locator('code').count(), 0, '代码名放在样例正文')
        const collapse = directory.getByRole('button', { name: '全部收起', exact: true })
        const expand = directory.getByRole('button', { name: '全部展开', exact: true })
        const header = directory.locator('.erp-directory-header')
        const headerTitle = header.getByText('组件目录', { exact: true })
        const assertHeaderAligned = async (action) => {
          const titleBox = await headerTitle.boundingBox()
          const buttonBox = await action.boundingBox()
          assert(buttonBox.x > titleBox.x + titleBox.width)
          assert(Math.abs(titleBox.y + titleBox.height / 2 - buttonBox.y - buttonBox.height / 2) <= 2)
        }
        await assertHeaderAligned(collapse)
        await collapse.press('Enter')
        await expect(expand).toBeFocused()
        await expect(directory.locator('[data-control-group] [aria-expanded="false"]')).toHaveCount(7)
        await expect(directory.locator('.erp-directory-branch button:visible')).toHaveCount(0)
        await expect(catalogEntry).toBeVisible()
        await expect(filterGroup.locator('.erp-control-match-count')).toHaveText('7')
        const filters = filterGroup.getByRole('button', { name: '搜索与筛选', exact: true })
        await filters.press('Space')
        await expect(filters).toHaveAttribute('aria-expanded', 'true')
        await expect(directory.locator('.erp-directory-branch button:visible')).toHaveCount(7)
        await filters.click()
        await expect(filters).toHaveAttribute('aria-expanded', 'false')
        await expand.click()
        await expect(directory.locator('.erp-directory-branch button:visible')).toHaveCount(entries.length)
        await verifyControlDevices(page, assert, assertNoHorizontalOverflow)
        await expect(navigationGroup.getByRole('button', { name: '图形查看器', exact: true })).toBeVisible()
        assert.deepEqual(await compositionGroup.locator('button[data-control-entry] > span:first-child').allTextContents(),
          ['业务表单与明细', '控制台页面布局', '业务工具栏', '业务卡片'])
        assert.equal(entries.length, 49)
        assert(!entries.includes('分栏内查看附件'), '附件逐层返回由详情分栏覆盖')
        assert(!entries.includes('基础输入'))
        for (const [group, titles] of [
          ['搜索与筛选', ['搜索与筛选联动', '筛选浮层']],
          ['导航与视图', ['页签与视图']],
          ['弹窗与详情分栏', ['详情分栏']],
          ['操作与反馈', ['按钮', '危险操作确认', '操作反馈', '页面状态']],
        ]) {
          const region = directory.getByRole('region', { name: group, exact: true })
          for (const title of titles) await expect(region.getByRole('button', { name: title, exact: true })).toBeVisible()
        }
        await collapse.click()
        await search.fill('日期')
        await search.dispatchEvent('compositionstart')
        await search.press('Enter')
        assert.equal(new URL(page.url()).searchParams.get('controlq'), null, '输入法确认不提交检索')
        await search.dispatchEvent('compositionend')
        const submitted = await directory.evaluate((element) => {
          const submit = element.closest('.erp-control-library').querySelector('.erp-search-submit')
          submit.click()
          return {
            query: new URLSearchParams(window.location.search).get('controlq'),
            date: Boolean(element.querySelector('[data-control-entry="directory:date"]')),
            composition: [...element.querySelectorAll('[data-control-group="patterns"] [data-control-entry]')]
              .map((item) => item.getAttribute('aria-label')),
            formal: Boolean(element.querySelector('[data-control-group="rules"] button[aria-expanded="true"]')),
          }
        })
        assert.deepEqual(submitted, {
          query: '日期',
          date: true,
          composition: ['业务表单与明细 · 表单编辑'],
          formal: true,
        }, '提交搜索时同时找到日期控件、下单日期所属表单和正式用法')
        await expect(page.getByRole('button', { name: '查看样例：业务表单与明细 · 表单编辑', exact: true })).toContainText('下单日期')
        const visibleTitles = await directory.locator('.erp-directory-branch button').allTextContents()
        await submitSearch('日期')
        assert.deepEqual(await directory.locator('.erp-directory-branch button').allTextContents(), visibleTitles, '同词提交保持匹配结果')
        await inputGroup.getByRole('button', { name: '日期输入', exact: true }).waitFor()
        await filterGroup.getByRole('button', { name: '日期范围筛选', exact: true }).waitFor()

        await submitSearch('AppPagination')
        await paginationEntry.waitFor()
        await paginationEntry.focus()
        await page.keyboard.press('Enter')
        await page.locator('.erp-control-library-heading')
          .getByRole('heading', { name: '分页', exact: true }).waitFor()
        assert.equal(await componentName.textContent(), 'AppPagination')
        assert.equal(await search.inputValue(), 'AppPagination', '打开结果后保留搜索词')
        await catalogEntry.click()
        await search.fill('')
        await search.press('Enter')
        await catalog.waitFor()

        for (const [query, title, control] of [
          ['附件预览', '详情分栏', 'drawer'],
          ['作废草稿', '危险操作确认', 'danger-confirm'],
        ]) {
          await submitSearch(query)
          await compositionGroup.getByRole('button', { name: '业务表单与明细', exact: true }).waitFor({ state: 'detached' })
          await directory.getByRole('button', { name: title, exact: true }).click()
          await page.getByRole('heading', { name: title, exact: true }).waitFor()
          assert.equal(new URL(page.url()).searchParams.get('control'), control)
          await catalogEntry.click()
          await search.fill('')
          await search.press('Enter')
          await catalog.waitFor()
          await compositionGroup.getByRole('button', { name: '业务表单与明细', exact: true }).waitFor()
        }

        await submitSearch('业务日期')
        await compositionGroup.waitFor({ state: 'detached' })
        await directory.getByRole('button', { name: 'ERP 与控制台的日期、日期时间及范围筛选', exact: true }).click()
        await catalog.locator('[data-control-guide-match]').getByText(/ERP 与控制台的日期、日期时间及范围筛选/u).waitFor()
        await search.fill('')
        await search.press('Enter')
        await catalogEntry.click()
        const dateGuide = catalog.getByRole('region', { name: '日期控件选用', exact: true })
        await dateGuide.waitFor()
        assert.equal(await dateGuide.locator('tbody tr').count(), 4)
        for (const [title, control, output] of [
          ['日期输入', 'date', '日期当前值'],
          ['日期时间', 'date-time', '截止时间当前值'],
          ['日期范围筛选', 'date-range', '日期范围当前值'],
        ]) {
          await dateGuide.getByRole('link', { name: `操作${title}示例`, exact: true }).click()
          await page.getByRole('heading', { name: title, exact: true }).waitFor()
          await page.getByLabel(output, { exact: true }).waitFor()
          await page.getByRole('region', { name: '用法要求', exact: true }).getByRole('region', { name: '日期控件选用', exact: true }).waitFor()
          assert.equal(new URL(page.url()).searchParams.get('control'), control)
          await page.goBack()
          await dateGuide.waitFor()
        }
        await compositionGroup.waitFor()
        await submitSearch('AppSelect')
        await compositionGroup.waitFor({ state: 'detached' })
        await selectEntry.waitFor()
        assert.equal(await directory.locator('.erp-directory-branch button').count(), 1, '组件名精确匹配只显示一个组件条目')
        assert(await catalogEntry.isVisible(), '搜索时仍可打开组件使用指南')
        await catalogEntry.click()
        await search.fill('')
        await search.press('Enter')
        await compositionGroup.waitFor()
        await submitSearch('分组下拉')
        await compositionGroup.waitFor({ state: 'detached' })
        await inputGroup.getByRole('button', { name: '下拉选择 · 分组下拉', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('control') === 'select' && url.searchParams.get('example') === 'grouped')
        assert.equal(await componentName.textContent(), 'AppSelect')
        await page.getByRole('combobox', { name: '单选记录类型', exact: true }).waitFor()
        const variants = page.getByLabel('样例变体', { exact: true })
        await variants.getByText('长名称', { exact: true }).click()
        const longValue = page.getByLabel('仓库当前值', { exact: true })
        assert.match(await longValue.innerText(), /半成品与配套辅料存放区/u)
        await page.getByRole('combobox', { name: '仓库', exact: true }).press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible').getByText(/WH-FINISHED-02/u).click()
        assert.equal(await longValue.innerText(), '成品仓')
        await page.goBack()
        await page.getByRole('combobox', { name: '单选记录类型', exact: true }).waitFor()
        await page.reload()
        await page.getByRole('combobox', { name: '单选记录类型', exact: true }).waitFor()
        await catalogEntry.click()
        await search.fill('')
        await search.press('Enter')
        await catalog.waitFor()

        await search.fill('PrintEditableText')
        await search.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('controlq') === 'PrintEditableText')
        await directory.getByRole('button', { name: '打印纸面文本编辑及采购合同元信息', exact: true }).click()
        await catalog.locator('[data-control-guide-match]').getByText(/PrintEditableText/u).waitFor()
        await page.reload()
        await catalog.waitFor()
        assert.equal(await search.inputValue(), 'PrintEditableText')
        await designLink.click()
        await page.waitForURL(
          (url) =>
            url.pathname === '/__dev/docs' &&
            url.searchParams.get('path') === 'docs/design/ui-design/交互设计说明.md' &&
            decodeURIComponent(url.hash.slice(1)) === 'select-controls'
        )
        await page.goBack()
        await catalog.waitFor()
        assert.equal(await search.inputValue(), 'PrintEditableText')
        await search.fill('没有这样的控件')
        await search.press('Enter')
        await directory.getByText('没有匹配的组件或样例', { exact: true }).waitFor()
        await directory
          .getByRole('button', { name: '清除搜索', exact: true })
          .focus()
        await page.keyboard.press('Enter')
        await compositionGroup.waitFor()
        assert(await search.evaluate((node) => node === document.activeElement), '清除无结果搜索后回到搜索框，允许直接继续输入')
        const bounds = await catalog.evaluate((node) => ({
          width: node.clientWidth,
          scrollWidth: node.scrollWidth,
        }))
        assert(
          bounds.scrollWidth <= bounds.width + 1,
          '长组件路径在目录正文内换行'
        )
        await assertNoHorizontalOverflow(page)
        const searchHint = page.locator('.ant-popover:visible').filter({ hasText: '可搜索：组件代码名' })
        const resizeWithSearchFocused = async (width, height) => {
          await searchHint.waitFor()
          await page.setViewportSize({ width, height })
          const bounds = await searchHint.evaluate((node) => {
            const { left, right, top, bottom } = node.getBoundingClientRect()
            return { left, right, top, bottom, viewport: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth }
          })
          assert(bounds.left >= -1 && bounds.right <= width + 1 && bounds.top >= -1 && bounds.bottom <= height + 1, `缩放后的搜索提示在视口内 ${JSON.stringify(bounds)}`)
          assert(bounds.scrollWidth <= width + 1, `提示展开时页面不横向滚动 ${JSON.stringify(bounds)}`)
          assert(await search.evaluate((node) => node === document.activeElement), '缩放保持搜索输入焦点')
          await page.waitForFunction(() => {
            const input = document.querySelector('input[aria-label="搜索组件设计"]')
            const popup = document.getElementById(input?.getAttribute('aria-describedby'))?.closest('.ant-popover')
            if (!popup) return false
            const anchor = input.closest('.erp-search-input').getBoundingClientRect()
            const hint = popup.getBoundingClientRect()
            return Math.abs(anchor.left - hint.left) <= 1 && hint.top >= anchor.bottom - 1
          })
          await assertNoHorizontalOverflow(page, '保持搜索提示时调整窗口')
        }
        await resizeWithSearchFocused(390, 844)
        await catalog.waitFor()
        await resizeWithSearchFocused(1920, 1080)
        await resizeWithSearchFocused(390, 844)

        const searchControl = search.locator('xpath=..')
        await search.fill('AppSelect')
        await searchControl.getByRole('button', { name: '搜索', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('controlq') === 'AppSelect')
        await compositionGroup.waitFor({ state: 'detached' })
        await searchHint.waitFor({ state: 'hidden' })
        assert.equal(await directory.locator('.erp-directory-branch button').count(), 1)
        assert(await catalogEntry.isVisible())
        assert(await search.evaluate((node) => node === document.activeElement), '窄屏提交保留输入焦点')

        const clearInput = searchControl.getByRole('button', { name: '清除搜索', exact: true })
        await clearInput.focus()
        await clearInput.press('Enter')
        await page.waitForURL((url) => !url.searchParams.has('controlq'))
        await compositionGroup.waitFor()
        assert.equal(await search.inputValue(), '')
        assert(await search.evaluate((node) => node === document.activeElement), '键盘清空后焦点回到搜索框')
        await assertNoHorizontalOverflow(page, '窄屏清空搜索')

        await page.goto(new URL('/__dev/ui-design?page=controls&control=source-picker', page.url()).href)
        await page.getByRole('heading', { name: '来源选择', exact: true }).waitFor()
        const pickerGroup = directory.getByRole('region', { name: '弹窗与详情分栏', exact: true })
        assert.deepEqual(await directory.locator('[data-control-group] > button[aria-expanded] > span:first-child').allTextContents(), groupTitles, '直达保留七组目录')
        const pickerEntry = pickerGroup.getByRole('button', { name: '来源选择', exact: true })
        assert.equal(await pickerEntry.getAttribute('aria-current'), 'page')
        assert(await pickerEntry.evaluate((node) => {
          const viewport = node.closest('.erp-control-library-groups').getBoundingClientRect()
          const item = node.getBoundingClientRect()
          return item.top >= viewport.top - 1 && item.bottom <= viewport.bottom + 1
        }), '直达链接把当前样例定位到目录可视区')
        assert.equal(await componentName.textContent(), 'SourceImportPickerModal')
        assert(await componentName.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '长代码名在正文内换行')
        await assertHeaderAligned(collapse)
        await collapse.click()
        await expect(pickerGroup.getByRole('button', { name: '弹窗与详情分栏', exact: true })).toHaveAttribute('aria-current', 'location')
        await assertHeaderAligned(expand)
        await expand.click()
        await expect(pickerEntry).toHaveAttribute('aria-current', 'page')
        await expect(pickerEntry).toBeInViewport()
        await assertNoHorizontalOverflow(page, '窄屏直达样例')

        await catalogEntry.click()
        await catalog.waitFor()
        await expect(search).not.toBeFocused()
        await expect(searchHint).toBeHidden()
        await submitSearch('DirectoryHeader')
        await directory.getByRole('button', { name: '目录导航', exact: true }).click()
        const sampleDirectory = page.getByRole('navigation', { name: '目录导航样例', exact: true })
        const content = page.getByRole('region', { name: '当前目录内容', exact: true })
        const link = (name) => sampleDirectory.getByRole('link', { name, exact: true })
        const materials = link('随单资料')
        const checklist = link('核对清单')
        const confirmation = link('交接确认')
        const submission = sampleDirectory.locator('[data-directory-example-chapter="submit"]')
        const submissionStart = link('本章开头 · 提交与归档')
        const preparation = sampleDirectory.locator('[data-sample-part="directory-prepare"]')
        const directoryStructure = page.getByLabel('样例变体', { exact: true })
        const selectStructure = async (label, value) => {
          await directoryStructure.getByText(label, { exact: true }).click()
          await page.waitForURL((url) => url.searchParams.get('example') === value)
        }
        await directoryStructure.getByText('一级目录', { exact: true }).waitFor()
        assert.deepEqual(await directoryStructure.locator('.ant-segmented-item-label').allTextContents(), ['分级目录', '一级目录'])
        await expect(link('交接总览')).toHaveAttribute('aria-current', 'location')
        const chapterLabels = sampleDirectory.locator('.erp-directory-group > button[aria-expanded]')
        await expect(chapterLabels).toHaveText(['交接准备', '交接核对', '提交与归档'])
        await expect(sampleDirectory.locator('[aria-expanded="true"]')).toHaveCount(3)
        await sampleDirectory.getByRole('button', { name: '全部收起' }).press('Enter')
        await expect(sampleDirectory.getByRole('link')).toHaveCount(0)
        await expect(directory.getByRole('button', { name: '目录导航', exact: true })).toBeVisible()
        await sampleDirectory.getByRole('button', { name: '全部展开' }).click()
        assert.equal(await sampleDirectory.getByRole('link').count(), 7)
        await checklist.press('Enter')
        await expect(checklist).toHaveAttribute('aria-current', 'location')
        assert(await content.evaluate((element) => element.scrollTop > 0))
        await submissionStart.click()
        await expect(submissionStart).toHaveAttribute('aria-current', 'location')
        await confirmation.click()
        await expect(confirmation).toHaveAttribute('aria-current', 'location')
        const scrollPosition = await content.evaluate((element) => element.scrollTop)
        const tabKey = process.platform === 'darwin' && page.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
        await confirmation.press(tabKey)
        await expect(link('留档记录')).toBeFocused()
        await expect(sampleDirectory.locator('a:visible')).toHaveCount(7)
        assert(Math.abs(await content.evaluate((element) => element.scrollTop) - scrollPosition) <= 1, '在同组链接之间移动焦点不改变阅读位置')
        await page.keyboard.press(`Shift+${tabKey}`)
        await expect(confirmation).toBeFocused()
        await expect(confirmation).toHaveAttribute('aria-current', 'location')
        await selectStructure('一级目录', 'flat')
        await expect(sampleDirectory.locator('.erp-directory-branch')).toHaveCount(0)
        await expect(sampleDirectory.getByRole('button', { name: /^全部(展开|收起)$/u })).toHaveCount(0)
        await expect(confirmation).toHaveAttribute('aria-current', 'location')
        const flatOffsets = await sampleDirectory.getByRole('link').evaluateAll((rows) =>
          rows.map((row) => row.firstElementChild.getBoundingClientRect().left)
        )
        assert.equal(flatOffsets.length, 7)
        assert.equal(new Set(flatOffsets).size, 1, '一级目录条目左对齐')
        await selectStructure('分级目录', 'nested')
        await expect(chapterLabels).toHaveText(['交接准备', '交接核对', '提交与归档'])
        await expect(sampleDirectory.locator('a:visible')).toHaveCount(7)
        await expect(confirmation).toHaveAttribute('aria-current', 'location')
        assert(Math.abs(await content.evaluate((element) => element.scrollTop) - scrollPosition) <= 1)
        await link('交接总览').click()
        await content.hover()
        await page.mouse.wheel(0, 1000)
        await sampleDirectory.locator('[aria-current="location"]').getByText('留档记录', { exact: true }).waitFor()

        await catalogEntry.click()
        await search.fill('')
        await search.press('Enter')
        await catalog.waitFor()
        await sampleLinks.getByRole('link', { name: '操作目录导航示例', exact: true }).click()
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        await selectStructure('一级目录', 'flat')
        await materials.press('Enter')
        assert.equal(await materials.getAttribute('aria-current'), 'location')
        await content.getByRole('heading', { name: '随单资料', exact: true }).waitFor()
        await usageRow(usage, '层级与归类').click()
        await page.waitForURL((url) => url.searchParams.get('example') === 'nested')
        await preparation.locator('xpath=self::*[@data-sample-usage-highlight]').waitFor()
        await usageRow(usage, '章节定位').click()
        await submission.locator('xpath=self::*[@data-sample-usage-highlight]').waitFor()
        await assertNoHorizontalOverflow(page, '窄屏目录导航样例')
      },
    },
    {
      name: 'dev-ui-shared-focus-recovery',
      path: '/__dev/ui-design?page=controls&control=date-time',
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const picker = stage.locator('.ant-picker').filter({ has: page.locator('#control-deadline') })
        const deadline = stage.locator('#control-deadline')
        const popup = page.locator('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)')
        await picker.click()
        await popup.waitFor()
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert(await deadline.evaluate((node) => node === document.activeElement), 'Escape 关闭日期弹层后返回原输入')

        await picker.click()
        await popup.getByRole('button', { name: '7 天后', exact: true }).click()
        await popup.waitFor({ state: 'hidden' })
        assert(await deadline.evaluate((node) => node === document.activeElement), '快捷选值后保留日期输入焦点')

        await picker.click()
        await popup.waitFor()
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const inputs = directory.getByRole('button', { name: '单行输入', exact: true })
        await inputs.focus()
        await page.keyboard.press('Enter')
        await stage.getByLabel('产品名称', { exact: true }).waitFor()
        await popup.waitFor({ state: 'hidden' })
        assert(await inputs.evaluate((node) => node === document.activeElement), '切换分类关闭旧弹层，焦点保留在目录项')

        const dates = directory.getByRole('button', { name: /^日期时间/u })
        await dates.focus()
        await page.keyboard.press('Enter')
        await deadline.fill('invalid-value')
        const reset = stage.getByRole('button', { name: '重置日期示例', exact: true })
        await reset.focus()
        await page.keyboard.press('Enter')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await deadline.inputValue(), '2026/10/08 09:00')
        assert.equal(await stage.getByLabel('截止时间当前值', { exact: true }).innerText(), '2026-10-08T09:00')
        assert(await reset.evaluate((node) => node === document.activeElement), '重置恢复非法输入并保留操作按钮焦点')

        await picker.click()
        await popup.waitFor()
        const resetAll = page.getByRole('button', { name: /重置演示/u })
        await resetAll.focus()
        await page.keyboard.press('Enter')
        await popup.waitFor({ state: 'hidden' })
        assert(await resetAll.evaluate((node) => node === document.activeElement), '重建示例关闭旧弹层且保留工具栏焦点')
        assert.equal(await deadline.inputValue(), '2026/10/08 09:00')
        await inputs.click()
        await expect(inputs).toHaveAttribute('aria-current', 'page')
        const inputGroup = directory.locator('[data-control-group]').filter({ has: page.locator('[data-control-entry="directory:input"]') })
        const states = directory.locator('[data-control-entry="directory:empty"]')
        for (const collapse of [false, true]) {
          await states.click()
          await expect(states).toHaveAttribute('aria-current', 'page')
          if (collapse) {
            await inputGroup.locator('button[aria-expanded]').click()
            await expect(inputs).toBeHidden()
          }
          await page.getByRole('button', { name: /^查看引用（/u }).click()
          const references = page.getByRole('dialog', { name: '引用位置 · 页面状态' })
          await expect(references).toBeVisible()
          await page.goBack()
          await expect(references).toHaveCount(0)
          await expect(inputs).toHaveAttribute('aria-current', 'page')
          await expect(inputs).toBeVisible()
          await expect(inputs).toBeFocused()
        }
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-shared-control-ownership',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const groups = directory.getByRole('region', { name: '搜索与筛选', exact: true })
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const search = page.getByRole('textbox', { name: '搜索组件设计', exact: true })
        const searchFor = async (query) => {
          await search.fill(query)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === query)
        }

        for (const [term, count] of [['组合样例', 13], ['基础输入', 3], ['页面布局与组合', 4]]) {
          await searchFor(term)
          await expect(directory.locator('[data-control-group] [data-control-entry]')).toHaveCount(count)
        }
        const toolbarResult = page.getByRole('button', { name: '查看样例：业务工具栏', exact: true })
        await directory.getByRole('button', { name: '全部收起' }).click()
        await toolbarResult.press('Enter')
        await expect(directory.getByRole('button', { name: '业务工具栏', exact: true })).toHaveAttribute('aria-current', 'page')
        await page.getByRole('heading', { name: '业务工具栏', exact: true }).waitFor()
        await page.goBack()
        await expect(toolbarResult).toBeFocused()
        await expect(search).toHaveValue('页面布局与组合')
        await searchFor('业务日期')
        const dateRule = page.getByRole('button', { name: '查看用法：ERP 与控制台的日期、日期时间及范围筛选', exact: true })
        await directory.getByRole('button', { name: '全部收起' }).click()
        await expect(directory.locator('[data-control-group="rules"] [data-control-entry]:visible')).toHaveCount(0)
        await dateRule.click()
        await expect(directory.locator('[data-control-group="rules"] [aria-current="location"][data-control-entry]')).toHaveCount(1)
        await expect(page.locator('[data-control-guide-match]')).toContainText('ERP 与控制台的日期、日期时间及范围筛选')
        await page.goBack()
        await expect(dateRule).toBeFocused()
        await searchFor('基础输入')
        await expect(directory.locator('[data-control-group] button[data-control-entry] > span:first-child')).toHaveText(['单行输入', '多行文本', '下拉选择'])
        await directory.getByRole('button', { name: '单行输入', exact: true }).click()
        const nameField = stage.getByRole('textbox', { name: '产品名称', exact: true })
        await nameField.fill('字段切换草稿')
        const draftURL = page.url()
        await directory.getByRole('button', { name: '全部收起' }).click()
        await expect(nameField).toHaveValue('字段切换草稿')
        await directory.getByRole('button', { name: '全部展开' }).click()
        assert.equal(page.url(), draftURL)
        await expect(nameField).toHaveValue('字段切换草稿')
        await stage.getByText('多字段录入', { exact: true }).click()
        await expect(stage.getByLabel('基础输入结果')).toHaveText('字段切换草稿 · 毛绒玩具')
        await page.getByLabel('样例适用端', { exact: true }).getByText('手机版', { exact: true }).click()
        await expect(stage.getByText('多字段录入', { exact: true })).toHaveCount(0)
        assert.equal(new URL(page.url()).searchParams.get('example'), null)
        await page.getByLabel('样例适用端', { exact: true }).getByText('全部', { exact: true }).click()
        await searchFor('筛选与搜索')
        await expect(groups.getByRole('button', { name: '搜索与筛选联动', exact: true })).toBeVisible()
        await searchFor('BusinessSearchInput')
        await groups.getByRole('button', { name: '搜索与筛选联动', exact: true }).click()
        await stage.getByRole('textbox', { name: '演示搜索', exact: true }).waitFor()

        await searchFor('AnchoredControlPopover')
        await groups.getByRole('button', { name: '筛选浮层', exact: true }).click()
        await page.getByRole('heading', { name: '筛选浮层', exact: true }).waitFor()
        await stage.getByRole('button', { name: '筛选', exact: true }).click()
        const panel = page.getByRole('dialog', { name: '样例筛选条件', exact: true })
        await panel.getByRole('button', { name: '收起', exact: true }).click()
        await panel.waitFor({ state: 'hidden' })

        await searchFor('BusinessChainDesignPicker')
        await directory.getByRole('button', { name: '流程范围选择', exact: true }).click()
        await page.getByRole('heading', { name: '流程范围选择', exact: true }).waitFor()

        await searchFor('WorkflowTaskStepNavigation')
        await directory.getByRole('button', { name: '任务详情页签', exact: true }).click()
        const steps = stage.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await expect(steps.getByRole('tab')).toHaveText(['任务详情', '同单关联', '处理记录'])
        await steps.getByRole('tab', { name: '同单关联', exact: true }).press('ArrowLeft')
        await stage.getByRole('button', { name: '模拟取得办理结果', exact: true }).click()
        const receipt = stage.getByText('样例回执 · 已核对采购资料', { exact: true })
        await expect(receipt).toBeVisible()
        await steps.getByRole('tab', { name: '处理记录', exact: true }).click()
        await expect(receipt).toBeHidden()
        await expect(stage.getByRole('tabpanel', { name: '处理记录', exact: true })).toHaveText('核对已完成')
        await steps.getByRole('tab', { name: '任务详情', exact: true }).click()
        await expect(receipt).toBeVisible()

        await searchFor('BusinessFormModal')
        await directory.getByRole('button', { name: '业务编辑弹窗', exact: true }).click()
        const references = page.getByRole('button', { name: /^查看引用（/u })
        await references.click()
        const details = page.getByRole('dialog', { name: '引用位置 · 业务编辑弹窗' })
        const formal = details.getByRole('region', { name: 'ERP', exact: true })
        await expect(formal).toContainText('BusinessDetailsModal.jsx')
        await expect(formal).not.toContainText('DevUIFeedbackExamples.jsx')
        await expect(details.getByRole('region', { name: '演示' })).toContainText('DevUIFeedbackExamples.jsx')
        const paths = await details.locator('li code').allTextContents()
        assert.equal(new Set(paths).size, paths.length)
        assert(paths.every((file) => file.startsWith('web/src/') && !file.includes('.test.')))
        const count = await details.locator('section:not([aria-label="演示"]) > ul > li').count()
        await expect(references).toHaveText(`查看引用（${count} 个文件）`)
        await details.getByRole('searchbox').fill('BusinessDetailsModal')
        await expect(details.locator('li')).toHaveCount(1)
        await details.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(references).toBeFocused()
        const filter = page.locator('.erp-control-library-toolbar').getByRole('button', { name: /引用状态：/u })
        await expect(filter).toHaveText('引用检查')
        const filterBy = async (label, value) => {
          await filter.press('ArrowDown')
          const choices = page.getByRole('dialog', { name: '选择引用状态', exact: true })
          await expect(choices.getByRole('group', { name: '引用状态' }).getByRole('button')).toHaveCount(6)
          await choices.getByRole('button').filter({ has: page.getByText(label, { exact: true }) }).click()
          await page.waitForURL((url) => url.searchParams.get('controlUse') === value)
          await expect(filter).toContainText(label)
          await expect(filter).toBeFocused()
          await expect(page.getByRole('tooltip').filter({ hasText: '可搜索：组件代码名' })).toBeHidden()
        }
        await filterBy('控制台专用', 'workbench')
        await expect(search).toHaveValue('BusinessFormModal')
        await expect(directory.getByText('没有匹配的组件或样例')).toBeVisible()
        await search.clear()
        await search.press('Enter')
        const diagrams = directory.getByRole('button', { name: '图形查看器', exact: true })
        const chainPicker = directory.getByRole('button', { name: '流程范围选择', exact: true })
        await expect(chainPicker).toContainText('控制台专用')
        await expect(diagrams).toHaveCount(0)
        // 订单追溯通过 DocumentTopology 使用同一查看器。
        await filterBy('ERP 使用', 'erp')
        await expect(diagrams).toBeVisible()
        await expect(chainPicker).toHaveCount(0)
        await filterBy('仅演示', 'demo')
        await expect(page.getByRole('group', { name: '样例适用范围' }).getByRole('button', { name: '两端通用 0' })).toBeVisible()
        await directory.getByRole('button', { name: '左右分栏 · 固定分栏', exact: true }).click()
        await expect(page.locator('.erp-control-heading-title')).toContainText('仅演示')
        await page.reload()
        await expect(stage.getByRole('radio', { name: '固定分栏' })).toBeChecked()
        assert.equal(new URL(page.url()).searchParams.get('controlUse'), 'demo')
        await expect(filter).toHaveText('引用检查 · 仅演示')
        await filterBy('未引用', 'unused')
        await expect(page.getByText('当前没有未引用组件', { exact: true })).toBeVisible()
        await directory.getByRole('button', { name: '清除筛选' }).click()
        await expect(diagrams).toBeVisible()
        await expect(filter).toHaveText('引用检查')
        await expect(filter).toBeFocused()
        await expect(search).not.toBeFocused()
      },
    },
    {
      name: 'dev-ui-product-image-preview-example',
      path: '/__dev/ui-design?page=controls&control=source-picker&controlq=BusinessImagePreview',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const result = directory.getByRole('button', { name: '图片预览', exact: true })
        await result.click({ timeout: 8000 })
        await page.getByRole('heading', { name: '图片预览', exact: true }).waitFor()
        assert.equal(await page.locator('.erp-control-library-component-name').textContent(), 'BusinessImagePreview')

        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname === '/rpc/attachment') requests.push(request.method())
        })
        const trigger = page.getByRole('button', { name: '查看产品图片', exact: true })
        const dialog = page.getByRole('dialog', { name: '口袋小象图片预览', exact: true })
        const photo = dialog.locator('.erp-business-image-preview__stage img')
        await trigger.press('Enter')
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor()
        const front = await photo.getAttribute('src')
        await page.keyboard.press('ArrowRight')
        await dialog.getByText('辅图 · 2 / 2 张', { exact: true }).waitFor()
        assert.notEqual(await photo.getAttribute('src'), front, '方向键显示另一张图片')
        await page.keyboard.press('ArrowLeft')
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor()
        assert.equal(await photo.getAttribute('src'), front)

        await dialog.getByRole('button', { name: '查看草莓小熊（DEMO-02）图片', exact: true }).click()
        const bear = page.getByRole('dialog', { name: '草莓小熊图片预览', exact: true })
        await bear.getByText('主图 · 1 / 1 张', { exact: true }).waitFor()
        assert.equal(await bear.getByRole('button', { name: '下一张图片', exact: true }).count(), 0)
        await page.keyboard.press('Escape')
        await bear.waitFor({ state: 'detached' })
        assert.equal(await trigger.evaluate((node) => node === document.activeElement), true)

        const rule = usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '产品与图片切换')
        await rule.click()
        for (const group of ['切换产品', '切换当前产品图片']) {
          const controls = dialog.getByRole('group', { name: group, exact: true })
          await expect(controls).toBeVisible()
          await expect(controls.locator('button[data-sample-usage-highlight]:visible')).toHaveCount(2)
        }
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
        assert.equal(await rule.evaluate((node) => node === document.activeElement), true)
        assert.deepEqual(requests, [], '样例只读取本地图片')

        const search = page.getByRole('textbox', { name: '搜索组件设计', exact: true })
        await search.fill('图片预览')
        await search.press('Enter')
        await page.waitForURL((url) => url.searchParams.get('controlq') === '图片预览')
        await result.click()
        await page.waitForURL((url) => url.searchParams.get('control') === 'product-image-preview')
        await expect(result).toHaveAttribute('aria-current', 'page')
      },
    },
    {
      name: 'dev-ui-media-thumbnail-samples',
      path: '/__dev/ui-design?page=controls&control=source-picker',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const search = page.getByRole('textbox', { name: '搜索组件设计', exact: true })
        const stage = page.locator('.erp-control-library-stage')
        const openSample = async (component, title) => {
          await search.fill(component)
          await search.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('controlq') === component)
          await directory.getByRole('button', { name: title, exact: true }).click()
          await page.getByRole('heading', { name: title, exact: true }).waitFor()
          assert.equal(await page.locator('.erp-control-library-component-name').textContent(), component)
        }

        const attachmentRequests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname === '/rpc/attachment') attachmentRequests.push(request.url())
        })
        await openSample('ProductAttachmentThumbnail', '产品附件缩略图')
        const trigger = stage.getByRole('button', { name: '查看口袋小象大图', exact: true })
        const dialog = page.getByRole('dialog', { name: '口袋小象图片预览', exact: true })
        await trigger.click()
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor()
        await page.keyboard.press('ArrowRight')
        await dialog.getByText('辅图 · 2 / 2 张', { exact: true }).waitFor()
        await page.keyboard.press('ArrowLeft')
        await dialog.getByText('主图 · 1 / 2 张', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
        assert.equal(await trigger.evaluate((node) => node === document.activeElement), true)

        await openSample('BusinessImagePlaceholder', '图片占位')
        const states = new Map([
          ['empty', '暂无可显示的图片'],
          ['loading', '图片加载中'],
          ['failed', '图片暂不可用'],
          ['denied', '无图片读取权限'],
        ])
        for (const [state, description] of states) {
          await stage.locator(`[data-image-state="${state}"]`)
            .getByRole('img', { name: `口袋小象：${description}`, exact: true }).waitFor()
        }
        assert.deepEqual(attachmentRequests, [], '两个样例只读取本地图片')
      },
    },
    {
      name: 'dev-ui-sample-outline-rendering',
      path: '/__dev/ui-design?page=controls&control=select&example=grouped',
      viewport: { width: 1024, height: 768 },
      verify: async (page) => {
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        await usageRow(usage, '分组选择').click()
        const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
        const groupTargets = dropdown.locator(':is(.ant-select-item-group, .ant-select-item-option-disabled)')
        await groupTargets.first().waitFor()
        await waitForFiniteAnimations(page, { selector: '.ant-select-dropdown' })
        assert.deepEqual(await groupTargets.allTextContents(), ['基础资料', '供应商与加工厂', '业务单据与版本'])
        const groupedTargets = []
        for (const target of await groupTargets.elementHandles()) {
          const name = (await target.textContent()).trim()
          assert.notEqual(await target.getAttribute('data-sample-usage-highlight'), null, `${name} 应有标注`)
          const paint = await measureSampleOutline(page, target)
          assert.deepEqual(missingOutlineEdges(paint), [], JSON.stringify({ name, ...paint }))
          groupedTargets.push({ name, ...paint })
          await target.dispose()
        }
        const group = await groupTargets.first().elementHandle()
        await page.screenshot({ path: `${outputDir}/check-outline-grouped.png` })
        const box = await group.boundingBox()
        await group.evaluate((node) => node.style.setProperty('outline-offset', '3px'))
        const clippedGroup = await measureSampleOutline(page, group)
        assert.deepEqual(await group.boundingBox(), box, '虚线位置不改变候选行布局')
        assert(missingOutlineEdges(clippedGroup).includes('left') && missingOutlineEdges(clippedGroup).includes('right'), JSON.stringify(clippedGroup))
        await page.screenshot({ path: `${outputDir}/check-outline-grouped-clipped.png` })
        await group.dispose()

        const url = new URL('/__dev/ui-design?page=controls&control=table', page.url())
        await page.goto(url.href)
        await usageRow(usage, '列与行标识').click()
        const cell = await page.getByRole('columnheader', { name: '材料', exact: true }).elementHandle()
        const tableCell = await measureSampleOutline(page, cell)
        assert.deepEqual(missingOutlineEdges(tableCell), [], JSON.stringify(tableCell))
        await page.screenshot({ path: `${outputDir}/check-outline-table-head.png` })
        assert(tableCell.bounds.width >= 140, '长边反例给自然虚线和遮挡区分别留出空间')
        const veil = await page.evaluateHandle(({ x, y, width }) => {
          const element = document.createElement('div')
          element.style.cssText = `position:fixed; z-index:2147483647; pointer-events:none; background:white; left:${x + width * 0.4}px; top:${y}px; width:30px; height:5px`
          document.body.append(element)
          return element
        }, tableCell.bounds)
        const partiallyCoveredCell = await measureSampleOutline(page, cell)
        assert.deepEqual(missingOutlineEdges(partiallyCoveredCell), ['top'], JSON.stringify(partiallyCoveredCell))
        assert(partiallyCoveredCell.sides.top.ink.every((value) => value > 0), '顶部每段仍有笔画，必须分辨中间的连续缺口')
        await page.screenshot({ path: `${outputDir}/check-outline-table-head-partly-covered.png` })
        await veil.evaluate((element) => element.remove())
        await veil.dispose()
        await cell.dispose()
        const head = await page.locator('.erp-control-library-stage thead').first().elementHandle()
        await head.evaluate((node) => {
          node.querySelectorAll('[data-sample-usage-highlight]').forEach((cell) => cell.removeAttribute('data-sample-usage-highlight'))
          node.setAttribute('data-sample-usage-highlight', '')
          node.style.setProperty('outline-offset', '-3px')
        })
        const coveredHead = await measureSampleOutline(page, head)
        await head.dispose()
        assert(missingOutlineEdges(coveredHead).length >= 2, JSON.stringify(coveredHead))
        await page.screenshot({ path: `${outputDir}/check-outline-table-head-covered.png` })
        await writeFile(`${outputDir}/check-outline-negative-controls.json`, JSON.stringify({ groupedTargets, clippedGroup, tableCell, partiallyCoveredCell, coveredHead }, null, 2))
      },
    },
    {
      name: 'dev-ui-sample-outline-narrow',
      path: '/__dev/ui-design?page=controls&control=select&example=grouped',
      viewport: { width: 390, height: 844 },
      verify: async (page) => {
        const { origin } = new URL(page.url())
        const entry = (control, names, variant) => {
          const params = new URLSearchParams({ page: 'controls', control })
          if (variant) params.set('example', variant)
          return { control, names, variant, href: `${origin}/__dev/ui-design?${params}` }
        }
        const entries = [
          entry('select', ['分组选择'], 'grouped'),
          entry('filter-select', ['筛选名称与候选', '候选搜索']),
          entry('filters', ['次级条件']),
          entry('search-input', ['提交与清空']),
          entry('table', ['排序、选行与分页']),
          entry('source-picker', ['搜索与分页', '来源与确认']),
          entry('source-picker', ['供应商候选'], 'supplier'),
          entry('date-time', ['快捷截止']),
          entry('date-range', ['按日期口径缩小结果']),
          entry('app-empty', ['表单与下拉']),
          entry('drawer', ['宽度与附加动作', '附件预览', '逐层返回']),
          entry('business-form-modal', ['标题']),
          entry('business-form', ['备注']),
        ]
        const receipts = await assertSampleUsageCatalog(page, assert, entries)
        await writeFile(`${outputDir}/check-outline-narrow.json`, JSON.stringify(receipts, null, 2))
        assertSampleUsagePaint(assert, receipts)

        await page.goto(entries.find(({ control }) => control === 'source-picker').href)
        await page.getByRole('radiogroup', { name: '组件样例主题' }).getByText('深色', { exact: true }).click()
        await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '搜索与分页').click()
        const dialog = page.getByRole('dialog', { name: /从演示材料库添加/u })
        await dialog.getByText(/已选\s*0\s*条/u).waitFor()
        await waitForSampleOutlineGeometry(page, '.erp-source-import-picker-modal .ant-modal-content')
        await dialog.getByRole('row').filter({ hasText: '短毛绒' }).getByRole('checkbox').check()
        await dialog.getByText(/已选\s*1\s*条/u).waitFor()
        const selectedTargets = '.erp-source-import-picker__selection-items [data-sample-usage-highlight]'
        await waitForSampleOutlineGeometry(page, selectedTargets)
        const selectedPaint = []
        for (const target of await page.locator(selectedTargets).filter({ visible: true }).elementHandles()) {
          const paint = await measureSampleOutline(page, target)
          assert.deepEqual(missingOutlineEdges(paint), [], JSON.stringify(paint))
          selectedPaint.push(paint)
          await target.dispose()
        }
        assert.equal(selectedPaint.length, 2, '已选计数与材料标签分别保留真实标注')
        await writeFile(`${outputDir}/check-outline-selected-summary.json`, JSON.stringify(selectedPaint, null, 2))
        await page.screenshot({ path: `${outputDir}/check-outline-selected-summary.png` })

        await page.goto(entries.find(({ control }) => control === 'date-time').href)
        await page.getByRole('radiogroup', { name: '组件样例主题' }).getByText('深色', { exact: true }).click()
        await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '快捷截止').click()
        const quick = page.getByRole('group', { name: '快捷截止', exact: true })
        const result = page.locator('output[aria-label="截止时间当前值"]')
        await quick.getByRole('button', { name: '7 天后', exact: true }).waitFor()
        await waitForSampleOutlineGeometry(page, '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden) [aria-label="快捷截止"] button')
        assert.equal(await result.getAttribute('data-sample-usage-highlight'), null, '浮层打开时先标注其中真实快捷动作')
        const oldValue = await result.innerText()
        await quick.getByRole('button', { name: '7 天后', exact: true }).click()
        await quick.waitFor({ state: 'hidden' })
        await expect.poll(() => result.innerText()).not.toBe(oldValue)
        const resultMarker = 'output[data-sample-part="deadline-result"][data-sample-usage-highlight]'
        await waitForSampleOutlineGeometry(page, resultMarker)
        const markedValue = await page.locator(resultMarker).elementHandle()
        const deadlinePaint = await measureSampleOutline(page, markedValue)
        await markedValue.dispose()
        assert.deepEqual(missingOutlineEdges(deadlinePaint), [], JSON.stringify(deadlinePaint))
        await writeFile(`${outputDir}/check-outline-deadline-result.json`, JSON.stringify({ value: await result.innerText(), deadlinePaint }, null, 2))
        await page.screenshot({ path: `${outputDir}/check-outline-deadline-result.png` })

        await page.goto(entries.find(({ variant }) => variant === 'supplier').href)
        const supplierRule = usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '供应商候选')
        const supplier = page.getByRole('combobox', { name: '演示供应商', exact: true })
        const candidateMenu = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
        await supplier.waitFor()
        await supplierRule.press('Enter')
        await expect(supplier).toBeFocused()
        await candidateMenu.getByText('春禾辅料', { exact: true }).waitFor()
        await supplier.fill('云帆')
        await candidateMenu.getByText('云帆织造', { exact: true }).waitFor()
        const supplierMarker = '.ant-select-item-option[data-sample-usage-highlight]'
        await waitForSampleOutlineGeometry(page, supplierMarker)
        assert.equal(await candidateMenu.locator(supplierMarker).count(), 1, '关键词变化后只标注实际保留的候选')
        const candidate = await candidateMenu.locator(supplierMarker).elementHandle()
        const candidatePaint = await measureSampleOutline(page, candidate)
        await candidate.dispose()
        assert.deepEqual(missingOutlineEdges(candidatePaint), [], JSON.stringify(candidatePaint))
        await page.screenshot({ path: `${outputDir}/check-outline-supplier-result.png` })
        await supplier.press('Escape')
        await candidateMenu.waitFor({ state: 'hidden' })
        await expect(supplierRule).toBeFocused()
        await writeFile(`${outputDir}/check-outline-supplier-result.json`, JSON.stringify(candidatePaint, null, 2))

        await page.goto(entries.find(({ control }) => control === 'business-form').href)
        const noteRule = usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '备注')
        const note = page.getByRole('textbox', { name: '整单备注', exact: true })
        await expect(note).toBeEditable()
        await noteRule.press('Enter')
        await expect(note).toBeFocused()
        const formScroller = page.locator('.erp-control-business-editor .erp-business-form-page__body')
        const backTop = page.locator('.erp-control-business-editor').getByRole('button', { name: '回到顶部', exact: true })
        const geometry = () => note.evaluate((node) => {
          const field = node.closest('.ant-input-textarea-affix-wrapper').getBoundingClientRect()
          const action = node.closest('.erp-control-business-editor').querySelector('.erp-mobile-back-top')?.getBoundingClientRect()
          return action ? { field: field.toJSON(), action: action.toJSON() } : null
        })
        const scrollTop = () => formScroller.evaluate((node) => node.scrollTop)
        const draft = '窄屏编辑后回到顶部仍保留备注'
        await note.fill(draft)
        await expect.poll(async () => {
          const box = await geometry()
          return Boolean(box && box.action.bottom <= box.field.top)
        }).toBe(true)
        const avoidance = await geometry()
        const box = await backTop.boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await expect(note).toBeFocused()
        const pressed = await backTop.boundingBox()
        assert(pressed && Math.abs(pressed.x - box.x) <= 1 && Math.abs(pressed.y - box.y) <= 1,
          '按下后跨帧仍保留回顶动作的位置')
        await page.mouse.up()
        await expect.poll(scrollTop).toBe(0)
        await expect(note).toHaveValue(draft)

        if (await noteRule.getAttribute('aria-current') === 'true') await noteRule.press('Enter')
        await noteRule.press('Enter')
        await expect(note).toBeFocused()
        await backTop.waitFor()
        await backTop.focus()
        await page.keyboard.press('Enter')
        await expect.poll(scrollTop).toBe(0)
        await expect(note).toHaveValue(draft)
        await writeFile(`${outputDir}/check-outline-note-focus.json`, JSON.stringify({ avoidance, pointer: true, keyboard: true, draft }, null, 2))

        await page.goto(entries.find(({ control }) => control === 'date-range').href)
        await page.getByRole('radiogroup', { name: '组件样例主题' }).getByText('深色', { exact: true }).click()
        await usageRow(page.getByRole('region', { name: '用法要求', exact: true }), '按日期口径缩小结果').click()
        const applySelector = '.erp-filter-date-actions button[data-sample-usage-highlight]'
        await waitForSampleOutlineGeometry(page, applySelector)
        const apply = page.locator(applySelector)
        assert.equal(await apply.isEnabled(), true)
        const contrastColors = await apply.evaluate((button) => {
          const { outlineColor, backgroundColor } = getComputedStyle(button)
          return { outlineColor, backgroundColor }
        })
        const ink = parseRgb(contrastColors.outlineColor)
        const surface = parseRgb(contrastColors.backgroundColor)
        assert(ink && surface, JSON.stringify(contrastColors))
        const contrast = getContrastRatio(ink, surface)
        assert(contrast >= 3, `主按钮实底与内侧虚线的对比度 ${contrast}`)
        await writeFile(`${outputDir}/check-outline-filled-action.json`, JSON.stringify({ ...contrastColors, contrast }, null, 2))
      },
    },
    {
      name: 'dev-ui-component-usage-catalog',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const catalog = page.getByRole('document', { name: '组件使用指南', exact: true })
        await catalog.waitFor()
        await catalog.getByRole('heading', { name: '操作样例与真实页面', exact: true }).waitFor()
        const entries = await catalog.getByRole('link', { name: /^操作.+示例$/u })
          .evaluateAll((links) => links.map((link) => {
            const target = new URL(link.href)
            target.searchParams.set('controlSection', 'usage')
            return { href: target.href, control: target.searchParams.get('control') }
          }))
        await expect(catalog.locator('[data-control-entry*=":usage"]')).toHaveCount(0)
        await directory.getByRole('button', { name: '组件使用指南', exact: true }).waitFor()
        assert.equal(entries.length, await directory.locator('.erp-directory-branch button').count())
        assert.equal(new Set(entries.map(({ control }) => control)).size, entries.length)
        const receipts = await assertSampleUsageCatalog(page, assert, entries)
        assert(receipts.length >= entries.length * 2, '两种主题都逐项核对')
        await writeFile(`${outputDir}/dev-ui-usage-checks.json`, JSON.stringify(receipts, null, 2))
        assertSampleUsagePaint(assert, receipts)
      },
    },
    {
      name: 'dev-ui-component-usage-variants',
      path: '/__dev/ui-design?page=controls&control=components',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const catalog = page.getByRole('document', { name: '组件使用指南', exact: true })
        await catalog.getByRole('heading', { name: '操作样例与真实页面', exact: true }).waitFor()
        const samples = await catalog.getByRole('link', { name: /^操作.+示例$/u }).evaluateAll((links) => links.map((link) => ({
          href: link.href,
          control: new URL(link.href).searchParams.get('control'),
        })))
        const entries = []
        for (const sample of samples) {
          await page.goto(sample.href)
          await page.getByRole('region', { name: '交互样例', exact: true }).waitFor()
          const picker = page.getByRole('radiogroup', { name: '样例变体', exact: true })
          const variants = await picker.getByRole('radio').evaluateAll((inputs) => inputs
            .filter((input) => !input.checked)
            .map((input) => input.closest('label').textContent.trim()))
          for (const label of variants) {
            const previous = new URL(page.url()).searchParams.get('example')
            await picker.getByText(label, { exact: true }).click()
            await page.waitForURL((next) => next.searchParams.has('example') && next.searchParams.get('example') !== previous)
            const href = new URL(page.url())
            entries.push({ ...sample, href: href.href, variant: href.searchParams.get('example') })
          }
        }
        assert(entries.some(({ control, variant }) => control === 'source-picker' && variant === 'supplier'))
        assert(entries.some(({ control, variant }) => control === 'table' && variant === 'copy'))
        assert(entries.some(({ control, variant }) => control === 'tab-list' && variant === 'erp-detail'))
        const receipts = await assertSampleUsageCatalog(page, assert, entries)
        assert(receipts.length >= entries.length * 2)
        await writeFile(`${outputDir}/dev-ui-usage-variants.json`, JSON.stringify(receipts, null, 2))
        assertSampleUsagePaint(assert, receipts)
      },
    },
    {
      name: 'dev-ui-diagram-legend-rules',
      path: '/__dev/ui-design?page=controls&control=diagram-viewer&controlSection=usage',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        const row = usageRow(usage, '连线图例')
        await expect(row).toHaveAttribute('data-row-action')
        const href = page.url()
        await expect(row.locator('[data-requirement]')).toHaveText('有条件')
        await waitForFiniteAnimations(page)
        await row.screenshot({ path: `${outputDir}/legend-rules.png` })
        const rules = row.getByRole('table', { name: '图例适用规则' })
        await expect(rules.getByRole('columnheader')).toHaveText(['图形类型', '图例要求'])
        await expect(rules.locator('tbody tr')).toHaveCount(4)
        await expect(rules.locator('strong')).toHaveText(['必须提供交互图例', '必须提供专用图例'])
        await expect(rules.locator('tbody tr').first()).toContainText('有可见连线时')
        await expect(rules.locator('tbody tr').nth(1)).toContainText('数据血缘图')
        await expect(row).toContainText('共享图例必须按图源标注「推进流」和「数据与账据流」')
        await expect(row).toContainText('交互要求')
        await rules.getByText('必须提供交互图例').click()
        await expect(row).toHaveAttribute('aria-current', 'false')
        await row.getByRole('rowheader', { name: '连线图例', exact: true }).click()
        await expect(row).toHaveAttribute('aria-current', 'true')
        await assertSelectedRule(usage, '连线图例')
        await expect(page.locator('.erp-connections__legend[data-sample-usage-highlight]')).toBeVisible()
        for (const width of [1024, 390]) {
          await page.setViewportSize({ width, height: 900 })
          await waitForFiniteAnimations(page)
          await row.screenshot({ path: `${outputDir}/legend-rules-${width}.png` })
          assert(await usage.locator('.erp-control-table-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
          await assertNoHorizontalOverflow(page, '图例适用规则')
        }
        const search = page.getByRole('textbox', { name: '搜索组件设计' })
        await search.fill('数据血缘图')
        await search.press('Enter')
        await expect(page.getByRole('heading', { name: '组件搜索结果' })).toBeVisible()
        await expect(page.getByRole('button', { name: '图形查看器', exact: true })).toBeVisible()
        await page.setViewportSize({ width: 1920, height: 1080 })
        const receipts = await assertSampleUsageCatalog(page, assert, [{ control: 'diagram-viewer', href }])
        assert.equal(receipts.filter(({ name }) => name === '连线图例').length, 2)
        assertSampleUsagePaint(assert, receipts)
      },
    },
    {
      name: 'dev-ui-component-usage-rules',
      path: '/__dev/ui-design?page=controls&control=select',
      viewport: { width: 1024, height: 768 },
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const requirements = page.getByRole('region', { name: '用法要求', exact: true, includeHidden: true })
        await requirements.waitFor()
        assert.deepEqual(
          await requirements.locator('[data-requirement]').allTextContents(),
          ['必需', '默认', '有条件', '有条件']
        )
        assert((await requirements.boundingBox()).y < (await page.locator('.erp-control-library-checks').boundingBox()).y,
          '窄屏时规则紧跟样例，先于核对步骤')
        const category = stage.getByRole('combobox', { name: '产品类别', exact: true })
        const save = stage.getByRole('button', { name: '保存样例', exact: true })
        await stage.locator('.ant-select').hover()
        await stage.locator('.ant-select-clear').click()
        assert.equal(await stage.getByRole('alert').count(), 0, '编辑时允许清空必填字段')
        await save.click()
        await stage.getByRole('alert').filter({ hasText: '请选择产品类别' }).waitFor()
        assert(await category.evaluate((node) => node === document.activeElement), '保存校验聚焦必填字段')
        await stage.locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
          .getByText('挂件', { exact: true }).click()
        assert.equal(await stage.getByRole('alert').count(), 0)
        await save.click()
        await stage.getByText('已保存样例', { exact: true }).waitFor()

        await usageRow(requirements, '关闭清空').click()
        await stage.getByRole('combobox', { name: '统计币种', exact: true }).waitFor()
        await stage.locator('.ant-select:visible').hover()
        assert.equal(await stage.locator('.ant-select-clear:visible').count(), 0, '统计必须始终有有效币种')
        await stage.locator('.ant-select-selector:visible').click()
        await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
          .getByText('美元', { exact: true }).click()
        assert.equal(await stage.locator('.ant-select-selection-item:visible').innerText(), '美元')
        await usageRow(requirements, '字段名称').click()
        await category.waitFor()
        assert.equal(await stage.getByLabel('基础输入结果', { exact: true }).innerText(), '挂件')
        await stage.getByText('已保存样例', { exact: true }).waitFor()
        await usageRow(requirements, '关闭清空').click()
        await stage.getByRole('combobox', { name: '统计币种', exact: true }).waitFor()
        assert.equal(await stage.locator('.ant-select-selection-item:visible').innerText(), '美元')
        await assertNoHorizontalOverflow(page, '下拉选择用法要求')

        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        await directory.getByRole('button', { name: '多行文本', exact: true }).click()
        const readOnlyRule = usageRow(requirements, '只读或禁用')
        const readOnlyRow = requirements.getByRole('row', { name: /^只读或禁用 /u })
        const description = readOnlyRow.getByRole('cell', { name: '保留全文，隐藏编辑计数。', exact: true })
        await description.waitFor()
        assert.equal(await readOnlyRow.getAttribute('tabindex'), '0')
        assert.equal(await readOnlyRow.locator('button, [tabindex="0"]').count(), 0, '每行只保留一个键盘停靠点')
        await page.mouse.move(0, 0)
        const rowColors = () => readOnlyRow.evaluate((row) => [...row.cells].map((cell) => getComputedStyle(cell).backgroundColor))
        const idleColors = await rowColors()
        await description.hover()
        const hoverColors = await rowColors()
        assert.notDeepEqual(hoverColors, idleColors, '悬停说明列时反馈整行')
        assert(hoverColors.every((color) => color === hoverColors[0]))
        assert.equal(await description.evaluate((cell) => getComputedStyle(cell).cursor), 'pointer')
        await description.click()
        await assertSelectedRule(requirements, '只读或禁用')
        assert.notDeepEqual(await rowColors(), hoverColors, '选中与悬停使用不同底色')
        assert(await readOnlyRule.evaluate((button) => button === document.activeElement), '点击说明后聚焦原来的检查行')
        await readOnlyRule.press('Space')
        assert.equal(await readOnlyRule.getAttribute('aria-current'), 'false', '空格只触发一次并取消高亮')

        await description.hover()
        const textLine = await description.evaluate((cell) => {
          const range = cell.ownerDocument.createRange()
          range.selectNodeContents(cell)
          const line = range.getClientRects()[0]
          return { left: line.left, right: line.right, centerY: line.top + line.height / 2 }
        })
        await page.mouse.move(textLine.left + 1, textLine.centerY)
        await page.mouse.down()
        await page.mouse.move(textLine.right - 1, textLine.centerY, { steps: 8 })
        await page.mouse.up()
        assert.match(await page.evaluate(() => document.getSelection().toString()), /隐藏编辑计数/u)
        assert.equal(await readOnlyRule.getAttribute('aria-current'), 'false', '拖选说明时不触发定位')
        await readOnlyRow.getByText('有条件', { exact: true }).click()
        await assertSelectedRule(requirements, '只读或禁用')

        await directory.getByRole('button', { name: '业务编辑弹窗', exact: true }).click()
        const scenario = stage.locator('[data-feedback-example="editor"] .ant-select:visible')
        await scenario.hover()
        await scenario.locator('.ant-select-clear').click()
        const openRule = async (name) => {
          const rule = usageRow(requirements, name)
          await rule.press('Enter')
          assert.equal(await rule.getAttribute('aria-current'), 'true')
          await assertSelectedRule(requirements, name)
        }
        const editor = page.getByRole('dialog', { name: /补充采购说明/u })
        const cancel = editor.getByRole('button', { name: '取消', exact: true })
        for (const [name, section] of [['标题', 'header'], ['编辑内容', 'body'], ['保存与关闭', 'footer']]) {
          await openRule(name)
          await assertMarkedTarget(editor.locator(`.ant-modal-${section}.erp-control-usage-highlight`))
          await cancel.click()
          await editor.waitFor({ state: 'hidden' })
          await expect(usageRow(requirements, name)).toBeFocused()
          await assertSelectedRule(requirements, name)
        }

        await openRule('离开保护')
        assert((await cancel.getAttribute('class')).includes('erp-control-usage-highlight'))
        await assertMarkedTarget(cancel)
        const subject = editor.getByRole('textbox', { name: /说明标题/u })
        await subject.fill('确认演示采购单交期')
        await cancel.click()
        const guard = page.getByRole('dialog', { name: /放弃未保存的修改/u })
        await guard.getByRole('button', { name: '继续编辑', exact: true }).click()
        await guard.waitFor({ state: 'hidden' })
        assert.equal(await subject.inputValue(), '确认演示采购单交期')
        await cancel.click()
        await guard.getByRole('button', { name: '放弃修改', exact: true }).click()
        await editor.waitFor({ state: 'hidden' })
        await expect(usageRow(requirements, '离开保护')).toBeFocused()
        const submit = editor.getByRole('button', { name: '保存说明', exact: true })
        await openRule('保存失败')
        const failure = editor.locator('.ant-alert-error.erp-control-usage-highlight')
        await assertMarkedTarget(failure)
        assert.match(await failure.innerText(), /输入已保留，请重试/u)
        await stage.getByText('尚未保存样例 · 提交 0 次', { exact: true }).waitFor()
        assert.equal(await subject.inputValue(), '确认里布交期')
        await submit.click()
        await editor.waitFor({ state: 'hidden' })
        await stage.getByText('已保存样例：确认里布交期 · 提交 1 次', { exact: true }).waitFor()
        await assertSelectedRule(requirements, '保存失败')

        await stage.getByRole('button', { name: '重置样例', exact: true }).click()
        assert.equal(await requirements.locator('tr[data-usage-selected]').count(), 0)
        await openRule('结果未知')
        const unknown = editor.locator('.ant-alert-warning.erp-control-usage-highlight')
        await assertMarkedTarget(unknown)
        assert.equal(await submit.isDisabled(), true)
        await cancel.click()
        await editor.waitFor({ state: 'hidden' })
        await expect(usageRow(requirements, '结果未知')).toBeFocused()
        await assertSelectedRule(requirements, '结果未知')
        await openRule('结果未知')
        await unknown.getByRole('button', { name: '查询结果', exact: true }).click()
        await editor.waitFor({ state: 'hidden' })
        await stage.getByText('已查询确认：确认里布交期 · 提交 0 次', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, '编辑弹窗用法要求')
      },
    },
    {
      name: 'dev-ui-filter-usage-location',
      path: '/__dev/ui-design?page=controls&control=filters',
      viewport: { width: 1024, height: 768 },
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const usage = page.getByRole('region', { name: '用法要求', exact: true })
        const clickRule = async (name) => {
          const rule = usageRow(usage, name)
          await rule.click()
          await assertSelectedRule(usage, name)
        }
        const result = stage.locator('[data-filter-example-result]')
        const search = stage.getByRole('textbox', { name: '演示搜索', exact: true })
        await search.fill('布偶熊')
        await search.press('Enter')
        await page.waitForFunction(() => document.querySelector('[data-filter-example-result]')?.textContent.includes('搜索：布偶熊'))
        await clickRule('结果范围')
        await assertMarkedTarget(result)
        const resultRule = usageRow(usage, '结果范围')
        await resultRule.press('Enter')
        assert.equal(await resultRule.getAttribute('aria-current'), 'false')
        assert.equal(await usage.locator('tr[data-usage-selected]').count(), 0)
        await clickRule('常用条件')
        await assertMarkedTarget(stage.getByRole('group', { name: '演示风险筛选', exact: true }))
        await search.fill('未提交的查询词')
        await clickRule('手机快捷项')
        const selectedQuick = stage.locator('.erp-control-filter-preview--mobile [aria-label="演示风险筛选"] .erp-filter-chip[aria-pressed="true"]')
        await expect(selectedQuick).toHaveAttribute('data-sample-usage-highlight', '')
        await assertMarkedTarget(selectedQuick)
        assert.equal(await stage.locator('.erp-mobile-search input').count(), 0)
        await clickRule('主搜索')
        const mobileSearch = stage.getByTestId('mobile-list-search-toggle')
        await assertMarkedTarget(mobileSearch)
        await mobileSearch.click()
        const searchPage = stage.getByRole('region', { name: '顶栏搜索', exact: true })
        const input = searchPage.getByRole('searchbox')
        assert.equal(await input.inputValue(), '')
        await searchPage.getByRole('group', { name: '搜索快捷筛选', exact: true }).waitFor()
        await searchPage.getByRole('button', { name: '筛选演示', exact: true }).waitFor()
        await input.fill('布偶熊')
        await input.press('Enter')
        await searchPage.locator('mark').filter({ hasText: '布偶熊' }).first().waitFor()
        await searchPage.getByRole('button', { name: '取消', exact: true }).click()
        const secondary = usageRow(usage, '次级条件')
        await secondary.press('Enter')
        const panel = page.locator('.erp-business-filter-popover').getByRole('dialog', { name: '筛选条件', exact: true })
        const controls = panel.locator('.erp-filter-popover-panel__fields')
        await controls.locator('.ant-select-selector').waitFor()
        const chips = controls.locator('.erp-filter-chip')
        assert(await chips.count() > 0)
        for (const control of [...await chips.all(), controls.locator('.ant-select-selector')]) {
          await expect(control).toHaveAttribute('data-sample-usage-highlight', '')
          await assertMarkedTarget(control)
        }
        assert.equal(await search.inputValue(), '未提交的查询词')
        await page.waitForFunction(() => Boolean(document.activeElement?.closest('.erp-business-filter-popover__content')))
        await page.keyboard.press('Escape')
        await panel.waitFor({ state: 'hidden' })
        await expect(usageRow(usage, '次级条件')).toBeFocused()
        await assertSelectedRule(usage, '次级条件')
        await clickRule('次级条件')
        await panel.getByRole('button', { name: '全部记录', exact: true }).click()
        const before = await result.innerText()
        await clickRule('面板清空')
        const clear = panel.getByRole('button', { name: '清空筛选', exact: true })
        await assertMarkedTarget(clear)
        assert.equal(await result.innerText(), before, '定位清空按钮保留搜索和筛选')
        await clear.click()
        assert.match(await result.innerText(), /搜索：布偶熊.*范围：在执行/u)
        const close = panel.getByRole('button', { name: '收起', exact: true })
        await close.click()
        await panel.waitFor({ state: 'hidden' })
        await expect(usageRow(usage, '面板清空')).toBeFocused()
        await assertNoHorizontalOverflow(page, '搜索与筛选联动定位')
      },
    },
    {
      name: 'dev-ui-usage-targets-and-replacement',
      path: '/__dev/ui-design?page=controls&control=app-modal',
      viewport: { width: 1024, height: 768 },
      themeMode: 'dark',
      verify: async (page) => {
        const base = new URL(page.url())
        const goTo = (control) => {
          const url = new URL(base)
          url.searchParams.set('control', control)
          return page.goto(url.href)
        }
        const usage = page.getByRole('region', { name: '用法要求', exact: true, includeHidden: true })
        const closeWithEscape = async (dialog, source) => {
          await page.waitForFunction(() => Boolean(document.activeElement?.closest('[role="dialog"], [role="alertdialog"], .app-panel')), undefined, { timeout: 5000 })
          assert(await dialog.evaluate((element) => {
            const focused = document.activeElement
            return element.contains(focused) || (focused?.matches('.app-panel') && focused.contains(element))
          }), '打开后将焦点移入对应浮层')
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await expect(usageRow(usage, source)).toBeFocused()
          await assertSelectedRule(usage, source)
        }
        const openPart = async (name) => {
          const row = usageRow(usage, name)
          await row.getByRole('cell').last().click()
          await assertSelectedRule(usage, name)
        }

        const app = page.getByRole('dialog', { name: '共享标准弹窗', exact: true })
        await openPart('标题与内容')
        await assertMarkedTarget(app.locator('.ant-modal-header.erp-control-usage-highlight'))
        await assertMarkedTarget(app.locator('.ant-modal-body.erp-control-usage-highlight'))
        await closeWithEscape(app, '标题与内容')
        await openPart('遮罩与焦点')
        await assertMarkedTarget(app.locator('.ant-modal-content.erp-control-usage-highlight'))
        await closeWithEscape(app, '遮罩与焦点')
        await openPart('尺寸与页脚')
        await assertMarkedTarget(app.locator('.ant-modal-content.erp-control-usage-highlight'))
        await assertMarkedTarget(app.locator('.ant-modal-footer button.erp-control-usage-highlight'))
        assert.equal(await app.locator('.ant-modal-header.erp-control-usage-highlight').count(), 0)
        await closeWithEscape(app, '尺寸与页脚')

        await goTo('filter-popover')
        const filters = page.getByRole('dialog', { name: '样例筛选条件', exact: true })
        await openPart('打开入口与面板名称')
        await assertMarkedTarget(page.getByRole('button', { name: '筛选', exact: true }))
        await closeWithEscape(filters, '打开入口与面板名称')
        await openPart('清空与收起')
        await assertMarkedTarget(filters.getByRole('button', { name: '清空筛选', exact: true }))
        await assertMarkedTarget(filters.getByRole('button', { name: '收起', exact: true }))
        await closeWithEscape(filters, '清空与收起')
        await openPart('筛选条件')
        await assertMarkedTarget(filters.locator('.erp-filter-popover-panel__fields'))
        await closeWithEscape(filters, '筛选条件')

        await goTo('business-modal')
        await openPart('业务标题与正文')
        const record = page.getByRole('dialog', { name: '附件预览样例', exact: true })
        await assertMarkedTarget(record.locator('.ant-modal-header.erp-control-usage-highlight'))
        await closeWithEscape(record, '业务标题与正文')
        await openPart('业务尺寸')
        await assertMarkedTarget(record.locator('.ant-modal-content.erp-control-usage-highlight'))
        await closeWithEscape(record, '业务尺寸')
        await usageRow(usage, '带草稿的编辑').press('Enter')
        await page.waitForURL((url) => url.searchParams.get('control') === 'business-form-modal')
        await usageRow(usage, '标题').waitFor()

        await goTo('tabs')
        const checks = page.locator('.erp-control-library-checks')
        await checks.getByText('收货入库', { exact: true }).waitFor()
        await checks.getByText(/相关单据.*退货与调整记录.*采购退货.*入库调整/u).waitFor()
        await goTo('drawer')
        const drawer = page.getByRole('dialog', { name: '任务摘要', exact: true })
        await page.evaluate(() => {
          const closeOnFirstFocus = (event) => {
            if (!event.target.closest('.app-panel')) return
            document.removeEventListener('focusin', closeOnFirstFocus)
            requestAnimationFrame(() => {
              const target = document.activeElement
              if (!target?.closest('.app-panel')) return
              const escape = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
              Object.defineProperty(escape, 'keyCode', { value: 27 })
              document.documentElement.dataset.drawerEarlyEscape = 'sent'
              target.dispatchEvent(escape)
            })
          }
          document.addEventListener('focusin', closeOnFirstFocus)
        })
        await openPart('侧边展开')
        await page.waitForFunction(() => document.documentElement.dataset.drawerEarlyEscape === 'sent')
        await drawer.waitFor({ state: 'hidden' })
        await page.waitForFunction(() => document.activeElement?.textContent === '侧边展开')
        await assertSelectedRule(usage, '侧边展开')

        await openPart('侧边展开')
        await assertMarkedTarget(drawer.and(page.locator('.erp-control-usage-highlight')))
        await closeWithEscape(drawer, '侧边展开')
        await openPart('标题与上下文')
        await assertMarkedTarget(drawer.locator('.app-panel-header.erp-control-usage-highlight'))
        await assertMarkedTarget(drawer.locator('[data-sample-part="attachment-source"].erp-control-usage-highlight'))
        await closeWithEscape(drawer, '标题与上下文')
        await openPart('宽度与附加动作')
        await assertMarkedTarget(drawer.and(page.locator('.erp-control-usage-highlight')))
        await assertMarkedTarget(drawer.locator('[data-sample-part="drawer-due-date"].erp-control-usage-highlight'))
        await expect(drawer.locator('[data-sample-part="drawer-due-date"]')).toHaveText('样例交期 2026-10-24')
        await closeWithEscape(drawer, '宽度与附加动作')

        await openPart('侧边展开')
        await waitForFiniteAnimations(page, { selector: '.app-panel' })
        await page.evaluate(() => {
          const root = document.getElementById('root')
          const search = root.querySelector('input[aria-label="搜索组件设计"]')
          const panel = root.querySelector('.erp-control-library-stage .app-side-target:not([hidden])')
          if (root.inert || !panel || !search) throw new Error('详情分栏应与组件搜索同时可用')
          const observeClose = new MutationObserver(() => {
            if (!panel.hidden) return
            observeClose.disconnect()
            search.focus({ preventScroll: true })
            if (document.activeElement === search) search.dataset.panelFocusTaken = 'true'
          })
          observeClose.observe(panel, { attributes: true, attributeFilter: ['hidden'] })
        })
        await page.keyboard.press('Escape')
        const search = page.getByRole('textbox', { name: '搜索组件设计', exact: true })
        await search.and(page.locator('[data-drawer-focus-taken="true"]')).waitFor()
        await drawer.waitFor({ state: 'hidden' })
        await waitForFiniteAnimations(page, { selector: '.app-panel' })
        assert(await search.evaluate((input) => document.activeElement === input), '收起分栏后保留搜索框的新焦点')
        await assertSelectedRule(usage, '侧边展开')

        await goTo('alert-dialog')
        const alert = page.getByRole('alertdialog', { name: '登录状态已失效', exact: true })
        await openPart('提示名称与下一步')
        await assertMarkedTarget(alert.locator('[data-app-alert-title]'))
        await closeWithEscape(alert, '提示名称与下一步')
        await openPart('关闭与焦点')
        await assertMarkedTarget(alert.locator('.erp-feedback-alert-part--frame'))
        await closeWithEscape(alert, '关闭与焦点')
        await openPart('补充说明')
        await assertMarkedTarget(alert.locator('[data-app-alert-message]'))
        await closeWithEscape(alert, '补充说明')
        await openPart('异步确认')
        await assertMarkedTarget(alert.getByRole('button', { name: '重新登录', exact: true }))
        await closeWithEscape(alert, '异步确认')

        await goTo('pagination')
        await openPart('每页条数')
        const stage = page.getByRole('region', { name: '交互样例', exact: true })
        const sizeMarker = '[aria-label="每页示例条数"] .ant-select-selector[data-sample-usage-highlight]'
        const highlightedSize = stage.locator(sizeMarker)
        await assertMarkedTarget(highlightedSize)
        await stage.getByRole('radio', { name: '独立分页', exact: true }).locator('..').click()
        const independent = stage.getByLabel('示例独立分页', { exact: true })
        await assertMarkedTarget(independent.locator(sizeMarker))
        assert.equal(await highlightedSize.count(), 1)
        assert.equal(await usageRow(usage, '每页条数').getAttribute('aria-current'), 'true')
        await assertNoHorizontalOverflow(page, '用法定位随分页控件更新')
      },
    },
    {
      name: 'dev-ui-shared-basic-inputs',
      path: '/__dev/ui-design?page=controls&control=input&example=fields',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const name = stage.getByLabel('产品名称', { exact: true })
        const note = stage.getByLabel('备注', { exact: true })
        const count = stage.locator('.ant-input-data-count')
        await note.waitFor()
        const initialNoteHeight = (await note.boundingBox()).height
        assert.equal(await count.innerText(), `0 / ${BusinessTextPolicy.noteMaxCharacters}`)
        const noteMetrics = await note.evaluate((node) => {
          const style = getComputedStyle(node)
          return { height: node.clientHeight, lineHeight: parseFloat(style.lineHeight), padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) }
        })
        assert(noteMetrics.height - noteMetrics.padding >= noteMetrics.lineHeight * 2 - 1, '备注初始显示至少两行')
        const multiline = '分批交付\n'.repeat(6)
        await note.fill(multiline)
        await page.waitForFunction((height) => document.getElementById('control-remark').clientHeight > height, initialNoteHeight)
        assert.equal(await count.innerText(), `${multiline.length} / ${BusinessTextPolicy.noteMaxCharacters}`)
        await note.locator('..').locator('.ant-input-clear-icon').click()
        assert.equal(await note.inputValue(), '')
        await page.waitForFunction((height) => Math.abs(document.getElementById('control-remark').getBoundingClientRect().height - height) <= 1, initialNoteHeight)
        assert.equal(await count.innerText(), `0 / ${BusinessTextPolicy.noteMaxCharacters}`)
        await note.fill('字'.repeat(BusinessTextPolicy.noteMaxCharacters))
        await note.press('End')
        await note.press('x')
        assert.equal((await note.inputValue()).length, BusinessTextPolicy.noteMaxCharacters, '输入到上限后不继续写入')
        const emojiNote = '😀'.repeat(BusinessTextPolicy.noteMaxCharacters)
        await note.fill(emojiNote)
        assert.equal(await count.innerText(), `${BusinessTextPolicy.noteMaxCharacters} / ${BusinessTextPolicy.noteMaxCharacters}`)
        await note.press('End')
        await note.press('x')
        assert.equal(await note.inputValue(), emojiNote, '补充字符按一个字符计数并守住输入上限')
        await note.fill('保留备注')
        await name.fill('包装挂件')
        await stage.locator('.ant-select-selector').click()
        await page
          .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
          .getByText('挂件', { exact: true })
          .click()
        assert.equal(
          await stage.getByLabel('基础输入结果').innerText(),
          '包装挂件 · 挂件'
        )
        await name.fill('')
        await stage.locator('.ant-select').hover()
        await stage.locator('.ant-select-clear').click()
        assert.equal(await stage.getByLabel('基础输入结果').innerText(), '未填写名称 · 未选择类别')
        await name.fill('包装挂件')
        await stage
          .getByRole('radio', { name: '禁用', exact: true })
          .locator('..')
          .click()
        assert(await name.isDisabled())
        assert(await stage.getByRole('combobox', { name: '产品类别', exact: true }).isDisabled())
        assert.equal(await name.inputValue(), '包装挂件')
        assert(await note.isDisabled())
        assert.equal(await count.count(), 0, '禁用查看不显示字数')
        assert.equal(await note.inputValue(), '保留备注')
        await stage
          .getByRole('radio', { name: '错误', exact: true })
          .locator('..')
          .click()
        await stage.getByRole('alert').waitFor()
        assert.equal(
          await stage
            .locator('.ant-input-status-error, .ant-select-status-error')
            .count(),
          3
        )
        assert.equal(await count.innerText(), `4 / ${BusinessTextPolicy.noteMaxCharacters}`)
        await stage
          .getByRole('button', { name: '恢复初始内容', exact: true })
          .click()
        assert.equal(await name.inputValue(), '布偶熊')
        assert.equal(await stage.getByLabel('基础输入结果').innerText(), '布偶熊 · 毛绒玩具')
        assert.equal(await stage.getByRole('alert').count(), 0)
        assert.equal(await note.inputValue(), '')
        assert.equal(await count.innerText(), `0 / ${BusinessTextPolicy.noteMaxCharacters}`)
        await page
          .getByRole('button', { name: /重置演示/u })
          .click()
        assert.equal(await name.inputValue(), '布偶熊')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-assignee-filter-select',
      path: '/__dev/ui-design?page=controls&control=filter-select',
      viewport: { width: 1024, height: 768 },
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        const input = stage.getByRole('combobox', { name: '办理人', exact: true })
        const result = stage.getByLabel('筛选当前结果', { exact: true })
        await result.waitFor()
        assert.equal(await result.innerText(), '不限 · 4 条任务')

        const status = stage.getByRole('group', { name: '任务状态', exact: true })
        await status.getByRole('button', { name: '待办' }).click()
        await expect(status.getByRole('button', { name: '待办' })).toHaveAttribute('aria-pressed', 'true')
        const chain = stage.getByRole('button', { name: /^业务链路：/u })
        await chain.click()
        const panel = page.getByRole('dialog', { name: '选择业务链路' })
        await panel.getByRole('button', { name: '销售受理到生产准备' }).click()
        await expect(panel).toBeHidden()
        await expect(chain).toBeFocused()
        await expect(chain).toContainText('销售受理到生产准备')
        await status.getByRole('button', { name: '不限' }).click()
        await expect(status.getByRole('button', { name: '不限' })).toHaveAttribute('aria-pressed', 'true')
        await input.fill('无匹配姓名')
        const dropdown = page.locator('.ant-select-dropdown:visible')
        await dropdown.getByText('没有匹配的选项', { exact: true }).waitFor()
        assert.equal(await result.innerText(), '不限 · 4 条任务')

        await input.fill('王')
        const options = dropdown.locator('.ant-select-item-option-content')
        const match = options.filter({ hasText: /^王小禾$/u })
        await match.waitFor()
        assert.deepEqual(await options.allTextContents(), ['王小禾'])
        await match.click()
        assert.equal(await result.innerText(), '王小禾 · 2 条任务')

        await stage.locator('.ant-select').hover()
        await stage.locator('.ant-select-clear').click()
        assert.equal(await result.innerText(), '不限 · 4 条任务')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-shared-date-inputs',
      path: '/__dev/ui-design?page=controls&control=date',
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        await stage.getByLabel('采购交期', { exact: true }).waitFor()
        const businessRequests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) {
            businessRequests.push(request.url())
          }
        })
        const date = stage
          .locator('.ant-picker')
          .filter({ has: page.locator('#control-date') })
        const dateValue = stage.getByLabel('日期当前值', { exact: true })
        const popup = page.locator(
          '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)'
        )
        const directory = page.getByRole('navigation', { name: '组件设计目录', exact: true })
        const choose = async (name) => {
          await directory.getByText(name, { exact: true }).click()
          await page.getByRole('heading', { name, exact: true }).waitFor()
        }
        const chooseState = (name) => stage.getByRole('radio', { name, exact: true }).locator('..').click()
        const resetSample = () => stage.getByRole('button', { name: '重置日期示例', exact: true }).click()
        const calendar = popup.locator('.ant-picker-panel-container')
        await date.click({ position: { x: 12, y: 12 } })
        await assertDatePopup(date, calendar)
        await popup
          .locator('.ant-picker-cell-in-view[title="2026-10-09"]')
          .click()
        assert.equal(
          await dateValue.innerText(),
          '2026-10-09',
          '日期选择立即到达受控示例'
        )
        await popup.waitFor({ state: 'hidden' })
        await date.hover()
        await date.locator('.ant-picker-clear').click()
        assert.equal(await dateValue.innerText(), '未设置')
        assert.equal(await popup.count(), 0, '清空不重新打开日历')
        await chooseState('禁用')
        assert(await stage.locator('#control-date').isDisabled())
        await chooseState('错误')
        assert.equal(await stage.locator('.ant-picker-status-error').count(), 1)
        await resetSample()
        assert.equal(await dateValue.innerText(), '2026-10-08')

        await choose('日期时间')
        const deadline = stage
          .locator('.ant-picker')
          .filter({ has: page.locator('#control-deadline') })
        const deadlineValue = stage.getByLabel('截止时间当前值', {
          exact: true,
        })
        await deadline.click({ position: { x: 12, y: 12 } })
        await assertDatePopup(deadline, calendar)
        await popup
          .locator(
            '.ant-picker-time-panel-column:last-child .ant-picker-time-panel-cell'
          )
          .filter({ hasText: /^37$/u })
          .click()
        assert(
          (await deadlineValue.innerText()).endsWith(':37'),
          '分钟选择不依赖确认或关闭面板'
        )
        const sevenDays = await page.evaluate(() => {
          const now = new Date()
          now.setDate(now.getDate() + 7)
          return [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0'),
          ].join('-')
        })
        await popup.getByRole('button', { name: '7 天后', exact: true }).click()
        await page.waitForFunction(
          (prefix) =>
            document
              .querySelector('output[aria-label="截止时间当前值"]')
              ?.textContent.startsWith(prefix),
          `${sevenDays}T`
        )
        await chooseState('禁用')
        assert(await stage.locator('#control-deadline').isDisabled())
        assert((await deadlineValue.innerText()).startsWith(sevenDays))
        await chooseState('错误')
        assert.equal(await stage.locator('.ant-picker-status-error').count(), 1)
        await resetSample()
        assert.equal(await deadlineValue.innerText(), '2026-10-08T09:00')

        const desktop = page.viewportSize()
        await deadline.click()
        await calendar.waitFor()
        await page.setViewportSize({ width: 700, height: 844 })
        await deadline.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await assertDatePopup(deadline, calendar, true)
        await page.setViewportSize({ width: 1280, height: 620 })
        await deadline.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await assertDatePopup(deadline, calendar, true)
        await calendar.getByRole('button', { name: '7 天后', exact: true }).click()
        await popup.waitFor({ state: 'hidden' })
        await page.setViewportSize(desktop)

        await choose('日期范围筛选')
        const range = stage.getByRole('region', {
          name: '日期范围示例',
          exact: true,
        })
        await waitForFiniteAnimations(page)
        const dates = await openDateFilter(page, range)
        await assertDatePopup(range.locator('.erp-filter-date-trigger'), page.locator('.erp-filter-date-popover:visible'))
        const [previousMonth, nextMonth, monthHeadings] = await Promise.all([
          dateFilterButton(dates, '上个月').boundingBox(),
          dateFilterButton(dates, '下个月').boundingBox(),
          dates.locator('.erp-filter-date-calendar__headings').boundingBox(),
        ])
        assert(previousMonth && nextMonth && monthHeadings, '翻月按钮和月份标题均可见')
        const centerY = (box) => box.y + box.height / 2
        assert(
          [previousMonth, nextMonth].every((button) => Math.abs(centerY(button) - centerY(monthHeadings)) <= 1),
          `左右翻月按钮与月份标题同行 ${JSON.stringify({ previousMonth, nextMonth, monthHeadings })}`
        )
        const dateTypes = dates.getByRole('group', { name: '日期类型', exact: true })
        await dateFilterButton(dateTypes, '交货日期').click()
        assert.equal(await dateFilterButton(dateTypes, '交货日期').getAttribute('aria-pressed'), 'true')
        const { from, to } = await manualDateInputs(dates)
        assert.equal(await from.inputValue(), '2026-10-08')
        await to.fill('2026-10-07')
        assert.equal(await dateFilterButton(dates, '应用日期').isDisabled(), true)
        await dates.getByText('结束日期不能早于开始日期', { exact: true }).waitFor()
        await dateFilterButton(dates, '取消').click()
        await stage.getByRole('button', { name: '查看倒置范围', exact: true }).click()
        await openDateFilter(page, range)
        await dates.getByText('结束日期不能早于开始日期', { exact: true }).waitFor()
        assert.equal(await dateFilterButton(dates, '应用日期').isDisabled(), true)
        await dateFilterButton(dates, '取消').click()
        await stage
          .getByRole('button', { name: '清空范围', exact: true })
          .click()
        assert.equal(
          await stage.getByLabel('日期范围当前值', { exact: true }).innerText(),
          '未设置 至 未设置'
        )
        assert.equal(await range.getByRole('alert').count(), 0)
        await resetSample()
        assert.equal(await stage.getByLabel('日期范围当前值', { exact: true }).innerText(), '2026-10-08 至 2026-10-15')
        await page
          .getByRole('button', { name: /重置演示/u })
          .click()
        assert.equal(
          await stage.getByLabel('日期范围当前值', { exact: true }).innerText(),
          '2026-10-08 至 2026-10-15'
        )
        assert.deepEqual(businessRequests, [], '组件演示不调用业务接口')
        const dimensions = await stage.evaluate((node) => ({
          width: node.clientWidth,
          scrollWidth: node.scrollWidth,
        }))
        assert(
          dimensions.scrollWidth <= dimensions.width + 1,
          '日期范围样例不造成示例区横向溢出'
        )
        await assertNoHorizontalOverflow(page)
      },
    },
  ]
}
