import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as businessCatalog } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

async function setup(t, initialURL) {
  const harness = await createReactTestHarness(t)
  const { default: Guide } = await import('./TaskFulfillmentGuide.jsx')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  let location
  function Probe() { location = useLocation(); return h(Guide, { businessCatalog }) }
  await harness.render(h(MemoryRouter, { initialEntries: [initialURL], future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(SidePanelLayout, { documentFlow: true }, h(Probe))))
  const root = harness.container
  const picker = (name) => root.querySelector(`button[aria-label^="${name}："]`)
  const clear = async (name) => {
    await harness.act(() => picker(name).click())
    await harness.flush()
    const options = harness.runtimeWindow.document.querySelectorAll(`[role="group"][aria-label="${name}"] button`)
    const reset = [...options].find((item) => item.textContent === '未指定环节')
    assert(reset)
    await harness.act(() => reset.click())
    await harness.flush()
  }
  return { root, picker, clear, harness, params: () => new URLSearchParams(location.search) }
}

test('清空方案清理其节点并回到可点选的方案图', async (t) => {
  const ui = await setup(t, '/__dev/status-flows?flow_exception=purchase_rejection&flow_exception_origin=incoming_quality&flow_decision=replacement&flow_exception_step=arrival')
  const overview = [...ui.root.querySelectorAll('button')].find((button) => button.textContent === '查看全部方案')
  assert(overview)
  await ui.harness.act(() => overview.click())
  await ui.harness.flush()
  assert.equal(ui.params().has('flow_decision'), false)
  assert.equal(ui.params().has('flow_exception_step'), false)
  assert.equal(ui.params().get('flow_exception_origin'), 'incoming_quality')
  assert(!ui.root.querySelector('[data-exception-handling]'))
  const section = ui.root.querySelector('[data-exception-guide="purchase_rejection"]')
  const title = section.querySelector('h4')
  assert(ui.root.ownerDocument.activeElement === title)
  assert(section.querySelector('[data-notation="bpmn"] svg.erp-task-pool [data-gateway="exclusive"]'))
  const choice = section.querySelector('[data-graph-node="return_to_vendor"][role="button"]')
  choice.focus()
  await ui.harness.act(() => choice.dispatchEvent(new ui.harness.runtimeWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  await ui.harness.flush()
  assert.equal(ui.params().get('flow_decision'), 'return_to_vendor')
  assert.equal(ui.params().get('flow_exception_origin'), 'incoming_quality')
  assert(section.querySelector('[data-exception-handling][data-exception-plan="return_to_vendor"] [data-notation="bpmn"]'))
  assert(ui.root.ownerDocument.activeElement === title)
})

test('异常保留订单筛选条件供返回使用，清空来源保留方案和步骤', async (t) => {
  const ui = await setup(t, '/__dev/status-flows?flow_tab=exceptions&flow_role=purchase&flow_permission=warehouse.inbound.confirm&flow_exception=production_quality&flow_exception_origin=shell_quality&flow_decision=original_rework&flow_exception_step=reinspect')
  assert(!ui.root.querySelector('[data-relation-filters]'))
  assert(!ui.root.textContent.includes('当前范围没有匹配的关联动作'))
  await ui.clear('发生环节')
  assert.equal(ui.picker('发生环节').textContent, '未指定环节')
  assert.equal(ui.params().has('flow_exception_origin'), false)
  assert.equal(ui.params().has('flow_stage'), false)
  assert.equal(ui.params().get('flow_role'), 'purchase')
  assert.equal(ui.params().get('flow_permission'), 'warehouse.inbound.confirm')
  assert.equal(ui.params().get('flow_decision'), 'original_rework')
  assert.equal(ui.root.querySelector('[data-selected-exception-node]').dataset.selectedExceptionNode, 'reinspect')
})

test('清空异常来源保留原流程的返回位置和子步骤', async (t) => {
  const ui = await setup(t, '/__dev/status-flows?flow_stage=supplier_advance&flow_substep=actual&flow_exception=finance_settlement&flow_exception_origin=supplier_advance&flow_decision=refund')
  await ui.clear('发生环节')
  assert.equal(ui.params().has('flow_exception_origin'), false)
  assert.equal(ui.params().get('flow_stage'), 'supplier_advance')
  assert.equal(ui.params().get('flow_substep'), 'actual')
  assert.equal(ui.params().get('flow_decision'), 'refund')
  assert(!ui.root.querySelector('button[aria-label^="返回 "]'))
})
