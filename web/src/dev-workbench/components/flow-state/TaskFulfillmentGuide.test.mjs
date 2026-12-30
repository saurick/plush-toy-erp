import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../../common/consts/workflowTaskDiscovery.generated.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as businessCatalog } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

async function mount(t, url = '/__dev/flow-explorer?workspace=atlas') {
  const harness = await createReactTestHarness(t)
  const { default: Guide } = await import('./TaskFulfillmentGuide.jsx')
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const navigation = {}
  function Probe() { Object.assign(navigation, { location: useLocation(), navigate: useNavigate() }); return h(Guide, { businessCatalog }) }
  await harness.render(h(MemoryRouter, { initialEntries: [url], future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(SidePanelLayout, { documentFlow: true }, h(Probe))))
  const root = harness.container
  const click = async (selector) => { const el = typeof selector === 'string' ? root.querySelector(selector) : selector; assert(el, selector); await harness.act(() => { el.focus(); el.dispatchEvent(new harness.runtimeWindow.MouseEvent('click', { bubbles: true })) }); await harness.flush() }
  const choose = async (name, label) => {
    await click(`button[aria-label^="${name}："]`)
    const option = [...harness.runtimeWindow.document.querySelectorAll(`[role="group"][aria-label="${name}"] button`)].find((item) => item.textContent === label)
    assert(option, label)
    await harness.act(() => option.click())
    await harness.flush()
  }
  return { harness, root, navigation, click, choose, back: () => harness.act(() => navigation.navigate(-1)), params: () => new URLSearchParams(navigation.location.search) }
}

test('每个环节都有原位异常入口，筛选和专项来源按本环节登记', async (t) => {
  const { root, click, params, back } = await mount(t)
  assert.equal(root.querySelectorAll('[data-chain-stage]').length, 17)
  assert.equal(root.querySelectorAll('[data-stage-exception]').length, catalog.fulfillment_flow.length)
  for (const step of catalog.fulfillment_flow) {
    const branches = [...root.querySelectorAll(`[data-stage-exception="${step.stage}"]`)]
    assert.equal(branches.length, 1)
    assert.equal(branches[0].textContent.trim(), '异常处理')
  }
  await click('[data-chain-stage="handwork_execute"] [data-stage-card]')
  assert(root.querySelector('[data-stage-normal="handwork_execute"] [data-business-flow]'))
  assert.equal(params().get('flow_stage'), 'handwork_execute')
  assert(!root.querySelector('[aria-label="环节办理方式"]'))
  await click('[data-stage-exception="cutting_quality"]')
  assert.equal(params().get('flow_exception_origin'), 'cutting_quality')
  assert.equal(params().get('flow_decision'), 'original_rework')
  assert(root.querySelector('[data-exception-guide="production_quality"] [data-business-flow]'))
  await back()
  assert.equal(params().has('flow_exception'), false)
  assert(root.querySelector('[data-stage-normal="handwork_execute"] [data-business-flow]'))
  assert(root.ownerDocument.activeElement === root.querySelector('[data-stage-exception="cutting_quality"]'))
})

test('两个独立异常均可返回原首付流程及子步骤，关联任务和单据不串入原环节', async (t) => {
  const { root, click, params, back } = await mount(t, '/__dev/flow-explorer?workspace=atlas&flow_stage=supplier_advance&flow_substep=actual')
  const open = (label) => click([...root.querySelectorAll('.erp-dev-chain__independent button')].find((button) => button.textContent === label))
  for (const [key, label] of [['outsourcing_rejection', '委外产品回货拒收'], ['over_issue', '生产超领材料']]) {
    await open(label)
    assert(root.querySelector(`[data-exception-guide="${key}"] [data-business-flow]`))
    assert.equal(params().get('flow_stage'), 'supplier_advance')
    assert.equal(params().get('flow_substep'), 'actual')
    assert.equal(params().has('flow_exception_origin'), false, '返回位置不是独立异常的业务来源')
    assert(!root.querySelector('[aria-label="相关任务"] a[href$="stage_key=payment"]'))
    assert(!root.querySelector('.erp-dev-fulfillment-guide__detail-actions'))
    await back()
    assert(root.querySelector('[data-stage-normal="supplier_advance"] [data-business-flow]'))
    assert.equal(root.querySelector('[data-selected-substep]').dataset.selectedSubstep, 'actual')
    assert.equal(params().has('flow_exception'), false)
    assert.equal(root.ownerDocument.activeElement.textContent, label)
  }
  await open('委外产品回货拒收')
  await open('生产超领材料')
  await back()
  assert.equal(params().get('flow_exception'), 'outsourcing_rejection')
  await back()
  assert.equal(root.querySelector('[data-selected-substep]').dataset.selectedSubstep, 'actual')
})

test('直达异常链接可选择主环节，改选主环节清理旧异常与子步骤', async (t) => {
  const { root, click, params } = await mount(t, '/__dev/flow-explorer?workspace=atlas&flow_stage=supplier_advance&flow_substep=actual&flow_exception=over_issue&flow_exception_step=approval')
  assert.equal(params().get('flow_substep'), 'actual')
  await click('[data-chain-stage="supplier_advance"] [data-stage-card]')
  assert(root.querySelector('[data-stage-normal="supplier_advance"]'))
  assert.equal(params().has('flow_exception_step'), false)
  await click('[data-stage-exception="cutting_quality"]')
  assert.equal(params().get('flow_stage'), 'cutting_quality')
  assert.equal(params().has('flow_substep'), false)
  await click('[data-chain-stage="supplier_advance"] [data-stage-card]')
  assert(root.querySelector('[data-stage-normal="supplier_advance"]'))
  assert.equal(params().has('flow_exception'), false)
  assert.equal(params().has('flow_exception_origin'), false)
})

test('未指定主环节只显示总图，独立异常不补造业务来源', async (t) => {
  const { root, click, params } = await mount(t)
  assert(!root.querySelector('[aria-label="流程详情"]'))
  assert(root.querySelector('[aria-label="订单履约总图画布"]'))
  await click([...root.querySelectorAll('.erp-dev-chain__independent button')].find((button) => button.textContent === '生产超领材料'))
  assert.equal(params().has('flow_stage'), false)
  assert(!root.querySelector('button[aria-label^="返回 "]'))
  await click('.app-panel-close')
  assert(!root.querySelector('[aria-label="流程详情"]'))
  assert.equal(params().has('flow_stage'), false)
  assert.equal(params().has('flow_exception'), false)
})

test('在同一抽屉切换异常，不猜测发生环节', async (t) => {
  const { root, click, choose, params } = await mount(t)
  const canvas = root.querySelector('[data-fulfillment-chain]')
  await click('.erp-dev-chain__independent button')
  const typePicker = root.querySelector('button[aria-label^="异常类型："]')
  assert(typePicker)
  assert.equal(root.querySelectorAll('[data-handling-entry]').length, 0)
  await choose('异常类型', '裁片、皮套与成品不合格')
  assert(root.querySelector('button[aria-label^="异常类型："]') === typePicker)
  assert.equal(params().has('flow_exception_origin'), false)
  assert.equal(params().has('flow_stage'), false)
  await choose('异常类型', '生产超领材料')
  assert(!root.querySelector('button[aria-label^="发生环节："]'), '独立业务不显示空的发生环节选择器')
  assert(root.querySelector('[data-exception-guide="over_issue"] [data-business-flow]'))
  await click('.app-panel-close')
  assert(root.querySelector('[data-fulfillment-chain]') === canvas)
  assert.equal(params().has('flow_exception'), false)
  assert(root.querySelector('[data-fulfillment-chain]'))
  assert(!root.textContent.includes('返回完整流程'))
})

test('方案及选中节点随链接恢复，非法来源显式失败', async (t) => {
  const { root, navigation, harness } = await mount(t, '/__dev/flow-explorer?flow_exception=production_quality&flow_exception_origin=shell_quality&flow_decision=remake&flow_exception_step=end:original')
  assert.equal(root.querySelector('[data-selected-exception-node]').dataset.selectedExceptionNode, 'end:original')
  assert(root.querySelector('[data-exception-plan="remake"] [data-business-flow]'))
  await harness.act(() => navigation.navigate('/__dev/flow-explorer?flow_exception=production_quality&flow_exception_origin=sales_order'))
  assert(root.querySelector('[role="alert"]').textContent.includes('不适用'))
  assert(!root.querySelector('[data-exception-handling]'))
})

test('分栏复用总图，异常返回保留子步骤，关闭仅移除详情选择', async (t) => {
  const { root, params, click } = await mount(t, '/__dev/flow-explorer?flow_role=warehouse&flow_stage=incoming_quality&flow_substep=inbound')
  const canvas = root.querySelector('[aria-label="订单履约总图画布"]')
  assert(root.querySelector('.app-side-target [data-stage-normal="incoming_quality"]'))
  await click('[data-stage-exception="incoming_quality"]')
  await click(root.querySelector('[aria-label=履约环节详情] [role=tab]'))
  assert.equal(root.querySelector('[data-selected-substep]').dataset.selectedSubstep, 'inbound')
  await click('[data-chain-stage="purchasing"] [data-stage-card]')
  assert.equal(root.querySelectorAll('.app-side-target [aria-label="流程详情"]').length, 1)
  assert(root.querySelector('.app-side-target [data-stage-normal="purchasing"]'))
  assert(root.querySelector('[aria-label="订单履约总图画布"]') === canvas)
  await click('.app-panel-close')
  assert.equal(params().get('flow_role'), 'warehouse')
  for (const key of ['flow_stage', 'flow_substep', 'flow_exception', 'flow_exception_origin']) assert(!params().has(key))
  assert(!root.querySelector('[aria-label="流程详情"]'))
})

test('在总图按对象和权限查动作，图形切换只占一个详情区域', async (t) => {
  const { root, choose, params, click } = await mount(t)
  await choose('状态对象', '采购入库')
  await choose('办理权限', '确认采购或成品入库')
  assert.equal(params().get('flow_object'), 'fact.purchase_receipt')
  assert.equal(params().get('flow_permission'), 'warehouse.inbound.confirm')
  await click('[data-graph-node="incoming_quality"]')
  const panel = root.querySelector('[aria-label="流程详情"]')
  assert.equal(panel.querySelectorAll('[data-business-flow]').length, 1)
  assert.equal(panel.querySelector('[data-selected-substep]').dataset.selectedSubstep, 'inbound')
  assert.match(panel.querySelector('[data-relation-action]').textContent, /确认本次合格行入库/u)
  assert.doesNotMatch(panel.textContent, /查看动作关系图|查看本环节关联动作|全部动作/u)
  const drill = () => panel.querySelector('a[aria-label="下钻 L1 所属业务链"]')
  assert.equal(drill().getAttribute('href'), '/__dev/flow-explorer?scene=purchase_to_inventory')
  await click('[data-stage-exception="incoming_quality"]')
  assert.equal(panel.querySelectorAll('[data-business-flow]').length, 1)
  assert.equal(params().get('flow_decision'), 'replacement')
  assert.equal(params().get('flow_permission'), 'warehouse.inbound.confirm')
  await click('[data-handling-plan="return_to_vendor"]')
  assert.equal(params().has('flow_exception_step'), false)
  await click(panel.querySelector('[aria-label=履约环节详情] [role=tab]'))
  assert.equal(panel.querySelector('[data-selected-substep]').dataset.selectedSubstep, 'inbound')
  await click(panel.querySelectorAll('[aria-label=履约环节详情] [role=tab]')[1])
  assert.equal(params().get('flow_decision'), 'return_to_vendor')
  assert.equal(params().get('flow_handling'), '1')
  assert.equal(drill().getAttribute('href'), '/__dev/flow-explorer?scene=purchase_to_inventory', '异常方案不改变环节所属业务链')
  await choose('办理权限', '全部权限')
  assert.equal(params().has('flow_permission'), false)
  assert.equal(params().get('flow_object'), 'fact.purchase_receipt')
})
