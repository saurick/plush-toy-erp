import { UI_DESIGN_PREVIEW_TIMEOUT_MS } from '../../src/dev-workbench/config/devUIDesign.mjs'
import { DEV_DELIVERY_TARGETS } from '../../src/dev-workbench/config/devDelivery.mjs'
import { chooseSelectOption, readSelectValue } from './selectControlActions.mjs'
import { chooseUIDesignMode, chooseUIDesignScene, chooseUIDesignState, openUIDesignMobileTasks, visibleUIDesignFrame as frameSelector } from './devUIDesignNavigation.mjs'
import { assertBusinessNoteTextAreas } from './businessFormPageAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'

export function createDevUIDesignPreviewScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  const waitReady = async (page) => {
    const frame = page.frameLocator(frameSelector)
    await page.locator(`${frameSelector}:not([aria-hidden])`).waitFor({ state: 'visible' })
    await frame.locator('.app').waitFor({ state: 'visible' })
    const geometry = await frame.locator('.app').evaluate((node) => {
      const box = node.getBoundingClientRect()
      return { width: box.width, height: box.height }
    })
    assert(geometry.width > 0 && geometry.height > 0, '预览内容完成布局后才算就绪')
    assert.equal(await page.locator('.erp-dev-ui-design-feedback:visible').count(), 0)
    return frame
  }
  const openSamples = (page) => page.getByRole('tab', { name: '组件样例', exact: true }).click()
  const returnToPreview = (page) => page.getByRole('tab', { name: '交互原稿', exact: true }).click()
  const assertMobilePreviewFits = async (page, frame) => {
    assert.equal(await frame.locator('#sidebar, #topbar, .scrim, [data-action="open-nav"]').count(), 0, '手机版只挂载手机导航')
    const clipped = await frame.locator('.mobile-preview-stage').evaluate((stage) => {
      const area = stage.getBoundingClientRect()
      return ['.role-mobile-device', '.rm-bottom-nav'].filter((selector) => {
        const box = stage.querySelector(selector).getBoundingClientRect()
        return box.width === 0 || box.height === 0
          || box.top < area.top - 1 || box.bottom > area.bottom + 1
          || box.left < area.left - 1 || box.right > area.right + 1
      })
    })
    assert.deepEqual(clipped, [], '手机外框和底部导航完整显示在预览区内')
    const phone = frame.locator('.role-mobile-device')
    const screen = await frame.locator('.rm-preview-content').boundingBox()
    const geometry = await phone.evaluate((device) => {
      const frame = getComputedStyle(device)
      const inner = getComputedStyle(device.querySelector('.rm-preview-content'))
      return {
        viewportWidth: document.documentElement.clientWidth,
        border: device.clientLeft,
        outerRadius: parseFloat(frame.borderBottomLeftRadius),
        screenRadius: parseFloat(inner.borderBottomLeftRadius),
      }
    })
    const box = await phone.boundingBox()
    const iframeBox = await page.locator(frameSelector).boundingBox()
    assert(Math.abs(box.x + box.width / 2 - iframeBox.x - geometry.viewportWidth / 2) <= 1, '手机居中使用整个预览画布')
    assert.equal(geometry.screenRadius, geometry.outerRadius - geometry.border, '手机屏幕沿边框内圆角裁切')
    if (geometry.border > 0) {
      // 圆角外的像素应与底栏是否绘制无关，矩形边界检查无法发现模糊背景溢色。
      for (const x of [screen.x + 1, screen.x + screen.width - 5]) {
        const clip = { x: Math.round(x), y: Math.floor(screen.y + screen.height - 5), width: 4, height: 4 }
        const painted = await page.screenshot({ clip })
        const hidden = await page.screenshot({ clip, style: '.rm-bottom-nav { visibility: hidden !important; }' })
        assert(painted.equals(hidden), '底栏底色必须裁切在手机内圆角内')
      }
    }
  }
  const assertMobilePreviewSelectAligned = async (frame, name) => {
    const control = frame.getByRole('combobox', { name, exact: true })
    const menu = control.getByRole('listbox')
    const trigger = await control.evaluate((node) => {
      const { left, right, bottom } = node.getBoundingClientRect()
      const popup = node.querySelector('[role="listbox"]')
      popup.addEventListener('beforetoggle', () => {
        popup.openingFrames = (async () => {
          const samples = []
          for (let index = 0; index < 3; index++) {
            await new Promise((resolve) => requestAnimationFrame(resolve))
            const { left, right, top } = popup.getBoundingClientRect()
            samples.push({ left, right, top })
          }
          return samples
        })()
      }, { once: true })
      return { left, right, bottom, border: parseFloat(getComputedStyle(node).borderLeftWidth) }
    })
    assert(trigger.border > 0, `${name}的选择框和展开入口共用一个边框`)
    await control.press('ArrowDown')
    const frames = await menu.evaluate((node) => node.openingFrames)
    for (const popup of frames) {
      assert(Math.abs(popup.left - trigger.left) <= 1 && Math.abs(popup.right - trigger.right) <= 1
        && popup.top >= trigger.bottom, `${name}的下拉菜单从首帧起贴齐选择框两侧`)
    }
    await control.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert(await control.evaluate((node) => document.activeElement === node), `${name}收起后焦点回到选择框`)
  }
  return [
    {
      name: 'dev-ui-design-sales-delivery-table',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await frame.locator('#sidebar').getByRole('button', { name: '进度看板', exact: true }).click()
        const modes = frame.getByRole('group', { name: '交付查看方式' })
        await modes.getByRole('button', { name: '产品明细', exact: true }).click()
        const table = frame.getByRole('table', { name: '交付明细', exact: true })
        await table.waitFor()
        assert.deepEqual(await table.locator('thead th').allTextContents(), ['订单 / 客户', '产品', '交付日期', '出货进度', '剩余待交', '交付状态', '操作'])
        const first = table.locator('tbody tr[data-delivery-id]').first()
        await first.getByRole('button', { name: /查看.*大图/u }).click()
        const preview = frame.getByRole('dialog', { name: /图片预览$/u })
        await preview.getByRole('button', { name: '关闭图片预览', exact: true }).click()
        const entry = first.getByRole('cell').last().getByRole('button', { name: /^查看进度：/u })
        const orderNo = await first.locator('.delivery-order > span').first().innerText()
        assert.equal(await entry.innerText(), '查看进度')
        await first.getByRole('cell').nth(2).click()
        const details = frame.getByRole('dialog', { name: /完整进度$/u })
        assert.match(await details.innerText(), new RegExp(orderNo, 'u'))
        await details.getByRole('button', { name: '关闭', exact: true }).click()
        assert(await entry.evaluate((node) => node === document.activeElement))
        await entry.press('Enter')
        await details.getByRole('button', { name: '关闭', exact: true }).click()
        await modes.getByRole('button', { name: '整单', exact: true }).click()
        const overview = frame.getByRole('table', { name: '进度紧凑总览' })
        const orderEntry = frame.getByRole('button', { name: '查看进度：SO-20260918-015', exact: true })
        const orderCells = overview.getByRole('row').filter({ has: orderEntry }).getByRole('cell')
        assert.equal(await orderCells.nth(1).getByText('已生效', { exact: true }).count(), 1)
        assert.equal(await orderCells.first().getByText('已生效', { exact: true }).count(), 0)
        assert.equal(await orderCells.last().getByRole('button', { name: '查看进度：SO-20260918-015', exact: true }).count(), 1)
        const due = orderCells.nth(2)
        const orderDetail = frame.getByRole('dialog', { name: 'SO-20260918-015 · 订单进度', exact: true })
        await due.click()
        const concerns = orderDetail.getByRole('region', { name: '本单卡点' })
        const stages = concerns.getByRole('button', { name: '阶段追踪', exact: true })
        assert.equal(await stages.getAttribute('aria-expanded'), 'false')
        assert.equal(await concerns.locator('article button, article a').count(), 0)
        assert.deepEqual(await orderDetail.locator('.modal-foot button').allTextContents(), ['返回进度看板'])
        await stages.click()
        await orderDetail.getByRole('tab', { name: '关联任务', exact: true }).click()
        const numberCopy = orderDetail.getByRole('button', { name: '复制 RW20260925-0029', exact: true })
        assert.equal(await numberCopy.getAttribute('data-value'), 'RW20260925-0029')
        await orderDetail.getByRole('button', { name: '打开任务详情 RW20260925-0029', exact: true }).waitFor()
        await orderDetail.getByRole('tab', { name: '生产单', exact: true }).click()
        const productionEntry = orderDetail.getByRole('button', { name: '查看生产单进度 MO-20260922-026', exact: true })
        await productionEntry.click()
        const production = frame.getByRole('dialog', { name: 'MO-20260922-026 · 生产单进度', exact: true })
        await production.getByText('来源订单 SO-20260918-015', { exact: true }).waitFor()
        await production.getByRole('button', { name: '返回订单进度', exact: true }).click()
        assert(await productionEntry.evaluate((node) => node === document.activeElement))
        await orderDetail.getByRole('tab', { name: '进度总览', exact: true }).click()
        assert.equal(await stages.getAttribute('aria-expanded'), 'true')
        await orderDetail.getByText(/已出货 \/ 订购 · 1,128 \/ 1,200 个/u).waitFor()
        await orderDetail.getByRole('button', { name: '返回进度看板', exact: true }).click()
        await orderDetail.waitFor({ state: 'hidden' })
        const taskDrawer = frame.locator('.drawer[role="dialog"]')
        await frame.getByRole('button', { name: '处理客供图确认阻塞（SO-20260922-003）', exact: true }).click()
        await taskDrawer.getByText('处理客供图确认阻塞', { exact: true }).waitFor()
        await taskDrawer.getByRole('button', { name: '返回进度看板', exact: true }).click()
        await frame.getByRole('tab', { name: '生产执行', exact: true }).click()
        await frame.getByRole('button', { name: '2 项待办（MO-20260922-026）', exact: true }).click()
        const taskPicker = frame.getByRole('dialog', { name: 'MO-20260922-026 · 生产单进度', exact: true })
        await taskPicker.getByRole('tab', { name: '关联任务', exact: true, selected: true }).waitFor()
        assert.equal(await taskPicker.getByRole('button', { name: /^打开任务详情 RW/u }).count(), 2)
        await taskPicker.getByRole('button', { name: '打开任务详情 RW20260925-0021', exact: true }).click()
        await taskDrawer.getByText('确认本厂或外发安排', { exact: true }).waitFor()
        await taskDrawer.getByRole('button', { name: '返回关联任务', exact: true }).click()
        await taskPicker.getByRole('tab', { name: '关联任务', exact: true, selected: true }).waitFor()
        await taskPicker.getByRole('button', { name: '返回进度看板', exact: true }).click()
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        const choice = frame.locator('.table-wrap [data-action="select-row"]').first()
        const choiceID = await choice.getAttribute('data-id')
        await choice.check()
        await frame.getByRole('button', { name: '查看交付进度', exact: true }).click()
        await table.waitFor()
        await frame.getByRole('button', { name: /返回销售订单/u }).click()
        assert(await frame.locator('.table-wrap [data-action="select-row"][data-id="'+choiceID+'"]').isChecked())
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-sales-delivery-table-4k.png') })
      },
    },
    {
      name: 'dev-ui-design-inbound-related-actions',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await page.getByRole('button', { name: /全屏预览/u }).click()
        await frame.locator('.nav-item[data-page="warehouse-hub"]').click()
        await frame.locator('.table-wrap [data-action="select-row"][data-id="inbound-1"]').check()
        const actions = frame.locator('.operation-surface .business-record-actions')
        for (const width of [1920, 1024]) {
          await page.setViewportSize({ width, height: 1080 })
          const related = actions.getByRole('button', { name: '相关单据', exact: true })
          if (!(await related.isVisible())) {
            await actions.getByRole('button', { name: '更多操作', exact: true }).click()
          }
          await related.click()
          const records = actions.getByRole('button', { name: '退货与调整记录', exact: true })
          assert.equal(await records.count(), 1, '记录入口只保留在相关单据菜单')
          assert.equal(await records.evaluate((node) => node.closest('details').querySelector('summary').getAttribute('aria-label')), '相关单据')
          assert.equal(await actions.evaluate((node) => node.scrollWidth - node.clientWidth <= 1), true, '关联菜单不挤压操作区')
          await records.click()
          const dialog = frame.getByRole('dialog', { name: '退货与调整记录', exact: true })
          await dialog.waitFor({ state: 'visible' })
          await dialog.getByRole('button', { name: '返回', exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
        }
      },
    },
    ...['customers', 'suppliers'].map((key) => ({
      name: `dev-ui-design-contact-sidebar-${key}`,
      path: '/__dev/ui-design',
      viewport: { width: 1300, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await page.getByRole('button', { name: /全屏预览/u }).click()
        await frame.locator('.nav-item[data-page="master-hub"]').click()
        await frame.locator(`[data-action="module-tab"][data-value="${key}"]`).click()
        const iframe = await page.locator(frameSelector).elementHandle()
        const documentFrame = await iframe.contentFrame()
        await iframe.dispose()
        const viewportWidth = await documentFrame.evaluate(() => innerWidth)
        const sidebar = frame.locator('#sidebar [data-action="toggle-sidebar"]')
        await sidebar.click()
        await waitForFiniteAnimations(documentFrame)
        await frame.locator('[data-action="new-record"]').click()
        await waitForFiniteAnimations(documentFrame)
        const contacts = frame.locator('.compact-contacts')
        const fields = contacts.locator('.compact-contact-fields').first()
        const name = contacts.locator('[data-form-field="contact-0-name"]')
        const note = contacts.locator('[data-form-field="contact-0-note"]')
        const toggle = contacts.locator('.document-line-details-toggle').first()
        const toolbar = frame.locator('.form-view .line-editor-toolbar')
        const inlineActions = contacts.locator('.contact-cell-actions').first()
        const nameNode = await name.elementHandle()
        const noteNode = await note.elementHandle()
        await name.fill('侧栏布局核对联系人')
        const assertLayout = async (compact, noteVisible) => {
          await waitForFiniteAnimations(documentFrame)
          assert.equal(await documentFrame.evaluate(() => innerWidth), viewportWidth, '侧栏操作不改变预览视口')
          assert.equal(await fields.evaluate((node) => getComputedStyle(node).display === 'grid'), compact)
          assert.equal(await note.isVisible(), noteVisible, '备注跟随容器布局并保留桌面展开状态')
          assert.equal(await toggle.isVisible(), !compact)
          assert.equal(await toolbar.isVisible(), !compact)
          assert.equal(await inlineActions.isVisible(), compact, '行操作与联系人字段布局同步')
          assert.equal(await name.evaluate((node, previous) => node === previous, nameNode), true)
          assert.equal(await note.evaluate((node, previous) => node === previous, noteNode), true)
          assert.equal(await name.inputValue(), '侧栏布局核对联系人')
        }
        await assertLayout(false, false)
        await sidebar.click()
        await assertLayout(true, true)
        const value = '侧栏切换保留的联系人说明\n'.repeat(12)
        await note.fill(value)
        await sidebar.click()
        await assertLayout(false, false)
        await toggle.click()
        await assertLayout(false, true)
        for (const compact of [true, false]) {
          await sidebar.click()
          await assertLayout(compact, true)
          assert.equal(await note.inputValue(), value)
          assert.ok(await note.evaluate((node) => node.scrollHeight <= node.clientHeight + 1), '容器变窄后长备注完整增高')
        }
        await nameNode.dispose()
        await noteNode.dispose()
        await page.screenshot({ path: path.join(outputDir, `prototype-${key}-contact-sidebar.png`) })
      },
    })),
    ...['customers', 'suppliers'].map((key) => ({
      name: `dev-ui-design-contact-notes-${key}`,
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await page.getByRole('button', { name: /全屏预览/u }).click()
        await frame.locator('.nav-item[data-page="master-hub"]').click()
        await frame.locator(`[data-action="module-tab"][data-value="${key}"]`).click()
        await frame.locator('[data-action="new-record"]').click()
        const contacts = frame.locator('.compact-contacts')
        const note = contacts.locator('[data-form-field="contact-0-note"]')
        const toggle = contacts.locator('.document-line-details-toggle').first()
        assert.equal(await note.isVisible(), false, '桌面联系人备注默认收起')
        await toggle.click()
        const value = '联系人交付与联络说明\n'.repeat(10)
        await note.fill(value)
        const original = await note.elementHandle()
        const resize = async (width, visible) => {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 1080 })
          await waitForFiniteAnimations(page)
          await note.waitFor({ state: visible ? 'visible' : 'hidden' })
          assert.equal(await note.inputValue(), value)
          assert.equal(await note.evaluate((node, previous) => node === previous, original), true, '宽窄切换保留原备注字段')
          assert.equal(await toggle.isVisible(), width === 1920, '联系人按实际字段布局提供展开入口')
          if (visible) assert.ok(await note.evaluate((node) => node.scrollHeight <= node.clientHeight + 1), '备注随可用宽度增高，内容不截断')
        }
        for (const width of [1000, 390, 1920]) await resize(width, true)
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true', '返回桌面保留已展开状态')
        assert.equal(await toggle.getAttribute('aria-label'), '收起第 1 行备注')
        await toggle.click()
        for (const width of [1000, 390, 1920]) await resize(width, width !== 1920)
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false', '窄屏强制展示不改变桌面收起状态')
        await original.dispose()
        await page.setViewportSize({ width: 390, height: 844 })
        await contacts.getByRole('button', { name: '添加联系人', exact: true }).click()
        const notes = contacts.locator('.compact-contact-note textarea')
        assert.equal(await notes.count(), 2)
        assert.equal(await notes.first().isVisible(), true, '窄屏重新渲染联系人时直接显示备注')
        assert.equal(await notes.nth(1).isVisible(), true, '窄屏新增联系人可直接填写备注')
        assert.equal(await notes.first().inputValue(), value)
        await notes.nth(1).fill('窄区域新增的联系人备注')
        await page.screenshot({ path: path.join(outputDir, `prototype-${key}-contact-notes-narrow.png`) })
        await page.setViewportSize({ width: 1920, height: 1080 })
        await waitForFiniteAnimations(page)
        const first = contacts.locator('.compact-contact-row').first()
        await first.locator('.document-line-details-toggle').click()
        const columns = await contacts.locator('thead th').count()
        const fixedSpans = await first.locator('.compact-contact-fields > .document-line-disclosure, .compact-contact-fields > .contact-cell-sequence').evaluateAll((cells) => cells.map((cell) => cell.rowSpan))
        assert.deepEqual(fixedSpans, [2, 2], '补充和序号两列覆盖整条展开的联系人')
        assert.equal(await first.locator('.compact-contact-note td').getAttribute('colspan'), String(columns - fixedSpans.length), '备注跨列避让补充和序号列')
        assert.equal(await first.locator('.contact-cell-sequence').getAttribute('rowspan'), '2')
        assert.equal(await notes.first().inputValue(), value)
        assert.equal(await notes.nth(1).inputValue(), '窄区域新增的联系人备注')
        await page.screenshot({ path: path.join(outputDir, `prototype-${key}-contact-notes-4k.png`), scale: 'device' })
      },
    })),
    {
      name: 'dev-ui-design-production-line-notes',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await frame.getByRole('button', { name: '生产管理', exact: true }).click()
        await frame.getByRole('button', { name: '新建生产单', exact: true }).click()
        const editor = frame.locator('.form-view')
        const row = editor.locator('tbody[data-form-row="0"]')
        const note = row.locator('textarea[data-form-field="line-note-0"]')
        const toggle = row.locator('[data-action="line-details"]')
        assert.equal(await note.isVisible(), false)
        assert.equal(await row.locator('[data-form-field="route-0"]').isVisible(), true)
        assert.equal(await row.locator('[data-form-field="inspection-0"]').isVisible(), true)
        await toggle.click()
        await note.fill('原型备注折叠后保留')
        const original = await note.elementHandle()
        await toggle.click()
        assert.equal(await note.isVisible(), false)
        assert.equal(await note.inputValue(), '原型备注折叠后保留')
        for (const width of [390, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          await waitForFiniteAnimations(page)
          assert.equal(await note.isVisible(), width === 390, '窄区域直接展示，桌面恢复原折叠状态')
          assert.equal(await note.evaluate((node, previous) => node === previous, original), true)
        }
        const columns = await row.locator('xpath=ancestor::table[1]').locator('thead th').count()
        const fixedSpans = await row.locator(':scope > tr:first-child > .document-line-disclosure, :scope > tr:first-child > .document-line-sequence').evaluateAll((cells) => cells.map((cell) => cell.rowSpan))
        assert.deepEqual(fixedSpans, [2, 2], '补充和序号列保留生产办理字段的整条归属')
        assert.equal(await row.locator('.document-line-more > td').getAttribute('colspan'), String(columns - fixedSpans.length))
        await page.screenshot({ path: path.join(outputDir, 'prototype-production-line-notes.png') })
        await original.dispose()
      },
    },
    {
      name: 'dev-ui-design-form-navigation',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        await frame.getByRole('button', { name: '新建订单', exact: true }).click()
        const editor = frame.locator('.form-view')
        await editor.getByRole('button', { name: '添加订货明细', exact: true }).click()
        await waitForFiniteAnimations(page)
        const tableStyle = await editor.locator('.line-editor-simplified table').first().evaluate((table) => {
          const cell = table.querySelector('th')
          const style = getComputedStyle(cell)
          const frame = getComputedStyle(table.parentElement)
          return { height: cell.getBoundingClientRect().height, border: style.borderBottomWidth, fontSize: style.fontSize, padding: style.padding, frameBorder: frame.borderTopWidth, radius: frame.borderRadius }
        })
        assert.ok(tableStyle.height >= 40, JSON.stringify(tableStyle))
        assert.equal(tableStyle.border, '1px')
        assert.equal(tableStyle.fontSize, '12px')
        assert.equal(tableStyle.padding, '8px 6px')
        assert.equal(tableStyle.frameBorder, '1px')
        assert.equal(tableStyle.radius, '6px')
        const rowActions = editor.locator('.line-editor-toolbar [data-design-line-command]')
        assert.ok(await rowActions.count(), '独立交互稿保留行操作入口')
        assert.equal(await rowActions.evaluateAll((nodes) => nodes.every((node) => node.classList.contains('btn') && !node.classList.contains('text-btn'))), true, '独立交互稿行操作使用统一描边按钮')
        assert.equal(await editor.locator('[aria-label="编辑页显示"]').count(), 0, '原型编辑页沿用账号设置，标题栏不重复提供显示切换')
        const chooseDisplay = async (label) => {
          await frame.locator('[data-action="open-account"]').click()
          await frame.locator('.account-popover [data-action="open-theme"]').click()
          const dialog = frame.getByRole('dialog', { name: '外观与密度', exact: true })
          await dialog.getByRole('group', { name: '编辑页显示', exact: true }).getByRole('button', { name: label, exact: true }).click()
          await dialog.locator('.modal-foot').getByRole('button', { name: '关闭', exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
        }
        const note = editor.locator('textarea[data-form-field="remark"]')
        await note.fill('目录与页签切换后保留的原型草稿\n'.repeat(30))
        const identity = await note.elementHandle()
        await chooseDisplay('页签')
        const tabs = editor.getByRole('tablist', { name: '表单页签', exact: true })
        for (const width of [1920, 390]) {
          await page.setViewportSize({ width, height: 1080 })
          await tabs.getByRole('tab').first().press('End')
          await waitForFiniteAnimations(page)
          const before = await tabs.boundingBox()
          const body = editor.locator('.form-scroll')
          await body.evaluate((node) => { node.scrollTop = node.scrollHeight })
          const after = await tabs.boundingBox()
          assert.ok(Math.abs(after.y - before.y) <= 1, `长表单滚动时原型页签保持可见：${JSON.stringify({ width, before, after })}`)
          assert.equal(await tabs.getByRole('tab').last().getAttribute('aria-selected'), 'true')
          const selected = await tabs.getByRole('tab').last().boundingBox()
          assert.ok(selected.x >= before.x - 1 && selected.x + selected.width <= before.x + before.width + 1, '窄屏当前页签完整可见')
          await tabs.getByRole('tab').first().click()
          await tabs.getByRole('tab').last().click()
          assert.equal(await identity.evaluate((node) => node.isConnected), true)
          assert.equal(await note.inputValue(), '目录与页签切换后保留的原型草稿\n'.repeat(30))
        }
        await page.setViewportSize({ width: 1920, height: 1080 })
        await chooseDisplay('目录')
        assert.equal(await editor.locator('.form-section:visible').count(), 5)
        assert.equal(await identity.evaluate((node) => node.isConnected), true)
      },
    },
    {
      name: 'dev-ui-design-note-textareas',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        await frame.getByRole('button', { name: '新建订单', exact: true }).click()
        await frame.getByRole('button', { name: '添加订货明细', exact: true }).click()
        const editor = frame.locator('.form-view')
        const note = editor.locator('textarea[data-form-field="note-0"]')
        await note.waitFor()
        await assertBusinessNoteTextAreas(editor)
        for (const width of [1920, 390]) {
          await page.setViewportSize({ width, height: 1080 })
          await assertBusinessNoteTextAreas(editor)
          const height = (await note.boundingBox()).height
          await note.fill('分批交付要求与包装说明\n'.repeat(12))
          assert((await note.boundingBox()).height > height, '原型明细备注随输入增高')
          await assertBusinessNoteTextAreas(editor)
          await note.fill('')
          assert(Math.abs((await note.boundingBox()).height - height) <= 1, `清空原型备注恢复两行起步：${JSON.stringify({ width, initial: height, current: (await note.boundingBox()).height })}`)
        }
        await page.screenshot({ path: path.join(outputDir, 'prototype-note-two-rows.png') })
      },
    },
    {
      name: 'dev-ui-design-order-identifiers',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        const checkIdentifiers = async () => {
          const rows = frame.locator('tbody tr').filter({ has: frame.locator('.copy-value .entity-link') })
          await rows.first().waitFor()
          const metrics = await rows.evaluateAll((nodes) => nodes.map((row) => {
            const link = row.querySelector('.copy-value .entity-link')
            const copy = link.closest('.copy-value').querySelector(':scope > button')
            const linkBox = link.getBoundingClientRect()
            const copyBox = copy.getBoundingClientRect()
            const cellBox = link.closest('td').getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(link)
            return {
              number: link.textContent,
              linkWidth: linkBox.width,
              textHeight: range.getBoundingClientRect().height,
              linkHeight: linkBox.height,
              copyWidth: copyBox.width,
              copyHeight: copyBox.height,
              withinCell: linkBox.top >= cellBox.top && linkBox.bottom <= cellBox.bottom && linkBox.right <= copyBox.left && copyBox.right <= cellBox.right,
              color: getComputedStyle(link).color,
              expectedColor: getComputedStyle(row).color,
            }
          }))
          assert(metrics.length > 0)
          for (const metric of metrics) {
            assert(metric.linkWidth > 100, `订单编号不应套用图标尺寸: ${JSON.stringify(metric)}`)
            assert(metric.textHeight <= metric.linkHeight + 1 && metric.withinCell, `编号不得溢出或重叠: ${JSON.stringify(metric)}`)
            assert.equal(metric.copyWidth, 26)
            assert.equal(metric.copyHeight, 26)
            assert.equal(metric.color, metric.expectedColor, '订单编号保留主文本颜色')
          }
        }
        await checkIdentifiers()
        await frame.getByRole('button', { name: '复制 SO-20260918-032', exact: true }).click()
        await frame.getByRole('button', { name: 'SO-20260918-032', exact: true }).click()
        await frame.getByRole('dialog').waitFor()
        await frame.getByRole('button', { name: '关闭', exact: true }).click()
        await checkIdentifiers()
        await page.setViewportSize({ width: 1280, height: 800 })
        await checkIdentifiers()
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.screenshot({ path: path.join(outputDir, 'ui-design-order-identifiers-4k.png') })
        await chooseUIDesignState(page, '边界压力')
        await frame.locator('[data-list-scroll]').waitFor()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-design-boundary-consistency',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const requests = []
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.startsWith('/rpc/')) requests.push(request.url())
        })
        const frame = await waitReady(page)
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        const table = frame.locator('[data-list-scroll] .table-wrap > table')
        const headers = await table.locator('thead th').allTextContents()
        const views = await frame.getByRole('group', { name: '销售订单视图', exact: true }).innerText()
        const normalNumbers = await table.locator('.cell-no .entity-link').allTextContents()
        const query = frame.getByRole('textbox', { name: '搜索', exact: true })
        await query.fill('SO-20260918-032')
        await query.press('Enter')
        const normalSelection = frame.getByRole('checkbox', { name: '选择 SO-20260918-032', exact: true })
        await normalSelection.check()
        await page.screenshot({ path: path.join(outputDir, 'ui-design-normal-context-4k.png') })

        await chooseUIDesignState(page, '边界压力')
        await table.locator('tbody tr[data-row]').first().waitFor()
        await frame.getByRole('heading', { name: '销售订单', exact: true }).waitFor()
        assert.deepEqual(await table.locator('thead th').allTextContents(), headers, '压力状态沿用正常表头和列设置')
        assert.equal(await frame.getByRole('group', { name: '销售订单视图', exact: true }).innerText(), views)
        assert.equal(await frame.locator('.boundary-review-note,.boundary-table,.boundary-selection').count(), 0)
        assert.equal(await table.locator('tbody tr[data-row]').count(), 500, '压力状态直接使用单页 500 条上限')
        assert.match(await frame.locator('.table-footer').innerText(), /业务总数 1500 条/u)
        assert.equal(await query.inputValue(), '')
        assert.equal(await table.locator('tbody input:checked').count(), 0, '切换场景不自动选择记录')
        const firstNumber = await table.locator('.cell-no .entity-link').first().innerText()
        assert(firstNumber.length > 20, '样例覆盖长编号')
        await frame.getByRole('checkbox', { name: `选择 ${firstNumber}`, exact: true }).check()
        await frame.getByRole('button', { name: '下一页', exact: true }).click()
        assert.match(await frame.locator('.table-footer').innerText(), /已选 1 条/u)
        assert.notEqual(await table.locator('.cell-no .entity-link').first().innerText(), firstNumber)
        await frame.getByRole('button', { name: '上一页', exact: true }).click()
        assert.equal(await frame.getByRole('checkbox', { name: `选择 ${firstNumber}`, exact: true }).isChecked(), true)
        await frame.getByRole('button', { name: '清空已选', exact: true }).click()
        await table.locator('.cell-no .entity-link').first().click()
        await frame.getByRole('dialog').waitFor()
        await frame.getByText(firstNumber, { exact: true }).last().waitFor()
        await frame.getByRole('button', { name: '关闭', exact: true }).click()

        await query.fill(firstNumber)
        await query.press('Enter')
        assert.equal(await table.locator('tbody tr[data-row]').count(), 1, '搜索实际筛选同一批压力记录')
        await query.fill('不匹配的压力查询')
        await query.press('Enter')
        await frame.getByText('没有匹配的记录', { exact: true }).first().waitFor()
        await query.fill('')
        await query.press('Enter')
        await frame.getByRole('button', { name: /^草稿，/u }).click()
        await frame.getByText('没有匹配的记录', { exact: true }).first().waitFor()
        await frame.getByRole('button', { name: /^已提交，/u }).click()
        assert.match(await table.locator('tbody tr[data-row]').first().innerText(), /已提交/u)
        await frame.getByRole('button', { name: /^不限状态，/u }).click()
        await frame.getByRole('button', { name: '交付进度', exact: true }).click()
        await frame.locator('.priority-visual-surface').waitFor()
        await frame.getByRole('button', { name: '订单列表', exact: true }).click()
        await frame.getByRole('button', { name: /^订单总额/u }).click()
        const amounts = await table.locator('tbody .cell-metric').allTextContents()
        const values = amounts.map((value) => Number(value.replace(/[^\d.]/gu, '')))
        assert.deepEqual(values, [...values].sort((a, b) => a - b), '表格排序使用同一批压力金额')
        await frame.getByRole('button', { name: '表格工具', exact: true }).click()
        await frame.getByRole('button', { name: '弹窗边界', exact: true }).click()
        await frame.locator('.business-detail-modal [data-detail-line]').first().waitFor()
        await frame.getByRole('button', { name: '关闭', exact: true }).click()
        for (const width of [1920, 1280]) {
          await page.setViewportSize({ width, height: width === 1920 ? 1080 : 800 })
          await assertNoHorizontalOverflow(page)
          const overflow = await frame.locator('.app').evaluate((node) => node.scrollWidth - node.clientWidth)
          assert(overflow <= 1, `压力页面不产生页面级横向溢出：${overflow}px`)
        }
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.screenshot({ path: path.join(outputDir, 'ui-design-boundary-shared-layout-4k.png') })
        await chooseUIDesignState(page, '正常')
        assert.equal(await query.inputValue(), 'SO-20260918-032')
        assert.equal(await normalSelection.isChecked(), true, '恢复普通场景的选择')
        await query.fill('')
        await query.press('Enter')
        assert.deepEqual(await table.locator('.cell-no .entity-link').allTextContents(), normalNumbers, '压力数据不覆盖普通样例')
        await frame.getByRole('button', { name: '采购管理', exact: true }).click()
        await chooseUIDesignState(page, '边界压力')
        await frame.getByRole('heading', { name: '采购订单', exact: true }).waitFor()
        assert.match(await table.locator('.cell-no .entity-link').first().innerText(), /^PO-/u)
        await page.locator('.erp-dev-ui-design-state-select .ant-select-clear').click()
        await frame.getByRole('heading', { name: '采购订单', exact: true }).waitFor()
        await chooseUIDesignState(page, '边界压力')
        await frame.getByRole('button', { name: '销售管理', exact: true }).click()
        await page.locator('.erp-dev-ui-design-state-select .ant-select-clear').click()
        await frame.getByRole('heading', { name: '销售订单', exact: true }).waitFor()
        assert.deepEqual(await table.locator('.cell-no .entity-link').allTextContents(), normalNumbers, '跨模块退出也恢复对应普通记录')
        assert.deepEqual(requests, [], '状态模拟不读取或写入业务接口')
      },
    },
    {
      name: 'dev-ui-design-help-role-clear',
      path: '/__dev/ui-design?page=help',
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        const frame = await waitReady(page)
        const picker = frame.locator('ui-select[aria-label="推荐岗位"]')
        await picker.locator('.design-select-clear').click()
        await frame.getByText('请选择岗位指南', { exact: true }).waitFor()
        assert.equal(await picker.evaluate((node) => node.value), '')
        assert.equal(await frame.locator('#rh-viewBody').isVisible(), false)
        await chooseSelectOption(picker, 'engineering')
        await frame.getByRole('region', { name: '帮助首页', exact: true }).waitFor()
        assert.equal(await picker.evaluate((node) => node.value), 'engineering')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-ui-design-preview-modes',
      path: '/__dev/ui-design?page=',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        const modes = page.getByLabel('设计预览界面', { exact: true })
        const header = page.locator('.erp-dev-ui-design-header')
        const headerActions = header.getByRole('group', { name: '预览操作', exact: true })
        const assertPreviewHeader = async ({ compact, tabsOnFirstRow }) => {
          const actions = compact ? ['全屏', '更多'] : ['重置演示', '下载 HTML', '全屏预览']
          await headerActions.getByRole('button', { name: actions[0], exact: true }).waitFor()
          assert.deepEqual(await headerActions.getByRole('button').allTextContents(), actions)
          assert.deepEqual(await header.getByRole('tab').allTextContents(), ['可交互设计', '组件样例', '设计说明', '设计依据'])
          const geometry = await header.evaluate((node) => {
            const title = node.querySelector('h1').getBoundingClientRect()
            const actionGroup = node.querySelector('.erp-dev-ui-design-preview-actions').getBoundingClientRect()
            const tabWrap = node.querySelector('.ant-tabs-nav-wrap').getBoundingClientRect()
            const tabs = [...node.querySelectorAll('[role="tab"]')].map((tab) => tab.getBoundingClientRect())
            const middle = (box) => box.top + box.height / 2
            const computed = getComputedStyle(node)
            const right = node.getBoundingClientRect().right - parseFloat(computed.borderRightWidth) - parseFloat(computed.paddingRight)
            return {
              actionsOnFirstRow: Math.abs(middle(actionGroup) - middle(title)) <= 1 && Math.abs(actionGroup.right - right) <= 1,
              tabsOnFirstRow: tabs.every((tab) => Math.abs(middle(tab) - middle(title)) <= 1 && tab.right <= actionGroup.left),
              tabsOnNextRow: tabs.every((tab) => tab.top >= Math.max(title.bottom, actionGroup.bottom)),
              tabsFit: tabs.every((tab) => tab.left >= tabWrap.left - 1 && tab.right <= tabWrap.right + 1),
            }
          })
          assert(geometry.actionsOnFirstRow, '预览操作与标题同排并贴右')
          assert(geometry.tabsFit, '完整显示四个页签')
          assert(tabsOnFirstRow ? geometry.tabsOnFirstRow : geometry.tabsOnNextRow, '四个页签按宽度留在首行或整体换行')
        }
        assert.deepEqual(await modes.locator('.ant-segmented-item-label').allTextContents(), ['桌面 ERP', '手机版', '登录页'])
        assert.equal(await modes.getByRole('radio', { name: '桌面 ERP' }).isChecked(), true)
        await assertPreviewHeader({ compact: false, tabsOnFirstRow: true })
        await frame.locator('.nav-item[data-page="tasks"]').click()
        const search = frame.locator('#board-search')
        await search.fill('采购到货')
        await search.press('Enter')
        const opener = frame.getByRole('button', { name: '办理样例', exact: true })
        await opener.click()
        const samples = frame.getByRole('dialog', { name: '办理样例', exact: true })
        const example = samples.getByRole('button', { name: '完善量产工程资料', exact: true })
        await example.click()
        const task = frame.getByRole('dialog', { name: '任务办理', exact: true })
        await task.getByRole('button', { name: '任务办理', exact: true }).click()
        await task.getByRole('button', { name: '编制 BOM', exact: true }).click()
        assert.equal(await frame.locator('.form-view [data-form-field="source-order"]').inputValue(), 'SO-20260925-001')
        await frame.locator('.form-foot [data-action="handling-return"]').click()
        await task.getByRole('button', { name: '返回办理样例', exact: true }).click()
        assert.equal(await example.evaluate((node) => document.activeElement === node), true)
        await samples.getByRole('button', { name: '返回任务管理', exact: true }).click()
        assert.equal(await opener.evaluate((node) => document.activeElement === node), true)
        assert.equal(await search.inputValue(), '采购到货')

        const switcher = '[aria-label="设计预览界面"]'
        await verifyMobileNavigationMotion(page, assert, switcher, 1)
        await waitReady(page)
        await verifyMobileNavigationMotion(page, assert, switcher, 2, true)
        await waitReady(page)
        await assertPreviewHeader({ compact: false, tabsOnFirstRow: true })
        assert.equal(await page.locator('.erp-dev-ui-design-toolbar:visible').count(), 0, '登录预览直接显示画布')
        await page.goBack()
        await page.setViewportSize({ width: 1920, height: 873 })
        const mobileFrame = await waitReady(page)
        await assertMobilePreviewFits(page, mobileFrame)
        const toolbar = page.getByRole('group', { name: '手机版预览工具栏' })
        const middleOf = async (locator) => {
          const box = await locator.boundingBox()
          return box.y + box.height / 2
        }
        const inlineCenters = await Promise.all([
          toolbar.locator('.ant-select').first(), toolbar.locator('.ant-select').nth(1), toolbar.locator('.ant-select').nth(2),
          toolbar.getByRole('link', { name: '设备支持范围', exact: true }),
        ].map(middleOf))
        assert(Math.max(...inlineCenters) - Math.min(...inlineCenters) <= 1, '三个场景选择和设备支持范围留在画布工具栏同一行')
        await page.setViewportSize({ width: 1280, height: 873 })
        await assertPreviewHeader({ compact: false, tabsOnFirstRow: true })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 1920, height: 873 })
        assert.equal(await mobileFrame.locator('.mobile-preview-controls').count(), 0)
        assert.equal(await modes.getByRole('radio', { name: '手机版' }).isChecked(), true)
        const phone = mobileFrame.locator('.role-mobile-device')
        await phone.getByRole('button', { name: /的 3 款产品图片/u }).first().click()
        const gallery = phone.getByRole('dialog', { name: /图片预览$/u })
        await gallery.waitFor()
        const dialogFits = await gallery.evaluate((node) => {
          const bounds = node.closest('.rm-preview-content').getBoundingClientRect()
          const box = node.getBoundingClientRect()
          return box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom
        })
        assert(dialogFits, '图片弹窗完整显示在手机屏幕内')
        await gallery.getByRole('button', { name: '关闭图片预览', exact: true }).click()
        await phone.getByRole('button', { name: '我的', exact: true }).click()
        const helpEntry = phone.getByRole('button', { name: '帮助与手册', exact: true })
        await helpEntry.click()
        await phone.getByRole('tab', { name: '业务使用手册', exact: true }).click()
        assert.equal(await mobileFrame.locator('#sidebar, [data-action="open-nav"]').count(), 0)
        await phone.getByRole('button', { name: '返回我的', exact: true }).click()
        assert(await helpEntry.evaluate((node) => document.activeElement === node), '从帮助返回手机原入口')
        await phone.getByRole('button', { name: /切换工作入口/u }).click()
        await modes.getByRole('radio', { name: '桌面 ERP', checked: true }).waitFor({ state: 'attached' })
        await (await waitReady(page)).locator('#sidebar').waitFor()
        assert.equal(await search.inputValue(), '采购到货')
        await page.goBack()
        await phone.getByRole('button', { name: /^任务管理/u }).click()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await page.screenshot({ path: path.join(outputDir, 'ui-design-mobile-preview-4k.png') })
        await chooseUIDesignMode(page, '桌面 ERP')
        await waitReady(page)
        assert.equal(await search.inputValue(), '采购到货')
        await page.screenshot({ path: path.join(outputDir, 'ui-design-preview-modes-4k.png') })
        await page.setViewportSize({ width: 768, height: 900 })
        await assertPreviewHeader({ compact: true, tabsOnFirstRow: true })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize({ width: 390, height: 844 })
        await chooseUIDesignMode(page, '手机版')
        const narrowMobileFrame = await waitReady(page)
        await assertMobilePreviewFits(page, narrowMobileFrame)
        const settingsTrigger = toolbar.getByRole('button', { name: /^预览设置/u })
        const fullscreenTrigger = headerActions.getByRole('button', { name: '全屏', exact: true })
        const more = headerActions.getByRole('button', { name: '更多', exact: true })
        await settingsTrigger.waitFor()
        assert.equal(await toolbar.getByRole('button').count(), 1, '窄屏在画布工具栏提供预览设置')
        await assertPreviewHeader({ compact: true, tabsOnFirstRow: false })
        await more.click()
        const menu = page.getByRole('menu').filter({ has: page.getByRole('menuitem', { name: '重置演示', exact: true }) })
        await menu.waitFor()
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        assert(await more.evaluate((node) => node === document.activeElement), 'Escape 收起更多并恢复页首焦点')
        await more.press('Enter')
        await menu.getByRole('menuitem').first().and(page.locator(':focus')).waitFor()
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        await chooseUIDesignScene(page, '预览岗位', '销售')
        await settingsTrigger.filter({ hasText: '销售' }).waitFor()
        await phone.getByRole('button', { name: '查看跟进客供包装到仓', exact: true }).waitFor()
        await fullscreenTrigger.click()
        await settingsTrigger.click()
        const settings = page.getByRole('dialog', { name: '预览设置', exact: true })
        const identity = settings.getByRole('combobox', { name: '预览身份', exact: true })
        await identity.press('Enter')
        await page.locator('.ant-select-dropdown:visible').waitFor()
        await identity.press('Escape')
        await page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden' })
        await settings.waitFor()
        await identity.press('Escape')
        await settings.waitFor({ state: 'hidden' })
        assert(await settingsTrigger.evaluate((node) => node === document.activeElement), 'Escape 收起设置并恢复入口焦点')
        await toolbar.getByRole('button', { name: '退出全屏', exact: true }).click()
        assert(await fullscreenTrigger.evaluate((node) => node === document.activeElement), '退出全屏后恢复页首入口焦点')
        await chooseUIDesignScene(page, '预览身份', '超级管理员')
        await settingsTrigger.filter({ hasText: '超级管理员' }).waitFor()
        await settingsTrigger.click()
        assert.equal(await settings.getByRole('combobox', { name: '预览岗位', exact: true }).count(), 0)
        await page.getByRole('button', { name: '收起预览设置', exact: true }).click()
        await more.click()
        await page.getByRole('menuitem', { name: /重置演示/u }).click()
        await settingsTrigger.filter({ hasText: '仓库' }).waitFor()
        await more.click()
        const downloadEvent = page.waitForEvent('download')
        await page.getByRole('menuitem', { name: /下载 HTML/u }).click()
        assert.equal((await downloadEvent).suggestedFilename(), 'erp-ui-interaction-design.html')
        const bar = await modes.evaluate((node) => ({
          fits: node.scrollWidth <= node.clientWidth + 1,
          labelsFit: [...node.querySelectorAll('.ant-segmented-item-label')].every((label) => label.scrollWidth <= label.clientWidth + 1),
        }))
        assert(bar.fits && bar.labelsFit, '窄屏完整显示三个预览入口')
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-preview-modes-narrow.png') })
        await more.click()
        await page.getByRole('menuitem', { name: '设备支持范围', exact: true }).click()
        await page.getByRole('heading', { name: '任务办理', exact: true }).waitFor()
        await page.goBack()
        await assertMobilePreviewFits(page, await waitReady(page))

        const standalone = await page.context().newPage()
        try {
          await standalone.goto(new URL('../../../docs/product/ui-design/index.html', import.meta.url).href)
          await openUIDesignMobileTasks(standalone)
          await assertMobilePreviewSelectAligned(standalone, '预览身份')
          await assertMobilePreviewSelectAligned(standalone, '预览岗位')
          await standalone.setViewportSize({ width: 390, height: 844 })
          await waitForFiniteAnimations(standalone)
          await assertMobilePreviewSelectAligned(standalone, '预览岗位')
        } finally {
          await standalone.close()
        }
      },
    },
    {
      name: 'dev-ui-design-production-entry',
      path: '/__dev/ui-design?page=production-hub',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const frame = await waitReady(page)
        const heading = frame.getByRole('heading', { name: '生产管理', exact: true })
        await heading.waitFor()
        assert.equal(await page.getByLabel('设计预览界面', { exact: true }).getByRole('radio', { name: '桌面 ERP' }).isChecked(), true)
        for (const name of ['生产订单', '生产执行', '生产记录', '异常处理']) {
          const tab = frame.getByRole('tab', { name, exact: true })
          await tab.click()
          assert.equal(await tab.getAttribute('aria-selected'), 'true')
          await heading.waitFor()
        }
        await page.getByRole('tab', { name: '设计说明', exact: true }).click()
        await page.locator('.erp-design-document-shell').waitFor()
        await page.getByRole('tab', { name: '交互原稿', exact: true }).click()
        await waitReady(page)
        assert.equal(await frame.getByRole('tab', { name: '异常处理', exact: true }).getAttribute('aria-selected'), 'true')
        await chooseUIDesignMode(page, '手机版')
        await waitReady(page)
        await chooseUIDesignMode(page, '桌面 ERP')
        await waitReady(page)
        assert.equal(await frame.getByRole('tab', { name: '异常处理', exact: true }).getAttribute('aria-selected'), 'true')
        assert.equal(new URL(page.url()).searchParams.get('page'), 'production-hub')
        await page.reload()
        await waitReady(page)
        await heading.waitFor()
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-production-entry-4k.png') })
      },
    },
    {
      name: 'dev-ui-design-workbench-navigation-sync',
      path: '/__dev/ui-design?page=workbench',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const writes = []
        page.on('request', (request) => {
          if (!['GET', 'HEAD'].includes(request.method()) && new URL(request.url()).pathname.startsWith('/__dev/api/')) {
            writes.push(request.url())
          }
        })
        const frame = await waitReady(page)
        const topTabs = page.locator('.erp-dev-ui-design-header').getByRole('tablist')
        const switcher = await topTabs.elementHandle()
        const preview = page.locator(frameSelector)
        const previewWindow = await preview.elementHandle()
        await frame.getByRole('region', { name: '从当前任务开始', exact: true }).waitFor()
        await topTabs.getByRole('tab', { name: '组件样例', exact: true }).click()
        await page.getByRole('region', { name: '组件设计', exact: true }).waitFor()
        await preview.waitFor({ state: 'hidden' })
        await topTabs.getByRole('tab', { name: '交互原稿', exact: true }).click()
        await frame.getByRole('region', { name: '从当前任务开始', exact: true }).waitFor()
        assert(await previewWindow.evaluate((node) => node.isConnected), '组件样例往返保留原工作台预览')
        assert(await switcher.evaluate((node) => node.isConnected), '预览与样例共用同一页签条')

        const navigation = frame.getByRole('navigation', { name: '效能工作台主导航' })
        const heading = frame.locator('.dev-design-heading')
        assert.equal(await frame.locator('#topbar').isVisible(), false)
        await heading.getByRole('button', { name: '刷新演示', exact: true }).waitFor()
        assert.equal(await frame.locator('.dev-page-tools').count(), 0, '原型与正式工作台同步移除页面工具')

        const home = frame.getByRole('tablist', { name: '工作总览视图' })
        assert.deepEqual(await home.getByRole('tab').allTextContents(), ['任务入口', '工具目录', '最近活动'])
        const journeys = frame.getByRole('region', { name: '从当前任务开始', exact: true })
        assert.deepEqual(await journeys.getByRole('heading', { level: 3 }).allTextContents(), ['追查采购拒收', '实施客户配置', '核对用例与执行证据', '准备交付并核验环境'])
        assert.equal(await journeys.getByRole('navigation', { name: '常用工具直达' }).locator('a,button').count(), 6)
        await home.getByRole('tab', { name: '工具目录' }).click()
        await frame.getByRole('table', { name: '开发工具对照', exact: true }).waitFor()
        await home.getByRole('tab', { name: '最近活动' }).click()
        assert.equal(await frame.getByRole('link', { name: '查看工作台的最近活动' }).getAttribute('href'), '/__dev?view=recent')
        const testingNav = navigation.getByRole('group', { name: '质量验证工作入口', exact: true })
        const testingTool = (name) => testingNav.getByRole('button', { name, exact: true })
        assert.deepEqual(await testingNav.getByRole('button').allTextContents(), ['验证总览', '用例与覆盖', '执行与证据', '测试数据', 'CI 与门禁'])
        const chooseTestingTool = async (name) => {
          const [tool, view] = ({
            '测试总览': ['验证总览'],
            '本地覆盖报告': ['用例与覆盖', '代码覆盖'],
            '完整回归': ['执行与证据', '完整回归'],
            '压力报告': ['执行与证据', '性能与对账'],
            'CI 与服务器': ['CI 与门禁'],
            '关键测试用例': ['用例与覆盖'],
            '测试指引': ['验证总览', '测试指引'],
          })[name]
          const entry = testingTool(tool)
          if (await entry.getAttribute('aria-current') !== 'page' || !view) await entry.click()
          if (view) await frame.getByRole('navigation', { name: `${tool}视图`, exact: true }).getByRole('button', { name: view, exact: true }).click()
        }
        assert.equal(await testingNav.locator('[aria-current="page"]').count(), 0)
        const menuTools = navigation.locator('.dev-nav-tool')
        const expandedTools = await menuTools.allTextContents()
        await chooseTestingTool('本地覆盖报告')
        await heading.getByRole('heading', { name: '本地覆盖报告', exact: true }).waitFor()
        assert.equal(await navigation.locator('[aria-current="page"]').innerText(), '用例与覆盖')
        const coverageTabs = heading.getByRole('tablist', { name: '本地覆盖报告视图' })
        assert.deepEqual(await coverageTabs.getByRole('tab').allTextContents(), ['代码覆盖', '业务场景', '门禁结果', '运行与验收'])
        await coverageTabs.evaluate((node) => { node.dataset.qaOriginalTabs = 'true' })
        await coverageTabs.getByRole('tab', { name: '业务场景', exact: true }).click()
        await frame.getByRole('heading', { name: '业务场景', exact: true }).waitFor()
        assert.equal(await coverageTabs.getAttribute('data-qa-original-tabs'), 'true', '专题切换页签复用同一节点')
        assert.deepEqual(await menuTools.allTextContents(), expandedTools, '进入和切换测试报告保持四组目录和原顺序')
        await chooseTestingTool('测试总览')
        const verification = frame.locator('.dev-verification-preview')
        const recent = verification.getByRole('table', { name: '最近验证结果', exact: true })
        await recent.getByText('仅有历史覆盖报告', { exact: true }).waitFor()
        const overviewTabs = heading.getByRole('tablist', { name: '测试总览视图', exact: true })
        const measureOverview = () => recent.evaluate((table) => {
          const { x, y } = table.getBoundingClientRect()
          const surface = table.closest('section').getBoundingClientRect()
          return { x: x - surface.x, y: y - surface.y, links: table.querySelectorAll('tbody .entity-link').length }
        })
        assert.deepEqual(await measureOverview(), { x: 1, y: 1, links: 2 })
        await overviewTabs.getByRole('tab', { name: 'CI 结果', exact: true }).click()
        await recent.getByText('当前提交尚无 CI', { exact: true }).waitFor()
        assert.deepEqual(await measureOverview(), { x: 1, y: 1, links: 1 })
        assert.deepEqual(await menuTools.allTextContents(), expandedTools, '测试总览切签保持完整目录')
        await overviewTabs.getByRole('tab', { name: '链路与覆盖', exact: true }).click()
        assert.equal(await verification.getByRole('region', { name: '全项目测试流程', exact: true }).count(), 0)
        await recent.getByRole('button', { name: '链路实测', exact: true }).click()
        const execution = verification.getByRole('region', { name: '本批执行', exact: true })
        await execution.getByText('执行机本地 · 隔离 PostgreSQL · 模拟数据', { exact: true }).waitFor()
        await execution.getByText('批次与运行命令', { exact: true }).click()
        await execution.getByText('node scripts/qa/transaction-browser-isolated.mjs --run --fulfillment-branches', { exact: true }).waitFor()
        const allSteps = verification.getByRole('region', { name: '步骤明细', exact: true })
        await allSteps.getByRole('heading', { name: '全部链路步骤', exact: true }).waitFor()
        await verification.getByRole('navigation', { name: '链路结果', exact: true }).getByRole('button', { name: '采购下单到入库应付', exact: true }).click()
        await allSteps.getByRole('heading', { name: '采购下单到入库应付 · 步骤', exact: true }).waitFor()
        const auditTabs = heading.getByRole('tablist', { name: '链路实测报告视图', exact: true })
        await auditTabs.getByRole('tab', { name: '执行与证据', exact: true }).click()
        await verification.getByText('报告概况与定义核对', { exact: true }).waitFor()
        await auditTabs.getByRole('tab', { name: '链路结果', exact: true }).click()
        await allSteps.getByRole('heading', { name: '采购下单到入库应付 · 步骤', exact: true }).waitFor()
        await chooseSelectOption(execution.getByRole('combobox', { name: '实测批次', exact: true }), 'historical')
        assert.equal(await execution.getByText('运行回执未登记', { exact: true }).count(), 1)
        await execution.getByText('批次与运行命令', { exact: true }).click()
        await execution.getByText('未证明', { exact: true }).waitFor()
        await heading.getByRole('button', { name: '返回测试总览', exact: true }).click()
        for (const name of ['本地覆盖报告', '完整回归', '压力报告']) {
          await chooseTestingTool(name)
          await frame.getByRole('link', { name: '打开正式报告', exact: true }).waitFor()
        }
        await chooseTestingTool('CI 与服务器')
        const ciTabs = heading.getByRole('tablist', { name: 'CI 与服务器视图', exact: true })
        assert.deepEqual(await ciTabs.getByRole('tab').allTextContents(), ['流水线与报告', '浏览器作业', '目标环境'])
        await ciTabs.getByRole('tab', { name: '流水线与报告', selected: true }).waitFor()
        assert.equal(await frame.getByRole('link', { name: '打开正式报告', exact: true }).getAttribute('href'), '/__dev/testing?view=server')
        for (const [label, table, section] of [
          ['浏览器作业', '浏览器作业样例', 'browser'],
          ['目标环境', '目标环境回执样例', 'targets'],
        ]) {
          await ciTabs.getByRole('tab', { name: label, exact: true }).click()
          await frame.getByRole('table', { name: table, exact: true }).waitFor()
          assert.equal(await frame.getByRole('link', { name: '打开正式报告', exact: true }).getAttribute('href'), `/__dev/testing?view=server&section=${section}`)
        }
        await ciTabs.getByRole('tab', { name: '浏览器作业', exact: true }).click()
        const jobs = frame.getByRole('table', { name: '浏览器作业样例', exact: true })
        const jobFilter = frame.getByRole('searchbox', { name: '搜索浏览器作业名或状态', exact: true })
        await jobFilter.fill('1/2')
        await jobs.getByRole('rowheader', { name: 'quality_browser 2/2', exact: true }).waitFor({ state: 'hidden' })
        await frame.getByText('1 / 2 项', { exact: true }).waitFor()
        await jobFilter.fill('未证明')
        await jobs.getByRole('rowheader', { name: 'quality_browser 2/2', exact: true }).waitFor()
        await chooseTestingTool('关键测试用例')
        const rules = frame.getByRole('region', { name: '关键测试用例示例', exact: true })
        const ruleSource = rules.getByRole('combobox', { name: '覆盖报告来源' })
        assert.equal(await readSelectValue(ruleSource), 'snapshot')
        await rules.getByText('隔离数据库证据', { exact: true }).waitFor()
        await chooseSelectOption(ruleSource, 'workspace')
        await rules.getByText('暂无覆盖回执', { exact: false }).waitFor()
        const ruleSearch = rules.getByRole('searchbox', { name: '搜索关键规则', exact: true })
        await ruleSearch.fill('库存')
        await ruleSearch.press('Enter')
        const ruleTable = rules.getByRole('table', { name: '关键规则样例', exact: true })
        await ruleTable.getByRole('rowheader', { name: '库存入账失败时回滚', exact: true }).waitFor()
        assert.equal(await ruleTable.getByRole('rowheader').count(), 1)
        await chooseTestingTool('测试指引')
        const guide = heading.getByRole('tablist', { name: '测试指引视图', exact: true })
        const guideTools = heading.locator('details[data-preview-popup]').filter({ hasText: '范围与命令' })
        await guideTools.locator('summary').click()
        assert.deepEqual(await guideTools.getByRole('link').allTextContents(), ['验证范围', '常用命令', '专项命令'])
        await guideTools.locator('summary').click()
        await verification.getByRole('region', { name: '全项目测试流程', exact: true }).waitFor()
        await guide.getByRole('tab', { name: '链路覆盖与待复验', exact: true }).click()
        const chainMap = verification.getByRole('region', { name: '业务链路验证', exact: true })
        const production = chainMap.getByRole('button', { name: '生产执行、成品入库与包装', exact: true })
        assert.match(await production.innerText(), /待复验/u)
        await production.press('Enter')
        const chainDetail = chainMap.locator('#demo-testing-chain-detail')
        await chainDetail.getByText('本批无记录', { exact: true }).waitFor()
        const step = chainDetail.getByRole('button', { name: '手工完成后登记并过账入库', exact: true })
        await step.press('Enter')
        const receipt = verification.getByRole('dialog', { name: '手工完成后登记并过账入库', exact: true })
        await receipt.getByText('阅读布局示意', { exact: true }).waitFor()
        await receipt.getByRole('button', { name: '关闭', exact: true }).click()
        await receipt.waitFor({ state: 'hidden' })
        assert.equal(await step.evaluate((element) => element.ownerDocument.activeElement === element), true)
        const batch = chainMap.getByRole('combobox', { name: '实测批次', exact: true })
        await chooseSelectOption(batch, 'focused')
        assert.equal(await production.getAttribute('aria-expanded'), 'true')
        const rework = chainMap.getByRole('button', { name: '生产异常决策与执行', exact: true })
        assert.match(await rework.innerText(), /当批阻断/u)
        await rework.click()
        await chainDetail.getByText('当批阻断', { exact: true }).waitFor()
        await chooseSelectOption(batch, 'empty')
        await chainMap.getByText('暂无链路实测回执（设计样例）', { exact: true }).waitFor()
        await chainDetail.getByRole('button', { name: '收起链路', exact: true }).click()
        assert.equal(await rework.evaluate((element) => element.ownerDocument.activeElement === element), true)
        await chooseSelectOption(batch, 'broad')
        await guide.getByRole('tab', { name: '全项目测试流程', exact: true }).click()
        const map = verification.getByRole('region', { name: '全项目测试流程', exact: true })
        await map.getByRole('button', { name: '测试流程总览', exact: true }).waitFor()
        assert.equal(await map.getByRole('button', { name: '全项目测试源码', exact: true }).count(), 0)
        await map.getByRole('button', { name: 'GitLab CI 作业', exact: true }).click()
        await map.getByRole('button', { name: '固定提交的作业', exact: true }).click()
        const ciStep = map.getByRole('button', { name: '汇总同一提交的门禁结果', exact: true })
        await ciStep.click()
        const ciReceipt = map.getByRole('button', { name: '流水线与报告', exact: true })
        await ciReceipt.click()
        const reader = verification.getByRole('dialog', { name: '流水线与报告', exact: true })
        await reader.getByRole('heading', { name: '当前提交的 CI 结果', exact: true }).waitFor()
        assert.equal(await reader.getByRole('link', { name: '打开正式报告', exact: true }).getAttribute('href'), '/__dev/testing?view=server')
        await reader.getByRole('button', { name: '关闭', exact: true }).click()
        await reader.waitFor({ state: 'hidden' })
        assert.equal(await ciStep.getAttribute('aria-pressed'), 'true')
        assert.equal(await ciReceipt.evaluate((element) => element.ownerDocument.activeElement === element), true)
        await chooseTestingTool('测试总览')
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-testing-overview-4k.png') })
        await navigation.getByRole('button', { name: '交付准备', exact: true }).click()
        const deliveryTabs = frame.getByRole('tablist', { name: '交付实施视图', exact: true })
        assert.deepEqual(await deliveryTabs.getByRole('tab').allTextContents(), ['交付任务', '环境证据'])
        await deliveryTabs.getByRole('tab', { name: '环境证据', exact: true }).click()
        await frame.getByRole('table', { name: '环境证据样例' }).waitFor()
        assert.equal(await frame.getByRole('table', { name: '环境证据样例' }).getByText('未采集', { exact: true }).count(), 3)
        await deliveryTabs.getByRole('tab', { name: '交付任务', exact: true }).click()
        await frame.getByRole('button', { name: '管理版本与部署', exact: true }).click()
        await heading.getByRole('heading', { name: '版本发布', exact: true }).waitFor()
        assert.equal(await navigation.locator('[aria-current="page"]').innerText(), '版本与环境')
        const environment = heading.getByRole('combobox', { name: '部署环境', exact: true })
        const versionTabs = heading.getByRole('tablist', { name: '版本发布视图', exact: true })
        const versionTabNames = ['版本与部署', '发布检查', '发布与部署耗时', '操作记录']
        const retention = heading.getByRole('button', { name: '查看数据保留方式说明', exact: true })
        const release = heading.getByRole('button', { name: '生成发布制品', exact: true })
        const headerControls = [
          heading.getByRole('heading', { name: '版本发布', exact: true }),
          heading.getByRole('group', { name: '客户选择', exact: true }),
          environment,
          retention,
          heading.getByRole('button', { name: '刷新演示', exact: true }),
          versionTabs,
          release,
        ]
        const boxes = await Promise.all(headerControls.map((item) => item.boundingBox()))
        assert(boxes.every(Boolean), '版本发布设计的页头控件完整可见')
        const centerY = ({ y, height }) => y + height / 2
        const [title, customer, dropdown, retentionButton, refresh, tabs, releaseButton] = boxes
        assert([customer, dropdown, retentionButton, refresh].every((box) => Math.abs(centerY(box) - centerY(title)) <= 1), '设计稿标题、范围与刷新同排')
        assert(tabs.y > title.y + title.height && Math.abs(centerY(tabs) - centerY(releaseButton)) <= 1 && releaseButton.x > tabs.x + tabs.width, '设计稿页签和制品操作在下一行左右排列')
        const [demoTarget, testTarget] = DEV_DELIVERY_TARGETS
        assert.deepEqual(await versionTabs.getByRole('tab').allTextContents(), versionTabNames)
        assert.equal(await environment.getAttribute('data-value'), demoTarget.key)
        await environment.click()
        const choices = environment.getByRole('option')
        await choices.first().waitFor()
        assert.deepEqual(await choices.evaluateAll((options) => options.map((option) => option.dataset.value)), DEV_DELIVERY_TARGETS.map(({ key }) => key))
        await chooseSelectOption(environment, testTarget.key)
        for (const name of [...versionTabNames.slice(1), versionTabNames[0]]) {
          await versionTabs.getByRole('tab', { name, exact: true }).click()
          await frame.getByRole('tabpanel', { name, exact: true }).waitFor()
          assert.equal(await environment.getAttribute('data-value'), testTarget.key)
          assert.equal(await release.isVisible(), versionTabNames.slice(0, 2).includes(name))
        }
        const versionPanel = frame.getByRole('tabpanel', { name: versionTabNames[0], exact: true })
        const panelTop = (await versionPanel.boundingBox()).y
        await retention.click()
        const explanation = frame.getByRole('tooltip').getByText(testTarget.dataBoundary, { exact: true })
        await explanation.waitFor()
        assert(Math.abs((await versionPanel.boundingBox()).y - panelTop) <= 1, '展开数据保留说明时，版本发布正文保持原位')
        await retention.press('Escape')
        await explanation.waitFor({ state: 'hidden' })
        await frame.getByRole('table', { name: '交付条件', exact: true }).getByText(testTarget.label, { exact: true }).waitFor()
        await frame.getByRole('button', { name: '核对交付条件', exact: true }).click()
        await frame.getByRole('button', { name: '确认样例条件齐备', exact: true }).click()
        await frame.getByRole('button', { name: '核对并准备版本发布', exact: true }).click()
        await frame.getByRole('button', { name: '确认演示', exact: true }).click()
        await navigation.getByRole('button', { name: '交付准备', exact: true }).click()
        await frame.getByRole('button', { name: '读取演示结果', exact: true }).click()
        await frame.getByRole('dialog', { name: '演示操作回执', exact: true }).waitFor()
        await frame.getByRole('button', { name: '返回工作台', exact: true }).click()

        await frame.getByText('演示设置与边界', { exact: true }).click()
        await chooseSelectOption(frame.locator('#dev-design-state'), 'error')
        await frame.getByRole('heading', { name: '证据暂时无法读取', exact: true }).waitFor()
        await frame.getByRole('button', { name: '重新读取', exact: true }).click()
        await frame.getByRole('region', { name: '交付运维任务' }).waitFor()
        assert.equal(await testingTool('用例与覆盖').isVisible(), true, '返回其他责任区后继续显示测试专题')
        assert.deepEqual(writes, [], '交互设计预览不会调用工作台写接口')
        await assertNoHorizontalOverflow(page)
        const innerOverflow = await frame.locator('body').evaluate((node) => node.scrollWidth - node.clientWidth)
        assert(innerOverflow <= 1, `设计稿横向溢出 ${innerOverflow}px`)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-workbench-sync-4k.png') })

        await page.setViewportSize({ width: 1280, height: 720 })
        await navigation.getByRole('button', { name: '版本与环境', exact: true }).click()
        await heading.getByRole('heading', { name: '版本发布', exact: true }).waitFor()
        const coverage = testingTool('用例与覆盖')
        const position = await coverage.evaluate((item) => {
          const nav = item.closest('nav')
          const viewport = nav.getBoundingClientRect()
          nav.scrollTop += item.getBoundingClientRect().top - viewport.top - 24
          const bounds = item.getBoundingClientRect()
          return { scrollTop: nav.scrollTop, visible: bounds.top >= viewport.top && bounds.bottom <= viewport.bottom }
        })
        assert(position.scrollTop > 0 && position.visible, '设计稿目录滚动后仍完整显示覆盖报告入口')
        const coverageBox = await coverage.boundingBox()
        await page.mouse.click(coverageBox.x + coverageBox.width / 2, coverageBox.y + coverageBox.height / 2)
        await heading.getByRole('heading', { name: '关键测试用例', exact: true }).waitFor()
        assert.equal(await navigation.evaluate((nav) => nav.scrollTop), position.scrollTop, '设计稿切换到可见测试入口时保留同一目录滚动位置')
      },
    },
    {
      name: 'dev-ui-design-viewport-fill',
      path: '/__dev/ui-design',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const assertViewportFilled = async (selector) => {
          const geometry = await page.locator(selector).evaluate((node) => {
            const box = node.getBoundingClientRect()
            const workspace = document.querySelector('.erp-dev-ui-design-page')
            const header = workspace.querySelector('header')
            const style = getComputedStyle(workspace)
            return {
              height: box.height,
              bottomGap: innerHeight - box.bottom,
              expectedGap: parseFloat(style.paddingBottom),
              headerBottom: header.getBoundingClientRect().bottom,
              top: box.top,
              pageOverflow: document.documentElement.scrollHeight - innerHeight,
            }
          })
          assert(geometry.height > 0, `${selector}: 内容区可见`)
          assert(Math.abs(geometry.bottomGap - geometry.expectedGap) <= 1,
            `${selector}: 内容区延伸到页面底部边距 ${JSON.stringify(geometry)}`)
          assert(geometry.top >= geometry.headerBottom, `${selector}: 内容不覆盖页签`)
          assert(geometry.pageOverflow <= 1, `${selector}: 由内容区独立滚动 ${JSON.stringify(geometry)}`)
          await assertNoHorizontalOverflow(page)
        }
        const reader = '.erp-dev-ui-design-reader:visible'
        const documentShell = '.erp-design-document-shell'
        for (const viewport of [
          { width: 1920, height: 1080 },
          { width: 1920, height: 813 },
          { width: 1440, height: 900 },
          { width: 980, height: 900 },
          { width: 1024, height: 600 },
        ]) {
          await page.setViewportSize(viewport)
          await page.getByRole('tab', { name: '交互原稿', exact: true }).click()
          await waitReady(page)
          await assertViewportFilled(reader)
          for (const name of ['设计说明', '设计依据']) {
            await page.getByRole('tab', { name, exact: true }).click()
            await page.locator(documentShell).waitFor()
            await assertViewportFilled(documentShell)
            await assertViewportFilled(documentShell)
          }
        }
        await page.getByRole('group', { name: '当前图解的规范来源' }).getByRole('button').click()
        await page.locator('.erp-design-prose').waitFor()
        await assertViewportFilled(documentShell)
        const scroll = await page.locator('.erp-design-document-content').evaluate((node) => {
          node.scrollTop = node.scrollHeight
          return { top: node.scrollTop, height: node.clientHeight, scrollHeight: node.scrollHeight }
        })
        assert(scroll.scrollHeight > scroll.height && scroll.top > 0, '长文仍在阅读区内滚动')
        await page.getByRole('tab', { name: '交互原稿', exact: true }).click()
        await waitReady(page)
        await openSamples(page)
        await page.getByRole('region', { name: '组件设计', exact: true }).waitFor()
        await assertViewportFilled(reader)
        await returnToPreview(page)
        await waitReady(page)
        await assertViewportFilled(reader)
        await page.setViewportSize({ width: 1920, height: 1080 })
        await assertViewportFilled(reader)
        await page.screenshot({ path: path.join(outputDir, 'ui-design-viewport-fill-4k.png') })
      },
    },
    {
      name: 'dev-ui-design-preview-lifecycle',
      path: '/__dev/ui-design?page=help&control=feedback',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const preview = page.locator(frameSelector)
        const frame = await waitReady(page)
        await frame.getByRole('heading', { name: '你想完成什么？', exact: true }).waitFor()
        const helpWindow = await preview.elementHandle()
        await chooseUIDesignMode(page, '登录页')
        await waitReady(page)
        assert.equal(await helpWindow.evaluate((node) => node.isConnected && node.closest('[hidden]') !== null), true, '切换界面保留隐藏的桌面预览')
        const loginWindow = await preview.elementHandle()
        const account = frame.locator('input').first()
        await account.fill('keep-preview-state')

        await page.getByRole('tab', { name: '设计说明', exact: true }).click()
        await page.locator('.erp-design-document-shell').waitFor()
        const previewActions = page.locator('.erp-dev-ui-design-header').getByRole('group', { name: '预览操作', exact: true })
        assert.equal(await previewActions.count(), 0, '设计说明隐藏预览操作')
        await page.getByRole('tab', { name: '交互原稿', exact: true }).click()
        await waitReady(page)
        assert.equal(await loginWindow.evaluate((node) => node.isConnected), true)
        assert.equal(await account.inputValue(), 'keep-preview-state')

        const topTabs = '.erp-dev-ui-design-header .erp-sliding-tabs'
        await verifyMobileNavigationMotion(page, assert, topTabs, 1)
        await page.getByRole('region', { name: '组件设计', exact: true }).waitFor()
        assert.equal(await preview.isVisible(), false)
        assert.equal(await previewActions.count(), 0, '组件样例隐藏预览操作')
        assert.equal(await page.getByLabel('设计预览界面', { exact: true }).isVisible(), false)
        assert.equal(await page.getByRole('button', { name: '返回预览', exact: true }).count(), 0)
        await verifyMobileNavigationMotion(page, assert, topTabs, 0, true)
        await waitReady(page)
        assert.equal(await loginWindow.evaluate((node) => node.isConnected), true)
        assert.equal(await account.inputValue(), 'keep-preview-state')

        for (const label of ['桌面 ERP', '登录页', '手机版', '桌面 ERP']) {
          await chooseUIDesignMode(page, label)
        }
        await waitReady(page)
        await frame.getByRole('heading', { name: '你想完成什么？', exact: true }).waitFor()
        const beforeReset = await preview.elementHandle()
        await page.getByRole('button', { name: /重置演示/u }).click()
        await waitReady(page)
        assert.equal(await beforeReset.evaluate((node) => node.isConnected), false)
        const search = frame.getByRole('searchbox', { name: '搜索操作图解和参考手册' })
        const results = frame.locator('#rh-manualResults')
        const assertSearch = async (draft, submitted) => {
          await search.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          assert.equal(await search.inputValue(), draft, '布局重绘保留当前搜索草稿')
          assert.equal(await search.evaluate((node) => node.defaultValue), submitted, '布局切换不提交搜索草稿')
          assert.equal(await results.isVisible(), Boolean(submitted))
          if (submitted) await results.getByRole('heading', { name: `搜索“${submitted}”`, exact: true }).waitFor()
        }
        await search.fill('采购')
        await assertSearch('采购', '')
        const frameBeforeExpand = await preview.elementHandle()
        const normalFrame = await preview.boundingBox()
        await page.getByRole('button', { name: /全屏预览/u }).click()
        await page.getByRole('dialog', { name: '交互设计全屏预览', exact: true }).waitFor()
        const expandedFrame = await preview.boundingBox()
        assert(expandedFrame.width > normalFrame.width && expandedFrame.height > normalFrame.height, '宿主放大同时增加宽高，不以内容宽度切换代替')
        assert.equal(await frameBeforeExpand.evaluate((node) => node.isConnected), true)
        await assertSearch('采购', '')
        await page.screenshot({ path: path.join(outputDir, 'ui-preview-help-fullscreen-search-4k.png') })
        await search.press('Enter')
        await assertSearch('采购', '采购')
        await search.fill('采购订单')
        await page.getByRole('button', { name: /退出全屏/u }).click()
        await page.getByRole('dialog', { name: '交互设计全屏预览', exact: true }).waitFor({ state: 'hidden' })
        await assertSearch('采购订单', '采购')
        for (const width of [1280, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          await assertSearch('采购订单', '采购')
          await assertNoHorizontalOverflow(page)
        }
        await page.screenshot({ path: path.join(outputDir, 'ui-preview-help-restored-search-4k.png') })
        await search.press('Escape')
        await assertSearch('采购', '采购')
        await search.locator('xpath=..').getByRole('button', { name: '清除搜索', exact: true }).click()
        await assertSearch('', '')
        await search.fill('未提交的修改')
        await frame.getByRole('tab', { name: '业务使用手册', exact: true }).click()
        await assertSearch('', '')
        await page.getByRole('button', { name: /全屏预览/u }).click()
        await page.getByRole('dialog', { name: '交互设计全屏预览', exact: true }).waitFor()
        await search.press('Escape')
        await page.getByRole('dialog', { name: '交互设计全屏预览', exact: true }).waitFor({ state: 'hidden' })
        await waitReady(page)
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'ui-preview-help-ready.png') })
      },
    },
    ...[
      { name: 'script', script: "throw new Error('preview-startup-fixture')", expectedConsoleErrorPatterns: [/preview-startup-fixture/u] },
      { name: 'layout', script: "document.querySelector('.app').style.height = '0px'" },
      { name: 'empty', script: "document.querySelector('.app').replaceChildren()" },
      { name: 'timeout', script: 'window.requestAnimationFrame = function () { return 0 }' },
    ].map(({ name, script, expectedConsoleErrorPatterns }) => ({
      name: `dev-ui-design-preview-${name}-recovery`,
      path: '/__dev/ui-design?page=help',
      viewport: { width: 1440, height: 900 },
      expectedConsoleErrorPatterns,
      beforeNavigate: async (page) => {
        const fixture = `<!doctype html><html><head><style>html,body,.app{height:100%;margin:0}.app{overflow:hidden}</style></head><body><div class="app"><h1>预览恢复样例</h1></div><script>if(window.__ERP_UI_DESIGN_PREVIEW_ID__ === 'help-0') {${script}}</script></body></html>`
        await page.route((url) => url.pathname.endsWith('/docs/product/ui-design/index.html') && url.searchParams.has('raw'), (route) => route.fulfill({
          status: 200,
          contentType: 'text/javascript',
          body: `export default ${JSON.stringify(fixture)}`,
        }))
      },
      verify: async (page) => {
        if (name === 'timeout') {
          await page.getByText('正在加载交互预览', { exact: true }).waitFor()
        }
        const retry = page.getByRole('button', { name: /重新加载预览/u })
        await retry.waitFor({ timeout: UI_DESIGN_PREVIEW_TIMEOUT_MS + 5000 })
        await page.getByText('交互预览未能显示', { exact: true }).waitFor()
        assert.equal(await page.locator('.erp-dev-ui-design-stage').getAttribute('data-preview-failure'), name)
        assert.equal(await page.locator(frameSelector).getAttribute('tabindex'), '-1')
        await assertNoHorizontalOverflow(page)
        if (name === 'layout') {
          const original = await page.locator(frameSelector).elementHandle()
          const frame = page.frameLocator(frameSelector)
          await frame.locator('.app').evaluate((node) => { node.style.height = '100%' })
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
          await waitReady(page)
          assert.equal(await original.evaluate((node) => node.isConnected), true, '可见性恢复时在原窗口重检布局，不重置健康演示')
          await frame.locator('.app').evaluate((node) => { node.style.height = '0px' })
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
          await retry.waitFor()
          assert.equal(await page.locator('.erp-dev-ui-design-stage').getAttribute('data-preview-failure'), 'layout')
          await page.screenshot({ path: path.join(outputDir, 'ui-preview-layout-error.png') })
          await page.setViewportSize({ width: 390, height: 844 })
          await page.emulateMedia({ colorScheme: 'dark' })
          await assertNoHorizontalOverflow(page)
          assert.equal(await retry.isVisible(), true)
          await page.screenshot({ path: path.join(outputDir, 'ui-preview-layout-error-mobile.png') })
          await page.setViewportSize({ width: 1440, height: 900 })
        }

        await page.evaluate(() => {
          const frame = document.querySelector('iframe')
          for (const data of [
            { type: 'ui-design-preview-status', previewId: 'login-0', status: 'ready' },
            { type: 'ui-design-preview-status', previewId: 'help-0', status: 'unexpected' },
          ]) {
            window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data }))
          }
          window.dispatchEvent(new MessageEvent('message', {
            source: window,
            data: { type: 'ui-design-preview-status', previewId: 'help-0', status: 'ready' },
          }))
        })
        assert.equal(await retry.isVisible(), true, '其他文档、过期入口及未知状态不能覆盖失败结果')
        await retry.click()
        const frame = await waitReady(page)
        await frame.getByRole('heading', { name: '预览恢复样例', exact: true }).waitFor()
        await page.evaluate(() => {
          window.dispatchEvent(new MessageEvent('message', {
            source: document.querySelector('iframe').contentWindow,
            data: { type: 'ui-design-preview-status', previewId: 'help-0', status: 'failed' },
          }))
        })
        assert.equal(await retry.isVisible(), false, '旧重置代次的回执不能污染已恢复的预览')
        await assertNoHorizontalOverflow(page)
      },
    })),
  ]
}
