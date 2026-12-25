import { expect } from 'playwright/test'
import { createDevRoleFlowScenarios } from './devRoleFlowScenarios.mjs'
import { createDevBusinessRulesScenarios } from './devBusinessRulesScenarios.mjs'
import { createDevBusinessChainNavigationScenarios } from './devBusinessChainNavigationScenarios.mjs'
import { createDevFinanceWorkbenchScenarios } from './devFinanceWorkbenchScenarios.mjs'
import { createDevBusinessChainScenarios } from './devBusinessChainScenarios.mjs'
import { createDevFlowDetailScenarios } from './devFlowDetailScenarios.mjs'
import { createDevBusinessRelationsScenarios } from './devBusinessRelationsScenarios.mjs'
import { createDevBusinessChainDesignScenarios } from './devBusinessChainDesignScenarios.mjs'

export const DEV_FLOW_STATE_OBSERVATORY_PATH = '/__dev/status-flows?view=chain&chain=all'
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
      await expect(page.getByRole('link', { name: '规则与事实', exact: true })).toHaveAttribute('href', '/__dev/business-rules')

      await page.goto(new URL(`${DEV_FLOW_STATE_OBSERVATORY_PATH}&flow_stage=purchase_count`, page.url()).href)
      const relations = detail.getByRole('region', { name: '动作关联', exact: true })
      const selected = relations.getByRole('button', { name: /^关联动作：/u })
      const nextAction = '用料生成且已批准，不重复审批'
      await expect(selected).toHaveText('仓库登记到货并清点数量')
      await selected.press('ArrowDown')
      const choices = page.getByRole('dialog', { name: '选择关联动作' })
      const current = choices.getByRole('button', { name: '仓库登记到货并清点数量', exact: true })
      await expect(current).toHaveAttribute('aria-pressed', 'true')
      await expect(current).toBeFocused()
      await current.press('ArrowDown')
      const next = choices.getByRole('button', { name: nextAction, exact: true })
      await expect(next).toBeFocused()
      await next.press('Enter')
      await expect(selected).toHaveText(nextAction)
      await expect(relations.getByRole('region', { name: `${nextAction}动作上下游关系图`, exact: true })).toBeVisible()
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_action') === 'purchase_count//purchase_to_inventory/purchase_order:creates_fact_draft:purchase_receipt')
      await page.reload()
      await expect(selected).toHaveText(nextAction)
      await selected.click()
      await expect(choices).toBeVisible()
      await expect(choices.getByRole('button', { name: '选择关联动作', exact: true })).toHaveCount(0)
      await choices.press('Escape')

      await assertNoHorizontalOverflow(page)
      assert.deepEqual(writes.get(page), [], '结构页面保持只读')
    },
  }, ...createDevRoleFlowScenarios(deps), ...createDevBusinessRulesScenarios(deps), ...createDevBusinessChainNavigationScenarios(deps), ...createDevBusinessChainDesignScenarios({ ...deps, startNoWriteAudit }), ...createDevFinanceWorkbenchScenarios({ ...deps, startNoWriteAudit }), ...createDevBusinessRelationsScenarios(deps), ...createDevBusinessChainScenarios({ ...deps, observatoryPath: DEV_FLOW_STATE_OBSERVATORY_PATH, startNoWriteAudit }), ...createDevFlowDetailScenarios(deps)]
}
