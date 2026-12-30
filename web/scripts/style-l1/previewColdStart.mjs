import assert from 'node:assert/strict'
import { fulfillAuthCapabilities } from './systemRpcMocks.mjs'
import { withDeadline } from './boundedWait.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'

// 首次进入设计预览不得让同一 Vite 服务上的其他页面丢掉在途请求。
export async function checkPreviewColdStart(browser, baseURL, options) {
  const peer = await browser.newContext(options)
  const release = Promise.withResolvers()
  let preview
  try {
    preview = await browser.newContext(options)
    const page = await peer.newPage()
    const design = await preview.newPage()
    const errors = []
    for (const target of [page, design]) {
      target.on('pageerror', () => errors.push('页面运行异常'))
      target.on('console', (message) => {
        if (message.type() !== 'error') return
        const source = `${message.text()} @ ${message.location().url}:${message.location().lineNumber}`
        if (target === design && erpPreviewExpectedConsoleErrors.some((pattern) => pattern.test(source))) return
        errors.push('页面控制台异常')
      })
    }
    const connected = Promise.withResolvers()
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).host !== new URL(baseURL).host) return
      let active = false
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') return
        if (payload.includes('"type":"connected"')) {
          active = true
          connected.resolve()
        }
        // Vite 的刷新有防抖，不能等到导航开始才识别重载。
        if (active && payload.includes('"type":"full-reload"')) errors.push('预览导致原页面重新导航')
      })
      socket.on('close', () => { if (active) errors.push('原页面热更新连接中断') })
    })
    // 并行登录页只读取登录方式，预览页仍独立执行离线检查。
    const capabilities = Promise.withResolvers()
    await page.route(`${baseURL}/rpc/auth`, async (route) => {
      const request = route.request()
      const { id, method } = request.postDataJSON() || {}
      if (request.method() !== 'POST' || method !== 'capabilities') {
        errors.push('登录页出现非预期的认证请求')
        return route.abort()
      }
      await fulfillAuthCapabilities(route, id)
      capabilities.resolve()
    })
    await page.goto(`${baseURL}/admin-login`)
    await withDeadline(capabilities.promise, '登录方式查询')
    await page.locator('#root > *').first().waitFor({ state: 'attached' })
    await withDeadline(connected.promise, 'Vite 热更新连接')
    const document = await page.evaluateHandle(() => window.document)
    let navigations = 0
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++
    })
    const started = Promise.withResolvers()
    await page.route('**/__qa/preview-peer', async (route) => {
      started.resolve()
      await release.promise
      await route.fulfill({ status: 200, body: 'peer-ready' })
    })
    const response = page.evaluate(async () => (await fetch('/__qa/preview-peer')).text()).catch(() => null)
    await withDeadline(started.promise, '并行页面请求')
    await design.goto(`${baseURL}/__dev/ui-design?view=preview`)
    const frame = design.frameLocator('iframe.erp-dev-erp-design-frame')
    await frame.locator('#root[data-erp-path="/erp/dashboard"]').waitFor({ state: 'attached' })
    await frame.getByText('演示管理员', { exact: true }).first().waitFor()
    release.resolve()
    assert.equal(await withDeadline(response, '预览后原页响应'), 'peer-ready', '预览打断了原页面请求')
    assert.equal(navigations, 0, '预览导致原页面重新导航')
    assert(await document.evaluate((node) => node === window.document), '预览替换了原页面')
    assert.deepEqual(errors, [])
    return { navigations, sameDocument: true, responseCompleted: true }
  } finally {
    release.resolve()
    await Promise.all([peer.close(), preview?.close()])
  }
}
