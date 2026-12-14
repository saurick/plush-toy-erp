import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateMonthlyCost, formatTrialAmount, isCostSourceOrder, isReviewMonth, summarizeMonthlyCosts } from './monthlyCostTrial.mjs'

const first = {
  progress: 'partial',
  amounts: { opening: '0', issued: '1000', returned: '200', outsourced: '200', labor: '120', overhead: '80', ending: '420', plan: '1100' },
  references: { issued: 'LL-1', returned: 'TL-1', outsourced: 'WW-1', labor: 'RG-1', overhead: 'FY-1', ending: 'ZS-1', plan: 'YS-1' },
}
const second = {
  ...first,
  progress: 'completed',
  amounts: { opening: '0', issued: '600', returned: '100', outsourced: '150', labor: '100', overhead: '50', ending: '0', plan: '800' },
}

test('two CNY work orders reconcile and a WIP edit changes finished cost', () => {
  const a = calculateMonthlyCost(first)
  const b = calculateMonthlyCost(second)
  assert.deepEqual(a, { total: 120000n, ending: 42000n, finished: 78000n, variance: 10000n, errors: {}, ready: true })
  assert.deepEqual(b, { total: 80000n, ending: 0n, finished: 80000n, variance: 0n, errors: {}, ready: true })
  assert.deepEqual(summarizeMonthlyCosts([a, b]), {
    total: 200000n, ending: 42000n, finished: 158000n, variance: 10000n, count: 2, pending: 0, ready: true,
  })
  const changed = calculateMonthlyCost({ ...first, amounts: { ...first.amounts, ending: '480' } })
  assert.equal(changed.total, a.total)
  assert.equal(changed.finished, 72000n)
})

test('missing amounts, missing references, excess returns and WIP keep checks pending', () => {
  const missing = calculateMonthlyCost({ ...first, amounts: { ...first.amounts, labor: '' } })
  assert.equal(missing.total, null)
  assert.equal(summarizeMonthlyCosts([missing, calculateMonthlyCost(second)]).finished, null)
  const withoutRef = calculateMonthlyCost({ ...first, references: { ...first.references, outsourced: ' ' } })
  assert.match(withoutRef.errors['outsourced-source'], /来源/u)
  assert.equal(withoutRef.ready, false)
  for (const trial of [
    { ...first, amounts: { ...first.amounts, returned: '1000.01' } },
    { ...first, amounts: { ...first.amounts, ending: '1200.01' } },
    { ...first, amounts: { ...first.amounts, labor: '3.001' } },
    { ...second, amounts: { ...second.amounts, ending: '1' } },
    { ...first, progress: 'not-completed' },
  ]) {
    const result = calculateMonthlyCost(trial)
    assert.equal(result.finished, null)
    assert.equal(result.ready, false)
  }
  assert.equal(summarizeMonthlyCosts([]).ready, false)
})

test('opening WIP, zero and signed variance retain exact cents', () => {
  const result = calculateMonthlyCost({
    ...first,
    progress: 'not-completed',
    amounts: { opening: '20.01', issued: '0', returned: '10.01', outsourced: '0', labor: '0', overhead: '0', ending: '10', plan: '10.01' },
    references: { ...first.references, opening: '上月期末盘点' },
  })
  assert.equal(result.ready, true)
  assert.equal(result.finished, 0n)
  assert.equal(formatTrialAmount(result.variance), '−0.01')
  assert.equal(formatTrialAmount(9999999999999999n), '99,999,999,999,999.99')
  assert.equal(formatTrialAmount(null), '—')
})

test('trial source must be released by the end of the selected China business month', () => {
  const order = { status: 'RELEASED', released_at: Date.parse('2026-11-30T16:00:00Z') / 1000 }
  assert.equal(isCostSourceOrder(order, '2026-11'), false)
  assert.equal(isCostSourceOrder(order, '2026-12'), true)
  assert.equal(isCostSourceOrder({ ...order, status: 'CLOSED' }, '2026-12'), true)
  assert.equal(isCostSourceOrder({ ...order, status: 'CANCELLED' }, '2026-12'), false)
  assert.equal(isCostSourceOrder({ status: 'RELEASED', released_at: null }, '2026-12'), false)
  for (const value of ['', '2026-1', '2026-13', '2026-12-01']) assert.equal(isReviewMonth(value), false)
  assert.equal(isReviewMonth('2026-12'), true)
})
