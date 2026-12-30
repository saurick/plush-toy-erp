import { expect } from 'playwright/test'
import { getRoleDisplayName } from '../../src/erp/utils/roleKeys.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertButtonSpacing } from './buttonSpacingAssertions.mjs'

export function createDevBusinessRelationsScenarios({ assert, assertNoHorizontalOverflow, outputDir, path }) {
  return [{
    name: 'dev-business-relations-desktop',
    path: '/__dev/flow-explorer?workspace=atlas',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const guide = page.locator('#task-fulfillment-guide')
      const primary = page.getByLabel('业务地图视图', { exact: true })
      const secondary = page.getByRole('tablist', { name: '关联信息类型' })
      const visit = async (query) => page.goto(new URL(`/__dev/${query.startsWith('workspace=atlas') ? 'flow-explorer' : 'business-rules'}?${query}`, page.url()).href)
      const filter = page.getByRole('button', { name: '关联筛选', exact: true })
      await expect(guide.locator('[data-chain-stage]')).toHaveCount(17)
      await expect(page.getByRole('combobox', { name: '状态对象', exact: true })).toHaveCount(0)
      await guide.getByRole('button', { name: '6 来料检验与材料入库', exact: true }).click()
      const detail = page.locator('.app-side-target [aria-label="流程详情"]')
      await detail.locator('[data-graph-node="inbound"]').click()
      const action = page.locator('[data-relation-action]')
      await expect(action).toContainText('采购入库：草稿 → 已过账')
      await expect(detail.locator('[data-business-flow]')).toHaveCount(1)
      await expect(detail.getByRole('button', { name: /查看动作关系图|返回子流程|查看本环节关联动作/u })).toHaveCount(0)
      await expect(detail.getByRole('tab')).toHaveText(['办理流程', '异常处理'])
      await detail.getByRole('tab', { name: '异常处理' }).click()
      await expect(detail.locator('[data-exception-plan="replacement"] [data-business-flow]')).toBeVisible()
      await detail.getByRole('tab', { name: '办理流程' }).click()
      await expect(detail.locator('[data-selected-substep="inbound"]')).toBeVisible()
      await expect(action.getByText('warehouse.inbound.confirm', { exact: true })).toBeHidden()
      const linked = new URL(page.url())
      linked.searchParams.set('flow_role', 'warehouse')
      linked.searchParams.set('flow_object', 'fact.purchase_receipt')
      linked.searchParams.set('flow_permission', 'warehouse.inbound.confirm')
      await page.goto(linked.href)
      await expect(guide.locator('[data-chain-stage]')).toHaveCount(17)
      await expect(action).toHaveCount(1)
      await expect(detail.locator('[data-selected-substep]')).toHaveAttribute('data-selected-substep', 'inbound')
      await page.goto(new URL('/__dev/business-rules?view=states&flow=fact.purchase_receipt', page.url()).href)
      await expect(page.getByRole('link', { name: '规则与事实', exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('.app-side-source [data-selected-flow]')).toHaveAttribute('data-selected-flow', 'fact.purchase_receipt')
      await expect(page.locator('[data-selected-flow]')).toHaveAttribute('data-selected-flow', 'fact.purchase_receipt')
      await expect(secondary.getByRole('tab', { name: '协同记录', exact: true })).toHaveCount(0)
      await expect(page.getByRole('tablist', { name: '规则与事实视图' }).getByRole('tab', { name: '审批流程', exact: true })).toBeVisible()
      await page.goBack()
      await expect(page.locator('.app-side-target [data-selected-flow]')).toHaveCount(0)
      await expect(page).toHaveURL((url) => url.searchParams.get('flow_role') === 'warehouse' && url.searchParams.get('flow_substep') === 'inbound')
      await expect(secondary).toHaveCount(0)
      await expect(detail.locator('[data-selected-substep]')).toHaveAttribute('data-selected-substep', 'inbound')
      await expect(page.getByRole('button', { name: '搜索定义', exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: '导出', exact: true })).toHaveCount(0)
      await page.reload()
      await expect(detail.locator('[data-selected-substep]')).toHaveAttribute('data-selected-substep', 'inbound')
      await visit('workspace=atlas&flow_stage=incoming_quality&flow_object=fact.purchase_receipt&flow_permission=quality.inspection.update')
      await expect(detail.getByText(/本环节没有同时满足条件的动作/)).toBeVisible()
      await expect(page.locator('[data-relation-action]')).toHaveCount(0)
      await expect(detail.locator('[data-selected-substep]')).toHaveCount(0)
      await guide.getByRole('button', { name: /^办理权限：/u }).click()
      await page.getByRole('dialog', { name: '选择办理权限' }).getByRole('button', { name: '全部权限' }).click()
      await expect(page.getByRole('dialog', { name: '选择办理权限' })).toBeHidden()
      await expect(page.locator('[data-relation-action]')).toContainText('确认本次合格行入库')
      const split = page.locator('.app-side-layout[data-split-layout="right"]')
      const measureSplit = async () => {
        await expect(split).toBeVisible()
        await expect(primary.getByRole('tab', { name: 'L0 订单履约全景', exact: true })).toHaveAttribute('aria-selected', 'true')
        await expect(action).toBeVisible()
        // 缩窗前后均为右分栏，须等 ResizeObserver 更新两栏宽度再采集基线。
        await waitForFiniteAnimations(page, { selector: '.app-side-layout' })
        await expect(primary).toBeVisible()
        return primary.evaluate((nav) => {
          const layout = nav.closest('.app-side-layout')
          const { x, width } = nav.getBoundingClientRect()
          return {
            x,
            width,
            source: layout.querySelector(':scope > .app-side-source').getBoundingClientRect().width,
            target: layout.querySelector(':scope > .app-side-target').getBoundingClientRect().width,
          }
        })
      }
      for (const width of [1024, 1280, 1920]) {
        await page.setViewportSize({ width, height: 1080 })
        const before = await measureSplit()
        await assertNoHorizontalOverflow(page, `关联详情 ${width}`)
        const source = page.url()
        await page.goto(new URL('/__dev/business-rules?view=states&flow=fact.purchase_receipt', source).href)
        await expect(page.locator('[data-selected-flow]')).toBeVisible()
        await page.goBack()
        await expect(page).toHaveURL(source)
        const after = await measureSplit()
        for (const key of Object.keys(before)) {
          assert(Math.abs(before[key] - after[key]) <= 1,
            `${width}px 返回分栏后主导航宽度和位置稳定 ${JSON.stringify({ key, before, after })}`)
        }
      }
      await expect(page.getByRole('dialog', { name: '关联筛选条件' })).toHaveCount(0)
      await page.locator('[data-relation-action]').scrollIntoViewIfNeeded()
      await page.screenshot({ path: path.join(outputDir, 'business-relations-stage.png') })
      await visit('view=states&chain=all&flow_object=fact.purchase_receipt&flow_permission=quality.inspection.update')
      await expect(page.locator('[data-selected-flow]')).toHaveCount(0)
      await expect(page.getByRole('region', { name: '当前规则范围' })).toContainText('全部关联动作')
      await page.getByRole('button', { name: '移除办理权限筛选', exact: true }).click()
      await expect(page.locator('[data-selected-flow]')).toBeVisible()
      await page.getByRole('button', { name: '查看全部定义', exact: true }).click()
      assert(!new URL(page.url()).searchParams.has('flow_object'), '查看全部定义显式清除关系条件')
      await visit('view=states&chain=purchase_to_inventory&flow_stage=sales_order')
      await expect(page.locator('[data-chain-projection-context]')).toHaveAttribute('data-chain-projection-context', 'purchase_to_inventory')
      await expect(page.getByRole('region', { name: '当前规则范围' })).toContainText('采购')
      await page.goto(new URL('/__dev/business-rules?view=states&flow=source.sales_order', page.url()).href)
      const toolbar = page.locator('.erp-state-command')
      await expect(toolbar.locator('#dev-flow-state-select')).toBeVisible()
      await expect(filter).toHaveCount(0)
      await expect(toolbar.getByRole('region', { name: '当前规则范围' })).toHaveCount(0)
      await assertButtonSpacing(toolbar, '销售订单状态流转')
      const approval = 'view=processes&process=sales_order_acceptance%2Fapproval_pmc'
      await visit(approval)
      const process = page.locator('#dev-flow-process-select')
      await expect(process).toHaveText('销售订单受理（审批 + PMC）')
      await expect(page.locator('.erp-dev-flow-process-definition [data-business-flow]')).toHaveAttribute('data-graph-status', 'rendered')
      await expect(page.getByRole('button', { name: '查看状态规则' })).toBeVisible()
      await page.screenshot({ path: path.join(outputDir, 'sales-approval-4k.png') })
      for (const [query, id, context] of [
        [approval, 'dev-flow-process-select', 'flow_role=pmc&flow_object=source.sales_order'],
        ['view=facts&fact=fact.purchase_receipt', 'dev-flow-fact-select', 'flow_role=warehouse&flow_object=fact.purchase_receipt&flow_permission=warehouse.inbound.confirm'],
      ]) {
        await page.setViewportSize({ width: 1920, height: 1080 })
        await visit(`${query}&${context}`)
        const selector = page.locator(`#${id}`)
        await expect(selector).toBeVisible()
        const label = await selector.innerText()
        const scope = page.getByRole('region', { name: '当前规则范围' })
        const remove = scope.getByRole('button', { name: '移除参与岗位筛选' })
        await expect(remove).toHaveText(getRoleDisplayName(new URLSearchParams(context).get('flow_role')))
        await expect(scope.getByRole('button', { name: '移除状态对象筛选' })).toHaveText(id === 'dev-flow-process-select' ? '销售订单' : '采购入库')
        if (id === 'dev-flow-fact-select') await expect(scope.getByRole('button', { name: '移除办理权限筛选' })).toHaveText('确认采购或成品入库')
        await remove.click()
        await expect(remove).toHaveCount(0)
        await expect(selector).toHaveText(label)
        await scope.getByRole('button', { name: '查看全部定义' }).click()
        await expect(scope).toHaveCount(0)
        await expect(selector).toHaveText(label)
        for (const key of ['flow_role', 'flow_object', 'flow_permission']) assert(!new URL(page.url()).searchParams.has(key))
        for (const width of [1920, 1024, 390]) {
          await page.setViewportSize({ width, height: 1080 })
          if (id === 'dev-flow-fact-select') {
            await expect(page.getByRole('dialog', { name: label, exact: true })).toBeVisible()
            await expect(page.locator('.app-side-layout')).toHaveAttribute('data-split-layout', width === 390 ? 'stack' : 'right')
          }
          await expect(filter).toHaveCount(0)
          await expect(page.getByRole('button', { name: '导出', exact: true })).toHaveCount(0)
          await expect(page.getByRole('button', { name: '搜索定义', exact: true })).toHaveCount(0)
          await assertNoHorizontalOverflow(page, `${label} ${width}px`)
        }
      }
    },
  }, {
    name: 'dev-finished-quality-responsibility',
    path: '/__dev/flow-explorer?workspace=atlas&flow_stage=finished_quality&flow_substep=passed',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const action = page.locator('[data-relation-action]')
      await expect(action).toContainText('系统自动处理')
      await expect(action.getByRole('listitem').filter({ hasText: '质检事务自动回写' }))
        .toHaveText('全部适用的冻结质检关口判定合格后，由质检事务自动回写接收，无需手工接收。')
      await expect(action).not.toContainText('具有对应业务权限的岗位')
      const tabs = page.getByRole('tablist', { name: '履约环节详情' })
      await tabs.getByRole('tab', { name: '异常处理' }).click()
      await expect(page.locator('[data-stage-handling="finished_quality"]')).toBeVisible()
      await tabs.getByRole('tab', { name: '办理流程' }).click()
      await expect(page.locator('[data-selected-substep]')).toHaveAttribute('data-selected-substep', 'passed')
      await expect(action.locator('[data-business-flow]')).toHaveCount(0)
      await action.getByText('系统自动处理', { exact: true }).scrollIntoViewIfNeeded()
      await expect(action.getByText('系统自动处理', { exact: true })).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.screenshot({ path: path.join(outputDir, 'finished-quality-system-result.png'), fullPage: false })
    },
  }]
}
