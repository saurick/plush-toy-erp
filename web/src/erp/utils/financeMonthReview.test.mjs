import test from 'node:test'
import assert from 'node:assert/strict'
import { PermissionCode as P } from '../../common/consts/permissions.generated.mjs'
import {
  canReadMonthReview,
  monthReviewCounts,
  monthReviewReminder,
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

test('cash only reads payments, settlement needs both sides and reconciliation', () => {
  const permissions = [
    P.FINANCE_REPORT_READ,
    P.FIELD_FINANCE_SETTLEMENT_READ,
    P.FINANCE_PAYMENT_READ,
  ]
  assert.equal(
    canReadMonthReview(
      { permissions, effective_session: { actions: permissions } },
      'cash'
    ),
    true
  )
  assert.equal(
    canReadMonthReview(
      { permissions, effective_session: { actions: permissions } },
      'settlement'
    ),
    false
  )
  permissions.push(
    P.FINANCE_INVOICE_READ,
    P.FINANCE_PAYABLE_READ,
    P.FINANCE_RECEIVABLE_READ,
    P.FINANCE_RECONCILIATION_READ
  )
  assert.equal(
    canReadMonthReview(
      { permissions, effective_session: { actions: permissions } },
      'settlement'
    ),
    true
  )
  assert.equal(canReadMonthReview({ permissions }, 'cash'), false)
  assert.equal(
    canReadMonthReview(
      { permissions, effective_session: { actions: [P.FINANCE_REPORT_READ] } },
      'cash'
    ),
    false
  )
})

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

test('empty periods, pending documents, reopened reviews and confirmed handovers stay distinct', () => {
  assert.match(monthReviewReminder(empty), /交接依据/u)
  assert.match(monthReviewReminder(saved), /模拟出纳 已交接/u)
  assert.match(
    monthReviewReminder({ ...saved, changed: true, confirmed: false }),
    /重新核对/u
  )
  assert.match(
    monthReviewReminder({
      ...empty,
      can_confirm: false,
      counts: { pending_check: 2 },
    }),
    /单笔对账 2 笔/u
  )
  assert.match(
    monthReviewCounts('cash', { RECEIPT: 3, reverse: 1 }),
    /收款 3 笔、收付冲销 1 笔/u
  )
  assert.match(
    monthReviewCounts('settlement', { RECEIVABLE: 2, PAYABLE: 1 }),
    /应收 2 笔、应付 1 笔/u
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
