import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(
  new URL('./FinancePaymentsPage.jsx', import.meta.url),
  'utf8'
)
const creditSource = readFileSync(
  new URL('../components/finance/FinanceCreditNotesPanel.jsx', import.meta.url),
  'utf8'
)
const workspaceSource = readFileSync(
  new URL('../components/finance/FinanceWorkspace.jsx', import.meta.url),
  'utf8'
)
const helpSource = readFileSync(
  new URL('../config/businessUsabilityCatalog.mjs', import.meta.url),
  'utf8'
)
const presentationSource = readFileSync(
  new URL('../components/finance/financePaymentPresentation.jsx', import.meta.url),
  'utf8'
)
const columnSource = readFileSync(
  new URL('../components/finance/useFinancePaymentColumns.jsx', import.meta.url),
  'utf8'
)
const exportSource = readFileSync(
  new URL('../components/finance/useFinancePaymentExports.mjs', import.meta.url),
  'utf8'
)

test('finance payments: keeps reversal terms in the handbook and source access in the list', () => {
  assert.match(source, /<FinanceWorkspace moduleKey="finance-payments"/u)
  assert.doesNotMatch(workspaceSource, /helpKey=/u)
  assert.match(source, /pageKey: 'finance-payments'/u)
  assert.match(creditSource, /viewKey: 'credits'/u)
  assert.doesNotMatch(source, /aria-label="查看冲销和红冲说明"/u)
  assert.match(helpSource, /'allocation-reversal'/u)
  assert.match(helpSource, /核销、冲销和红冲分别是什么/u)
  assert.match(helpSource, /冲销是撤回已过账收付款的影响/u)
  assert.match(helpSource, /红冲是用独立反向记录调整应收或应付/u)
  assert.match(helpSource, /三种操作都会保留原记录和审计/u)
})

test('finance payments and account adjustments retain independent column-order tools', () => {
  const recordSources = source + creditSource
  assert.equal(recordSources.match(/<BusinessListToolbarActions/gu)?.length, 2)
  assert.equal(recordSources.match(/useBusinessColumnOrder\(\{/gu)?.length, 2)

  assert.match(
    presentationSource,
    /const FINANCE_PAYMENT_COLUMN_ORDER_KEY =\s*'finance-payments-records'/u
  )
  assert.match(
    presentationSource,
    /const FINANCE_CREDIT_NOTE_COLUMN_ORDER_KEY =\s*'finance-credit-notes-records'/u
  )
  for (const text of [
    'columns={sortedPaymentColumns}',
    'applyBusinessServerColumnSorters(paymentTableColumns,',
    'columns={sortedCreditColumns}',
    'applyBusinessServerColumnSorters(creditTableColumns,',
    '{paymentColumnOrderModal}',
    '{creditColumnOrderModal}',
    'onOpenColumnOrder={openPaymentColumnOrder}',
    'onOpenColumnOrder={openCreditColumnOrder}',
  ]) {
    assert.equal(
      recordSources.includes(text),
      true,
      `finance payment table tools should preserve: ${text}`
    )
  }
})

test('finance payments: exports complete active-tab filters with readable values', () => {
  assert.match(
    exportSource,
    /const loadPaymentRows = useCallback\([\s\S]*?listAllFinancePayments\([\s\S]*?status: paymentStatusFilter,[\s\S]*?direction: paymentDirectionFilter,[\s\S]*?const exportPaymentRows = useCallback[\s\S]*?await loadPaymentRows[\s\S]*?downloadBusinessList\(\{[\s\S]*?columns: paymentExportColumns,[\s\S]*?rows,/u
  )
  assert.match(
    exportSource,
    /const exportCreditRows = useCallback\([\s\S]*?listAllFinanceCreditNotes\([\s\S]*?status: creditStatusFilter[\s\S]*?downloadBusinessList\(\{[\s\S]*?columns: creditExportColumns,[\s\S]*?rows,/u
  )

  for (const text of [
    'exportValue: paymentAllocationExportValue',
    'paymentStatusLabel(record?.status)',
    "formatUnixDateTime(record?.occurred_at, { emptyText: '' })",
    'financeFactTypeLabel(record?.finance_fact_type)',
    'creditStatusLabel(record?.status)',
  ]) {
    assert.equal(
      columnSource.includes(text),
      true,
      `finance exports should preserve readable filtered output: ${text}`
    )
  }
  for (const text of [
    '当前筛选没有可导出的收付款记录',
    '当前筛选没有可导出的账款调整记录',
  ]) {
    assert.equal(exportSource.includes(text), true, text)
  }
})

test('收付款按账款精确定位，清空时同时退出路由和导出范围', () => {
  assert.match(source, /searchParamPositiveInt\(searchParams, 'finance_fact_id'\)/u)
  assert.match(source, /searchParamPositiveInt\(searchParams, 'finance_payment_id'\)/u)
  assert.match(source, /next\.delete\('finance_fact_id'\)/u)
  assert.match(source, /onClearFilters=\{\(\) => \{\s*if \(!outletContext\?\.taskBusiness && \(linkedFinanceFactID \|\| linkedFinancePaymentID\)\) clearLocation\(\)/u)
  assert.match(source, /useFinancePaymentExports\(\{[^}]*linkedFinanceFactID/u)
  assert.match(exportSource, /financePaymentFilterParams\(paymentFilters, linkedFinanceFactID\)/u)
})
