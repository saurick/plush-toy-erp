import { expect } from 'playwright/test'
import { createDevRoleFlowScenarios } from './devRoleFlowScenarios.mjs'
import { createDevBusinessRulesScenarios } from './devBusinessRulesScenarios.mjs'
import { createDevBusinessChainNavigationScenarios } from './devBusinessChainNavigationScenarios.mjs'
import { createDevFinanceWorkbenchScenarios } from './devFinanceWorkbenchScenarios.mjs'
import { createDevBusinessChainScenarios } from './devBusinessChainScenarios.mjs'
import { createDevFlowDetailScenarios } from './devFlowDetailScenarios.mjs'
import { createDevBusinessRelationsScenarios } from './devBusinessRelationsScenarios.mjs'
import { createDevBusinessChainDesignScenarios } from './devBusinessChainDesignScenarios.mjs'

export const DEV_FLOW_STATE_OBSERVATORY_PATH = '/__dev/flow-explorer?workspace=atlas'
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
export function startNoWriteAudit(page, store) {
  const requests = []
  store.set(page, requests)
  page.on('request', (request) => {
    if (WRITE_METHODS.has(request.method().toUpperCase())) requests.push({ method: request.method(), url: request.url() })
  })
}

export function createDevFlowStateObservatoryScenarios(deps) {
  const { assert, assertNoHorizontalOverflow } = deps
  const writes = new WeakMap()
  return [{
    name: 'dev-flow-state-observatory-desktop-light',
    path: DEV_FLOW_STATE_OBSERVATORY_PATH,
    viewport: { width: 1440, height: 900 },
    beforeNavigate: (page) => startNoWriteAudit(page, writes),
    verify: async (page) => {
      const guide = page.locator('#task-fulfillment-guide')
      await expect(guide.locator('[data-chain-stage]')).toHaveCount(17)
      await guide.getByRole('button', { name: '11 皮套检验', exact: true }).click()
      const detail = page.locator('.app-side-target [aria-label="流程详情"]')
      await expect(detail.locator('[data-stage-normal="shell_quality"]').getByRole('region', { name: '皮套检验流程图', exact: true })).toHaveAttribute('data-graph-status', 'rendered')
      await detail.locator('[data-graph-node="inspect"]').click()
      await expect(detail.locator('[data-selected-substep="inspect"]')).toBeVisible()
      await detail.getByRole('tab', { name: '异常处理' }).click()
      await detail.locator('[data-handling-plan="remake"]').click()
      await expect(detail.locator('[data-exception-plan="remake"] [data-notation="bpmn"]')).toHaveAttribute('data-graph-status', 'rendered')
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_exception_origin') === 'shell_quality' && url.searchParams.get('flow_decision') === 'remake')
      await detail.getByRole('tab', { name: '办理流程' }).click()
      await expect(detail.locator('[data-selected-substep="inspect"]')).toBeVisible()
      await expect(page.getByRole('link', { name: '规则与事实', exact: true })).toHaveAttribute('href', '/__dev/business-rules')

      await page.goto(new URL(`${DEV_FLOW_STATE_OBSERVATORY_PATH}&flow_stage=purchase_count`, page.url()).href)
      const counts = detail.getByRole('region', { name: '点数与交接', exact: true })
      const cards = counts.locator('[data-count-handoff]')
      await expect(cards).toHaveCount(3)
      await expect(counts.getByRole('button', { name: /^关联动作：/u })).toHaveCount(0)
      for (const [step, label, input, result] of [
        ['purchase_approval:creates_fact_draft:purchase_receipt', '仓库登记到货并清点数量', '采购审批流程', '分批到货与实点记录'],
        ['purchase_order:creates_fact_draft:purchase_receipt', '用料生成且已批准，不重复审批', '采购订单与订单行', '分批到货与实点记录'],
        ['purchase_receipt:creates_fact_draft:purchase_quality', '自动建立逐行待检 IQC', '分批到货与实点记录', 'IQC 逐项验收'],
      ]) {
        const card = counts.locator('[data-count-handoff="purchase_count//purchase_to_inventory/' + step + '"]')
        await expect(card.locator(':scope > strong')).toHaveText(label)
        await expect(card.locator('.erp-dev-fulfillment-guide__io > span:not(.anticon)')).toHaveText(['输入' + input, '结果' + result])
      }
      const process = detail.getByRole('tab', { name: '点数与交接' })
      const handling = detail.getByRole('tab', { name: '异常处理' })
      await process.press('ArrowRight')
      await expect(handling).toBeFocused()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_handling') === '1' && !url.searchParams.has('flow_exception'))
      await page.reload()
      await expect(handling).toHaveAttribute('aria-selected', 'true')
      const rules = detail.locator('[data-stage-handling="purchase_count"]')
      await expect(rules.locator('.erp-dev-fulfillment-guide__paths strong')).toHaveText(['实收不足', '超过可收数量', '错料或来源不符'])
      await expect(rules).toContainText('来源相符再送检，合格后入库')
      await expect(detail.locator('[data-business-flow]')).toHaveCount(0)
      await handling.press('ArrowLeft')
      await expect(process).toBeFocused()
      await expect(cards).toHaveCount(3)
      await expect(page).toHaveURL((url) => !url.searchParams.has('flow_handling') && url.searchParams.get('flow_stage') === 'purchase_count')

      await assertNoHorizontalOverflow(page)
      assert.deepEqual(writes.get(page), [], '结构页面保持只读')
    },
  }, ...createDevRoleFlowScenarios(deps), ...createDevBusinessRulesScenarios(deps), ...createDevBusinessChainNavigationScenarios(deps), ...createDevBusinessChainDesignScenarios({ ...deps, startNoWriteAudit }), ...createDevFinanceWorkbenchScenarios({ ...deps, startNoWriteAudit }), ...createDevBusinessRelationsScenarios(deps), ...createDevBusinessChainScenarios({ ...deps, observatoryPath: DEV_FLOW_STATE_OBSERVATORY_PATH, startNoWriteAudit }), ...createDevFlowDetailScenarios(deps)]
}
