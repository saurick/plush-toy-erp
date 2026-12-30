import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'
import { durationText, elapsedSeconds, timedTrackingStages } from './workflowDurations.mjs'

const start = 1790384400
const hour = 3600

test('流程耗时按同次节点计算，退回与实际重办分开计数', () => {
  assert.equal(elapsedSeconds(null, start), null)
  assert.equal(elapsedSeconds(start, start - 1), null)
  assert.equal(durationText(elapsedSeconds(start, null)), '')
  assert.equal(durationText(elapsedSeconds(start, start)), '不足 1 分钟')
  const task = { task_id: 11, node_instance_id: 1, owner_role_key: 'boss', status: 'rejected' }
  const next = { ...task, task_id: 12, node_instance_id: 2, status: 'ready', assignee_name: '小王' }
  const node = { id: 1, node_type: 'approval', node_key: 'order_approval', status: 'completed', outcome: 'rejected', started_at: start, completed_at: start + hour }
  const data = {
    summary: { kind: 'process', current_tasks: [], snapshot_at: start + 38 * hour },
    tasks: [task],
    nodes: [node],
    events: [{ id: 89, task_id: 11, event_type: 'status_changed', from_status_key: 'ready', to_status_key: 'rejected', created_at: start + hour, reason: '请补齐规格' }],
  }
  assert.equal(timedTrackingStages(data).loopLabel, '退回 ×1')
  data.tasks.push(next)
  data.summary.current_tasks.push(next)
  data.nodes.push({ ...node, id: 2, status: 'active', attempt: 2, outcome: null, started_at: start + hour, completed_at: null })
  const model = timedTrackingStages(data)
  assert.equal(model.loopLabel, '退回重办 ×1')
  assert.equal(model.items[0].seconds, hour)
  assert.equal(model.items[0].records[0].reason, '请补齐规格')
  assert.equal(model.items[1].seconds, 37 * hour)
  assert.equal(model.items[1].records.length, 0)
  assert.match(model.items[1].responsibility, /老板.*小王/u)
  assert.equal(model.longest, 37 * hour)
})

test('异常阶段占比按全范围计数，未闭环按真实发生时间提示，时间轴按开始时间排序', async (t) => {
  const ui = await businessFormHarness(t)
  const { ExceptionDistribution, ExceptionDwell, WorkflowExceptionDetails } = await import('./WorkflowExceptionBoard.jsx')
  const selected = []
  const chart = (data) => createElement(ExceptionDistribution, { data, onSelect: (key) => selected.push(key) })
  await ui.render(chart({ pending_plan: 0, executing: 0, open: 0, closed: 0 }))
  assert.equal(document.querySelector('.erp-percentage-stack'), null)
  const phaseCounts = () => [...document.querySelectorAll('.erp-filter-chip__count')].map((node) => node.textContent)
  assert.deepEqual(phaseCounts(), ['0', '0', '0'])
  await ui.render(chart(undefined))
  assert.deepEqual(phaseCounts(), ['—', '—', '—'])
  await ui.render(chart({ pending_plan: 1, executing: 0, open: 1, closed: 20000 }))
  assert.deepEqual(phaseCounts(), ['1 · <0.01%', '0 · 0%', '20000 · 99.99%'])
  assert.equal(document.querySelectorAll('.erp-percentage-stack__track button').length, 2)
  await ui.click(document.querySelectorAll('.erp-filter-chip')[1])
  assert.deepEqual(selected, ['executing'])
  await ui.render(chart({ pending_plan: 2, executing: 1, open: 3, closed: 1 }))
  await ui.click(document.querySelector('.erp-percentage-stack__track button'))
  assert.deepEqual(selected, ['executing', 'pending_plan'])
  assert.deepEqual(phaseCounts(), ['2 · 50%', '1 · 25%', '1 · 25%'])
  const item = {
    key: 'quality:1',
    state: 'executing',
    number: 'WIP-1681-FINISHED_GOODS',
    disposition: 'REWORK',
    occurred_at: '2026-09-26T01:00:00Z',
    occurred_unix: start,
    snapshot_at: start + 72 * hour,
    task_ids: [2, 1],
    orders: [],
    quality_photo_sources: [],
    recheck_failures: 1,
    awaiting_recheck: true,
    tasks: [
      { id: 2, task_name: '再次复检', task_status_key: 'ready', owner_role_key: 'quality', created_at: start + 48 * hour },
      { id: 1, task_name: '确认方案', task_status_key: 'done', owner_role_key: 'boss', created_at: start + hour, completed_at: start + 2 * hour },
    ],
  }
  await ui.render(createElement(WorkflowExceptionDetails, { item }))
  assert.match(document.querySelector('.tracking-reading__header [data-risk="danger"]').textContent, /已滞留 72 小时/u)
  assert.match(document.querySelector('.workflow-exceptions__route [aria-current]').textContent, /复检核销闭环/u)
  assert.match(document.querySelector('.workflow-exceptions__loop').textContent, /复检不合格 ×1/u)
  assert.match(document.querySelector('.workflow-exceptions__timeline').textContent, /确认方案.*历时 1 小时.*再次复检.*已停留 24 小时.*关注/u)
  for (const patch of [{ state: 'closed' }, { state: 'corrected' }, { occurred_unix: null }]) {
    await ui.render(createElement(ExceptionDwell, { item: { ...item, ...patch } }))
    assert.equal(document.querySelector('.workflow-duration'), null)
  }
})
