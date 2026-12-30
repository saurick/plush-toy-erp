import { expect } from 'playwright/test'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertFulfillmentChainGeometry, assertFulfillmentDetailGeometry, openFulfillmentExceptionDirectory } from './fulfillmentChainAssertions.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../src/common/consts/workflowTaskDiscovery.generated.mjs'
import { fulfillmentExceptionPath } from '../../src/erp/utils/workflowFulfillment.mjs'

export function createDevRoleFlowScenarios({ assert, outputDir, path }) {
  return [{
    name: 'dev-order-role-flow-desktop',
    path: '/__dev/flow-explorer?workspace=atlas',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const guide = page.locator('#task-fulfillment-guide')
      const panel = page.getByRole('region', { name: '流程详情', exact: true })
      await guide.locator('[data-stage-card]').first().waitFor()
      assert.equal(await guide.locator('[data-stage-exception]').count(), catalog.fulfillment_flow.length)
      for (const step of catalog.fulfillment_flow) {
        await guide.locator(`[data-chain-stage="${step.stage}"] [data-stage-card]`).click()
        const normal = panel.locator('[data-stage-normal]')
        await expect(normal).toHaveAttribute('data-stage-normal', step.stage)
        await expect(normal.locator('[data-selected-substep]')).toHaveCount(step.subflow ? 1 : 0)
        if (step.subflow) {
          const diagram = normal.getByRole('region', { name: `${step.label}流程图`, exact: true })
          await diagram.locator('svg.erp-task-pool').waitFor()
          assert.equal(await diagram.getAttribute('data-notation'), 'bpmn')
          for (const node of step.subflow.nodes) {
            await diagram.locator(`[data-graph-node="${node.key}"]`).click()
            const selected = normal.locator('[data-selected-substep]')
            await expect(selected).toHaveAttribute('data-selected-substep', node.key)
            await expect(selected).toBeVisible()
          }
        }
        await assertFulfillmentDetailGeometry(panel)
        await guide.locator(`[data-stage-exception="${step.stage}"]`).click()
        const handling = panel.locator(`[data-stage-handling="${step.stage}"]`)
        await expect(handling).toContainText(step.handling.resume)
        const choices = handling.getByRole('group', { name: '异常情形' }).getByRole('button')
        await expect(choices).toHaveCount(step.handling.guides.length ? step.handling.guides.length + 1 : 0)
        for (const [index, key] of step.handling.guides.entries()) {
          await choices.nth(index).click()
          const plans = catalog.exception_guides.find((item) => item.key === key).plans
          for (const plan of plans) {
            if (plans.length > 1) await handling.locator(`[data-handling-plan="${plan.key}"]`).click()
            await expect(handling.locator(`[data-exception-plan="${plan.key}"] .erp-task-pool`)).toBeVisible()
            await expect(handling).toContainText(plan.closure)
            await expect(handling).toContainText(plan.recovery)
            await expect(panel.locator('[data-business-flow]')).toHaveCount(1)
          }
        }
        if (step.handling.guides.length) await choices.last().click()
        await expect(handling.locator('[data-exception-plan]')).toHaveCount(0)
        await assertFulfillmentDetailGeometry(panel)
      }
      for (const source of catalog.exception_guides) {
        await openFulfillmentExceptionDirectory(guide)
        await page.getByRole('button', { name: /^异常类型：/u }).press('ArrowDown')
        await page.getByRole('dialog', { name: '选择异常类型' }).getByRole('button', { name: source.label, exact: true }).click()
        const exception = panel.locator(`[data-exception-guide="${source.key}"]`)
        await exception.waitFor({ state: 'visible' })
        assert.equal(new URL(page.url()).searchParams.has('flow_exception_origin'), false)
        for (const plan of source.plans) {
          if (source.plans.length > 1) {
            const allPlans = exception.getByRole('button', { name: '查看全部方案', exact: true })
            if (await allPlans.count()) await allPlans.click()
            const overview = exception.locator('[data-business-flow][data-notation="bpmn"]')
            await overview.locator('svg.erp-task-pool [data-gateway="exclusive"]').waitFor()
            if (source.plans.length > 3 && plan === source.plans[0]) {
              await waitForFiniteAnimations(page)
              await overview.screenshot({ path: path.join(outputDir, 'exception-plan-overview.png'), scale: 'device' })
            }
            await overview.getByRole('button', { name: plan.label, exact: true }).click()
          }
          const diagram = exception.locator(`[data-exception-plan="${plan.key}"] [data-business-flow]`)
          await diagram.locator('svg.erp-task-pool').waitFor()
          assert.equal(await diagram.getAttribute('data-notation'), 'bpmn')
          for (const step of fulfillmentExceptionPath(source, plan.key).steps) {
            await diagram.locator(`[data-graph-node="${step.key}"]`).click()
            await panel.locator(`[data-selected-exception-node="${step.key}"]`).waitFor()
          }
          await assertFulfillmentDetailGeometry(panel)
          if (source.approval) assert.equal(await panel.getByRole('button', { name: '审批未通过 · 本次申请结束', exact: true }).count(), 1)
        }
      }
      await page.locator('.app-panel-close').click()
      await waitForFiniteAnimations(page)
      await assertFulfillmentChainGeometry(guide.locator('[data-fulfillment-chain]'))
      await page.screenshot({ path: path.join(outputDir, 'order-role-flow-desktop-4k.png'), scale: 'device' })
    },
  }, {
    name: 'dev-exception-selector-width',
    path: '/__dev/flow-explorer?workspace=atlas',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const guide = page.locator('#task-fulfillment-guide')
      const directorySelect = page.locator('[aria-label="流程详情"] > .erp-dev-fulfillment-guide__exception-select')
      const typeSelect = page.getByRole('button', { name: /^异常类型：/u })
      const panel = page.getByRole('region', { name: '流程详情', exact: true })
      const popup = page.getByRole('dialog', { name: '选择异常类型' })
      const assertCompact = async (control, state) => {
        await control.waitFor({ state: 'visible' })
        await waitForFiniteAnimations(page)
        const box = await control.boundingBox()
        assert(box.width >= 240 && box.width <= 300, `${state}: unexpected width ${box.width}`)
        assert(box.x >= 0 && box.x + box.width <= page.viewportSize().width + 1, `${state}: outside viewport`)
        return box.width
      }
      for (const width of [390, 1024, 1920, 3840]) {
        await page.setViewportSize({ width, height: width === 3840 ? 2160 : 1080 })
        const sources = width === 3840 ? catalog.exception_guides : catalog.exception_guides.slice(width === 1920 ? 0 : 1, 2)
        for (const source of sources) {
          await openFulfillmentExceptionDirectory(guide)
          const emptyWidth = await assertCompact(directorySelect, `${width}: empty`)
          await typeSelect.click()
          await page.getByRole('dialog', { name: '选择异常类型' }).getByRole('button', { name: source.label, exact: true }).waitFor({ state: 'visible' })
          const bounds = await popup.boundingBox()
          assert(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.width <= 566, '分组浮层应在视窗内完整显示')
          const choices = popup.getByRole('group', { name: '异常类型' }).getByRole('button')
          assert.deepEqual(await choices.allTextContents(), ['未指定类型', ...catalog.exception_guides.map((item) => item.label)])
          assert.equal(await choices.evaluateAll((items) => items.some((item) => item.scrollWidth > item.clientWidth + 1)), false, 'Exception labels must remain readable')
          if (width === 3840 && source === sources[0]) {
            await page.screenshot({ path: path.join(outputDir, 'exception-selector-open-4k.png'), scale: 'css' })
          }
          await page.getByRole('dialog', { name: '选择异常类型' }).getByRole('button', { name: source.label, exact: true }).click()
          await popup.waitFor({ state: 'hidden' })
          await panel.locator(`[data-exception-guide="${source.key}"]`).waitFor({ state: 'visible' })
          assert.equal(new URL(page.url()).searchParams.get('flow_exception'), source.key)
          assert(Math.abs(await assertCompact(directorySelect, `${width}: selected`) - emptyWidth) <= 2, 'Empty and selected types must keep the same width')
          assert.equal(await panel.getByRole('combobox', { name: '处理方案', exact: true }).count(), 0)
          assert.equal(await panel.getByRole('button', { name: /^发生环节：/u }).count(), 0)
          const clearType = async () => {
            await typeSelect.click()
            await popup.getByRole('button', { name: '未指定类型' }).click()
          }
          await clearType()
          await typeSelect.waitFor({ state: 'hidden' })
          assert.equal(new URL(page.url()).searchParams.has('flow_exception'), false)
          if (width === 1920 && source === sources[0]) {
            await page.goBack()
            await assertCompact(directorySelect, 'history restored')
            assert.equal(new URL(page.url()).searchParams.get('flow_exception'), source.key)
            await page.reload()
            await assertCompact(directorySelect, 'reload restored')
            await panel.getByRole('button', { name: '退厂', exact: true }).press('Enter')
            await panel.getByRole('heading', { name: '退厂', exact: true }).waitFor()
            await panel.locator('[data-exception-plan="return_to_vendor"] [data-graph-status="rendered"]').waitFor()
            await page.screenshot({ path: path.join(outputDir, 'exception-purchase-return-4k.png'), scale: 'device' })
            await clearType()
            await typeSelect.waitFor({ state: 'hidden' })
          }
        }
        await guide.locator('[data-fulfillment-chain]').waitFor({ state: 'visible' })
        const [chainBox, guideBox] = await Promise.all([guide.locator('[data-fulfillment-chain]').boundingBox(), guide.boundingBox()])
        assert(chainBox.width >= guideBox.width * 0.9, 'Flow content must retain its full reading area')
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Page must not overflow horizontally')
      }
    },
  }]
}
