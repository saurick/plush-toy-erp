import { isReviewMonth } from './monthlyCostTrial.mjs'

const validCounts = (counts) =>
  counts &&
  typeof counts === 'object' &&
  !Array.isArray(counts) &&
  Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0)

export function requireMonthReview(review, request) {
  if (
    !review ||
    review.period !== request.period ||
    review.item !== request.item ||
    typeof review.basis !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(review.basis) ||
    !Number.isSafeInteger(review.revision) ||
    review.revision < 0 ||
    !validCounts(review.counts) ||
    (review.later_payments !== undefined &&
      (!Array.isArray(review.later_payments) ||
        review.item !== 'cash' ||
        review.later_payments.some(
          (l) =>
            l?.kind !== 'later' ||
            !l.key ||
            !l.title ||
            !l.account ||
            !l.amount ||
            !l.currency
        ))) ||
    !Array.isArray(review.lines) ||
    review.lines.some(
      (r) =>
        !r?.key ||
        !r.title ||
        ![
          'reference',
          'stop',
          'info',
          'balance',
          'payment',
          'difference',
          'invoice',
          'followup',
          'account',
          'carry',
        ].includes(r.kind)
    ) ||
    new Set(review.lines.map((r) => r.key)).size !== review.lines.length ||
    !Array.isArray(review.open_periods) ||
    !review.open_periods.every(isReviewMonth) ||
    (review.can_approve && !review.submitted) ||
    (review.submitted &&
      (review.confirmed ||
        review.changed ||
        !review.can_confirm ||
        review.history?.[0]?.evidence?.action !== 'submit')) ||
    ![
      review.changed,
      review.can_confirm,
      review.confirmed,
      review.submitted,
      review.can_approve,
    ].every((v) => typeof v === 'boolean') ||
    !Array.isArray(review.history) ||
    review.history.length !== Math.min(10, review.revision) ||
    review.history.some(
      (row, i) =>
        !row ||
        row.revision !== review.revision - i ||
        typeof row.confirmed !== 'boolean' ||
        typeof row.actor !== 'string' ||
        !row.actor ||
        typeof row.note !== 'string' ||
        !row.note ||
        !Number.isFinite(Date.parse(row.saved_at)) ||
        !validCounts(row.counts)
    ) ||
    (review.confirmed &&
      (review.changed ||
        !review.can_confirm ||
        review.history[0]?.evidence?.action !== 'approve' ||
        !review.history[0]?.confirmed)) ||
    (request.expected_revision !== undefined &&
      review.revision <= request.expected_revision)
  ) {
    throw Object.assign(new Error('月末核对结果不完整，请重新读取'), {
      isInvalidResponse: true,
    })
  }
  return review
}

export function statementDates(month, today) {
  if (!isReviewMonth(month) || month === today.slice(0, 7)) {
    return { date_from: `${today.slice(0, 7)}-01`, date_to: today }
  }
  const [year, number] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  return { date_from: `${month}-01`, date_to: `${month}-${last}` }
}
