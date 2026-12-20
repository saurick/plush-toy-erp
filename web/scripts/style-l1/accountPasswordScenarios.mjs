import assert from 'node:assert/strict'
import path from 'node:path'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import {
  assertVisibleAffixInputIsolation,
  assertVisibleInputFocusRingNotClipped,
} from './inputControlAssertions.mjs'
import {
  assertControlStyleSurvivesVisits,
  assertInactivePrintStylesDoNotHideApp,
  navigateWithinApp,
} from './styleIsolationAssertions.mjs'

const mobileActions = ['mobile.sales.access', 'workflow.task.read']

async function reply(route, body, result) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result }),
  })
}

export function createAccountPasswordScenarios({
  expectText,
  assertNoHorizontalOverflow,
  outputDir,
  customerRuntimeEffectiveSession,
}) {
  return [
    ...[
      { mobile: false, themeMode: 'light', name: 'account-password-desktop' },
      {
        mobile: false,
        themeMode: 'dark',
        name: 'account-password-desktop-dark',
      },
      { mobile: true, themeMode: 'dark', name: 'account-password-mobile-dark' },
    ].map(({ mobile, themeMode, name }) => ({
      name,
      path: mobile ? '/m/sales/tasks' : '/erp/system/permissions',
      auth: 'admin',
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      themeMode,
      effectiveSession: customerRuntimeEffectiveSession,
      ...(mobile
        ? {
            customerKey: 'yoyoosun',
            adminProfile: {
              is_super_admin: false,
              display_name: '密码验证业务员工',
              roles: [{ role_key: 'sales', name: '业务' }],
              permissions: mobileActions,
              menus: [],
            },
            effectiveSession: {
              configRevision: 'style-l1-account-password',
              configHash: 'style-l1-account-password-hash',
              customer: { key: 'yoyoosun', name: '永绅' },
              pages: [],
              actions: mobileActions,
              workflow_visible_owner_role_keys_by_capability: {
                'workflow.task.read': ['sales'],
              },
              fieldPolicies: {},
              workPools: [],
              source: 'active_customer_config_revision',
            },
          }
        : {}),
      verify: async (page) => {
        const calls = []
        let releaseSuccess
        await page.route('**/rpc/admin', async (route) => {
          const body = route.request().postDataJSON()
          if (body.method !== 'change_password') return route.fallback()
          calls.push(body.params)
          assert.deepEqual(Object.keys(body.params).sort(), [
            'new_password',
            'old_password',
          ])
          if (body.params.old_password === 'wrong-password') {
            return reply(route, body, {
              code: RpcErrorCode.AUTH_INVALID_PASSWORD,
              message: '密码错误',
            })
          }
          if (body.params.old_password === 'uncertain-password') {
            return reply(route, body, undefined)
          }
          await new Promise((resolve) => {
            releaseSuccess = resolve
          })
          return reply(route, body, {
            code: 0,
            message: '密码已修改，请重新登录',
          })
        })
        const openPassword = async () => {
          if (mobile) {
            await page.getByTestId('mobile-role-nav-mine').click()
            await page
              .getByRole('button', { name: '修改密码', exact: true })
              .click()
          } else {
            await page.getByRole('button', { name: /^账号菜单：/u }).click()
            await page.getByRole('menuitem', { name: /修改密码/u }).click()
          }
        }
        await openPassword()
        const dialog = page.getByRole(mobile ? 'region' : 'dialog', {
          name: '修改密码',
          exact: true,
        })
        const oldPassword = dialog.getByLabel('旧密码', { exact: true })
        const newPassword = dialog.getByLabel('新密码', { exact: true })
        assert.equal(await newPassword.getAttribute('data-bwignore'), null)
        const confirmation = dialog.getByLabel('确认新密码', { exact: true })
        const submit = dialog.getByRole('button', { name: '修改并重新登录' })
        const assertInputStyle = async (state) => {
          assert.equal(
            await assertVisibleAffixInputIsolation(page, `${name}/${state}`, {
              rootSelector: mobile ? '.mobile-password-form' : '.erp-account-password-modal',
            }),
            3,
            '必须检查弹窗中三个真实密码输入框'
          )
        }
        if (!mobile) {
          await assertControlStyleSurvivesVisits(page, {
            input: oldPassword,
            label: name,
            close: async () => {
              await dialog.getByRole('button', { name: /取\s*消/u }).click()
              await dialog.waitFor({ state: 'hidden' })
            },
            reopen: async () => {
              await navigateWithinApp(
                page,
                '/erp/system/permissions',
                page.getByRole('button', { name: /^账号菜单：/u })
              )
              await openPassword()
              await oldPassword.waitFor({ state: 'visible' })
              await assertInactivePrintStylesDoNotHideApp(page)
            },
            visits: [
              async () => {
                await navigateWithinApp(
                  page,
                  '/erp/purchase/material-bom',
                  page.getByText('BOM-STYLE-DRAFT', { exact: true })
                )
                await page
                  .getByText('BOM-STYLE-DRAFT', { exact: true })
                  .dblclick()
                await page
                  .locator('.erp-bom-material-group')
                  .first()
                  .waitFor({ state: 'visible' })
                const editor = page.locator('.erp-bom-editor:visible')
                const origin = await page.evaluate(() => performance.timeOrigin)
                await editor.getByRole('button', { name: '返回列表', exact: true }).click()
                await editor.waitFor({ state: 'hidden' })
                assert.equal(await page.evaluate(() => performance.timeOrigin), origin, '返回列表保留 BOM 样式')
              },
            ],
          })
        }
        if (mobile) assert.equal(await page.getByTestId('mobile-role-bottom-nav').isVisible(), false)
        await oldPassword.hover()
        await assertInputStyle('hover')
        for (const input of [oldPassword, newPassword, confirmation]) {
          await input.focus()
          await assertInputStyle('empty-focused')
        }
        await assertVisibleInputFocusRingNotClipped(page, `${name}/empty`)
        await oldPassword.focus()
        await dialog.evaluate(async (node) => {
          await Promise.all(
            node
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished.catch(() => {}))
          )
        })
        await page.screenshot({
          path: path.join(outputDir, `${name}-empty-focused.png`),
          caret: 'initial',
        })
        const visibility = dialog.locator('.ant-input-password-icon').first()
        await visibility.click()
        assert.equal(await oldPassword.getAttribute('type'), 'text')
        await oldPassword.focus()
        await assertInputStyle('visible-empty-focused')
        await visibility.click()
        await oldPassword.fill('draft-password')
        await assertInputStyle('filled')
        await oldPassword.fill('')
        await assertInputStyle('cleared-focused')
        await oldPassword.fill('draft-password')
        await dialog.getByRole('button', { name: mobile ? '返回我的' : /取\s*消/u }).click()
        await dialog.waitFor({ state: 'hidden' })
        await openPassword()
        await oldPassword.focus()
        await assertInputStyle('reopened-empty-focused')
        assert.equal(
          await oldPassword.inputValue(),
          '',
          '关闭后不能保留密码草稿'
        )
        await oldPassword.fill('wrong-password')
        await newPassword.fill('new-password')
        await confirmation.fill('different-password')
        await submit.click()
        await expectText(dialog, '两次输入的新密码不一致')
        assert.equal(calls.length, 0, '确认密码不一致时不能发请求')
        await confirmation.fill('new-password')
        await submit.click()
        await expectText(dialog, '旧密码不正确')
        await oldPassword.focus()
        await assertInputStyle('error-focused')
        assert.equal(await newPassword.inputValue(), 'new-password')
        assert.equal(calls.length, 1)
        await oldPassword.fill('uncertain-password')
        await submit.click()
        await expectText(dialog, '未能确认密码是否修改成功')
        assert.equal(calls.length, 2, '未知结果不能自动重试')
        await oldPassword.fill('old-password')
        await submit.click()
        await dialog.locator('.ant-btn-loading').waitFor({ state: 'visible' })
        assert.equal(
          await dialog.getByRole('button', { name: mobile ? '返回我的' : /取\s*消/u }).isDisabled(),
          true
        )
        assert.equal(await oldPassword.isDisabled(), true)
        await assertInputStyle('disabled')
        await page.keyboard.press('Escape')
        assert.equal(await dialog.isVisible(), true, '保存中不能关闭弹窗')
        if (mobile) {
          await page.goBack()
          await page.waitForFunction(() => window.history.state?.mobileMine?.view === 'password')
          assert.equal(await dialog.isVisible(), true, '提交中浏览器返回不丢失处理结果')
        }
        assert.equal(calls.length, 3)
        const box = await dialog.boundingBox()
        const viewport = page.viewportSize()
        assert(
          box &&
            box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= viewport.width + 1 &&
            box.y + box.height <= viewport.height + 1,
          '改密弹窗必须完整显示'
        )
        await assertNoHorizontalOverflow(
          page,
          mobile ? 'password-mobile' : 'password-desktop'
        )
        await page.screenshot({
          path: path.join(
            outputDir,
            mobile
              ? 'password-mobile-dialog.png'
              : 'password-desktop-dialog.png'
          ),
        })
        assert.equal(typeof releaseSuccess, 'function')
        releaseSuccess()
        await page.waitForURL('**/admin-login')
        if (mobile) {
          assert.equal(await page.evaluate(() => window.history.state?.usr?.from?.pathname), '/m/sales/tasks', '改密重新登录后继续使用手机版')
        }
        assert.equal(
          await page.evaluate(() => localStorage.getItem('admin_access_token')),
          null
        )
        await expectText(page, '密码已修改，请使用新密码重新登录')
      },
    })),
    ...[true, false].map((superAdmin) => ({
      deviceScaleFactor: 2,
      themeMode: superAdmin ? 'light' : 'dark',
      name: superAdmin
        ? 'account-password-default-reset-super'
        : 'account-password-default-reset-manager',
      path: '/erp/system/permissions',
      auth: 'admin',
      viewport: { width: 1440, height: 900 },
      adminProfile: {
        is_super_admin: superAdmin,
        roles: [{ role_key: 'admin', name: '系统管理员', role_type: 'system' }],
        permissions: [
          'system.user.read',
          'system.user.update',
          'system.role.read',
          'system.permission.read',
        ],
        menus: [
          {
            key: 'permission-center',
            label: '权限管理',
            path: '/erp/system/permissions',
            required_any: ['system.user.read', 'system.role.read'],
            required_all: [],
          },
        ],
      },
      verify: async (page) => {
        const calls = []
        let release
        const pendingReset = new Promise((resolve) => { release = resolve })
        let demo = false
        let expected = ''
        await page.route('**/rpc/admin', async (route) => {
          const body = route.request().postDataJSON()
          if (demo && body.method === 'list') {
            const employee = {
              id: 12,
              username: 'demo_finance_purchase',
              display_name: '演示财务兼采购',
              account_status: 'active',
              is_super_admin: false,
              roles: [],
            }
            return reply(route, body, { code: 0, data: { admins: [employee] } })
          }
          if (!['reset_password', 'reset_temporary_password'].includes(body.method)) {
            return route.fallback()
          }
          calls.push({
            method: body.method,
            id: body.params.id,
            keys: Object.keys(body.params).sort(),
            matches: Boolean(expected) && expected === body.params.password,
          })
          if (calls.length === 1) {
            return reply(route, body, { code: RpcErrorCode.INTERNAL, message: 'Internal' })
          }
          if (calls.length === 2) await pendingReset
          return reply(route, body, { code: 0, message: '密码已重置' })
        })
        await page.evaluate(() => {
          let denied = true
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async (text) => {
              if (denied) {
                denied = false
                throw new Error('copy denied')
              }
              const field = document.querySelector('input[readonly][autocomplete="new-password"]')
              window.passwordCopyMatches = Boolean(field && field.value === text)
            } },
          })
        })
        const accountTab = page.getByRole('tab', { name: /员工账号/u })
        try {
          await accountTab.waitFor({ state: 'visible', timeout: 10_000 })
        } catch (error) {
          await page.screenshot({
            path: path.join(outputDir, 'password-account-entry-failure.png'),
          })
          throw new Error(
            `${error.message}\n${page.url()}\n${(await page.locator('body').innerText()).slice(0, 1600)}`
          )
        }
        await accountTab.click()
        const openReset = async () => {
          await page.getByRole('group', { name: '当前记录操作', exact: true })
            .getByRole('button', { name: '重置密码', exact: true }).click()
        }
        await page.getByRole('row', { name: /assistant-admin/u }).click()
        await openReset()
        const dialog = page.getByRole('dialog', { name: '重置密码', exact: true })
        const input = dialog.getByLabel('新密码', { exact: true })
        const confirm = dialog.getByRole('button', { name: '确认重置' })
        const generate = dialog.getByRole('button', { name: '生成临时密码' })
        const preset = dialog.getByRole('button', { name: '填入 12345678' })
        const copy = page.getByRole('button', { name: '复制密码', exact: true })
        await expectText(dialog, 'assistant-admin')
        assert.equal(await input.getAttribute('data-bwignore'), 'true')
        assert.equal(await input.getAttribute('autocomplete'), 'new-password')
        assert(await confirm.isDisabled())
        assert.equal(await preset.count(), 0)
        assert.equal(await copy.count(), 0)
        await input.fill('short')
        await confirm.click()
        await expectText(dialog, '密码应为 8 到 20 位')
        assert.equal(await generate.count(), superAdmin ? 1 : 0)
        if (superAdmin) {
          await generate.click()
          const first = await input.inputValue()
          assert.ok(/^[A-Za-z0-9_-]{20}$/u.test(first))
          await dialog.locator('.ant-input-password-icon').click()
          assert.equal(await input.getAttribute('type'), 'text')
          await dialog.getByRole('button', { name: '重新生成' }).click()
          assert.equal(await input.getAttribute('type'), 'password')
          expected = await input.inputValue()
          assert.ok(first !== expected)
          await expectText(dialog, '已填入临时密码，确认后生效')
        } else {
          expected = '  manual  '
          await input.fill(expected)
        }
        assert.equal(calls.length, 0)
        await confirm.click()
        await expectText(dialog, '重置员工账号密码失败')
        assert.ok((await input.inputValue()) === expected)
        assert.equal(await copy.count(), 0)
        expected = '  edited  '
        await input.fill(expected)
        const whenSubmitted = page.waitForRequest((request) =>
          request.url().endsWith('/rpc/admin') && request.postDataJSON()?.method === 'reset_password'
        )
        await input.press('Enter')
        await whenSubmitted
        await dialog.locator('input:disabled').waitFor()
        await page.keyboard.press('Escape')
        assert(await dialog.isVisible())
        assert(await confirm.isDisabled())
        assert.equal(calls.length, 2)
        release()
        const result = page.getByRole('dialog', { name: '重置成功', exact: true })
        const receipt = result.getByLabel('新密码', { exact: true })
        await expectText(result, '所有设备已退出登录')
        assert(await receipt.evaluate((node) => node.readOnly && node.type === 'password'))
        assert.ok((await receipt.inputValue()) === expected)
        assert.equal(await page.getByRole('dialog').count(), 1)
        await waitForFiniteAnimations(page)
        await result.screenshot({ path: path.join(outputDir, superAdmin ? 'password-reset-result.png' : 'password-manager-result.png') })
        await copy.click()
        await expectText(page, '复制失败，请显示密码后手动复制')
        await copy.click()
        await expectText(page, '密码已复制')
        assert(await page.evaluate(() => window.passwordCopyMatches))
        await result.getByRole('button', { name: '完成' }).click()
        await result.waitFor({ state: 'hidden' })
        assert.equal(await copy.count(), 0)
        assert.deepEqual(calls, Array(2).fill({
          method: 'reset_password', id: 2, keys: ['id', 'password'], matches: true,
        }))
        await openReset()
        assert.equal(await input.inputValue(), '')
        await input.fill('discard-this')
        await input.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        demo = true
        await page.getByRole('button', { name: '刷新当前页' }).click()
        await page.getByRole('row', { name: /demo_finance_purchase/u }).click()
        await openReset()
        await expectText(dialog, '演示财务兼采购')
        assert.equal(await input.inputValue(), '')
        assert.equal(await preset.count(), superAdmin ? 1 : 0)
        if (superAdmin) {
          await page.getByText('当前页面数据已刷新').waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page)
          await dialog.screenshot({ path: path.join(outputDir, 'password-reset-demo.png') })
          await preset.click()
          assert.ok((await input.inputValue()) === '12345678')
          await expectText(dialog, '已填入演示密码，确认后生效')
          assert.equal(calls.length, 2)
          await page.setViewportSize({ width: 390, height: 760 })
          await waitForFiniteAnimations(page)
          await dialog.screenshot({ path: path.join(outputDir, 'password-demo-narrow.png') })
          assert(await dialog.evaluate((node) => Array.from(node.querySelectorAll('button,input')).every((el) => {
            const box = el.getBoundingClientRect()
            return box.left >= 0 && box.right <= innerWidth
          })))
          await page.setViewportSize({ width: 1440, height: 900 })
        }
        await dialog.getByRole('button', { name: '取消' }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(calls.length, 2)
        await assertNoHorizontalOverflow(page, 'default-password-reset')
      },
    })),
  ]
}
