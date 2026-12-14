import { ProductionOrderStatus } from '../../common/consts/statuses.generated.mjs'
import { numeric20Scale6Units } from './numeric20Scale6.mjs'
import { unixSecondsToBusinessDate } from './businessDate.mjs'

export const MONTHLY_COST_PATH = '/erp/production/monthly-cost'
export const MONTH_END_CHECK_PATH = '/erp/finance/month-end-check'

export const MONTHLY_COST_FIELDS = [
  { key: 'opening', label: '期初在制', source: '上月确认的在制余额' },
  { key: 'issued', label: '领料金额', source: '已过账领料及计价依据' },
  { key: 'returned', label: '退料金额', source: '已过账退料及原领料计价' },
  { key: 'outsourced', label: '委外加工费', source: '本月验收数量及确认加工单价' },
  { key: 'labor', label: '直接人工', source: '财务确认的本月人工分配表' },
  { key: 'overhead', label: '制造费用', source: '财务确认的本月费用分配表' },
  { key: 'ending', label: '期末在制', source: '期末盘点及在制计价依据' },
  { key: 'plan', label: '计划成本', source: '与本次归集范围一致的计划成本' },
]

export const MONTHLY_COST_PROGRESS = [
  { value: 'not-completed', label: '未完工' },
  { value: 'partial', label: '部分完工' },
  { value: 'completed', label: '已完工' },
]

const grouping = new Intl.NumberFormat('zh-CN')

function centsFromInput(value) {
  const text = String(value ?? '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/u.test(text)) return null
  const units = numeric20Scale6Units(text)
  return units === null ? null : BigInt(units) / 10000n
}

export function formatTrialAmount(cents) {
  if (cents === null) return '—'
  const sign = cents < 0n ? '−' : ''
  const absolute = cents < 0n ? -cents : cents
  return `${sign}${grouping.format(absolute / 100n)}.${String(absolute % 100n).padStart(2, '0')}`
}

export function isReviewMonth(value) {
  return typeof value === 'string' && /^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/u.test(value)
}

export function isCostSourceOrder(order, month) {
  const releaseMonth = unixSecondsToBusinessDate(order.released_at).slice(0, 7)
  return [ProductionOrderStatus.RELEASED, ProductionOrderStatus.CLOSED].includes(order.status) &&
    Boolean(releaseMonth) && releaseMonth <= month
}

export function calculateMonthlyCost(trial) {
  const errors = {}
  const values = Object.fromEntries(MONTHLY_COST_FIELDS.map(({ key, label }) => {
    const value = centsFromInput(trial.amounts?.[key])
    if (value === null) errors[key] = `${label}须填写非负金额，最多两位小数`
    if (value !== null && value > 0n && !trial.references?.[key]?.trim()) {
      errors[`${key}-source`] = `请补充${label}的来源`
    }
    return [key, value]
  }))
  const { opening, issued, returned, outsourced, labor, overhead, ending, plan } = values
  const hasProgress = MONTHLY_COST_PROGRESS.some(({ value }) => value === trial.progress)
  if (!hasProgress) errors.progress = '请选择期末完工进度'

  let total = null
  if ([opening, issued, returned, outsourced, labor, overhead].every((value) => value !== null)) {
    if (returned > opening + issued) {
      errors.returned = '退料金额不能超过期初在制与本月领料金额之和'
    } else {
      total = opening + issued - returned + outsourced + labor + overhead
    }
  }

  if (ending !== null && total !== null && ending > total) {
    errors.ending = '期末在制不能超过归集金额'
  } else if (ending !== null && trial.progress === 'completed' && ending !== 0n) {
    errors.ending = '已完工的工单期末在制应为 0'
  } else if (ending !== null && total !== null && trial.progress === 'not-completed' && ending !== total) {
    errors.ending = '未完工的工单应将归集金额全部留在在制'
  }

  const validEnding = errors.ending ? null : ending
  return {
    total,
    ending: validEnding,
    finished: total !== null && validEnding !== null && hasProgress ? total - validEnding : null,
    variance: total !== null && plan !== null ? total - plan : null,
    errors,
    ready: Object.keys(errors).length === 0,
  }
}

export function summarizeMonthlyCosts(costs) {
  const fields = ['total', 'ending', 'finished', 'variance']
  return {
    ...Object.fromEntries(fields.map((key) => [
      key,
      costs.length > 0 && costs.every((cost) => cost[key] !== null)
        ? costs.reduce((sum, cost) => sum + cost[key], 0n)
        : null,
    ])),
    count: costs.length,
    pending: costs.filter((cost) => !cost.ready).length,
    ready: costs.length > 0 && costs.every((cost) => cost.ready),
  }
}
