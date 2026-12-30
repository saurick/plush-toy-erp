import assert from 'node:assert/strict'
import { PermissionCode, PermissionLabel } from '../../src/common/consts/permissions.generated.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { confirmRoleSettings } from './permissionAssertions.mjs'

// 普通管理员可维护其他业务岗位，自己使用的岗位只读。
const pmcAdmin = {
  is_super_admin: false,
  roles: [{ role_key: 'pmc', name: 'PMC' }],
  permissions: Object.values(PermissionCode).filter((key) =>
    key.startsWith('system.') || key.startsWith('customer_config.')
  ),
}

async function selectReadOnlyRole(page) {
  const cards = page.locator('.erp-role-template-card')
  assert.equal(await cards.filter({ hasText: '系统管理员' }).count(), 0)
  await cards.filter({ hasText: 'PMC' }).click()
  await page.locator('.erp-role-center-detail__identity').getByText('只读', { exact: true }).waitFor()
  assert.equal(await page.locator('.erp-permission-section--roles .ant-alert:visible').count(), 0)
}

async function observeSlidingNav(
  page,
  selector,
  index,
  { reduced = false } = {}
) {
  const metrics = await page.locator(selector).evaluate(async (root, index) => {
    const target = root.querySelectorAll('[role=tab]')[index]
    const box = root.getBoundingClientRect()
    const read = () => {
      const style = getComputedStyle(root, '::before')
      return {
        x: new DOMMatrixReadOnly(
          style.transform === 'none' ? undefined : style.transform
        ).m41,
        duration: style.transitionDuration,
      }
    }
    const start = read().x
    const frames = []
    target.click()
    const began = performance.now()
    await new Promise((resolve) => {
      const tick = () => {
        frames.push(read())
        if (performance.now() - began < 650) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
    const after = root.getBoundingClientRect()
    return {
      start,
      end: frames.at(-1).x,
      frames,
      mounted: root.isConnected,
      stable:
        Math.abs(box.width - after.width) < 1 &&
        Math.abs(box.height - after.height) < 1,
      selected: target.getAttribute('aria-selected'),
    }
  }, index)
  assert(
    metrics.mounted && metrics.stable && metrics.selected === 'true',
    JSON.stringify(metrics)
  )
  if (reduced) {
    assert(
      metrics.frames.every((frame) =>
        frame.duration.split(',').every((value) => parseFloat(value) === 0)
      )
    )
  } else {
    assert(
      metrics.frames.some(
        (frame) =>
          frame.x > Math.min(metrics.start, metrics.end) + 1 &&
          frame.x < Math.max(metrics.start, metrics.end) - 1
      ),
      JSON.stringify(metrics)
    )
  }
}

export function createPermissionUnifiedScenarios({
  assert,
  assertNoHorizontalOverflow,
}) {
  const readSelection = (page) => page.evaluate(() => {
    const core = [...document.querySelectorAll('.erp-permission-row')]
      .filter((row) => row.querySelector('input')?.checked)
      .map((row) => row.querySelector('[data-permission-key]')?.dataset.permissionKey)
    return core.filter(Boolean).sort()
  })
  return [
    {
      name: 'permission-center-linked-objects',
      path: '/erp/system/permissions?tab=roles&role=boss',
      auth: 'admin',
      viewport: { width: 1920, height: 818 },
      deviceScaleFactor: 2,
      verify: async (page) => {
        const directory = page.getByRole('navigation', { name: '业务域' })
        const switcher = page.locator('.erp-permission-view')
        const check = (name) => page.getByRole('checkbox', { name, exact: true })
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        const filter = (name) => page.getByRole('switch', { name, exact: true })
        const drawer = page.getByRole('dialog', { name: /本次岗位调整/ })
        const current = (key) => page.locator(`[data-permission-module="${key}"][data-current=true]`)
        let writes = 0
        page.on('request', (req) => {
          if (req.url().endsWith('/rpc/admin') &&
            req.postDataJSON()?.method === 'set_role_settings') writes++
        })
        await current('field').waitFor()
        const initial = await readSelection(page)
        await page.getByText('销售单价、折扣和金额', { exact: true }).waitFor()
        const filters = page.getByRole('group', { name: '筛选岗位功能' })
        for (const [name, hint, explanation] of [
          ['敏感操作', '审批、冲销', '开关只筛选列表'],
          ['本次变更', '仅未保存', '操作审计日志 → 岗位设置变更'],
        ]) {
          await filters.getByText(hint, { exact: true }).waitFor()
          const help = filters.getByRole('button', { name: `查看${name}说明` })
          await help.click()
          await page.locator('.erp-supplemental-help-content:visible').getByText(explanation).waitFor()
          await help.press('Escape')
          assert.equal(await filter(name).isChecked(), false)
        }
        await filter('本次变更').click()
        await page.getByText(/暂无未保存的功能变更/).waitFor()
        await filter('本次变更').click()
        assert.deepEqual(await readSelection(page), initial)
        const warehouse = directory.getByRole('button', { name: /^仓储，/ })
        await warehouse.click()
        await current('warehouse').waitFor()
        await page.evaluate(() => new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))))
        assert.equal(await warehouse.getAttribute('aria-current'), 'true')
        await directory.getByRole('button', { name: /^财务，/ }).click()
        await current('finance').waitFor()
        await verifyMobileNavigationMotion(page, assert, '.erp-permission-view', 1)
        const objects = page.getByRole('navigation', { name: '业务对象' })
        await objects.getByRole('button', { name: /^应收，/ }).click()
        assert.equal(await check('查看应收').isChecked(), false)
        await check('确认应收').check()
        assert.equal(await check('查看应收').isChecked(), true)
        await page.screenshot({ path: 'output/playwright/style-l1/permission-center-linked-objects.png' })
        await tab('岗位导航').click()
        await page.getByRole('region', { name: '岗位实际菜单' }).waitFor()
        assert.equal(await page.getByRole('button', { name: '返回岗位设置' }).count(), 0)
        await tab('岗位设置').click()
        assert.equal(await check('确认应收').isChecked(), true)
        await verifyMobileNavigationMotion(page, assert, '.erp-permission-view', 0, true)
        await current('finance').waitFor()
        await filter('本次变更').click()
        assert.equal(await page.locator('.erp-permission-row').count(), 2)
        await filter('敏感操作').click()
        assert.equal(await page.locator('.erp-permission-row').count(), 1)
        await page.getByRole('button', { name: '保存岗位设置', exact: true }).click()
        await drawer.locator('.erp-role-review__change').getByText(/自动补齐入口/).waitFor()
        assert.equal(await drawer.getByText(/本次操作记录/).count(), 0)
        await drawer.getByText(/操作审计日志/).waitFor()
        const additions = drawer.getByRole('list', { name: '功能差异' }).getByRole('listitem')
        assert.equal(await additions.count(), 2)
        assert.equal(await additions.getByText('新增', { exact: true }).count(), 2)
        await additions.filter({ hasText: '确认应收' }).getByText('敏感操作').waitFor()
        await page.screenshot({ path: 'output/playwright/style-l1/permission-review-linked.png' })
        assert.equal(writes, 0, '核对不应保存')
        await drawer.getByRole('button', { name: '还原：查看应收' }).click()
        await drawer.getByText('暂无功能差异').waitFor()
        assert.equal(await drawer.getByRole('button', { name: '全部还原' }).count(), 0)
        assert(await drawer.getByRole('button', { name: '确认保存' }).isDisabled())
        await drawer.getByRole('button', { name: '继续编辑' }).click()
        await page.getByRole('button', { name: '清除筛选', exact: true }).click()
        assert.deepEqual(await readSelection(page), initial)
        await page.getByRole('button', { name: '查看敏感字段', exact: true }).click()
        await page.getByRole('button', { name: '定位财务结算字段', exact: true }).click()
        await current('field').waitFor()
        await check('查看财务结算字段').check()
        await page.getByRole('button', { name: '保存岗位设置', exact: true }).click()
        await drawer.getByRole('button', { name: '全部还原' }).click()
        const reset = page.getByRole('dialog', { name: '还原本次全部调整？', exact: true })
        await reset.getByRole('button', { name: '放弃修改', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        assert.deepEqual(await readSelection(page), initial)
        for (const name of ['员工账号', '审批责任', '岗位设置']) {
          await tab(name).click()
          assert.equal(await tab(name).getAttribute('aria-selected'), 'true')
          assert.equal(await page.getByRole('button', { name: '返回岗位设置' }).count(), 0)
        }
        await page.setViewportSize({ width: 390, height: 844 })
        await switcher.getByText('对象联动').click()
        await page.getByRole('combobox', { name: '选择业务对象' }).waitFor()
        await check('查看财务结算字段').check()
        await switcher.getByText('分域矩阵').click()
        assert(await check('查看财务结算字段').isChecked())
        await assertNoHorizontalOverflow(page, 'permission-linked-objects-narrow')
        await check('查看财务结算字段').uncheck()
        assert.deepEqual(await readSelection(page), initial)
        assert.equal(writes, 0)
      },
    },
    {
      name: 'permission-center-toolbar-density',
      path: '/erp/system/permissions',
      auth: 'admin',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      themeMode: 'light',
      verify: async (page) => {
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        await page.getByRole('table', { name: '岗位功能权限' }).waitFor()
        const workspace = page.locator('.erp-role-center-detail')
        const readGeometry = () => workspace.evaluate((root) => {
          const rect = (selector) => root.querySelector(selector).getBoundingClientRect().toJSON()
          const selectors = [
            '.erp-role-center-detail__identity',
            '.erp-role-center-tools',
            '.erp-role-center-actions',
            '.erp-permission-checklist-search',
            '.erp-permission-checklist-filter',
            '.erp-permission-capability-toolbar',
            '.erp-permission-view',
          ]
          return {
            workspace: root.getBoundingClientRect().toJSON(),
            head: rect('.erp-role-center-detail__head'),
            filter: rect('.erp-permission-checklist-toolbar'),
            items: selectors.map((selector) => ({ selector, ...rect(selector) })),
            controls: [...root.querySelectorAll('.erp-role-center-detail__head button.ant-btn, .erp-permission-checklist-toolbar button.ant-btn')]
              .filter((node) => node.getBoundingClientRect().width > 0)
              .map((node) => ({ text: node.textContent.trim(), ...node.getBoundingClientRect().toJSON() })),
          }
        })
        const assertContained = (geometry) => {
          for (const box of [...geometry.items, ...geometry.controls]) {
            assert(box.left >= geometry.workspace.left - 1 && box.right <= geometry.workspace.right + 1,
              `顶部入口不应横向溢出: ${JSON.stringify({ box, geometry })}`)
          }
          for (let i = 0; i < geometry.items.length; i += 1) {
            for (const other of geometry.items.slice(i + 1)) {
              const box = geometry.items[i]
              const overlapX = Math.min(box.right, other.right) - Math.max(box.left, other.left)
              const overlapY = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)
              assert(overlapX <= 1 || overlapY <= 1, `顶部区域重叠: ${JSON.stringify({ box, other })}`)
            }
          }
        }
        const assertTwoRows = async () => {
          const geometry = await readGeometry()
          assertContained(geometry)
          assert(geometry.head.height <= 120,
            `宽屏岗位标题与保存入口应保持紧凑: ${JSON.stringify(geometry)}`)
          for (const boxes of [geometry.items.slice(0, 3), geometry.items.slice(3)]) {
            const centers = boxes.map((box) => box.y + box.height / 2)
            assert(Math.max(...centers) - Math.min(...centers) <= 1,
              `同行控件应垂直对齐: ${JSON.stringify(geometry)}`)
          }
          const search = geometry.items[3]
          assert(search.width >= 200 && search.width <= 320, JSON.stringify(search))
          assert(geometry.controls.every((box) => box.height >= 28), '合并工具行不应缩小按钮触区')
          return geometry
        }
        const initial = await assertTwoRows()
        const selection = await readSelection(page)
        const permission = page.getByRole('checkbox', { name: PermissionLabel[PermissionCode.ERP_BUSINESS_DASHBOARD_READ], exact: true })
        const checked = await permission.isChecked()
        await permission.setChecked(!checked)
        await page.getByText('有未保存调整', { exact: true }).waitFor()
        await assertTwoRows()
        const dirtySelection = await readSelection(page)
        for (const width of [1280, 1024, 390]) {
          await page.setViewportSize({ width, height: 900 })
          assertContained(await readGeometry())
          await assertNoHorizontalOverflow(page, `permission-toolbar-${width}`)
          assert.deepEqual(await readSelection(page), dirtySelection, '换行不得改变权限草稿')
          assert.equal(await page.getByRole('button', { name: '保存岗位设置', exact: true }).isEnabled(), true)
        }
        await page.setViewportSize({ width: 1920, height: 1080 })
        await permission.setChecked(checked)
        assert.deepEqual(await readSelection(page), selection)
        await page.getByText('当前设置已保存', { exact: true }).waitFor()
        const title = workspace.locator('h5')
        const originalTitle = await title.textContent()
        await title.evaluate((node) => { node.textContent = '跨工厂生产计划与质量管理协同岗位（长名称布局验证）' })
        assertContained(await readGeometry())
        await title.evaluate((node, text) => { node.textContent = text }, originalTitle)
        const restored = await assertTwoRows()
        assert.equal(restored.filter.bottom - restored.head.top, initial.filter.bottom - initial.head.top)
        assert.equal(await page.getByRole('button', { name: '保存岗位设置', exact: true }).isDisabled(), true)
      },
    },
    ...[
      {
        name: 'permission-center-fullscreen-desktop',
        viewport: { width: 1440, height: 900 },
        themeMode: 'light',
      },
      {
        name: 'permission-center-fullscreen-short-dark',
        viewport: { width: 1024, height: 640 },
        themeMode: 'dark',
      },
      {
        name: 'permission-center-fullscreen-mobile',
        viewport: { width: 390, height: 844 },
        themeMode: 'light',
      },
    ].map((variant) => ({
      ...variant,
      path: '/erp/system/permissions',
      auth: 'admin',
      adminProfile: pmcAdmin,
      verify: async (page) => {
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '财务' })
          .click()
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        const table = page.locator('.erp-role-policy')
        const search = page.getByRole('textbox', { name: '搜索功能或页面' })
        const enter = page.getByRole('button', {
          name: '专注编辑',
          exact: true,
        })
        const exit = page.getByRole('button', { name: '退出专注', exact: true })
        const save = page.getByRole('button', {
          name: '保存岗位设置',
          exact: true,
        })
        const fullscreen = page.getByRole('dialog', {
          name: '财务岗位设置',
          exact: true,
        })
        await table.waitFor()
        const initialSelection = await readSelection(page)
        const normal = await table.evaluate((node) => {
          node.scrollTop = 150
          node.dataset.fullscreenIdentity = 'same-editor'
          return {
            width: node.clientWidth,
            height: node.clientHeight,
            top: node.scrollTop,
          }
        })
        await enter.click()
        await fullscreen.waitFor()
        const geometry = await fullscreen.evaluate((workspace) => {
          const table = workspace.querySelector('.erp-role-policy')
          const scrollOwners = []
          for (let node = table; node; node = node.parentElement) {
            if (
              /auto|scroll/.test(getComputedStyle(node).overflowY) &&
              node.scrollHeight > node.clientHeight + 1
            ) {
              scrollOwners.push(
                [...node.classList]
                  .filter((name) => name.startsWith('erp-'))
                  .join(' ')
              )
            }
          }
          return {
            box: workspace.getBoundingClientRect().toJSON(),
            viewport: { width: innerWidth, height: innerHeight },
            table: { width: table.clientWidth, height: table.clientHeight },
            scrollOwners,
            backgroundInert: document.querySelector('.erp-role-center-sidebar')
              .inert,
            focusedExit:
              document.activeElement.textContent.includes('退出专注'),
          }
        })
        assert.equal(geometry.box.x, 0, JSON.stringify(geometry))
        assert.equal(geometry.box.y, 0, JSON.stringify(geometry))
        assert.equal(geometry.box.width, geometry.viewport.width)
        assert.equal(geometry.box.height, geometry.viewport.height)
        assert(
          geometry.backgroundInert && geometry.focusedExit,
          JSON.stringify(geometry)
        )
        assert.deepEqual(geometry.scrollOwners, ['erp-role-policy'])
        assert(geometry.table.height >= 260, JSON.stringify(geometry))
        if (variant.viewport.width > 800) {
          assert(
            geometry.table.width > normal.width + 200,
            JSON.stringify({ normal, geometry })
          )
          assert(
            geometry.table.height > normal.height + 30,
            JSON.stringify({ normal, geometry })
          )
        }
        assert.equal(
          await table.getAttribute('data-fullscreen-identity'),
          'same-editor'
        )
        assert.deepEqual(await readSelection(page), initialSelection)
        await assertNoHorizontalOverflow(page, variant.name)

        // Nested dialogs and help close before the fullscreen workspace.
        await page
          .getByRole('button', { name: '配置数据范围', exact: true })
          .click()
        const scope = page.getByRole('dialog', {
          name: '数据范围 · 财务',
          exact: true,
        })
        await scope.waitFor()
        await scope.getByRole('combobox', { name: '仓库范围模式' }).focus()
        await page.keyboard.press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible').waitFor()
        await page.keyboard.press('Escape')
        await page
          .locator('.ant-select-dropdown:visible')
          .waitFor({ state: 'hidden' })
        assert(await scope.isVisible())
        await page.keyboard.press('Escape')
        await scope.waitFor({ state: 'hidden' })
        assert(await fullscreen.isVisible())
        await page
          .getByRole('button', { name: '菜单与操作说明', exact: true })
          .click()
        await page.locator('.ant-popover:visible').waitFor()
        await page.keyboard.press('Escape')
        await page
          .locator('.ant-popover:visible')
          .first()
          .waitFor({ state: 'hidden' })
        assert(await fullscreen.isVisible())

        const controls = fullscreen.locator('button, input, [tabindex]')
        const endpoints = await controls.evaluateAll((nodes) => {
          const visible = nodes.filter(
            (node) =>
              !node.disabled &&
              node.tabIndex >= 0 &&
              node.getClientRects().length
          )
          visible[0].dataset.focusEndpoint = 'first'
          visible.at(-1).dataset.focusEndpoint = 'last'
          return visible.length
        })
        assert(endpoints > 10)
        await fullscreen.locator('[data-focus-endpoint="first"]').focus()
        await page.keyboard.press('Shift+Tab')
        assert.equal(
          await page.evaluate(
            () => document.activeElement.dataset.focusEndpoint
          ),
          'last'
        )
        await page.keyboard.press('Tab')
        assert.equal(
          await page.evaluate(
            () => document.activeElement.dataset.focusEndpoint
          ),
          'first'
        )
        await exit.focus()
        await exit.hover()
        await page
          .locator('.ant-popover:visible')
          .first()
          .waitFor({ state: 'hidden' })
        await page.screenshot({
          path: `output/playwright/style-l1/${variant.name}.png`,
          fullPage: true,
        })
        await page.keyboard.press('Escape')
        await fullscreen.waitFor({ state: 'hidden' })
        await page.waitForFunction(() =>
          document.activeElement.textContent.includes('专注编辑')
        )
        assert.equal(await table.evaluate((node) => node.scrollTop), normal.top)
        assert.equal(
          await page
            .locator('.erp-role-center-sidebar')
            .evaluate((node) => node.inert),
          false
        )

        // The same filter results survive both directions without remounting.
        await search.fill('对账')
        await search.press('Enter')
        await page.getByRole('switch', { name: '只看已选' }).click()
        const sections = await page
          .locator('.erp-permission-checklist__section:visible')
          .count()
        assert(sections > 0)
        await enter.click()
        assert.equal(await search.inputValue(), '对账')
        assert.equal(
          await page
            .getByRole('switch', { name: '只看已选' })
            .getAttribute('aria-checked'),
          'true'
        )
        assert.equal(
          await page
            .locator('.erp-permission-checklist__section:visible')
            .count(),
          sections
        )
        await exit.click()
        assert.equal(await search.inputValue(), '对账')
        assert.equal(
          await page
            .locator('.erp-permission-checklist__section:visible')
            .count(),
          sections
        )
        await search.fill('')
        await search.press('Enter')
        await page.getByRole('switch', { name: '只看已选' }).click()
        await enter.click()
        await page
          .getByRole('checkbox', { name: PermissionLabel[PermissionCode.ERP_BUSINESS_DASHBOARD_READ], exact: true })
          .uncheck()
        const changed = await readSelection(page)
        assert.equal(changed.length, initialSelection.length - 1)
        await exit.click()
        assert.deepEqual(await readSelection(page), changed)
        assert.equal(await save.isDisabled(), false)
        await enter.click()
        await save.click()
        const [request] = await Promise.all([
          page.waitForRequest((req) =>
            req.url().includes('/rpc/admin') &&
            req.postDataJSON()?.method === 'set_role_settings'
          ),
          confirmRoleSettings(page),
        ])
        const payload = request.postDataJSON().params
        assert.deepEqual([...payload.permission_keys].sort(), changed)
        assert.deepEqual(payload.data_scopes, [
          { resource_type: 'warehouse', mode: 'ALL', resource_ids: [] },
        ])
        await page
          .getByText('岗位设置已更新，相关账号刷新后生效', { exact: true })
          .waitFor()
        await page.waitForFunction(
          () =>
            !document
              .querySelector('.erp-role-center-save-status')
              .textContent.includes('未保存')
        )
        assert(await fullscreen.isVisible())
        assert.deepEqual(await readSelection(page), changed)
        assert.equal(await save.isDisabled(), true)

        await exit.click()
        await fullscreen.waitFor({ state: 'hidden' })
        await page.getByRole('tab', { name: '岗位导航', exact: true }).click()
        assert.equal(
          await page
            .locator('.erp-role-center-sidebar')
            .evaluate((node) => node.inert),
          false
        )
        assert.equal(
          await page.evaluate(() => document.body.style.overflow),
          ''
        )
        await page.getByRole('tab', { name: '岗位设置', exact: true }).click()
        await selectReadOnlyRole(page)
        await page
          .getByRole('button', { name: '专注查看', exact: true })
          .click()
        assert.equal(await save.isDisabled(), true)
        assert.equal(
          await page
            .locator('.erp-permission-row input:not(:disabled)')
            .count(),
          0
        )
        await exit.click()
      },
    })),

    ...[
      {
        name: 'permission-center-matrix-desktop',
        viewport: { width: 1440, height: 1000 },
        themeMode: 'light',
      },
      {
        name: 'permission-center-matrix-mobile-dark',
        viewport: { width: 390, height: 844 },
        themeMode: 'dark',
      },
      {
        name: 'permission-center-matrix-short-desktop',
        viewport: { width: 1280, height: 720 },
        themeMode: 'light',
      },
      {
        name: 'permission-center-matrix-compact-desktop-dark',
        viewport: { width: 1024, height: 640 },
        themeMode: 'dark',
      },
    ].map((variant) => ({
      ...variant,
      path: '/erp/system/permissions',
      auth: 'admin',
      verify: async (page) => {
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '财务' })
          .click()
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        const matrix = page.getByRole('table', { name: '岗位功能权限' })
        await matrix.waitFor()
        if (variant.viewport.width > 800) {
          const tableHeight = await page
            .locator('.erp-role-policy')
            .evaluate((node) => node.clientHeight)
          assert(tableHeight >= 220, `权限表被压缩到 ${tableHeight}px`)
          const readScrollGeometry = () =>
            page.locator('.erp-role-policy').evaluate((table) => {
              const scrollOwners = []
              for (let node = table; node; node = node.parentElement) {
                if (
                  /auto|scroll/.test(getComputedStyle(node).overflowY) &&
                  node.scrollHeight > node.clientHeight + 1
                ) {
                  scrollOwners.push(node.className)
                }
              }
              const box = (selector) =>
                document
                  .querySelector(selector)
                  .getBoundingClientRect()
                  .toJSON()
              return {
                scrollOwners,
                tableTop: table.scrollTop,
                outerTop:
                  document.querySelector('.erp-admin-content').scrollTop,
                save: box('.erp-role-center-actions'),
                search: box('.erp-permission-checklist-toolbar'),
                workspace: box('.erp-role-settings-workspace'),
                viewport: innerHeight,
              }
            })
          const beforeScroll = await readScrollGeometry()
          assert.equal(
            beforeScroll.scrollOwners.length,
            1,
            JSON.stringify(beforeScroll)
          )
          assert(
            beforeScroll.scrollOwners[0].includes('erp-role-policy')
          )
          await page.locator('.erp-role-policy').evaluate((table) => {
            table.scrollTop = table.scrollHeight
          })
          await page.locator('.erp-role-policy').hover()
          await page.mouse.wheel(0, 600)
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              )
          )
          const afterScroll = await readScrollGeometry()
          assert(afterScroll.tableTop > 0, JSON.stringify(afterScroll))
          assert.equal(afterScroll.outerTop, 0, JSON.stringify(afterScroll))
          assert.equal(afterScroll.save.y, beforeScroll.save.y)
          assert.equal(afterScroll.search.y, beforeScroll.search.y, '矩阵滚动时搜索、筛选和保存均保持可见')
          assert(
            afterScroll.workspace.bottom <= afterScroll.viewport,
            JSON.stringify(afterScroll)
          )
          await page.locator('.erp-role-policy').evaluate((table) => {
            table.scrollTop = 0
          })
        } else {
          const scrollOwners = await page
            .locator('.erp-role-policy')
            .evaluate((table) => {
              const owners = []
              for (let node = table; node; node = node.parentElement) {
                if (
                  /auto|scroll/.test(getComputedStyle(node).overflowY) &&
                  node.scrollHeight > node.clientHeight + 1
                ) {
                  owners.push(node.className)
                }
              }
              return owners
            })
          assert.equal(scrollOwners.length, 1, JSON.stringify(scrollOwners))
          assert(
            scrollOwners[0].includes('erp-admin-content'),
            JSON.stringify(scrollOwners)
          )
        }
        const auxiliaryButtons = await page
          .locator('.erp-role-center-tools .ant-btn')
          .evaluateAll((buttons) =>
            buttons.map((button) => ({
              label: button.textContent,
              border: getComputedStyle(button).borderTopStyle,
              borderWidth: parseFloat(getComputedStyle(button).borderTopWidth),
              icon: Boolean(button.querySelector('.anticon')),
            }))
          )
        assert.equal(auxiliaryButtons.length, 3)
        assert(
          auxiliaryButtons.every(
            (button) =>
              button.border === 'solid' &&
              button.borderWidth >= 1 &&
              button.icon
          ),
          JSON.stringify(auxiliaryButtons)
        )
        assert.equal(
          await page.getByRole('combobox', { name: '仓库范围模式' }).count(),
          0,
          '仓库范围默认不应常驻页面'
        )
        assert.equal(
          await page.getByRole('group', { name: '岗位页面入口' }).count(),
          0,
          '岗位设置底部不再重复显示页面访问与岗位导航入口'
        )
        const inputs = await page
          .locator('.erp-permission-row [data-permission-key]')
          .evaluateAll((items) =>
            items.map((item) => item.dataset.permissionKey)
          )
        assert.equal(
          new Set(inputs).size,
          inputs.length,
          '每项权限只能渲染一个控件'
        )
        const invoice = page.locator('.erp-permission-matrix__row').filter({
          has: page.getByRole('rowheader', { name: '发票', exact: true }),
        })
        assert.equal(await invoice.count(), 1)
        assert.equal(
          await invoice
            .getByRole('checkbox', { name: '查看发票', exact: true })
            .count(),
          1
        )
        assert.equal(
          await invoice
            .getByRole('checkbox', { name: '确认发票', exact: true })
            .count(),
          1
        )
        assert.equal(
          await invoice.locator('td[data-label="新建"] input').count(),
          0
        )
        assert.equal(
          await invoice
            .locator('td[data-label="新建"]')
            .getAttribute('data-empty'),
          'true'
        )
        const before = await readSelection(page)
        const search = page.getByRole('textbox', { name: '搜索功能或页面' })
        await search.fill('处理对账')
        await search.press('Enter')
        assert.equal(
          await page.locator('.erp-permission-matrix__row > th').innerText(),
          '对账'
        )
        assert.equal(
          await page
            .locator('.erp-permission-matrix__row td[data-label="查看"]')
            .getAttribute('data-filtered'),
          'true'
        )
        const target = page.getByRole('checkbox', {
          name: '处理对账',
          exact: true,
        })
        assert.equal(await target.isChecked(), true)
        assert.equal(await target.isEnabled(), true, '预设业务功能可调整')
        const targetKey = await target.evaluate((input) => input.closest('.erp-permission-row').querySelector('[data-permission-key]').dataset.permissionKey)
        assert.equal(targetKey, 'finance.reconciliation.confirm')
        await target.uncheck()
        const changed = before.filter((key) => key !== targetKey)
        await page.getByText('有未保存调整', { exact: true }).waitFor()
        await search.fill('')
        await search.press('Enter')
        assert.deepEqual(
          await readSelection(page),
          changed,
          '筛选后的单项勾选必须保留所有隐藏权限'
        )
        const request = page.waitForRequest(
          (req) =>
            req.url().includes('/rpc/admin') &&
            req.postDataJSON()?.method === 'set_role_settings'
        )
        await page
          .getByRole('button', { name: '保存岗位设置', exact: true })
          .click()
        const review = page.getByRole('dialog', { name: /本次岗位调整/ })
        const removal = review.getByRole('listitem').filter({ hasText: '处理对账' })
        await removal.getByText('撤销', { exact: true }).waitFor()
        await removal.getByRole('button', { name: '还原：处理对账' }).waitFor()
        await review.getByText('全部仓库（未变）').waitFor()
        await assertNoHorizontalOverflow(page, `${variant.name}-review`)
        await confirmRoleSettings(page)
        const payload = (await request).postDataJSON().params
        assert.deepEqual([...payload.permission_keys].sort(), changed)
        await page
          .getByText('岗位设置已更新，相关账号刷新后生效', { exact: true })
          .waitFor()
        await page.waitForFunction(
          () =>
            document.querySelectorAll('.erp-permission-row__change').length ===
            0
        )
        assert.deepEqual(
          await readSelection(page),
          changed,
          '保存读回应保留本次结果'
        )
        assert.deepEqual(
          payload.data_scopes,
          [{ resource_type: 'warehouse', mode: 'ALL', resource_ids: [] }],
          '只保存功能权限应保留原仓库范围'
        )
        const scopeTrigger = page.getByRole('button', {
          name: '配置数据范围',
          exact: true,
        })
        const scopeDialog = page.getByRole('dialog', {
          name: '数据范围 · 财务',
          exact: true,
        })
        const closeScope = async () => {
          await scopeDialog
            .locator('.ant-modal-footer')
            .getByRole('button', { name: '关闭', exact: true })
            .click()
          await scopeDialog.waitFor({ state: 'hidden' })
        }
        const chooseScopeMode = async (label) => {
          await scopeDialog
            .locator('.erp-role-scope-mode .ant-select-selector')
            .click()
          await page
            .locator('.ant-select-dropdown:visible')
            .getByText(label, { exact: true })
            .click()
        }
        const saveScope = async (mode, ids) => {
          const savedRequest = page.waitForRequest(
            (req) =>
              req.url().includes('/rpc/admin') &&
              req.postDataJSON()?.method === 'set_role_settings'
          )
          await page
            .getByRole('button', { name: '保存岗位设置', exact: true })
            .click()
          await confirmRoleSettings(page)
          const { params } = (await savedRequest).postDataJSON()
          assert.deepEqual(params.data_scopes, [
            { resource_type: 'warehouse', mode, resource_ids: ids },
          ])
          assert.deepEqual(
            [...params.permission_keys].sort(),
            changed,
            '调整范围不得覆盖功能权限'
          )
          await page.getByText('当前设置已保存', { exact: true }).waitFor()
        }
        await scopeTrigger.click()
        await scopeDialog.getByText('全部仓库', { exact: true }).waitFor()
        await chooseScopeMode('指定仓库')
        await scopeDialog
          .getByRole('alert')
          .getByText('请选择至少一个允许的仓库', { exact: true })
          .waitFor()
        const allowedWarehouses = scopeDialog.getByRole('combobox', {
          name: '允许的仓库',
          exact: true,
        })
        await scopeDialog
          .locator('.erp-role-scope-warehouses .ant-select-selector')
          .click()
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText(/原料仓/)
          .click()
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText(/成品仓/)
          .click()
        await allowedWarehouses.press('Escape')
        await page
          .locator('.ant-select-dropdown:visible')
          .waitFor({ state: 'hidden' })
        const modalGeometry = await scopeDialog.evaluate((node) => {
          const box = node.getBoundingClientRect()
          return {
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
            overflow: node.scrollWidth - node.clientWidth,
            width: innerWidth,
            height: innerHeight,
          }
        })
        assert(
          modalGeometry.left >= 0 &&
            modalGeometry.right <= modalGeometry.width + 1 &&
            modalGeometry.top >= 0 &&
            modalGeometry.bottom <= modalGeometry.height + 1 &&
            modalGeometry.overflow <= 1,
          JSON.stringify(modalGeometry)
        )
        await page.screenshot({
          path: `output/playwright/style-l1/warehouse-scope-${variant.name}.png`,
        })
        await closeScope()
        await page.waitForFunction(
          () => document.activeElement?.textContent?.trim() === '配置数据范围'
        )
        await scopeTrigger.click()
        await scopeDialog.getByText('指定仓库', { exact: true }).waitFor()
        await scopeDialog
          .locator('.ant-select-selection-item')
          .filter({ hasText: '原料仓' })
          .waitFor()
        await scopeDialog
          .locator('.ant-select-selection-item')
          .filter({ hasText: '成品仓' })
          .waitFor()
        assert.equal(
          await scopeDialog
            .locator('.ant-select-selection-item')
            .filter({ hasText: /原料仓|成品仓/ })
            .count(),
          2,
          '关闭并重新打开应保留仓库草稿'
        )
        await scopeDialog
          .locator('.ant-modal-footer')
          .getByRole('button', { name: '关闭', exact: true })
          .focus()
        await page.keyboard.press('Escape')
        await scopeDialog.waitFor({ state: 'hidden' })
        if (variant.name === 'permission-center-matrix-desktop') {
          const failSave = async (route) => {
            const body = route.request().postDataJSON()
            if (body?.method !== 'set_role_settings') return route.fallback()
            await route.fulfill({
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: body.id,
                result: { code: 50000, message: 'temporary failure', data: {} },
              }),
            })
          }
          await page.route('**/rpc/admin', failSave)
          await page
            .getByRole('button', { name: '保存岗位设置', exact: true })
            .click()
          await review.getByText('仅调整仓库范围，功能权限未变').waitFor()
          assert.equal(await review.getByRole('button', { name: '全部还原' }).count(), 0)
          await review.getByText('已保存', { exact: true }).waitFor()
          await review.getByText('调整后', { exact: true }).waitFor()
          await review.getByText(/原料仓.*成品仓|成品仓.*原料仓/).waitFor()
          await review.getByRole('button', { name: '还原仓库范围' }).waitFor()
          await confirmRoleSettings(page)
          await page.locator('.ant-message-error').last().waitFor()
          await page.getByRole('dialog', { name: /本次岗位调整/ })
            .getByRole('button', { name: '继续编辑' }).click()
          await page.getByText('有未保存调整', { exact: true }).waitFor()
          await scopeTrigger.click()
          await scopeDialog.getByText('指定仓库', { exact: true }).waitFor()
          await scopeDialog
            .locator('.ant-select-selection-item')
            .filter({ hasText: '原料仓' })
            .waitFor()
          await scopeDialog
            .locator('.ant-select-selection-item')
            .filter({ hasText: '成品仓' })
            .waitFor()
          assert.equal(
            await scopeDialog
              .locator('.ant-select-selection-item')
              .filter({ hasText: /原料仓|成品仓/ })
              .count(),
            2,
            '保存失败应保留仓库草稿'
          )
          await closeScope()
          await page.unroute('**/rpc/admin', failSave)
        }
        await saveScope('ASSIGNED', [1, 2])
        await scopeTrigger.click()
        await scopeDialog.getByText('指定仓库', { exact: true }).waitFor()
        await scopeDialog
          .locator('.ant-select-selection-item')
          .filter({ hasText: '原料仓' })
          .waitFor()
        await scopeDialog
          .locator('.ant-select-selection-item')
          .filter({ hasText: '成品仓' })
          .waitFor()
        assert.equal(
          await scopeDialog
            .locator('.ant-select-selection-item')
            .filter({ hasText: /原料仓|成品仓/ })
            .count(),
          2,
          '保存读回应保留指定仓库'
        )
        await chooseScopeMode('不允许查看')
        assert.equal(await allowedWarehouses.count(), 0)
        await closeScope()
        await saveScope('NONE', [])
        await scopeTrigger.click()
        await scopeDialog.getByText('不允许查看', { exact: true }).waitFor()
        await chooseScopeMode('指定仓库')
        assert.equal(
          await scopeDialog
            .locator('.erp-role-scope-warehouses .ant-select-selection-item')
            .count(),
          0,
          '范围切换应清空旧仓库'
        )
        await closeScope()
        await page.getByText('请配置允许的仓库', { exact: true }).waitFor()
        assert.equal(
          await page
            .getByRole('button', { name: '保存岗位设置', exact: true })
            .isEnabled(),
          false
        )
        await scopeTrigger.click()
        await chooseScopeMode('全部仓库')
        await closeScope()
        await saveScope('ALL', [])
        await search.fill('财务')
        await search.press('Enter')
        const geometry = await matrix.evaluate((table) => {
          const rows = [
            ...table.querySelectorAll('.erp-permission-matrix__row'),
          ]
          const boxes = rows.map((row) => ({
            box: row.getBoundingClientRect().toJSON(),
            scroll: row.scrollWidth,
            width: row.clientWidth,
          }))
          return {
            alignment: [
              ...table.querySelectorAll(
                '.erp-permission-matrix__row td:not(:last-child) input'
              ),
            ].map((input) => {
              const cell = input.closest('td').getBoundingClientRect()
              const box = input.getBoundingClientRect()
              return Math.abs(box.x + box.width / 2 - cell.x - cell.width / 2)
            }),
            columns: table.querySelectorAll('thead th').length,
            boxes,
            display: getComputedStyle(rows[0]).display,
          }
        })
        assert.equal(geometry.columns, 5)
        if (variant.viewport.width >= 800) {
          assert(
            geometry.alignment.every((offset) => offset < 1),
            JSON.stringify(geometry)
          )
        }
        assert.equal(
          geometry.display,
          variant.viewport.width < 800 ? 'grid' : 'table-row'
        )
        assert(
          geometry.boxes.every((row) => row.scroll <= row.width + 1),
          JSON.stringify(geometry)
        )
        await assertNoHorizontalOverflow(page, variant.name)
      },
    })),
    {
      name: 'permission-center-unified-interactions',
      path: '/erp/system/permissions?role=admin',
      auth: 'admin',
      adminProfile: pmcAdmin,
      viewport: { width: 1440, height: 1000 },
      verify: async (page) => {
        await page.locator('.erp-role-template-card[aria-pressed="true"]').filter({ hasText: '老板' }).waitFor()
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '财务' })
          .click()
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        const search = page.getByRole('textbox', { name: '搜索功能或页面' })
        await search.waitFor()
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-unified-roles.png',
        })
        const geometry = await page.evaluate(() => {
          const box = (selector) => {
            const node = document.querySelector(selector)
            const rect = node.getBoundingClientRect()
            return {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              bottom: rect.bottom,
              right: rect.right,
              columns: getComputedStyle(node).gridTemplateColumns,
            }
          }
          return {
            pageHeader: box('.erp-business-page-header-card'),
            operations: box('.erp-permission-section--roles'),
            content: box('.erp-role-center-content'),
            pageGap: parseFloat(getComputedStyle(document.querySelector('.erp-role-center-layout')).getPropertyValue('--erp-page-gap')),
            toolbar: box('.erp-permission-checklist-toolbar'),
            tools: box('.erp-role-center-tools'),
            head: box('.erp-role-center-detail__head'),
            sidebar: box('.erp-role-center-sidebar'),
            domains: box('.erp-permission-directory'),
            groups: box('.erp-permission-checklist'),
            matrix: box('.erp-permission-matrix'),
            matrixColumns: document.querySelectorAll(
              '.erp-permission-matrix thead th'
            ).length,
            workspace: box('.erp-role-settings-workspace'),
            viewport: innerHeight,
            outerHeight: document.documentElement.scrollHeight,
          }
        })
        assert(
          Math.abs(geometry.sidebar.width - 160) <= 1 &&
            Math.abs(geometry.domains.width - 176) <= 1 &&
            Math.abs(geometry.domains.x + geometry.domains.width - geometry.matrix.x) <= 1,
          JSON.stringify(geometry)
        )
        assert.equal(geometry.matrixColumns, 5)
        assert(geometry.matrix.width <= geometry.groups.width + 1)
        assert(
          geometry.tools.y >= geometry.head.y &&
            geometry.tools.bottom <= geometry.head.bottom &&
            geometry.toolbar.y >= geometry.head.bottom &&
            geometry.pageGap > 0 &&
            Math.abs(geometry.operations.y - geometry.pageHeader.bottom - geometry.pageGap) <= 1 &&
            Math.abs(geometry.content.y - geometry.operations.bottom - geometry.pageGap) <= 1 &&
            Math.abs(geometry.sidebar.y - geometry.content.y) <= 1 &&
            Math.abs(geometry.operations.x - geometry.sidebar.x) <= 1 &&
            Math.abs(geometry.operations.right - geometry.content.right) <= 1 &&
            Math.abs(geometry.toolbar.bottom - geometry.operations.bottom) <= 1 &&
            Math.abs(geometry.groups.y - geometry.content.y) <= 1 &&
            geometry.workspace.bottom <= geometry.viewport,
          JSON.stringify(geometry)
        )
        assert.equal(await page.locator('.erp-role-policy-tabs').count(), 0)
        assert.equal(
          await page
            .getByRole('tablist', { name: '权限管理', exact: true })
            .getByRole('tab')
            .count(),
          4
        )
        const groupGeometry = await page
          .locator('.erp-permission-checklist__section')
          .evaluateAll((groups) =>
            groups.map((group) => group.getBoundingClientRect().toJSON())
          )
        for (let i = 1; i < groupGeometry.length; i++) {
          assert(
            groupGeometry[i].top >= groupGeometry[i - 1].bottom - 1,
            JSON.stringify(groupGeometry)
          )
        }
        const before = await readSelection(page)
        await search.fill('没有这样的功能')
        await search.press('Enter')
        await page
          .getByText('没有匹配的功能，请调整搜索或筛选条件', {
            exact: true,
          })
          .waitFor()
        await search.fill('处理对账')
        await search.press('Enter')
        const matchingKeys = await page
          .locator('.erp-permission-row [data-permission-key]')
          .evaluateAll((rows) => rows.map((row) => row.dataset.permissionKey))
        assert(matchingKeys.length > 0 && matchingKeys.length < 5)
        const clear = page
          .locator('.erp-permission-checklist__section')
          .getByRole('button', { name: '清空结果', exact: true })
        assert.equal(await clear.isEnabled(), true, '筛选结果中的预设功能允许清空')
        await clear.click()
        await search.fill('')
        await search.press('Enter')
        const cleared = before.filter((key) => !matchingKeys.includes(key))
        assert.deepEqual(await readSelection(page), cleared, '清空当前结果保留隐藏功能')
        await page.getByRole('checkbox', { name: PermissionLabel[PermissionCode.ERP_BUSINESS_DASHBOARD_READ], exact: true }).uncheck()
        const expected = cleared.filter((key) => key !== 'erp.business_dashboard.read')
        assert.deepEqual(await readSelection(page), expected, '单项调整保留其余功能')
        assert.ok(await page.locator('.erp-permission-row:visible').count() > 0)
        await page.locator('[data-permission-module="finance"] .erp-permission-row').first().waitFor()
        await page.getByRole('tab', { name: /岗位导航/ }).click()
        assert.equal(await page.getByRole('dialog').count(), 0)
        assert.equal(
          await page
            .getByRole('button', { name: '保存岗位设置', exact: true })
            .isEnabled(),
          true
        )
        await page.getByRole('tab', { name: /岗位设置/ }).click()
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        assert.deepEqual(
          await readSelection(page),
          expected,
          '岗位与岗位导航切换必须保留同一份草稿'
        )
        await page.getByRole('tab', { name: /员工账号/ }).click()
        const confirm = page.getByRole('dialog').filter({ hasText: '未保存' })
        await confirm.waitFor()
        await confirm.getByRole('button', { name: /继续/ }).click()
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        await page.getByRole('textbox', { name: '搜索功能或页面' }).waitFor()
        await page.getByRole('tab', { name: /员工账号/ }).click()
        await page
          .getByRole('button', { name: '放弃修改', exact: true })
          .click()
        await page.getByRole('textbox', { name: '搜索员工账号' }).waitFor()
        await observeSlidingNav(page, '.erp-permission-tabs', 0)
        await page.getByRole('table', { name: '岗位功能权限', exact: true }).waitFor()
        await page.getByRole('textbox', { name: '搜索功能或页面' }).waitFor()
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await observeSlidingNav(page, '.erp-permission-tabs', 1, {
          reduced: true,
        })
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        await assertNoHorizontalOverflow(
          page,
          'permission-center-unified-interactions'
        )
        await page.screenshot({
          path: 'output/playwright/style-l1/permission-center-unified-accounts.png',
        })
        await page.getByRole('tab', { name: /岗位设置/ }).click()
        await page.setViewportSize({ width: 1280, height: 480 })
        const sidebar = page.locator('.erp-role-center-sidebar')
        const top = await sidebar.evaluate((node) => node.getBoundingClientRect().top)
        await selectReadOnlyRole(page)
        const layout = await sidebar.evaluate((node) => ({
          top: node.getBoundingClientRect().top,
          scrollable: node.scrollHeight > node.clientHeight,
          contained: [...node.querySelectorAll('.erp-role-template-card')].every((card) =>
            card.querySelector('.erp-role-template-card__meta').getBoundingClientRect().bottom <=
              card.getBoundingClientRect().bottom + 1),
        }))
        assert.deepEqual(layout, { top, scrollable: true, contained: true })
        for (const name of ['岗位导航', '岗位设置']) {
          await page.getByRole('tab', { name, exact: true }).click()
          const current = sidebar.locator('[aria-pressed="true"]')
          assert.match(await current.innerText(), /PMC/)
          assert.ok(await current.evaluate((item) => {
            const list = item.parentElement
            const box = item.getBoundingClientRect()
            return box.top >= list.querySelector('.erp-directory-header').getBoundingClientRect().bottom &&
              box.bottom <= list.getBoundingClientRect().bottom
          }), `${name} 应完整显示选中的末行岗位`)
        }
        await page.setViewportSize({ width: 1440, height: 1000 })
        const reason = page.getByRole('button', { name: '只读原因与菜单操作说明' })
        await reason.click()
        await page.getByText(/当前登录账号正在使用该岗位/).waitFor()
        await reason.press('Escape')
        await page
          .getByRole('button', { name: '配置数据范围', exact: true })
          .click()
        const readOnlyScope = page.getByRole('dialog', { name: /数据范围/ })
        assert.equal(
          await readOnlyScope
            .getByRole('combobox', { name: '仓库范围模式' })
            .isDisabled(),
          true
        )
        await readOnlyScope
          .locator('.ant-modal-footer')
          .getByRole('button', { name: '关闭', exact: true })
          .click()
        await readOnlyScope.waitFor({ state: 'hidden' })
        assert.equal(
          await page
            .getByRole('button', { name: '保存岗位设置', exact: true })
            .isEnabled(),
          false
        )
        assert.equal(
          await page
            .locator('.erp-permission-row input:not(:disabled)')
            .count(),
          0
        )
      },
    },
  ]
}
