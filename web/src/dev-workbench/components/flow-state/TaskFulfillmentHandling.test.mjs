import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import { DEV_FLOW_STATE_CATALOG as businessCatalog } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

test('所有环节保留办理规则和受阻处理，关联岗位路径只读显示', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Guide } = await import('./TaskFulfillmentGuide.jsx')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  let navigate
  function Probe() { navigate = useNavigate(); return h(Guide, { businessCatalog }) }
  await harness.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(SidePanelLayout, { documentFlow: true }, h(Probe))))
  const root = harness.container
  for (const step of catalog.fulfillment_flow) {
    const navigateToStage = navigate
    await harness.act(() => navigateToStage(`/__dev/flow-explorer?flow_stage=${step.stage}`))
    const panels = root.querySelectorAll('[data-stage-normal]')
    assert.equal(panels.length, 1, step.stage)
    assert.equal(panels[0].dataset.stageNormal, step.stage)
    assert.equal(panels[0].querySelectorAll('[data-selected-substep]').length, step.subflow ? 1 : 0, step.stage)
    const related = root.querySelector('[aria-label="关联业务链"]')
    assert.equal(related.querySelector('strong').textContent, businessCatalog.businessChains.find((chain) => chain.key === step.business_chain).label)
    assert.equal(related.querySelector('a'), null)
    if (step.subflow) assert(root.querySelector('.erp-dev-fulfillment-guide__subflow [data-business-flow]'))
    else assert(root.querySelector('[data-count-handoff]'))
    await harness.act(() => root.querySelector(`[data-stage-exception="${step.stage}"]`).click())
    await harness.flush()
    const rules = root.querySelector('[data-stage-handling]')
    assert.equal(rules.dataset.stageHandling, step.stage)
    const choices = rules.querySelectorAll('[aria-label="异常情形"] button')
    assert.equal(choices.length, step.handling.guides.length ? step.handling.guides.length + 1 : 0)
    for (const [index, key] of step.handling.guides.entries()) {
      await harness.act(() => choices[index].click())
      await harness.flush()
      const guide = catalog.exception_guides.find((item) => item.key === key)
      assert.equal(rules.querySelector('[data-exception-guide]').dataset.exceptionGuide, key)
      for (const plan of guide.plans) {
        if (guide.plans.length > 1) {
          await harness.act(() => rules.querySelector(`[data-handling-plan="${plan.key}"]`).click())
          await harness.flush()
        }
        assert.equal(rules.querySelector('[data-exception-plan]').dataset.exceptionPlan, plan.key)
        assert.equal(rules.querySelectorAll('[data-business-flow]').length, 1)
        assert(rules.textContent.includes(plan.closure) && rules.textContent.includes(plan.recovery))
      }
    }
    if (choices.length) {
      await harness.act(() => choices[choices.length - 1].click())
      await harness.flush()
      assert.equal(rules.querySelector('[data-exception-guide]'), null)
    }
    for (const text of [step.handling.issues, step.handling.action, step.handling.resume]) assert(rules.textContent.includes(text))
    assert.equal(rules.closest('details'), null, '一般受阻说明直接显示')
    const relatedStages = step.handling.task_stages.filter((key) => !step.stages.includes(key))
    assert.deepEqual(
      [...rules.querySelectorAll('.erp-dev-fulfillment-guide__links > span')].map((node) => node.textContent),
      relatedStages.map((key) => {
        const stage = catalog.stages.find((item) => item.key === key)
        return [stage.group, stage.label].filter(Boolean).join(' · ')
      })
    )
    assert(!rules.querySelector('a[href^="/erp/"]'))
  }
})

test('异常详情与总图同屏，财务关联不在总图挂载', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Guide } = await import('./TaskFulfillmentGuide.jsx')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const exception = catalog.exception_guides.find((guide) => guide.key === 'production_quality')
  const render = (search) => harness.render(h(MemoryRouter, {
    key: search,
    initialEntries: [`/__dev/flow-explorer?${search}`],
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, h(SidePanelLayout, { documentFlow: true }, h(Guide, { businessCatalog }))))
  const plan = exception.plans[0]
  await render(`flow_exception=${exception.key}&flow_decision=${plan.key}`)
  const root = harness.container
  const detail = root.querySelector('[aria-label="流程详情"]')
  assert(detail.querySelector(`[data-exception-plan="${plan.key}"] [data-business-flow]`))
  assert(root.querySelector('[data-relation-filters]'))
  assert.deepEqual([...detail.querySelectorAll('.erp-dev-reading-section > h3')].map((heading) => heading.textContent), ['完成条件与撤销规则'])
  assert.equal(detail.querySelector('a'), null)
  assert.equal(detail.querySelector('[aria-label="关联业务链"] p').textContent, businessCatalog.businessChains.find((chain) => chain.key === exception.business_chain).summary)
  assert(root.querySelector('[data-fulfillment-chain]'))
  assert(!root.querySelector('[data-finance-relationships]'))
  for (const invalid of [
    'flow_exception_origin=sales_order',
    'flow_decision=not_registered',
    'flow_exception_step=reinspect',
    'flow_decision=original_rework&flow_exception_step=end:original',
  ]) {
    await render(`flow_exception=production_quality&${invalid}`)
    assert.match(root.querySelector('[role="alert"]').textContent, /未登记组合不生成数据/u)
    assert.equal(root.querySelectorAll('[data-exception-guide], [data-exception-plan], [data-selected-exception-node]').length, 0)
  }
})
