import React, { useCallback, useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { PurchaseReceiptStatus } from '../../../common/consts/statuses.generated.mjs'
import { listPurchaseReceipts } from '../../api/purchaseApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE, getBusinessPaginationParams } from '../../utils/businessPagination.mjs'
import { BUSINESS_SEARCH_SCOPES } from '../../utils/businessSearchScopes.mjs'
import { formatUnixDate } from '../../utils/masterDataOrderView.mjs'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import useBusinessSingleSelection from '../business-list/useBusinessSingleSelection.js'
import { SelectionActionBar, SelectionClearAction, BusinessDataTable, BusinessOperationPanel, BusinessPageLayout, BusinessSearchInput } from '../business-list/BusinessListLayout.jsx'
import PurchaseInvoiceCheckEditor from '../purchase-receipts/PurchaseInvoiceCheckEditor.jsx'

export default function FinanceInvoiceChecksPanel({ canSave }) {
  const { registerPageRefresh } = useBusinessPageContext()
  const [keyword, setKeyword] = useState('')
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE })
  const [page, setPage] = useState({ rows: [], total: 0 })
  const [receiptID, setReceiptID] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const { record, rowSelection, clear } = useBusinessSingleSelection(page.rows, 'id', loading)
  const openCheck = (row) => {
    if (!loading && row?.posted_lines) setReceiptID(row.id)
  }
  const beginRequest = useLatestRequestCoordinator()
  const load = useCallback(async () => {
    const request = beginRequest('invoice-checks')
    clear()
    setError('')
    setLoading(true)
    try {
      const data = await listPurchaseReceipts({
        status: PurchaseReceiptStatus.POSTED,
        keyword: keyword.trim() || undefined,
        ...getBusinessPaginationParams(pagination),
      }, { signal: request.signal })
      if (!request.isCurrent()) return false
      setPage({ rows: data.purchase_receipts, total: data.total })
      return true
    } catch (err) {
      if (request.isCurrent()) {
        setPage({ rows: [], total: 0 })
        setError(getActionErrorMessage(err, '读取采购入库记录'))
      }
      return false
    } finally {
      if (request.isCurrent()) setLoading(false)
      request.finish()
    }
  }, [beginRequest, clear, keyword, pagination])

  useEffect(() => { load() }, [load])
  useEffect(() => registerPageRefresh?.(load), [registerPageRefresh, load])

  const columns = [
    { title: '采购收货单号', dataIndex: 'receipt_no', copyable: true, width: 200 },
    { title: '采购订单号', dataIndex: 'purchase_order_no', copyable: true, width: 200, render: (value) => value || '按明细核对' },
    { title: '供应商', dataIndex: 'supplier_name', width: 220 },
    { align: 'center', title: '收货日期', dataIndex: 'received_at', width: 124, render: (value) => formatUnixDate(value) },
    { align: 'right', title: '已入库行数', dataIndex: 'posted_lines', width: 112 },
  ]
  return (
    <BusinessPageLayout inWorkspace>
      <BusinessOperationPanel
        lineage={{ pageKey: 'payables', viewKey: 'invoice-checks' }}
        inWorkspace
        compact
        filters={(
          <BusinessSearchInput
            {...BUSINESS_SEARCH_SCOPES.receipt}
            value={keyword}
            onSearch={(value) => {
              setKeyword(value)
              setPagination((current) => ({ ...current, current: 1 }))
            }}
          />
        )}
      >
        <SelectionActionBar embedded selectedCount={record ? 1 : 0} selectedLabel={record?.receipt_no}>
          <SelectionClearAction selectedCount={record ? 1 : 0} onClear={clear} />
          <Button
            data-business-action-role={canSave ? 'primary' : 'view'}
            data-business-action-key="invoice-check"
            icon={recordActionIcons.invoice}
            disabled={loading || !record?.posted_lines}
            title={record && !record.posted_lines ? '尚无已入库明细' : undefined}
            onClick={() => openCheck(record)}
          >
            {canSave ? '核对发票' : '查看核对'}
          </Button>
        </SelectionActionBar>
      </BusinessOperationPanel>
      {error && <Alert type="error" message={error} action={<Button onClick={load}>重新读取</Button>} />}
      <BusinessDataTable
        columns={columns}
        dataSource={page.rows}
        rowKey="id"
        loading={loading}
        emptyDescription="暂无符合条件的已过账采购收货单"
        rowSelection={rowSelection}
        onOpenRecord={openCheck}
        pagination={createBusinessTablePagination({
          pagination,
          total: page.total,
          onChange: (current, pageSize) => setPagination({ current, pageSize }),
        })}
      />
      <PurchaseInvoiceCheckEditor receiptID={receiptID} canSave={canSave} onClose={() => setReceiptID(null)} />
    </BusinessPageLayout>
  )
}
