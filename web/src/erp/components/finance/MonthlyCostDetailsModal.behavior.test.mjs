import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

function makeSavedSourceChangedTrial() {
  return {
    id: 45,
    orderNo: 'TEST-YS-261229V10-SC045',
    product: '海盐企鹅',
    sourceChanged: true,
    progress: '',
    savedResult: {
      total: 9635n,
      ending: 1600n,
      finished: 8035n,
      variance: 4635n,
      status: '待核',
      ready: false,
      errors: { review: '来源已变化，请重新核对' },
    },
    amounts: {
      opening: '0',
      issued: '42.5',
      returned: '0',
      outsourced: '0.85',
      labor: '41',
      overhead: '12',
      ending: '16',
      plan: '50',
    },
    references: {
      opening: '2026-12 工单核对第 1 版',
      issued: '2026-12 工单核对第 1 版（实耗净额）',
      returned: '已含在实耗净额',
      outsourced: '2026-12 工单核对第 1 版',
      labor: '车间计件工资核对表',
      overhead: '车间工时分摊表',
      ending: '期末盘点',
      plan: '计划成本',
    },
    costReceipt: {
      production_order_id: 45,
      period: '2026-12',
      revision: 1,
      actor: 'demo_finance',
      saved_at: 1798600000,
    },
  }
}

test('新版与来源变化并存时标明本地试算及重核顺序，应用不替换旧依据', async (t) => {
  const ui = await businessFormHarness(t)
  const { default: Modal } = await import('./MonthlyCostDetailsModal.jsx')
  const trial = { ...makeSavedSourceChangedTrial(), latestRevision: 2 }
  const applied = []
  await ui.render(createElement(Modal, {
    month: '2026-12', trial, sourceVisible: true, onApply: (value) => applied.push(value), onClose: () => {},
  }))
  const dialog = document.querySelector('.ant-modal')
  assert.match(dialog.querySelector('.ant-alert-warning').textContent, /本地试算.*来源已变化.*带回第 2 版.*用料核对/u)
  const submit = [...dialog.querySelectorAll('button')].find((button) => button.textContent.includes('应用试算'))
  await act(async () => { submit.click() })
  await ui.flush()
  assert.equal(applied.length, 1)
  assert.equal(applied[0].costReceipt.revision, 1)
  assert.equal(applied[0].latestRevision, 2)
})

test('source-changed saved trial renders placeholder without clear button for empty progress and applies cleanly', async (t) => {
  const ui = await businessFormHarness(t)
  const { default: MonthlyCostDetailsModal } = await import('./MonthlyCostDetailsModal.jsx')
  const trial = makeSavedSourceChangedTrial()
  const applied = []

  await ui.render(createElement(MonthlyCostDetailsModal, {
    month: '2026-12',
    trial,
    sourceVisible: true,
    onApply: (next) => { applied.push(next) },
    onClose: () => {},
  }))

  const dialog = document.body.querySelector('.ant-modal')
  assert.ok(dialog, 'modal should render')
  assert.match(dialog.textContent, /待核 · 来源已变化，请重新核对/u)
  assert.match(dialog.textContent, /用料核对/u)

  const select = dialog.querySelector('.ant-select')
  assert.ok(select, 'progress select should render')
  assert.equal(select.querySelector('.ant-select-selection-placeholder')?.textContent, '请选择')
  assert.equal(select.querySelector('.ant-select-clear'), null)

  const okButton = Array.from(dialog.querySelectorAll('button')).find((node) => node.textContent?.includes('应用试算'))
  assert.ok(okButton, '应用试算 button should exist')
  await act(async () => { okButton.click() })
  await ui.flush()

  assert.equal(applied.length, 1)
  assert.equal(applied[0], trial)
})

test('selecting and clearing progress updates trial progress and restores placeholder', async (t) => {
  const ui = await businessFormHarness(t)
  const { default: MonthlyCostDetailsModal } = await import('./MonthlyCostDetailsModal.jsx')
  const trial = makeSavedSourceChangedTrial()
  const applied = []

  await ui.render(createElement(MonthlyCostDetailsModal, {
    month: '2026-12',
    trial,
    sourceVisible: false,
    onApply: (next) => { applied.push(next) },
    onClose: () => {},
  }))

  await ui.select('期末完工进度', '部分完工')
  const dialog = document.body.querySelector('.ant-modal')
  assert.match(dialog.textContent, /96\.35 = 在制 16\.00 \+ 完工 80\.35/u)
  const clearButton = dialog.querySelector('.ant-select-clear')
  assert.ok(clearButton, 'clear button should appear after selecting progress')

  await act(async () => {
    clearButton.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  })
  await ui.flush()
  assert.equal(dialog.querySelector('.ant-select-selection-placeholder')?.textContent, '请选择')
  assert.equal(dialog.querySelector('.ant-select-clear'), null)
  assert.match(dialog.textContent, /待核 · 请选择期末完工进度/u)

  await ui.select('期末完工进度', '部分完工')
  const okButton = ui.button('应用试算')
  await ui.click(okButton)

  assert.equal(applied.length, 1)
  assert.equal(applied[0].progress, 'partial')
})
