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
    await harness.act(() => navigateToStage(`/__dev/status-flows?flow_stage=${step.stage}`))
    const rules = root.querySelector('[data-stage-handling]')
    for (const text of [step.handling.issues, step.handling.action, step.handling.resume]) assert(rules.textContent.includes(text))
    assert.equal(rules.closest('details'), null, '一般受阻说明直接显示')
    if (step.subflow) assert(root.querySelector('.erp-dev-fulfillment-guide__subflow [data-business-flow]'))
    const relatedStages = step.handling.task_stages.filter((key) => !step.stages.includes(key))
    assert.deepEqual(
      [...rules.querySelectorAll('.erp-dev-fulfillment-guide__links > span')].map((node) => node.textContent),
      relatedStages.map((key) => {
        const stage = catalog.stages.find((item) => item.key === key)
        return [stage.group, stage.label].filter(Boolean).join(' · ')
      })
    )
    assert(!rules.querySelector('a[href^="/erp/"]'))
    const related = root.querySelector('[aria-label="关联业务链"]')
    assert.equal(related.querySelector('strong').textContent, businessCatalog.businessChains.find((chain) => chain.key === step.business_chain).label)
    assert.equal(related.querySelector('a'), null)
  }
})

test('异常详情只展示当前方案和链路说明，财务关联概览使用独立页签', async (t) => {
  const harness = await createReactTestHarness(t)
  const { default: Guide } = await import('./TaskFulfillmentGuide.jsx')
  const exception = catalog.exception_guides.find((guide) => guide.key === 'production_quality')
  const render = (search) => harness.render(h(MemoryRouter, {
    key: search,
    initialEntries: [`/__dev/status-flows?${search}`],
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, h(Guide, { businessCatalog })))
  const plan = exception.plans[0]
  await render(`flow_tab=exceptions&flow_exception=${exception.key}&flow_decision=${plan.key}`)
  const root = harness.container
  const detail = root.querySelector('[aria-label="流程详情"]')
  assert(detail.querySelector(`[data-exception-plan="${plan.key}"] [data-business-flow]`))
  assert(!root.querySelector('[data-relation-filters]'))
  assert.deepEqual([...detail.querySelectorAll('.erp-dev-reading-section > h3')].map((heading) => heading.textContent), ['完成条件与撤销规则'])
  assert.equal(detail.querySelector('a'), null)
  assert.equal(detail.querySelector('[aria-label="关联业务链"] p').textContent, businessCatalog.businessChains.find((chain) => chain.key === exception.business_chain).summary)
  await render('flow_tab=finance&flow_role=purchase')
  await harness.flush()
  assert.deepEqual([...root.querySelectorAll('[aria-label="流程视图"] [role="tab"]')].map((node) => node.textContent),
    ['订单全流程', '异常处理', '财务关联概览'])
  assert.ok(root.querySelector('[data-finance-relationships]'))
  assert(!root.querySelector('[data-relation-filters]'))
  assert.equal(root.querySelectorAll('[data-finance-overview] [data-finance-node]').length, 12)
  assert(!root.querySelector('[data-finance-overview] [data-role-match]'))
})
