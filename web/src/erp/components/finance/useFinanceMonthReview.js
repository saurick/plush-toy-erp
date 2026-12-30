import { useCallback, useEffect, useState } from 'react'
import { PermissionCode as P } from '@/common/consts/permissions.generated.mjs'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { getFinanceMonthReview } from '../../api/operationalFactApi.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  canReadMonthReview,
  monthReviewCounts,
  monthReviewReminder,
} from '../../utils/financeMonthReview.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'

export default function useFinanceMonthReview(profile, period, item) {
  const allowed = canReadMonthReview(profile, item)
  const [state, setState] = useState(null)
  const scope = [adminAccessRequestIdentity(profile), period, item].join('/')
  const begin = useLatestRequestCoordinator()
  const reload = useCallback(async () => {
    const request = begin('month-review')
    setState(null)
    try {
      const review = await getFinanceMonthReview({ period, item }, { signal: request.signal })
      if (!request.isCurrent()) return null
      setState({ scope, review })
      return true
    } catch (error) {
      if (!request.isCurrent()) return null
      setState(
        isSourceActionPermissionDenied(error)
          ? { scope, denied: true }
          : { scope, error: getPageLoadErrorMessage(error, '读取月末核对记录') }
      )
      return false
    } finally {
      request.finish()
    }
  }, [begin, scope, period, item])
  useEffect(() => {
    if (allowed) reload()
  }, [allowed, reload])
  const current = state?.scope === scope ? state : null
  if (!allowed || current?.denied) {
    return { status: '待核', summary: '请交责任岗位核对' }
  }
  if (!current) return { status: '读取中', summary: '正在读取本月核对依据', loading: true, reload }
  if (current.error) {
    return { status: '读取失败', summary: current.error, reload }
  }
  const { review } = current
  return {
    review,
    reload,
    writable:
      hasActionPermission(
        profile,
        item === 'cost'
          ? P.FINANCE_COST_CONFIRM
          : P.FINANCE_RECONCILIATION_CONFIRM
      ) &&
      (item !== 'supply' ||
        hasActionPermission(profile, P.FINANCE_INVOICE_CONFIRM)),
    status: review.confirmed
      ? ['cash', 'handoff'].includes(item)
        ? '已交接'
        : '已复核'
      : review.submitted
        ? '待复核'
        : '待核',
    summary:
      review.can_confirm && ['cash', 'settlement'].includes(item)
        ? `${monthReviewReminder(review)} · ${monthReviewCounts(item, review.counts)}`
        : monthReviewReminder(review),
  }
}
