import { styleRpcResult } from './rpcMockResult.mjs'
import { assertDocumentHistory, prepareDocumentHistory } from './documentHistoryAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'

export function createTaskDocumentHistoryScenarios(deps) {
  const { assert } = deps
  const taskHistory = (device, denied = false) => {
    const base = deps.taskHandlingScenarios.find((scenario) => scenario.name === `task-unified-history-${device}-purchase_receipt`)
    const task = base.workflowTaskFixtures[0]
    const event = { event_key: 'post', action_label: '过账', from_status: 'DRAFT', to_status: 'POSTED' }
    let prepared
    return {
      ...base,
      name: `history-task-receipt-${device}${denied ? '-denied' : ''}`,
      beforeNavigate: async (page) => {
        await base.beforeNavigate(page)
        if (!denied) {
          prepared = await prepareDocumentHistory(page, event)
          return
        }
        await page.route('**/rpc/workflow', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'explain_action_access' || params.task_id !== task.id) return route.fallback()
          const data = {
            task_id: task.id,
            source_access: { applicable: true, resolved: true, allowed: false },
            actions: ['complete', 'block', 'reject', 'resume', 'urge'].map((action_key) => ({ action_key, allowed: false })),
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
      },
      verify: async (page) => {
        if (device === 'mobile') {
          await page.getByTestId('mobile-role-nav-tasks').click()
          await page.getByRole('tab', { name: /^已办(?:\s|$)/u }).click()
          const card = page.locator(`[data-mobile-task-id="${task.id}"]`)
          await clickTaskCardContent(card, card.getByText(task.task_name, { exact: true }))
        } else {
          await page.getByRole('button', { name: `查看${task.task_name}详情`, exact: true }).click({ timeout: 8000 })
        }
        const originalURL = page.url()
        const steps = page.getByRole('tablist', { name: '任务处理步骤', exact: true })
        await steps.getByRole('tab', { name: '处理记录' }).click()
        const records = page.getByTestId('workflow-task-event-trail').filter({ visible: true })
        await records.locator('.workflow-task-event-trail__body').first().waitFor()
        const history = page.locator('.workflow-task-information:visible')
        const done = records.locator('.workflow-task-event-trail__item:has([data-event-marker="done"])').first()
        await done.waitFor({ timeout: 7500 })
        assert.equal(await done.getAttribute('data-business-tone'), 'success')
        if (denied) {
          assert.ok(page.handlingRequests.includes('explain_action_access'))
          assert.equal(await history.locator('.erp-status-history').count(), 0)
          assert.equal(await history.getByRole('heading', { name: '单据状态记录' }).count(), 0)
          assert.equal(page.handlingRequests.includes('list_document_history'), false)
          return
        }
        await assertDocumentHistory(page, history, task.source_type, task.source_id, {
          prepared, event,
        })
        const bands = await history.locator('.workflow-task-history > section > .workflow-task-section-heading:visible, .workflow-task-event-trail__head:visible').evaluateAll((nodes) =>
          nodes.map((node) => ({
            title: node.querySelector('h3').textContent,
            icons: node.querySelectorAll('.workflow-task-section-heading__icon').length,
            fill: getComputedStyle(node).backgroundColor,
            width: node.getBoundingClientRect().width,
            overflow: node.scrollWidth - node.clientWidth,
          }))
        )
        assert.deepEqual(bands.map(({ title }) => title), ['本任务处理记录', '单据状态记录'])
        assert.ok(bands.every((band) => band.icons === 1 && band.fill === bands[0].fill && band.width === bands[0].width && band.overflow <= 1), JSON.stringify(bands))
        assert.equal(await records.locator('.erp-status-history').count(), 0)
        assert.equal(page.url(), originalURL)
      },
    }
  }
  return [taskHistory('mobile'), taskHistory('mobile', true), taskHistory('desktop')]
}
