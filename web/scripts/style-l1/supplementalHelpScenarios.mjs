import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function assertHelp(page, trigger) {
  const popup = page.locator('.erp-supplemental-help-popover:visible')
  await popup.first().waitFor()
  await waitForFiniteAnimations(page)
  assert.equal(await popup.count(), 1)
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(await trigger.locator('[data-icon="info-circle"]').count(), 1)
  const pointer = await trigger.evaluate((button) => {
    const root = document.getElementById(button.getAttribute('aria-controls')).closest('.ant-popover')
    const icon = button.querySelector('[data-icon="info-circle"]').getBoundingClientRect()
    const anchor = button.getBoundingClientRect()
    const surface = root.getBoundingClientRect()
    const arrow = root.querySelector('.ant-popover-arrow').getBoundingClientRect()
    const side = [...root.classList].find((value) => value.startsWith('ant-popover-placement-')).slice('ant-popover-placement-'.length)
    const vertical = side === 'top' || side === 'bottom'
    const centerError = vertical
      ? Math.abs((arrow.left + arrow.right) / 2 - (icon.left + icon.right) / 2)
      : Math.abs((arrow.top + arrow.bottom) / 2 - (icon.top + icon.bottom) / 2)
    const gap = {
      top: anchor.top - surface.bottom,
      bottom: surface.top - anchor.bottom,
      right: surface.left - anchor.right,
      left: anchor.left - surface.right,
    }[side]
    return { side, centerError, gap, arrowWidth: arrow.width }
  })
  assert.ok(pointer.arrowWidth > 0 && pointer.centerError <= 2, `箭头对齐所属的 ⓘ：${JSON.stringify(pointer)}`)
  assert.ok(pointer.gap >= -1 && pointer.gap <= 20, `气泡与所属的 ⓘ 不重叠且间距合理：${JSON.stringify(pointer)}`)
  const metrics = await popup.evaluate((node) => {
    const content = node.querySelector('.erp-supplemental-help-content')
    return { box: node.getBoundingClientRect().toJSON(), width: innerWidth, height: innerHeight, overflow: content.scrollWidth - content.clientWidth }
  })
  assert.ok(metrics.box.left >= 0 && metrics.box.right <= metrics.width + 1, '说明完整位于视口宽度内')
  assert.ok(metrics.box.top >= 0 && metrics.box.bottom <= metrics.height + 1, '说明完整位于视口高度内')
  assert.ok(metrics.overflow <= 1, '说明没有横向裁剪')
  return popup
}

async function assertFormulaLayout(page, popup, { requireFullyVisible = true } = {}) {
  const formula = popup.getByRole('group', { name: '计算口径', exact: true })
  assert.match(await formula.innerText(), /账面数量.*当前有效预留数量/su)
  const layout = await formula.evaluate((node) => {
    const details = node.nextElementSibling
    const box = node.getBoundingClientRect()
    const listBox = details.getBoundingClientRect()
    const termBox = details.querySelector('dt').getBoundingClientRect()
    const valueBox = details.querySelector('dd').getBoundingClientRect()
    return {
      fullWidth: Math.abs(box.left - listBox.left) <= 1 && Math.abs(box.width - listBox.width) <= 1,
      first: box.bottom <= listBox.top,
      fullyVisible: box.bottom <= node.closest('.erp-supplemental-help-content').getBoundingClientRect().bottom + 1,
      stacked: termBox.bottom <= valueBox.top,
      hasBackground: getComputedStyle(node).backgroundColor !== 'rgba(0, 0, 0, 0)',
    }
  })
  const { fullyVisible, ...geometry } = layout
  if (requireFullyVisible) assert.equal(fullyVisible, true)
  assert.deepEqual(geometry, {
    fullWidth: true,
    first: true,
    stacked: page.viewportSize().width <= 480,
    hasBackground: true,
  })
}

async function assertLastFormulaDetail(page, popup) {
  const lastDetail = popup.locator('dd:last-of-type').last()
  assert.match(await lastDetail.innerText(), /受限批次/u)
  await page.waitForFunction((node) => {
    const viewport = node.closest('.erp-supplemental-help-content').getBoundingClientRect()
    const detail = node.getBoundingClientRect()
    return detail.top >= viewport.top - 1 && detail.bottom <= viewport.bottom + 1
  }, await lastDetail.elementHandle(), { timeout: 4000 })
}

export function createSupplementalHelpScenarios({ customerRuntimeEffectiveSession, outputDir }) {
  return [
    {
      name: 'dev-ui-supplemental-help',
      path: '/__dev/ui-design?page=controls&control=help',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const stage = page.locator('.erp-control-library-stage')
        await stage.getByLabel('演示备注', { exact: true }).fill('查看帮助时保留的草稿')
        const trigger = stage.getByRole('button', { name: '查看备注说明', exact: true })
        const fields = await stage.locator('.ant-form-item-control-input').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
        assert.ok(Math.abs(fields[0] - fields[1]) <= 1, '有无说明图标的表单输入保持对齐')
        await trigger.hover()
        let popup = await assertHelp(page, trigger)
        await popup.hover()
        await page.waitForTimeout(250)
        assert.equal(await popup.isVisible(), true, '鼠标可进入说明阅读')
        await trigger.click()
        await page.mouse.move(0, 0)
        await page.waitForTimeout(250)
        assert.equal(await popup.isVisible(), true, '点击固定后移开鼠标仍显示')
        await trigger.click()
        await popup.waitFor({ state: 'hidden' })
        await page.keyboard.press('Tab')
        await trigger.focus()
        popup = await assertHelp(page, trigger)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        await trigger.click()
        const density = stage.getByRole('button', { name: '查看表格密度说明', exact: true })
        await density.hover()
        popup = await assertHelp(page, density)
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
        assert.equal(await popup.locator('figure').count(), 2)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        const route = stage.getByRole('button', { name: '查看生产路线说明', exact: true })
        await route.click()
        popup = await assertHelp(page, route)
        assert.deepEqual(await popup.getByRole('listitem').locator('strong').allTextContents(), ['布料加工', '车缝', '手工', '包装'])
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        const formula = stage.getByRole('button', { name: '查看未预留数量说明', exact: true })
        await formula.click()
        popup = await assertHelp(page, formula)
        await assertFormulaLayout(page, popup)
        await page.screenshot({ path: `${outputDir}/help-formula-desktop-4k.png` })
        await assertLastFormulaDetail(page, popup)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })

        // 窄矮视口使公式明细纵向排列，独立验证真实溢出后的键盘滚动。
        const desktop = page.viewportSize()
        try {
          await page.setViewportSize({ width: 390, height: 420 })
          await waitForFiniteAnimations(page)
          await formula.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }))
          await formula.click()
          popup = await assertHelp(page, formula)
          await assertFormulaLayout(page, popup, { requireFullyVisible: false })
          const scrollable = popup.locator('.erp-supplemental-help-content')
          assert.ok(await scrollable.evaluate((node) => node.scrollHeight > node.clientHeight + 1))
          await formula.press('Tab')
          assert.ok(await scrollable.evaluate((node) => node === document.activeElement))
          await page.keyboard.press('End')
          await page.waitForFunction(() => {
            const focused = document.activeElement
            return focused.scrollTop > 0 && focused.scrollHeight - focused.clientHeight - focused.scrollTop <= 2
          })
          await assertLastFormulaDetail(page, popup)
          await assertHelp(page, formula)
          await page.keyboard.press('Escape')
          await popup.waitFor({ state: 'hidden' })
          assert.ok(await formula.evaluate((node) => node === document.activeElement))
        } finally {
          await page.setViewportSize(desktop)
          await waitForFiniteAnimations(page)
        }
        await stage.getByRole('button', { name: '在弹窗中查看', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '弹窗内的补充说明', exact: true })
        const inner = dialog.getByRole('button', { name: '查看弹窗备注说明', exact: true })
        await inner.click()
        popup = await assertHelp(page, inner)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await dialog.isVisible(), true)
        assert.equal(await dialog.getByLabel('弹窗演示备注').inputValue(), '查看帮助时保留的草稿')
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        const pageTrigger = stage.locator('[data-sample-part="page-help"] .erp-supplemental-help-trigger')
        await stage.getByRole('group', { name: '数据来源', exact: true }).getByText(/自动汇总采购交期/u).waitFor()
        await pageTrigger.click()
        assert.equal(await pageTrigger.getAttribute('aria-haspopup'), 'dialog')
        const pageHelp = page.locator('.erp-business-page-help-modal[role="dialog"]')
        await pageHelp.waitFor()
        assert.equal(await pageHelp.locator('.erp-business-page-help__boundary').count(), 1)
        await pageHelp.getByRole('button', { name: '我知道了', exact: true }).click()
        await pageHelp.waitFor({ state: 'hidden' })
        const queryHelp = stage.getByRole('button', { name: '查看操作审计日志页面说明' })
        await queryHelp.click()
        await pageHelp.getByRole('table', { name: '变更前后对照示例' }).waitFor()
        await page.waitForFunction(() => Boolean(document.activeElement?.closest('.erp-business-page-help-modal')))
        await page.keyboard.press('Escape')
        await pageHelp.waitFor({ state: 'hidden' })
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '查看操作审计日志页面说明')
        assert.equal(await queryHelp.getAttribute('aria-expanded'), 'false')
        assert.equal(await stage.locator('.ant-alert-warning').isVisible(), true)
        assert.equal(await stage.getByLabel('演示备注', { exact: true }).inputValue(), '查看帮助时保留的草稿')
        await trigger.hover()
        await assertHelp(page, trigger)
        await page.screenshot({ path: `${outputDir}/dev-ui-supplemental-help-4k.png` })
        await writeFile(`${outputDir}/dev-ui-supplemental-help.json`, JSON.stringify({ fields, draftPreserved: true, pageHelpRetained: true, warningRetained: true }, null, 2))
      },
    },
    {
      name: 'dev-ui-supplemental-formula-touch',
      path: '/__dev/ui-design?page=controls&control=help',
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: '查看未预留数量说明', exact: true })
        await page.getByText('深色', { exact: true }).click()
        await trigger.tap()
        const popup = await assertHelp(page, trigger)
        await assertFormulaLayout(page, popup)
        await page.screenshot({ path: `${outputDir}/help-formula-touch-dark.png` })
        await popup.locator('.erp-supplemental-help-content').evaluate((node) => { node.scrollTop = node.scrollHeight })
        await assertLastFormulaDetail(page, popup)
        await assertHelp(page, trigger)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
      },
    },
    {
      name: 'dev-ui-supplemental-anchor-scroll',
      path: '/__dev/ui-design?page=controls&control=help',
      viewport: { width: 1920, height: 1080 },
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: '查看未预留数量说明', exact: true })
        const scroller = page.locator('[data-sample-part="formula-help"]')
        await scroller.evaluate((node) => {
          const width = Math.ceil(node.getBoundingClientRect().width)
          node.style.width = `${width}px`
          node.style.display = 'flex'
          node.style.overflowX = 'auto'
          node.firstElementChild.style.flexShrink = '0'
          const tail = document.createElement('span')
          tail.style.flex = '0 0 500px'
          node.appendChild(tail)
        })
        await trigger.click()
        const popup = await assertHelp(page, trigger)
        assert.equal(await scroller.locator('.erp-supplemental-help-popover').count(), 0, '气泡挂载在滚动容器外')
        await scroller.evaluate((node) => { node.scrollLeft = node.scrollWidth })
        await popup.waitFor({ state: 'hidden' })
        const offscreen = await trigger.boundingBox()
        assert.ok(offscreen.x >= 0 && offscreen.x + offscreen.width <= page.viewportSize().width, '触发点仍在浏览器视口内')
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
      },
    },
    ...[false, true].map((mobile) => ({
      auth: 'admin',
      name: `supplemental-help-permissions-${mobile ? 'touch' : 'desktop'}`,
      path: '/erp/system/permissions',
      effectiveSession: customerRuntimeEffectiveSession,
      themeMode: mobile ? 'dark' : 'light',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: '菜单与操作说明', exact: true })
        await trigger.waitFor()
        const writes = []
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url().endsWith('/rpc/admin')) {
            const { method } = request.postDataJSON()
            if (/^(set_|create_|update_|save_)/u.test(method)) writes.push(method)
          }
        })
        if (mobile) await trigger.tap()
        else await trigger.hover()
        let popup = await assertHelp(page, trigger)
        await popup.getByText('当前调整仅预览，保存岗位设置后生效。', { exact: true }).waitFor()
        if (!mobile) await trigger.click()
        await trigger.click()
        await popup.waitFor({ state: 'hidden' })
        await trigger.click()
        popup = await assertHelp(page, trigger)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        if (!mobile) {
          await page.getByRole('button', { name: /^全屏(?:编辑|查看)$/u }).click()
          const full = page.locator('.erp-role-center-detail--fullscreen')
          await full.getByRole('button', { name: '菜单与操作说明', exact: true }).click()
          popup = await assertHelp(page, trigger)
          await page.keyboard.press('Escape')
          await popup.waitFor({ state: 'hidden' })
          assert.equal(await full.isVisible(), true, 'Esc 先收起说明，保留全屏岗位设置')
          await page.keyboard.press('Escape')
          await full.waitFor({ state: 'hidden' })
        }
        assert.deepEqual(writes, [], '查看说明不写岗位设置或业务数据')
        await page.screenshot({ path: `${outputDir}/supplemental-help-permissions-${mobile ? 'touch' : 'desktop'}.png` })
      },
    })),
    ...[false, true].flatMap((mobile) => ['progress', 'statistics'].map((view) => ({
      auth: 'admin',
      name: `supplemental-help-${view}-${mobile ? 'touch' : 'desktop'}`,
      path: `/erp/business-dashboard${view === 'statistics' ? '?view=statistics' : ''}`,
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      verify: async (page) => {
        const trigger = page.getByRole('button', { name: view === 'statistics' ? '查看统计口径' : '查看进度计算说明', exact: true })
        if (mobile) await trigger.tap()
        else await trigger.hover()
        const popup = await assertHelp(page, trigger)
        if (view === 'progress') assert.deepEqual(await popup.locator('p strong').allTextContents(), ['出货进度', '领料进度', '生产与质检', '筛选计数'])
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await trigger.isVisible(), true)
      },
    }))),
    {
      auth: 'admin',
      name: 'supplemental-help-approval',
      path: '/erp/system/permissions?tab=approvals',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 1000 },
      verify: async (page) => {
        await page.getByRole('tab', { name: '审批责任', exact: true }).click()
        const trigger = page.getByRole('button', { name: '审批责任说明', exact: true })
        await trigger.hover()
        const popup = await assertHelp(page, trigger)
        await page.keyboard.press('Escape')
        await popup.waitFor({ state: 'hidden' })
        assert.equal(await page.getByRole('tab', { name: '审批责任', exact: true }).getAttribute('aria-selected'), 'true')
      },
    },
  ]
}
