import assert from 'node:assert/strict'
import test from 'node:test'
import React, { createElement } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('配置摘要与页面操作同行，不能生成筛选入口或记录操作', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel } = await import('./BusinessListLayout.jsx')
  await harness.render(createElement(BusinessOperationPanel, {
    commandSummary: createElement('span', { role: 'status' }, '已生效'),
    actions: createElement('button', null, '保存并生效'),
  }))
  const command = document.querySelector('.erp-business-operation-panel__command')
  assert.equal(command.querySelector('[role="status"]').textContent, '已生效')
  assert.equal(command.querySelector('button').textContent, '保存并生效')
  assert.equal(document.querySelector('.erp-business-operation-panel__selection, .erp-business-operation-panel__quick, .erp-business-operation-panel__filter'), null)
})

test('列表汇总归操作区，隐藏记录操作时仍可见，撤下后不占位', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel } = await import('./BusinessListLayout.jsx')
  const render = (summary) => harness.render(createElement(BusinessOperationPanel, {
    actions: createElement('button', null, '查询'), showSelection: false, summary,
  }))
  await render(createElement('span', null, '合计 0 张'))
  const panel = document.querySelector('.erp-business-operation-panel')
  assert.equal(panel.querySelector('.erp-business-operation-panel__summary[data-toolbar-surface]').textContent, '合计 0 张')
  assert.equal(panel.querySelector('.erp-business-operation-panel__selection'), null)
  await render(null)
  assert.equal(panel.querySelector('.erp-business-operation-panel__summary'), null)
})

test('记录范围外露时可直接单选，非法范围恢复当前，普通列表保留原面板', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel } = await import('./BusinessListLayout.jsx')
  const { default: LifecycleScopeFilter } = await import('./LifecycleScopeFilter.jsx')
  const changes = []
  const render = (inline, value) => harness.render(createElement(BusinessOperationPanel, {
    filters: createElement(LifecycleScopeFilter, {
      inline, value, onChange: (scope) => changes.push(scope),
    }),
  }))
  await render(true, 'invalid')
  const quick = document.querySelector('[aria-label="快捷筛选"] [aria-label="记录范围"]')
  assert.equal(quick.querySelectorAll('button').length, 3)
  assert.equal(quick.querySelector('[aria-pressed="true"]').textContent, '当前记录')
  assert.equal(document.querySelector('button[aria-label="筛选"]'), null)
  await harness.click(harness.button('历史记录'))
  await render(true, 'history')
  assert.equal(harness.button('历史记录').getAttribute('aria-pressed'), 'true')
  await harness.click(harness.button('全部记录'))
  assert.deepEqual(changes, ['history', 'all'])
  await render(false, 'all')
  assert.equal(document.querySelector('[aria-label="快捷筛选"]'), null)
  assert.ok(document.querySelector('button[aria-label="筛选"]'))
})

test('共享筛选只在存在可清空的条件时显示直接清空入口', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel, BusinessSearchInput, SelectFilter } = await import('./BusinessListLayout.jsx')
  const filters = createElement(SelectFilter, { value: '', options: [{ value: '', label: '全部' }] })
  const clear = () => document.querySelector('button[aria-label="清空筛选"]')
  for (const activeFilterCount of [0, undefined]) {
    await harness.render(createElement(BusinessOperationPanel, { filters, onClearFilters() {}, activeFilterCount }))
    assert.equal(clear(), null)
  }
  await harness.render(createElement(BusinessOperationPanel, { filters, activeFilterCount: 1 }))
  assert.equal(clear(), null, '没有清空回调时不展示动作')
  await harness.render(createElement(BusinessOperationPanel, { filters, onClearFilters() {}, activeFilterCount: 1 }))
  assert.ok(clear())
  assert.equal(document.querySelector('button button'), null, '打开和清空使用两个独立按钮')
  await harness.render(createElement(BusinessOperationPanel, {
    filters: createElement(BusinessSearchInput, { value: '', onSearch() {} }),
    onClearFilters() {},
    activeFilterCount: 1,
  }))
  assert.equal(clear(), null, '只有搜索时不额外生成筛选入口')
})

test('直接清空只调用一次原回调、恢复结果与焦点，重新筛选仍可用', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel, BusinessSearchInput, SelectFilter } = await import('./BusinessListLayout.jsx')
  let cleared = 0
  const opens = []
  function Example() {
    const [status, setStatus] = React.useState('ready')
    return createElement(BusinessOperationPanel, {
      onClearFilters() { cleared += 1; setStatus('') },
      activeFilterCount: Number(Boolean(status)),
      onFiltersOpenChange(open) { opens.push(open) },
      filters: createElement(React.Fragment, null, createElement(BusinessSearchInput, { value: '小熊', onSearch() {} }), createElement(SelectFilter, {
          'aria-label': '任务状态',
value: status,
onChange: setStatus,
          options: [{ value: '', label: '全部' }, { value: 'ready', label: '待处理' }],
        })
      ),
    }, createElement('output', null, status ? '共 1 条' : '共 2 条'))
  }
  await harness.render(createElement(Example))
  const trigger = () => document.querySelector('button[aria-haspopup="dialog"]')
  await harness.click(document.querySelector('button[aria-label="清空筛选"]'))
  assert.equal(cleared, 1)
  assert.equal(trigger().getAttribute('aria-expanded'), 'false')
  assert.equal(opens.includes(true), false, '直接清空不会打开面板')
  assert.equal(document.querySelector('output').textContent, '共 2 条')
  assert.equal(document.querySelector('input').value, '小熊', '组件不另行改写页面搜索条件')
  assert.equal(document.querySelector('button[aria-label="清空筛选"]'), null)
  assert.equal(document.activeElement, trigger())
  await harness.click(trigger())
  await harness.click(harness.button('待处理'))
  await harness.click(harness.button('收起'))
  assert.ok(document.querySelector('button[aria-label="清空筛选"]'))
  assert.equal(document.querySelector('output').textContent, '共 1 条')
  assert.equal(trigger().querySelector('.erp-control-count').textContent, '1')
  assert.equal(trigger().querySelector('.anticon-filter + span').textContent, '筛选')
  assert.equal(trigger().getAttribute('aria-label'), '筛选，已应用 1 项')
  assert.equal(trigger().getAttribute('aria-expanded'), 'false')
})

test('受控面板直接清空会关闭并恢复焦点，面板内清空保留面板', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessOperationPanel, SelectFilter } = await import('./BusinessListLayout.jsx')
  let cleared = 0
  function Example() {
    const [open, setOpen] = React.useState(false)
    const [value, setValue] = React.useState('ready')
    return createElement(BusinessOperationPanel, {
      filtersOpen: open,
      onFiltersOpenChange: setOpen,
      activeFilterCount: Number(Boolean(value)),
      onClearFilters() { cleared += 1; setValue('') },
      filters: createElement(SelectFilter, {
        'aria-label': '任务状态',
value,
onChange: setValue,
        options: [{ value: '', label: '全部' }, { value: 'ready', label: '待处理' }],
      }),
    })
  }
  await harness.render(createElement(Example))
  const trigger = document.querySelector('button[aria-haspopup="dialog"]')
  await harness.click(trigger)
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  await harness.click(document.querySelector('button[aria-label="清空筛选"]'))
  assert.equal(cleared, 1)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, trigger)
  await harness.click(trigger)
  await harness.click(harness.button('待处理'))
  await harness.click(harness.button('清空筛选'))
  assert.equal(cleared, 2)
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  assert.ok(document.querySelector('[role="dialog"][aria-label="筛选条件"]').contains(document.activeElement))
})
