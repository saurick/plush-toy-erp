import fs from 'node:fs/promises'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { openBusinessTableTool, readListWorkbook } from './businessTableTools.mjs'
import { readStyleL1BuildExpectation } from './systemRpcMocks.mjs'

export function createBusinessColumnSettingsScenarios({
  assert,
  customerRuntimeEffectiveSession,
  gotoScenarioPath,
  outputDir,
  path,
}) {
  const headerSelector =
    '.erp-business-data-table-card .ant-table-thead:not([aria-hidden="true"]) .erp-module-column-header-text'
  const labels = (page) => page.locator(headerSelector).allTextContents()
  // 自带预览绑定发布版本，连接本地开发站点时核对全选默认值。
  const isLocalDevelopment = async (page) =>
    (await page.locator('script[src="/@vite/client"]').count()) > 0 &&
    (await readStyleL1BuildExpectation(page)).status.key === 'local'
  const open = async (page) => {
    await openBusinessTableTool(page, '列设置')
    const dialog = page.getByRole('dialog', { name: /^列设置/u })
    await dialog.locator('[role="list"] input[type="checkbox"]:focus').waitFor()
    await waitForFiniteAnimations(page, { selector: '.erp-business-action-modal--columns' })
    return dialog
  }
  const save = async (page, dialog) => {
    const complete = dialog.getByRole('button', { name: /^完\s*成$/u })
    const completeHandle = await complete.elementHandle()
    await page.waitForFunction(
      (button) =>
        button &&
        !button.disabled &&
        !button.classList.contains('ant-btn-loading'),
      completeHandle
    )
    assert.equal(await complete.getAttribute('aria-busy'), 'false')
    const [result] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/rpc/admin') &&
          res.request().postDataJSON()?.method === 'set_erp_column_order'
      ),
      complete.click(),
    ])
    await dialog.waitFor({ state: 'hidden' })
    return result.request().postDataJSON().params
  }
  const restoreDefaults = async (page, dialog, expected) => {
    await dialog.getByRole('button', { name: '恢复默认', exact: true }).click()
    const reset = await save(page, dialog)
    assert.deepEqual(reset.order, [], '恢复默认清除个人顺序覆盖')
    assert.deepEqual(reset.hidden_columns, [], '恢复默认清除个人显隐覆盖')
    await page.waitForFunction(({ selector, expected }) => {
      const current = [...document.querySelectorAll(selector)]
      return current.length === expected.length &&
        current.every((node, index) => node.textContent === expected[index])
    }, { selector: headerSelector, expected }, { timeout: 5_000 })
  }
  const geometry = async (dialog) => {
    await dialog.evaluate(async (node) => {
      await document.fonts.ready
      await new Promise((resolve, reject) => {
        const deadline = performance.now() + 5_000
        let previousWidth = 0
        let stableFrames = 0
        const check = () => {
          const box = node.getBoundingClientRect()
          const expectedWidth = parseFloat(getComputedStyle(node).width)
          const animationRunning = node
            .getAnimations({ subtree: true })
            .some(
              (animation) =>
                animation.effect?.getTiming().iterations !== Infinity &&
                ['pending', 'running'].includes(animation.playState)
            )
          const stable =
            box.width >= 300 &&
            Math.abs(box.width - expectedWidth) < 0.01 &&
            Math.abs(box.width - previousWidth) < 0.01 &&
            !animationRunning
          stableFrames = stable ? stableFrames + 1 : 0
          previousWidth = box.width
          if (stableFrames >= 3) {
            resolve()
          } else if (performance.now() >= deadline) {
            reject(new Error('列设置弹窗布局在 5 秒内未稳定'))
          } else {
            requestAnimationFrame(check)
          }
        }
        requestAnimationFrame(check)
      })
    })
    const metrics = await dialog.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const hitTarget = node.querySelector(
        '.erp-business-column-order-modal__row--visibility .erp-business-column-order-modal__label'
      )
      const hitTargetBox = hitTarget?.getBoundingClientRect()
      const hitTargetRowBox = hitTarget
        ?.closest('.erp-business-column-order-modal__row')
        ?.getBoundingClientRect()
      const footer = node.querySelector('.ant-modal-footer')
      const footerContent = node.querySelector('.erp-business-column-order-modal__footer')
      const footerStyle = footer && getComputedStyle(footer)
      const footerWidth = footer
        ? footer.clientWidth - parseFloat(footerStyle.paddingLeft) - parseFloat(footerStyle.paddingRight)
        : 0
      return {
        width: box.width,
        inViewport:
          box.left >= 0 &&
          box.right <= window.innerWidth &&
          box.top >= 0 &&
          box.bottom <= window.innerHeight,
        overflow: node.scrollWidth > node.clientWidth,
        rowOverflow: [...node.querySelectorAll('[role="listitem"]')].some(
          (row) => row.scrollWidth > row.clientWidth
        ),
        hitTargetHeight: hitTargetBox?.height || 0,
        footerFillsContent: Boolean(footerContent && Math.abs(footerContent.getBoundingClientRect().width - footerWidth) <= 1.5),
        hitTargetTopInset:
          hitTargetBox && hitTargetRowBox
            ? hitTargetBox.top - hitTargetRowBox.top
            : null,
        hitTargetBottomInset:
          hitTargetBox && hitTargetRowBox
            ? hitTargetRowBox.bottom - hitTargetBox.bottom
            : null,
      }
    })
    assert(
      metrics.width >= 300,
      `布局度量必须等弹窗展开动画结束: ${JSON.stringify(metrics)}`
    )
    assert(metrics.hitTargetHeight >= 44, JSON.stringify(metrics))
    assert(metrics.footerFillsContent, '未保存状态与完成按钮应分居页脚两侧')
    assert(
      metrics.inViewport && !metrics.overflow && !metrics.rowOverflow,
      JSON.stringify(metrics)
    )
    return metrics
  }
  return [
    {
      name: 'business-column-settings-desktop',
      path: '/erp/master/materials',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        await page.locator(headerSelector).first().waitFor()
        const defaults = await labels(page)
        const localDev = await isLocalDevelopment(page)
        let dialog = await open(page)
        if (localDev) assert.equal(defaults.length, await dialog.getByRole('checkbox').count())
        await dialog.getByText(`已选 ${defaults.length} / ${await dialog.getByRole('checkbox').count()} 列`, { exact: true }).waitFor()
        const colorCheckbox = dialog.getByRole('checkbox', {
          name: '颜色',
          exact: true,
        })
        const colorHitTarget = colorCheckbox.locator('xpath=ancestor::label')
        const initialGeometry = await geometry(dialog)
        assert(
          initialGeometry.hitTargetTopInset <= 1.5 &&
            initialGeometry.hitTargetBottomInset <= 1.5,
          JSON.stringify(initialGeometry)
        )
        const hitTargetBox = await colorHitTarget.boundingBox()
        assert(hitTargetBox, '颜色勾选热区必须可见')
        await colorHitTarget.click({
          position: { x: hitTargetBox.width / 2, y: 1 },
        })
        assert(!(await colorCheckbox.isChecked()), '热区上沿应可取消勾选')
        await colorHitTarget.click({
          position: { x: hitTargetBox.width / 2, y: hitTargetBox.height - 1 },
        })
        assert(await colorCheckbox.isChecked(), '热区下沿应可恢复勾选')
        await colorCheckbox.uncheck()
        assert.deepEqual(
          await labels(page),
          defaults,
          '未完成的显隐不得改变列表'
        )
        await dialog.locator('.ant-modal-close').click()
        await dialog.waitFor({ state: 'hidden' })
        dialog = await open(page)
        assert(
          await dialog
            .getByRole('checkbox', { name: '颜色', exact: true })
            .isChecked(),
          '关闭应放弃草稿'
        )
        const rows = dialog.locator('[data-column-key]')
        await dialog
          .getByRole('button', { name: '颜色 拖动排列', exact: true })
          .dragTo(rows.first(), { steps: 12 })
        await dialog.getByText('有未保存的调整', { exact: true }).waitFor()
        assert.equal(await rows.first().getAttribute('data-column-key'), 'color', '拖动应调整草稿顺序')
        assert.deepEqual(await labels(page), defaults, '拖动草稿不得提前改变列表')
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        dialog = await open(page)
        assert.notEqual(await rows.first().getAttribute('data-column-key'), 'color', '取消应放弃拖动顺序')
        await dialog
          .getByRole('checkbox', { name: '颜色', exact: true })
          .uncheck()
        await dialog
          .getByRole('button', { name: '颜色 移到最前', exact: true })
          .click()
        await geometry(dialog)
        await dialog.screenshot({
          path: path.join(outputDir, 'business-column-settings-materials.png'),
        })
        await page.screenshot({ path: path.join(outputDir, 'business-column-settings-desktop-dialog.png') })
        const saved = await save(page, dialog)
        assert(saved.hidden_columns.includes('color'), '显隐与排序应一起保存')
        assert.equal(saved.order[0], 'color', '顺序与显隐使用同一次保存')
        assert(!(await labels(page)).includes('颜色'))
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.locator(headerSelector).first().waitFor()
        assert(!(await labels(page)).includes('颜色'), '刷新后应保留账号显隐')

        assert.equal(
          await page.locator('.erp-module-column-header-trigger').count(),
          0,
          '表头只保留列名与排序，列设置集中在工具栏'
        )
        dialog = await open(page)
        assert.equal(await dialog.locator('[data-column-key]').first().getAttribute('data-column-key'), 'color', '刷新后保留隐藏列的排列位置')
        await dialog
          .getByRole('button', { name: `${defaults[0]} 下移`, exact: true })
          .click()
        await save(page, dialog)
        assert.equal((await labels(page))[0], defaults[1])
        assert(!(await labels(page)).includes('颜色'), '调整顺序应保留显隐设置')

        const download = page.waitForEvent('download')
        await openBusinessTableTool(page, '导出筛选结果')
        const [exportHeaders] = await readListWorkbook(await download)
        assert(
          exportHeaders.includes('颜色'),
          '隐藏列仍须保留在导出中'
        )

        dialog = await open(page)
        await dialog
          .getByRole('checkbox', { name: '颜色', exact: true })
          .check()
        await save(page, dialog)
        assert.equal((await labels(page))[0], '颜色', '重新显示应保留排列位置')

        dialog = await open(page)
        const checkboxes = await dialog.getByRole('checkbox').all()
        for (const checkbox of checkboxes.slice(1)) await checkbox.uncheck()
        assert(await checkboxes[0].isDisabled(), '至少保留一列')
        await checkboxes[1].check()
        assert(
          !(await checkboxes[0].isDisabled()),
          '增加可见列后应解除最后一列限制'
        )
        const beforeReset = await labels(page)
        await dialog.getByRole('button', { name: '恢复默认' }).click()
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        assert.deepEqual(await labels(page), beforeReset, '取消恢复默认应保留已保存的列表')
        await dialog.waitFor({ state: 'hidden' })
        dialog = await open(page)
        await restoreDefaults(page, dialog, defaults)

        let failure = true
        const failureRoute = async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method !== 'set_erp_column_order' || !failure) {
            return route.fallback()
          }
          failure = false
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id: body.id,
              result: { code: 500, message: '保存失败', data: {} },
            },
          })
        }
        await page.route('**/rpc/admin', failureRoute)
        dialog = await open(page)
        await dialog
          .getByRole('checkbox', { name: '颜色', exact: true })
          .uncheck()
        await dialog.getByRole('button', { name: /^完\s*成$/u }).click()
        await page.locator('.ant-message-error').waitFor()
        assert(await dialog.isVisible(), '失败应保留弹窗')
        assert(
          !(await dialog
            .getByRole('checkbox', { name: '颜色', exact: true })
            .isChecked()),
          '失败应保留草稿'
        )
        assert.deepEqual(await labels(page), defaults, '失败不得改变已保存设置')
        await page.unroute('**/rpc/admin', failureRoute)
        await save(page, dialog)

        const cases = [
          ['/erp/master/partners/customers', '默认收货信息'],
          ['/erp/master/partners/suppliers', '经营 / 加工地址'],
          ['/erp/master/products', '英文品名'],
          ['/erp/sales/project-orders/sales-orders', '税额'],
          ['/erp/purchase/accessories', '收货地址'],
          ['/erp/purchase/processing-contracts'],
          ['/erp/purchase/material-bom', '审核'],
          ['/erp/production/quality-inspections', '原批次状态'],
          ['/erp/warehouse/shipments', '唛头'],
          ['/erp/finance/payments'],
        ]
        for (const [url, optional] of cases) {
          await gotoScenarioPath(page, url, { waitUntil: 'domcontentloaded' })
          await page.locator(headerSelector).first().waitFor()
          const before = await labels(page)
          dialog = await open(page)
          const count = await dialog.getByRole('checkbox').count()
          if (localDev) {
            assert.equal(before.length, count, `${url} 本地开发默认显示全部可选列`)
            assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), count)
          }
          if (optional) {
            assert.equal(before.includes(optional), localDev, `${url} ${optional} 默认显隐`)
            const option = dialog.getByRole('checkbox', { name: optional, exact: true })
            assert.equal(await option.isChecked(), localDev, `${url} ${optional} 默认勾选`)
            if (localDev) await option.uncheck()
            await dialog.getByRole('button', { name: '全部显示', exact: true }).click()
            await save(page, dialog)
            assert.equal((await labels(page)).length, count, `${url} 全部显示应覆盖所有可选列`)
            assert((await labels(page)).includes(optional))
            if (optional === '税额') {
              await page.reload({ waitUntil: 'domcontentloaded' })
              await page.locator(headerSelector).first().waitFor()
              assert((await labels(page)).includes(optional), '全部显示应跨刷新保存')
            }
            dialog = await open(page)
            await restoreDefaults(page, dialog, before)
            dialog = await open(page)
          }
          const enabledOptions = await dialog.getByRole('checkbox').all()
          let lastChecked
          for (const option of enabledOptions) {
            if (await option.isChecked()) lastChecked = option
          }
          await lastChecked.uncheck()
          await save(page, dialog)
          assert.equal(
            (await labels(page)).length,
            before.length - 1,
            `${url} 显隐应生效`
          )
          dialog = await open(page)
          await restoreDefaults(page, dialog, before)
        }
        await gotoScenarioPath(page, '/erp/master/materials', {
          waitUntil: 'domcontentloaded',
        })
        await page.locator(headerSelector).first().waitFor()
        assert(
          !(await labels(page)).includes('颜色'),
          '切换列表不能覆盖材料设置'
        )
        dialog = await open(page)
        await dialog.getByRole('button', { name: '恢复默认' }).click()
        await save(page, dialog)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.locator(headerSelector).first().waitFor()
        assert.deepEqual(await labels(page), defaults, '恢复默认应跨刷新保存')
      },
    },
    {
      name: 'business-column-settings-dark-narrow',
      path: '/erp/master/materials',
      auth: 'admin',
      adminProfile: {
        id: 72,
        username: 'style-l1-new-warehouse',
        is_super_admin: false,
        roles: [{ role_key: 'warehouse', name: '仓库' }],
        permissions: ['material.read', 'product.read'],
        erp_preferences: {},
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        roles: ['warehouse'],
        pages: ['materials', 'products'],
        actions: ['material.read', 'product.read'],
      },
      themeMode: 'dark',
      viewport: { width: 760, height: 900 },
      verify: async (page) => {
        const dialog = await open(page)
        await dialog
          .getByRole('checkbox', { name: '颜色', exact: true })
          .press('Space')
        assert(
          !(await dialog
            .getByRole('checkbox', { name: '颜色', exact: true })
            .isChecked())
        )
        const metrics = []
        for (const width of [760, 390]) {
          await page.setViewportSize({ width, height: 900 })
          metrics.push({ viewportWidth: width, ...await geometry(dialog) })
          await dialog.screenshot({ path: path.join(outputDir, `business-column-settings-dark-${width}-dialog.png`) })
        }
        await page.setViewportSize({ width: 760, height: 900 })
        await fs.writeFile(
          path.join(outputDir, 'business-column-settings-geometry.json'),
          JSON.stringify(metrics, null, 2)
        )
        await dialog.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        assert(
          await page
            .locator('.erp-business-operation-panel__actions')
            .getByRole('button', { name: '表格工具', exact: true })
            .first()
            .evaluate((node) => node === document.activeElement),
          '关闭后焦点回到入口'
        )
        await gotoScenarioPath(page, '/erp/master/products', { waitUntil: 'domcontentloaded' })
        await page.locator(headerSelector).first().waitFor()
        const localDev = await isLocalDevelopment(page)
        const products = await open(page)
        const englishName = products.getByRole('checkbox', { name: '英文品名', exact: true })
        assert.equal(await englishName.isChecked(), localDev, '无偏好的普通账号沿用当前环境默认值')
        await englishName.setChecked(!localDev)
        await products.getByRole('button', { name: '恢复默认', exact: true }).click()
        assert.equal(await englishName.isChecked(), localDev)
        await products.press('Escape')
        await products.waitFor({ state: 'hidden' })
      },
    },
  ]
}
