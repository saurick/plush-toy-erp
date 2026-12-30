import test from 'node:test'
import assert from 'node:assert/strict'
import {
  requireMonthReview,
  statementDates,
} from './financeMonthReview.mjs'

const request = { period: '2026-09', item: 'cash' }
const empty = {
  ...request,
  lines: [],
  open_periods: [],
  can_approve: false,
  submitted: false,
  counts: {},
  basis: 'a'.repeat(64),
  revision: 0,
  history: [],
  confirmed: false,
  changed: false,
  can_confirm: true,
}
const saved = {
  ...empty,
  revision: 1,
  confirmed: true,
  history: [
    {
      evidence: { action: 'approve', problems: [] },
      actor: '模拟出纳',
      note: '交接单',
      confirmed: true,
      revision: 1,
      saved_at: '2026-10-01T00:00:00Z',
      counts: {},
    },
  ],
}

test('wrong month, stale receipt, forged completion and malformed counters fail closed', () => {
  assert.equal(
    requireMonthReview(saved, { ...request, expected_revision: 0 }),
    saved
  )
  for (const change of [
    { period: '2026-10' },
    { item: 'settlement' },
    { history: [] },
    { counts: { reverse: -1 } },
    { changed: true },
    { can_confirm: false },
  ]) {
    assert.throws(() => requireMonthReview({ ...saved, ...change }, request), {
      isInvalidResponse: true,
    })
  }
  assert.throws(() =>
    requireMonthReview(saved, { ...request, expected_revision: 1 })
  )
})

test('statement carries the review month and keeps the current month cutoff', () => {
  assert.deepEqual(statementDates('2024-02', '2026-09-08'), {
    date_from: '2024-02-01',
    date_to: '2024-02-29',
  })
  for (const month of ['2026-09', null, 'wrong']) {
    assert.deepEqual(statementDates(month, '2026-09-08'), {
      date_from: '2026-09-01',
      date_to: '2026-09-08',
    })
  }
})
