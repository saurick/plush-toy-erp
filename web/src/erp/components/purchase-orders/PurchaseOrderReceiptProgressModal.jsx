import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import Table from '@/common/components/table/AppTable'
import { PurchaseOrderItemStatus, PurchaseOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { getPurchaseOrderReceiptProgress } from '../../api/masterDataOrderApi.mjs'
import { formatNumeric20Scale6Summary } from '../../utils/numeric20Scale6.mjs'
import BusinessModal from '../business-list/BusinessModal.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'

function quantityColumn(title, field) {
  return {
    title,
    dataIndex: field,
    align: 'right',
    width: 112,
    render: (value) => value == null ? '—' : formatNumeric20Scale6Summary(value),
  }
}

export default function PurchaseOrderReceiptProgressModal({ order, onClose }) {
  const [loadState, setLoadState] = useState(null)
  const [retry, setRetry] = useState(0)
  const closeButton = useRef(null)

  useEffect(() => {
    if (!order) {
      setLoadState(null)
      return undefined
    }
    const controller = new AbortController()
    getPurchaseOrderReceiptProgress({ id: order.id }, { signal: controller.signal })
      .then((progress) => {
        if (!controller.signal.aborted) setLoadState({ order, retry, progress })
      })
      .catch((error) => {
        if (!controller.signal.aborted && !isRpcAbortError(error)) setLoadState({ order, retry, error })
      })
    return () => controller.abort()
  }, [order, retry])

  const state = loadState?.order === order && loadState?.retry === retry ? loadState : null
  const progress = state?.progress
  const canRegister = progress?.lifecycle_status === PurchaseOrderStatus.APPROVED
  const columns = useMemo(() => [
    { title: '行号', dataIndex: 'line_no', width: 64 },
    { title: '物料', dataIndex: 'material_name', width: 200, ellipsis: true },
    { title: '单位', dataIndex: 'unit_name', width: 68 },
    quantityColumn('订购', 'purchased_quantity'),
    quantityColumn('已登记到货', 'registered_quantity'),
    quantityColumn('已入库', 'effective_received_quantity'),
    {
      ...quantityColumn('待登记到货', 'remaining_generatable_quantity'),
      render: (value, item) => canRegister && item.line_status === PurchaseOrderItemStatus.OPEN
        ? formatNumeric20Scale6Summary(value) : '—',
    },
  ], [canRegister])

  return (
    <BusinessModal
      open={Boolean(order)}
      title={<BusinessHelpLabel
        label={order ? `收货进度 · ${order.purchase_order_no}` : '收货进度'}
        description="已登记到货包含已入库数量。待登记到货只显示仍开放明细的可登记数量。"
      />}
      onCancel={onClose}
      footer={<Button ref={closeButton} onClick={onClose}>关闭</Button>}
      destroyOnHidden
    >
      {state?.error ? (
        <Alert
          type="error"
          showIcon
          title={getActionErrorMessage(state.error, '加载收货进度')}
          action={(
            <Button
              size="small"
              onClick={() => {
                closeButton.current?.focus({ preventScroll: true })
                setRetry((value) => value + 1)
              }}
            >
              重试
            </Button>
          )}
        />
      ) : (
        <Table
          key={order?.id}
          rowKey="purchase_order_item_id"
          size="small"
          columns={columns}
          dataSource={progress?.items}
          loading={!state}
          scroll={{ x: 780 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: state ? '暂无采购明细' : '正在加载收货进度' }}
        />
      )}
    </BusinessModal>
  )
}
