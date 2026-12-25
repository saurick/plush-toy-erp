import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import { styleRpcResult } from './rpcMockResult.mjs'

export async function prepareDocumentHistory(page, event) {
  const calls = []
  const handler = async (route) => {
    const { id, method, params } = route.request().postDataJSON()
    if (method !== 'list_document_history') return route.fallback()
    calls.push(params)
    const events = event ? [{ actor_name: '模拟经办人', actor_current: false, created_at: 1792394182, origin: 'transition', ...event }] : []
    await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ events, total: events.length, offset: 0, limit: 10 }) } })
  }
  await page.route('**/rpc/admin', handler)
  return { calls, handler }
}

export async function assertDocumentHistory(page, panel, type, documentID, { prepared, event } = {}) {
  const { calls, handler } = prepared || await prepareDocumentHistory(page, event)
  try {
    const trigger = panel.getByRole('button', { name: '状态记录', exact: true })
    if (!prepared) await trigger.click({ timeout: 7000 })
    const history = page.locator('.erp-status-history:visible').filter({ has: page.locator('ol, [role="status"]') })
    await expect(history).toContainText(event?.action_label || '暂无可查看的状态记录')
    assert.deepEqual(calls, [{ document_type: type, document_id: documentID, offset: 0 }])
    if (event) {
      await expect(history.locator('.erp-business-event-mark svg')).toHaveCount(1)
      await expect(history.locator('.erp-status-history__change')).toHaveCount(event.from_status && event.to_status && event.from_status !== event.to_status ? 1 : 0)
      await expect(history.locator('.erp-business-state-text')).toHaveCount(1)
    }
    if (event?.reason) await expect(history).toContainText(event.reason)
    if (event?.references) for (const ref of event.references) await expect(history).toContainText(ref.value)
    if (type === 'shipment') {
      await expect(history).toContainText('财务放行状态')
      await expect(history).not.toContainText('已出货')
    }
    assert.ok(await history.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
    if (prepared) {
      await expect(panel.getByRole('heading', { name: '单据状态记录' })).toBeVisible()
    } else {
      await page.getByRole('button', { name: '返回详情', exact: true }).click()
      await expect(trigger).toBeVisible()
    }
  } finally {
    await page.unroute('**/rpc/admin', handler)
  }
}
