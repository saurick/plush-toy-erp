const september = { value: 'september', label: '9 月', from: '2026-09-01', to: '2026-09-30' }
const october = { value: 'october', label: '10 月 1 日', from: '2026-10-01', to: '2026-10-01' }

export const FINANCE_STATEMENT_EXAMPLE_PERIODS = [september, october]

// Amounts follow the CNY fixture in finance_statement_repo_test.go. Distinct
// example times show the order without implying how equal timestamps sort.
const advance = {
  id: 'advance',
date: '2026-08-31',
time: '23:30',
amount: -30,
  label: '预收款',
}
const bill = {
  id: 'bill',
date: september.from,
time: '00:30',
amount: 100,
  label: '应收入账',
shortLabel: '应收',
  note: '已过账的应收增加往来净余额。',
}
const receipt = {
  id: 'receipt',
date: september.from,
time: '00:31',
amount: -70,
allocated: 70,
  label: '收款过账',
shortLabel: '收款',
  note: '这笔收款减少往来净余额。示例将该笔款项分配给应收，核销不再计入增减。',
}
const discount = {
  id: 'discount',
date: september.from,
time: '00:32',
amount: -10,
  label: '折让调减',
shortLabel: '折让',
  note: '这笔折让调减账款，资金没有再次变动。',
}
const receiptReverse = {
  id: 'receipt-reverse',
date: october.from,
time: '00:30',
  amount: -receipt.amount,
allocated: -receipt.allocated,
label: '收款冲销',
  note: '冲销的反向影响计入 10 月 1 日，9 月原收款继续留存。冲销恢复原核销占用的余额，资金没有再次变动。',
}
const discountReverse = {
  id: 'discount-reverse',
date: october.from,
time: '00:31',
  amount: -discount.amount,
label: '折让冲回',
  note: '反向记录恢复原折让影响，9 月原折让继续留存。',
}
const events = [advance, bill, receipt, discount, receiptReverse, discountReverse]

export const DEFAULT_FINANCE_STATEMENT_EXAMPLE = {
  period: september.value,
  view: 'chart',
  selected: {},
}

export const FINANCE_STATEMENT_EXAMPLES = Object.fromEntries(
  FINANCE_STATEMENT_EXAMPLE_PERIODS.map((period, index) => {
    const opening = events
      .filter(({ date }) => date < period.from)
      .reduce((total, { amount }) => total + amount, 0)
    const totals = { increase: 0, decrease: 0 }
    let balance = opening
    const rows = events.filter(({ date }) => date >= period.from && date <= period.to).map((event) => {
      const before = balance
      balance += event.amount
      totals.increase += Math.max(0, event.amount)
      totals.decrease += Math.max(0, -event.amount)
      return { ...event, before, balance }
    })
    const allocated = events.filter(({ date }) => date <= period.to).reduce((total, event) => total + (event.allocated ?? 0), 0)
    const adjusted = -discount.amount - (discountReverse.date <= period.to ? discountReverse.amount : 0)
    return [period.value, {
      period,
      opening,
      openingSource: index === 0 ? `${advance.date} ${advance.label}` : `承接 ${september.label}期末`,
      ...totals,
      closing: balance,
      rows,
      comparison: {
        billed: bill.amount,
        allocated,
        adjusted,
        outstanding: bill.amount - allocated - adjusted,
        unallocatedAdvance: -advance.amount,
      },
    }]
  })
)
