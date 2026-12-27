import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calendarMonthDays,
  calendarYearPage,
  defaultTaskCalendarDate,
  isCalendarDate,
  readTaskCalendarState,
  shiftCalendarMonth,
  requireTaskCalendarResponse,
} from './workflowTaskCalendar.mjs'

test('待办日历每页 12 年，首尾与可查询日期范围一致', () => {
  assert.equal(isCalendarDate('1899-12-31'), false)
  assert.equal(isCalendarDate('1900-01-01'), true)
  assert.equal(isCalendarDate('9998-12-31'), true)
  assert.equal(isCalendarDate('9999-01-01'), false)
  assert.equal(calendarYearPage(1900)[0], 1900)
  const years = calendarYearPage(2026)
  assert.deepEqual(years, Array.from({ length: 12 }, (_, index) => 2020 + index))
  assert.equal(calendarYearPage(2019).at(-1), 2019)
  assert.equal(calendarYearPage(2032)[0], 2032)
  assert.deepEqual(calendarYearPage(9998), Array.from({ length: 11 }, (_, index) => 9988 + index))
})

test('跨年沿用切月的默认日期，闰日不带入平年', () => {
  const today = '2024-02-29'
  const next = shiftCalendarMonth('2024-02', 12)
  assert.equal(defaultTaskCalendarDate(next, today), '2025-02-01')
  assert.equal(defaultTaskCalendarDate(shiftCalendarMonth(next, -12), today), today)
})

test('calendar restores a valid selection and rejects impossible dates', () => {
  assert.deepEqual(
    readTaskCalendarState(
      'layout=calendar&month=2026-02&day=2026-02-29',
      '2026-10-14'
    ),
    { layout: 'calendar', month: '2026-02', selection: '2026-02-01' }
  )
  assert.equal(
    readTaskCalendarState('month=2026-10&day=overdue').selection,
    'overdue'
  )
  assert.equal(shiftCalendarMonth('2026-12', 1), '2027-01')
  assert.equal(shiftCalendarMonth('2026-01', -1), '2025-12')
  const days = calendarMonthDays('2024-02')
  assert.equal(days.length, 42)
  assert.equal(days.filter(Boolean).length, 29)
  assert.equal(days[3], '2024-02-01')
})

test('calendar contract rejects stale dates, partial counts, terminal and mismatched tasks', () => {
  const query = {
    calendar_month: '2026-10',
    calendar_selection: '2026-10-14',
    limit: 30,
  }
  const task = {
    id: 1,
    version: 1,
    task_status_key: 'ready',
    due_at: Date.parse('2026-10-13T16:00:00Z') / 1000,
  }
  const calendar = {
    month: '2026-10',
    selection: '2026-10-14',
    days: { '2026-10-14': 1 },
    total: 1,
    overdue: 0,
    undated: 0,
    offset: 0,
    limit: 30,
    snapshot_at: task.due_at,
    revision: 'a'.repeat(64),
    items: [task],
  }
  assert.equal(requireTaskCalendarResponse({ calendar }, query), calendar)
  for (const patch of [
    { month: '2026-11' },
    { total: 2 },
    { items: [] },
    { days: { '2026-09-30': 1 } },
    { items: [{ ...task, task_status_key: 'done' }] },
    { items: [{ ...task, due_at: null }] },
  ]) {
    assert.throws(() =>
      requireTaskCalendarResponse(
        { calendar: { ...calendar, ...patch } },
        query
      )
    )
  }
})
