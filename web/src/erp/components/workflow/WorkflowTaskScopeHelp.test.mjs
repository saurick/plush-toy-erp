import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import { installTestDOM, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

test('progress help explains each section while record help follows the selected record scope', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: ScopeHelp }] = await Promise.all([
    import('react-dom/client'),
    import('./WorkflowTaskScopeHelp.jsx'),
  ])
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    dom.restore()
  })
  const render = async (props) => act(async () => root.render(createElement(ScopeHelp, props)))
  const open = async () => act(async () => container.querySelector('button').click())
  const help = (label = '订单任务进度') => document.querySelector(`.workflow-task-scope-help[aria-label="${label}说明"]`)

  await render({ kind: 'flow' })
  assert.equal(container.querySelector('button').getAttribute('aria-label'), '查看本次流程说明')
  await open()
  assert.match(help('本次流程').textContent, /本任务所处的流程.*来源单据已记录的流程和步骤/u)
  assert.doesNotMatch(help('本次流程').textContent, /整单进度|处理记录范围/u)
  await act(async () => help('本次流程').querySelector('button').click())
  assert.equal(document.activeElement === container.querySelector('button'), true)

  await render({ kind: 'progress' })
  assert.equal(container.querySelector('button').getAttribute('aria-label'), '查看任务进度说明')
  await open()
  assert.match(help('任务进度').textContent, /同一份清单.*默认展开本任务所在环节.*多个环节可以同时展开/u)
  assert.match(help('任务进度').textContent, /只显示当前账号有权查看的任务/u)
  await act(async () => help('任务进度').querySelector('button').click())
  assert.equal(document.activeElement === container.querySelector('button'), true)

  await render({ kind: 'records', scope: 'flow' })
  await open()
  assert.equal(container.querySelector('button').getAttribute('aria-expanded'), 'true')
  assert.equal(Boolean(help('处理记录范围')), true)
  assert.equal(help('处理记录范围').querySelectorAll('[data-included]').length, 2)
  assert.match(help('处理记录范围').textContent, /当前任务和这次相关任务/u)
  await render({ kind: 'records', scope: 'task' })
  assert.equal(help('处理记录范围').querySelectorAll('[data-included]').length, 1)
  assert.equal(help('处理记录范围').querySelector('[data-included]').textContent, '当前任务的记录')
  assert.match(help('处理记录范围').textContent, /没有其他关联任务时，内容相同/u)
  await act(async () => {
    container.querySelector('button').dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'Escape', bubbles: true, cancelable: true,
    }))
  })
  assert.equal(container.querySelector('button').getAttribute('aria-expanded'), 'false')
})

test('existing description help keeps its click and Escape behavior', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { BusinessHelpLabel }] = await Promise.all([
    import('react-dom/client'),
    import('../help/BusinessContextHelp.jsx'),
  ])
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    dom.restore()
  })
  await act(async () => root.render(createElement(BusinessHelpLabel, {
    label: '原有字段', description: '原有字段的补充说明',
  })))
  const trigger = container.querySelector('button')
  await act(async () => trigger.click())
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  assert.match(document.querySelector('.erp-business-inline-help-popover').textContent, /原有字段的补充说明/u)
  await act(async () => trigger.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true,
  })))
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
})
