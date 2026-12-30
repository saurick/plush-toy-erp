import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import { getFinanceStatement } from '../../api/operationalFactApi.mjs'
import { listAllCustomers, listAllSuppliers } from '../../api/masterDataOrderApi.mjs'
import { BusinessDataTable, BusinessOperationPanel, SelectFilter } from '../business-list/BusinessListLayout.jsx'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import { downloadBusinessList } from '../business-list/BusinessListToolbarActions.jsx'
import { BUSINESS_CURRENCY_OPTIONS } from '../../utils/masterDataOrderView.mjs'
import { statementDates } from '../../utils/financeMonthReview.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { financeStatementKindLabel } from '../../utils/financePaymentFilters.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { partyOption } from './financePaymentPresentation.jsx'
import { createWorkCenterTablePagination, WORK_CENTER_DEFAULT_PAGE_SIZE } from '../../utils/workCenterPagination.mjs'

const columns = [
  { title: '记账日期', dataIndex: 'date', width: 130 },
  { title: '业务类型', dataIndex: 'kind', width: 140, render: financeStatementKindLabel, exportValue: (row) => financeStatementKindLabel(row.kind) },
  { title: '业务单号', dataIndex: 'number', width: 230 },
  { title: '增减金额', dataIndex: 'amount', width: 150, align: 'right' },
  { title: '往来余额', dataIndex: 'balance', width: 150, align: 'right' },
]

function firstParty(list) {
  const item = list.find(({ id }) => Number.isSafeInteger(Number(id)) && Number(id) > 0)
  return item ? Number(item.id) : undefined
}

export default function FinanceStatementPanel({ reviewMonth, canReadReceivables, canReadPayables, inWorkspace = false }) {
  const today = currentBusinessDate()
  const [query, setQuery] = useState({
    page: 1,
    size: WORK_CENTER_DEFAULT_PAGE_SIZE,
    filter: { counterparty_type: canReadReceivables ? 'CUSTOMER' : 'SUPPLIER', currency: 'CNY', ...statementDates(reviewMonth, today) },
  })
  const { filter, page, size: pageSize, snapshot } = query
  const [parties, setParties] = useState({ CUSTOMER: [], SUPPLIER: [] })
  const [statement, setStatement] = useState(null)
  const [partyError, setPartyError] = useState('')
  const [loadingParties, setLoadingParties] = useState(true)
  const canQuery = Boolean(filter.counterparty_id && filter.date_from && filter.date_to && filter.date_from <= filter.date_to)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const controller = useRef(null)
  const [exporting, setExporting] = useState(false)
  const statementPartyName = statement ? parties[statement.counterparty_type]?.find((item) => Number(item.id) === statement.counterparty_id)?.name || '已选往来方' : ''
  useEffect(() => {
    const abort = new AbortController()
    setLoadingParties(true)
    setStatement(null)
    setPartyError('')
    Promise.allSettled([
      canReadReceivables ? listAllCustomers({}, { signal: abort.signal }) : Promise.resolve({ customers: [] }),
      canReadPayables ? listAllSuppliers({}, { signal: abort.signal }) : Promise.resolve({ suppliers: [] }),
    ]).then(([customers, suppliers]) => {
      if (abort.signal.aborted) return
      const lists = {
        CUSTOMER: customers.status === 'fulfilled' ? customers.value.customers || [] : [],
        SUPPLIER: suppliers.status === 'fulfilled' ? suppliers.value.suppliers || [] : [],
      }
      setParties(lists)
      const failed = [customers, suppliers].find((result) => result.status === 'rejected')
      if (failed) setPartyError(getActionErrorMessage(failed.reason, '加载往来方'))
      setQuery((current) => {
        const { counterparty_type: type, counterparty_id: selected } = current.filter
        const other = type === 'CUSTOMER' ? 'SUPPLIER' : 'CUSTOMER'
        const preferred = firstParty(lists[type])
        const next = preferred || !firstParty(lists[other]) ? type : other
        const id = selected && lists[type].some((item) => Number(item.id) === selected)
          ? selected : firstParty(lists[next])
        return { page: 1, size: current.size, filter: { ...current.filter, counterparty_type: next, counterparty_id: id } }
      })
      setLoadingParties(false)
    })
    return () => { abort.abort(); controller.current?.abort(); request.current += 1 }
  }, [canReadReceivables, canReadPayables])

  // 筛选与手工重查均从第一页读取新快照。仅翻页和调整每页条数沿用当前快照。
  const load = (nextPage, size, patch) => {
    request.current += 1
    controller.current?.abort()
    setQuery({
      page: nextPage,
      size,
      filter: patch ? { ...filter, ...patch } : filter,
      snapshot: patch ? undefined : statement?.snapshot_at,
    })
    if (patch) setStatement(null)
    setError('')
  }
  const change = (patch) => load(1, pageSize, patch)
  useEffect(() => {
    if (!canQuery || loadingParties) {
      setBusy(false)
      return
    }
    const revision = ++request.current
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)
    setError('')
    getFinanceStatement({
      ...filter,
      ...(snapshot != null ? { snapshot_at: snapshot } : {}),
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }, { signal: abort.signal }).then((result) => {
      if (abort.signal.aborted || revision !== request.current) return
      if (!result || !Array.isArray(result.entries)) throw new Error('对账结果不完整')
      setStatement(result)
    }).catch((err) => {
      if (abort.signal.aborted || revision !== request.current) return
      setStatement(null)
      setError(getActionErrorMessage(err, '查询期间对账'))
    }).finally(() => {
      if (!abort.signal.aborted && revision === request.current) setBusy(false)
    })
    return () => abort.abort()
  }, [canQuery, filter, loadingParties, page, pageSize, snapshot])
  const exportRows = async () => {
    if (!statement || exporting) return
    const captured = statement
    const revision = request.current
    setExporting(true); setError('')
    try {
      const rows = []
      for (let offset = 0; offset < captured.total; offset += 200) {
        const result = await getFinanceStatement({ ...filter, snapshot_at: captured.snapshot_at, limit: 200, offset })
        if (revision !== request.current) return
        if (!result || !Array.isArray(result.entries) || result.total !== captured.total || result.entries.length === 0) throw new Error('对账明细发生变化，请重新查询后导出')
        rows.push(...result.entries)
      }
      const summary = [
        { date: `${captured.date_from} 至 ${captured.date_to}`, number: `${statementPartyName}（${captured.currency}）` },
        { date: captured.date_from, number: '期初余额', balance: captured.opening },
        ...rows,
        { date: captured.date_to, number: '本期增加', amount: captured.increase },
        { date: captured.date_to, number: '本期减少', amount: captured.decrease },
        { date: captured.date_to, number: '期末余额', balance: captured.closing },
      ]
      await downloadBusinessList({ current: () => revision === request.current, filename: `期间对账-${captured.counterparty_type}-${captured.counterparty_id}-${captured.currency}-${captured.date_from}-${captured.date_to}`, columns, rows: summary })
    } catch (err) { if (revision === request.current) setError(getActionErrorMessage(err, '导出期间对账')) }
    finally { setExporting(false) }
  }
  const options = [canReadReceivables && { value: 'CUSTOMER', label: '客户' }, canReadPayables && { value: 'SUPPLIER', label: '供应商' }].filter(Boolean)
  if (!options.length) return <Alert type="info" message="查看期间对账需要对应的应收或应付查看权限。" />
  return (
    <>
      <BusinessOperationPanel
        lineage={{ pageKey: 'reconciliation', viewKey: 'statement' }}
        inWorkspace={inWorkspace}
        compact
        filters={(
          <>
            <SelectFilter inline style={{ width: 104 }} aria-label="对账往来类型" allowClear={false /* 不可清空：查询须明确客户或供应商 */} value={filter.counterparty_type} options={options} onChange={(value) => change({ counterparty_type: value, counterparty_id: firstParty(parties[value]) })} />
            <SelectFilter inline style={{ width: 186 }} loading={loadingParties} aria-label="对账往来方" placeholder="选择往来方" showSearch optionFilterProp="label" value={filter.counterparty_id} options={parties[filter.counterparty_type].map((item) => partyOption(item, '往来方'))} onChange={(value) => change({ counterparty_id: value })} />
            <SelectFilter inline style={{ width: 98 }} optionLabelProp="value" aria-label="对账币种" allowClear={false /* 不可清空：不同币种不能合并为一个余额 */} value={filter.currency} options={BUSINESS_CURRENCY_OPTIONS} onChange={(value) => change({ currency: value })} />
            <DateRangeFilter
              inline
              labelPlacement="inline"
              required
              options={[{ value: 'posted', label: '记账日期' }]}
              value="posted"
              startValue={filter.date_from}
              endValue={filter.date_to}
              onRangeChange={(date_from, date_to) => change({ date_from, date_to })}
            />
          </>
        )}
        primaryAction={<Button type="primary" aria-label="查询对账" loading={busy} disabled={!canQuery || loadingParties} onClick={() => change({})}>查询对账</Button>}
        actions={
          <Space wrap>
            <Button disabled={!statement || busy} loading={exporting} onClick={exportRows}>导出对账单</Button>
          </Space>
        }
      />
      <p className="erp-business-inline-note">按中国日期、财务确认入账时间计算，含预收预付、退款和冲销。正数为应收或应付，负数为预收或预付净额。未录入的期初账款不在本表内。</p>
      {partyError && <Alert type="error" showIcon message={partyError} />}
      {error ? <Alert type="error" showIcon message={error} /> : null}
      {statement ? <p className="erp-business-inline-note">{statementPartyName} · {statement.currency} · {statement.date_from} 至 {statement.date_to}</p> : null}
      {statement ? <Space wrap aria-label="期间对账汇总"><span>期初 {statement.opening}</span><span>本期增加 {statement.increase}</span><span>本期减少 {statement.decrease}</span><strong>期末 {statement.closing} {statement.currency}</strong></Space> : null}
      <BusinessDataTable
        rowKey="key"
        columns={columns}
        dataSource={statement?.entries || []}
        loading={busy || loadingParties}
        pagination={createWorkCenterTablePagination({
          current: page, pageSize, total: statement?.total || 0, onChange: load,
        })}
        emptyDescription={statement ? '本期无业务发生，余额见上方汇总' : parties[filter.counterparty_type].length ? '选择往来方和期间后查询' : '当前类型暂无可用往来方'}
        scroll={{ x: 850 }}
      />
    </>
  )
}
