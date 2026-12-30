import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { assertVisibleControlPlaceholdersFit } from './inputControlAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

const actionBar = (page) =>
  page.locator('.erp-business-module-current-action:visible')
const availableActions = (page) =>
  page.locator('.erp-business-module-current-action:visible, .erp-business-selection-action-menu:visible')
export function createBomSelectionScenarios(deps) {
  const {
    assert,
    assertNoHorizontalOverflow,
    customerRuntimeEffectiveSession,
    outputDir,
    path,
  } = deps
  const scenarios = []
  scenarios.push({
    name: 'business-selection-bom-action-entries',
    path: '/erp/purchase/material-bom',
    auth: 'admin',
    customerKey: 'yoyoosun',
    effectiveSession: customerRuntimeEffectiveSession,
    viewport: { width: 1440, height: 1000 },
    verify: async (page) => {
      const draft = page
        .locator('.ant-table-tbody > tr')
        .filter({ hasText: 'BOM-STYLE-DRAFT' })
      const active = page
        .locator('.ant-table-tbody > tr')
        .filter({ hasText: 'BOM-STYLE-L1' })
      await draft.waitFor({ state: 'visible' })
      await page
        .locator('.erp-business-selection-action-bar--empty:visible')
        .waitFor({ state: 'visible' })
      assert.equal(await actionBar(page).count(), 1)
      await draft.getByRole('checkbox').check()
      for (const key of ['view', 'edit', 'activate']) {
        assert.equal(
          await actionBar(page)
            .locator(`[data-business-action-key="${key}"]:visible`)
            .isEnabled(),
          true
        )
      }
      const more = actionBar(page).getByRole('button', { name: /更多操作/u })
      if (await more.count()) await more.click()
      const menu = page.locator('.erp-business-selection-action-menu:visible')
      for (const key of ['related-tasks', 'copy']) {
        assert.equal(
          await availableActions(page).locator(`[data-business-action-key="${key}"]:visible`).isEnabled(),
          true,
          `BOM draft retains ${key}`
        )
      }
      for (const label of ['打印物料明细', '打印色卡', '打印作业指导书']) {
        assert.equal(
          await availableActions(page)
            .getByRole('button', { name: new RegExp(label, 'u') })
            .isEnabled(),
          true
        )
      }
      await page.screenshot({
        path: path.join(outputDir, 'business-selection-bom-action-entries.png'),
        fullPage: true,
      })
      if (await menu.count()) {
        await menu.press('Escape')
        await menu.waitFor({ state: 'hidden' })
      }
      await actionBar(page).locator('[data-business-action-key="edit"]').click()
      await page
        .getByRole('heading', { name: '编辑物料清单（BOM）草稿 · 未生效', exact: true })
        .waitFor({ state: 'visible' })
      await page.getByRole('button', { name: '返回列表', exact: true }).click()
      await actionBar(page).waitFor({ state: 'visible' })
      assert.equal(await draft.getByRole('checkbox').isChecked(), true)
      await actionBar(page)
        .getByRole('button', { name: '清空已选', exact: true })
        .click()
      await active.getByText('BOM-STYLE-L1', { exact: true }).click()
      await actionBar(page)
        .locator('[data-business-action-key="revise-bom"]:enabled[aria-busy="false"]')
        .waitFor({ state: 'visible', timeout: 10_000 })
      assert.equal(
        await actionBar(page)
          .locator('[data-business-action-key="edit"]:visible')
          .isDisabled(),
        true,
        'active versions are revised through a draft'
      )
      assert.equal(
        await actionBar(page)
          .getByRole('button', { name: /修订草稿/u })
          .isEnabled(),
        true
      )
      await actionBar(page)
        .getByRole('button', { name: '清空已选', exact: true })
        .click()
      assert.equal(await actionBar(page).count(), 1)
      await assertNoHorizontalOverflow(
        page,
        'business-selection-bom-action-entries'
      )
    },
  })
  for (const themeMode of ['light', 'dark']) {
    let releaseList
    let listGate
    let responseMode
    const name = `business-selection-discovery-${themeMode}`
    scenarios.push({
      name,
      path: '/erp/purchase/material-bom',
      auth: 'admin',
      customerKey: 'yoyoosun',
      effectiveSession: customerRuntimeEffectiveSession,
      themeMode,
      viewport: { width: 1440, height: 1000 },
      beforeNavigate: async (page) => {
        responseMode = 'hold'
        listGate = new Promise((resolve) => {
          releaseList = resolve
        })
        await page.route('**/rpc/bom', async (route) => {
          const body = route.request().postDataJSON() || {}
          if (body.method === 'list_bom_versions') {
            if (responseMode === 'hold') await listGate
            if (responseMode === 'empty') {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id: body.id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      bom_versions: [],
                      total: 0,
                      limit: body.params?.limit || 20,
                      offset: 0,
                    },
                  },
                }),
              })
              return
            }
          }
          await route.fallback()
        })
      },
      verify: async (page) => {
        const hint = page.locator(
          '.erp-business-selection-action-bar--empty:visible'
        )
        try {
          await page
            .locator('.erp-business-data-table-card .ant-spin-spinning')
            .waitFor({ state: 'visible' })
          assert.equal(
            await hint.count(),
            0,
            'loading does not invite selection'
          )
          responseMode = 'data'
          releaseList()
          const draft = page
            .locator('.ant-table-tbody > tr')
            .filter({ hasText: 'BOM-STYLE-DRAFT' })
          await draft.waitFor({ state: 'visible' })
          for (const width of [1440, 1280, 1279, 1100, 1024, 768, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 })
            await waitForFiniteAnimations(page)
            await hint.waitFor({ state: 'visible' })
            const geometry = await hint.evaluate((node) => {
              const text = node.querySelector(
                '.erp-business-selection-action-bar__tag'
              )
              const panel = node.closest('.erp-business-operation-panel')
              const table = panel
                .closest('[data-table-scroll-scope]')
                .querySelector('.erp-business-data-table-card')
              return {
                tableTop: table.getBoundingClientRect().top,
                barTop: node.getBoundingClientRect().top,
                searchHeight: panel
                  .querySelector('.erp-search-input')
                  .getBoundingClientRect().height,
                queryText: panel.querySelector(
                  '.erp-business-operation-panel__command'
                ).innerText,
                clipped: text.scrollWidth > text.clientWidth + 1,
                color: getComputedStyle(text).color,
                background: getComputedStyle(
                  node.closest('.erp-business-operation-panel__selection')
                ).backgroundColor,
              }
            })
            assert.doesNotMatch(
              geometry.queryText,
              /先选记录|选中记录后/u,
              'query controls have no duplicate guidance'
            )
            assert.equal(await actionBar(page).count(), 1)
            const commands = hint.locator('.erp-business-selection-action-bar__record-actions button:not(.erp-business-selection-action-bar__compact-more):visible')
            assert(await commands.count() > 0, '未选择时保留已有动作')
            assert.equal(await commands.evaluateAll((buttons) => buttons.every((button) => button.disabled)), true)
            assert.equal(geometry.clipped, false)
            assert.ok(
              getContrastRatio(
                parseRgb(geometry.color),
                parseRgb(geometry.background)
              ) >= 4.5,
              `${name}/${width}: readable placeholder contrast`
            )
            await draft.getByRole('checkbox').check()
            assert.equal(await hint.count(), 0)
            assert.equal(await actionBar(page).count(), 1)
            if (width >= 1280) {
              assert.equal(
                await page
                  .locator('.erp-business-data-table-card')
                  .evaluate((node) => node.getBoundingClientRect().top),
                geometry.tableTop,
                'BOM selection does not move the table'
              )
            }
            assert.equal(
              await page
                .locator('.erp-search-input')
                .evaluate((node) => node.getBoundingClientRect().height),
              geometry.searchHeight
            )
            await actionBar(page)
              .getByRole('button', { name: '清空已选', exact: true })
              .click()
            await hint.waitFor({ state: 'visible' })
            await waitForFiniteAnimations(page)
            assert.equal(
              await page
                .locator('.erp-business-data-table-card')
                .evaluate((node) => node.getBoundingClientRect().top),
              geometry.tableTop,
              `${name}/${width}: clearing restores the same table position`
            )
            await assertNoHorizontalOverflow(page, `${name}/${width}`)
            await assertVisibleControlPlaceholdersFit(page, `${name}/${width}`)
            if (width === 1440 || width === 390) {
              await page.screenshot({
                path: path.join(outputDir, `${name}-${width}.png`),
                fullPage: true,
              })
            }
          }
          responseMode = 'empty'
          await page
            .getByRole('button', { name: '刷新当前页', exact: true })
            .click()
          await page
            .getByText('暂无 BOM 版本', { exact: true })
            .waitFor({ state: 'visible' })
          assert.equal(
            await hint.count(),
            0,
            'an empty table only shows its empty state'
          )
          await page.screenshot({ path: path.join(outputDir, `${name}-empty.png`), fullPage: true })
          assert.equal(
            await actionBar(page).count(),
            0,
            'empty lists leave the operation area hidden'
          )
          responseMode = 'data'
          await page
            .getByRole('button', { name: '刷新当前页', exact: true })
            .click()
          await hint.waitFor({ state: 'visible' })
        } finally {
          releaseList?.()
        }
      },
    })
  }
  return scenarios
}
