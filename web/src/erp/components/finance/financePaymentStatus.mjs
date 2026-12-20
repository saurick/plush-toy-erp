import { statusTagColor } from '../../utils/businessStatusTone.mjs'
import { FinancePaymentStatus } from '../../../common/consts/statuses.generated.mjs'

export const PAYMENT_STATUS_META = Object.freeze({
  [FinancePaymentStatus.DRAFT]: ['待审批', statusTagColor('finance_payment', FinancePaymentStatus.DRAFT)],
  [FinancePaymentStatus.APPROVED]: ['已批准待入账', statusTagColor('finance_payment', FinancePaymentStatus.APPROVED)],
  [FinancePaymentStatus.REJECTED]: ['已退回', statusTagColor('finance_payment', FinancePaymentStatus.REJECTED)],
  [FinancePaymentStatus.CANCELLED]: ['已取消', statusTagColor('finance_payment', FinancePaymentStatus.CANCELLED)],
  [FinancePaymentStatus.POSTED]: ['已入账', statusTagColor('finance_payment', FinancePaymentStatus.POSTED)],
  [FinancePaymentStatus.REVERSED]: ['已冲销', statusTagColor('finance_payment', FinancePaymentStatus.REVERSED)],
})
