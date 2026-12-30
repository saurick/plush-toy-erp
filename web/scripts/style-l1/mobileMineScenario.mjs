import assert from 'node:assert/strict'
import path from 'node:path'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertInViewport } from './pageLayoutViewport.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'

export function mobileMineScenario(base, outputDir) {
  const profile = {
    ...base.adminProfile,
    username: 'admin',
    display_name: '',
    roles: [],
    phone: '13800002680',
    erp_preferences: { appearance: { theme_mode: 'light', accent: 'mauve' } },
  }
  return {
    ...base,
    name: 'mobile-mine-direct',
    path: '/m/sales/tasks',
    adminProfile: profile,
    effectiveSession: {
      ...base.effectiveSession,
      actions: [...base.effectiveSession.actions, 'erp.business_dashboard.read', 'pmc.plan.read'],
    },
    verify: async (page) => {
      const panel = page.locator('.mobile-mine-panel')
      const sub = page.locator('.mobile-subpage')
      const back = async (label = '我的') => {
        await sub.getByRole('button', { name: `返回${label}`, exact: true }).click()
        if (label === '我的') await panel.waitFor()
        else await page.getByRole('region', { name: label, exact: true }).waitFor()
      }
      await page.getByTestId('mobile-role-nav-mine').click()
      await panel.getByText('2 个登录', { exact: true }).waitFor()
      await panel.getByText('138 **** 2680', { exact: true }).waitFor()
      await panel.getByText('所属岗位：未分配岗位').waitFor()
      assert.equal((await panel.innerText()).includes(profile.phone), false)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'mine-direct.png') })

      await panel.getByText('资料', { exact: true }).click()
      await sub.getByText('账号最近登录').waitFor()
      await sub.getByText('登录手机号').click()
      await sub.getByText('138 **** 2680').waitFor()
      await back('账号与安全')
      await page.waitForFunction(() => document.activeElement?.dataset.mineLink === 'phone')
      await sub.getByText('修改密码', { exact: true }).click()
      await sub.getByText(/忘记旧密码/).waitFor()
      await back('账号与安全')
      await back()
      await panel.getByText('登录设备').click()
      await sub.getByText('本次登录', { exact: true }).waitFor()
      await sub.getByText('Mac · Chrome').waitFor()
      await page.screenshot({ path: path.join(outputDir, 'mine-devices.png') })
      const exit = sub.getByRole('button', { name: '退出其他设备', exact: true })
      const refresh = sub.getByRole('button', { name: '重新核对登录' })
      let releaseRead
      const pauseRead = new Promise((resolve) => { releaseRead = resolve })
      const many = async (route) => {
        const { method, id } = route.request().postDataJSON()
        if (method !== 'list_my_sessions') return route.fallback()
        await pauseRead
        const sessions = Array.from({ length: 20 }, (_, index) => ({
          current: index === 0, issued_at: Math.floor(Date.now() / 1000) - index * 60, client_label: index === 0 ? 'iPhone · Safari' : 'Mac · Chrome',
        }))
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ sessions }) } })
      }
      await page.route('**/rpc/admin', many)
      await refresh.press('Enter')
      try {
        await sub.getByText('正在核对登录设备…', { exact: true }).waitFor()
        assert.equal(await refresh.evaluate((node) => node === document.activeElement), true)
        assert.equal(await sub.getByText('Mac · Chrome').count(), 1)
        assert.equal(await exit.isDisabled(), true)
      } finally {
        releaseRead()
      }
      await sub.getByText(/20 个有效登录/u).waitFor()
      assert.equal(await refresh.evaluate((node) => node === document.activeElement), true)
      assert.equal(await sub.getByText('Mac · Chrome').count(), 19)
      await assertInViewport(exit, '登录设备退出入口', { initial: true })
      await assertInViewport(refresh, '登录设备刷新', { initial: true })
      await page.unroute('**/rpc/admin', many)
      await refresh.click()
      await sub.getByText(/2 个有效登录/u).waitFor()
      const denied = async (route) => {
        const { id, method } = route.request().postDataJSON()
        if (method !== 'list_my_sessions') return route.fallback()
        return route.fulfill({ json: { id, jsonrpc: '2.0', result: { code: RpcErrorCode.PERMISSION_DENIED, message: '无权读取登录设备' } } })
      }
      await page.route('**/rpc/admin', denied)
      await refresh.press('Enter')
      await exit.waitFor({ state: 'detached' })
      assert.equal(await sub.locator('.mobile-login-client').count(), 0)
      await page.unroute('**/rpc/admin', denied)
      await refresh.click()
      await sub.getByText('Mac · Chrome').waitFor()
      assert.equal(await exit.isEnabled(), true)
      const confirm = page.getByRole('dialog', { name: '退出其他设备？' })
      await exit.click()
      await page.goBack()
      await confirm.waitFor({ state: 'hidden' })
      await sub.getByText('Mac · Chrome').waitFor()
      let writes = 0
      let reads = 0
      await page.route('**/rpc/admin', async (route) => {
        const { method, id, params } = route.request().postDataJSON()
        if (method === 'list_my_sessions') reads++
        if (method !== 'revoke_other_sessions') return route.fallback()
        assert.deepEqual(params, {})
        writes++
        if (writes === 1) return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟异常' } } })
        return route.fallback()
      })
      await exit.click()
      await confirm.getByRole('button', { name: '确认退出' }).click()
      await sub.getByText(/未能确认退出结果/).waitFor()
      await sub.getByText('Mac · Chrome').waitFor()
      assert.equal(writes, 1)
      assert.equal(reads, 1)
      await exit.click()
      await confirm.getByRole('button', { name: '确认退出' }).click()
      await sub.getByText(/已退出 1 个其他登录/).waitFor()
      await sub.getByText('本次登录', { exact: true }).waitFor()
      assert.equal(writes, 2)
      assert.equal(reads, 2)
      assert.equal(await exit.count(), 0)
      await back()
      await panel.getByText('仅本次登录').waitFor()

      await panel.getByText('关于系统').click()
      await sub.getByTestId('mobile-system-version-card').waitFor()
      assert.equal(await sub.getByText('问题反馈').count(), 0)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'mine-about.png') })
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('unavailable') } } })
      })
      await sub.getByRole('button', { name: '复制版本信息', exact: true }).click()
      const text = await sub.locator('textarea[readonly]').inputValue()
      assert.match(text, /网页构建[\s\S]*服务构建/u)
      assert.ok(!text.includes(profile.phone) && !text.includes(profile.username))
      // 浏览器前进到已移除的子页时，仍能在“我的”打开其他入口。
      await page.evaluate(() => {
        const { state } = history
        history.replaceState({ ...state, mobileMine: { ...state.mobileMine, view: 'feedback' } }, '')
      })
      await page.goBack()
      await panel.waitFor({ state: 'visible' })
      await page.goForward()
      await panel.waitFor({ state: 'visible' })
      assert.equal(await panel.getByText('问题反馈').count(), 0)
      await panel.getByText('关于系统').click()
      await sub.getByTestId('mobile-system-version-card').waitFor()
      assert.equal(await sub.locator('textarea[readonly]').count(), 0)
      await back()

      await page.route('**/rpc/auth', async (route) => {
        const { method, id } = route.request().postDataJSON()
        if (method !== 'logout') return route.fallback()
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟异常' } } })
      })
      await page.getByTestId('mobile-role-logout-button').click()
      await page.getByRole('dialog', { name: '退出登录？' }).getByRole('button', { name: '退出登录' }).click()
      await page.getByText(/本机已退出/).waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('admin_access_token') === null), true)
    },
  }
}
