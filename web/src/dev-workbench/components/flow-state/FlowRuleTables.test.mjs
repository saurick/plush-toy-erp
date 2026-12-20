import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { registerMermaidTestRenderer } from '../../../../scripts/test/mermaidRuntime.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'

registerMermaidTestRenderer()

async function toggleFullRule(harness) {
  await harness.act(() => harness.container.querySelector('.erp-dev-flow-rule-table input[type="checkbox"]').click())
}

test('各办理、启停规则都有简明的条件、结果、受阻与恢复路径', () => {
  for (const flow of catalog.flows) {
    for (const rule of [...flow.actionRules, ...flow.lifecycleRules]) {
      for (const field of ['condition', 'effect', 'blocked', 'recovery']) {
        assert(rule.pathLabels[field]?.trim(), `${flow.label} / ${rule.label} / ${field}`)
      }
    }
  }
})

test('质检纠正只在原判定状态展示，并保留新旧记录与受阻边界', async (t) => {
  const harness = await createReactTestHarness(t)
  const { FlowActionRules } = await import('./FlowRuleTables.jsx')
  const flow = catalog.flows.find((item) => item.key === 'fact.quality_inspection')
  await harness.render(h(FlowActionRules, { flow, stateKey: 'PASSED' }))
  assert(harness.container.textContent.includes('保留原判定，另开待检单'))
  await toggleFullRule(harness)
  for (const text of ['纠正原判定并重新检验', '不把原记录改回待检', '生产在制批次检验不适用', '采购行已入库']) {
    assert(harness.container.textContent.includes(text))
  }
  await harness.render(h(FlowActionRules, { flow, stateKey: 'SUBMITTED' }))
  assert.equal(Boolean(harness.container.querySelector('[data-action-rules]')), false)
})

async function choose(harness, label, value) {
  const input = harness.container.querySelector(`input[role="combobox"][aria-label="${label}"]`)
  await harness.act(() => input.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  await harness.flush()
  const option = [...document.querySelectorAll('.ant-select-item-option')].find((node) => node.textContent === value)
  assert(option, value)
  await harness.act(() => option.click())
}

test('逐个办理动作保留条件、阻断、结果与恢复，选中状态后清除不适用动作', async (t) => {
  const harness = await createReactTestHarness(t)
  const { FlowActionRules } = await import('./FlowRuleTables.jsx')
  const flow = catalog.flows.find((item) => item.key === 'fact.shipment')
  await harness.render(h(FlowActionRules, { flow }))
  for (const rule of flow.actionRules) {
    await choose(harness, '办理动作', rule.label)
    const paths = [...harness.container.querySelectorAll('.erp-dev-flow-rule-detail section')]
    assert.deepEqual(paths.map((row) => [...row.querySelectorAll(':scope > span:not(.anticon)')].map((item) => item.textContent)), [
      [rule.pathLabels.condition, rule.pathLabels.effect], [rule.pathLabels.blocked, rule.pathLabels.recovery],
    ])
    assert.deepEqual(paths.map((row) => row.hasAttribute('data-blocked')), [false, true])
    await toggleFullRule(harness)
    for (const field of ['condition', 'blocked', 'effect', 'recovery']) {
      assert(harness.container.textContent.includes(rule[field]))
    }
    await toggleFullRule(harness)
  }
  await harness.render(h(FlowActionRules, { flow, stateKey: 'SHIPPED' }))
  assert(harness.container.textContent.includes('取消草稿或冲正已出货'))
  assert(!harness.container.textContent.includes('确认实际出货'))
  assert.equal(harness.container.querySelector('[data-source-reference]'), null)
})

test('五类主数据的启停与历史限制仍可逐项核对', async (t) => {
  const harness = await createReactTestHarness(t)
  const { MasterLifecycleRules } = await import('./FlowRuleTables.jsx')
  const flow = catalog.flows.find((item) => item.lifecycleRules.length)
  await harness.render(h(MasterLifecycleRules, { flow }))
  await toggleFullRule(harness)
  for (const rule of flow.lifecycleRules) {
    await choose(harness, '主数据对象', rule.label)
    for (const field of ['condition', 'blocked', 'effect', 'recovery']) {
      assert(harness.container.textContent.includes(rule[field]))
    }
  }
})

test('明确清空办理动作时保留选择入口，并隐藏上一动作的条件与结果', async (t) => {
  const harness = await createReactTestHarness(t)
  const { FlowActionRules } = await import('./FlowRuleTables.jsx')
  const flow = catalog.flows.find((item) => item.key === 'fact.shipment')
  await harness.render(h(FlowActionRules, { flow, selectedKey: 'cancel', onSelect: () => {} }))
  await toggleFullRule(harness)
  assert(harness.container.textContent.includes(flow.actionRules.find((rule) => rule.key === 'cancel').condition))
  await harness.render(h(FlowActionRules, { flow, selectedKey: '', onSelect: () => {} }))
  assert(harness.container.querySelector('input[aria-label="办理动作"]'))
  assert(harness.container.textContent.includes('选择办理动作'))
  assert.equal(harness.container.querySelector('.erp-dev-flow-rule-detail'), null)
})

test('材料启停关联到 BOM 原文和测试，切换对象与清空后不残留', async (t) => {
  const harness = await createReactTestHarness(t)
  const { MasterLifecycleRules } = await import('./FlowRuleTables.jsx')
  const flow = catalog.flows.find((item) => item.lifecycleRules.length)
  const render = (selectedKey) => harness.render(h(MasterLifecycleRules, { flow, selectedKey, onSelect: () => {} }))
  await render('material')
  const links = [...harness.container.querySelectorAll('a')]
  assert.equal(links.length, 2)
  const document = new URL(links[0].getAttribute('href'), 'http://localhost')
  assert.equal(document.pathname, '/__dev/docs')
  assert.equal(document.searchParams.get('path'), 'docs/design/ui-design/交互设计说明.md')
  assert.equal(document.hash, '#bom-material-selection')
  const testing = new URL(links[1].getAttribute('href'), 'http://localhost')
  assert.equal(testing.pathname, '/__dev/testing')
  assert.equal(testing.searchParams.get('coverage'), 'rules')
  assert.equal(testing.searchParams.get('rule'), 'bom-material-selection')
  assert(!harness.container.textContent.includes('用例通过'))
  await render('supplier')
  assert.equal(harness.container.querySelectorAll('a').length, 0)
  await render('material')
  assert.equal(harness.container.querySelectorAll('a').length, 2)
  await render('')
  assert.equal(harness.container.querySelectorAll('a').length, 0)
})
