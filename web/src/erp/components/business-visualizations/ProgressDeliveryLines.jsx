import React from 'react'
import SearchMatch from '@/common/components/SearchMatch'
import { progressDeliveryDetails, progressQuantity } from '../../utils/businessProgress.mjs'
import ProgressMetricHint from './ProgressMetricHint.jsx'
import { ProgressDocumentNumber, ProgressLineDueDate, ProgressLineProduct, ProgressLineRemaining, ProgressLineStatus, ProgressOpenButton } from './ProgressCompactContent.jsx'

export function progressDeliveryColumns(snapshotAt, onOpen) {
  return [
    {
      title: '订单 / 客户',
      dataIndex: 'order_no',
      width: '17%',
      className: 'erp-progress-line-identity',
      render: (number, row) => (
        <div className="erp-progress-identity">
          <ProgressDocumentNumber number={number} className="erp-progress-reference" />
          <span className="erp-progress-customer">{row.customer || '客户未填写'}</span>
        </div>
      ),
    },
    {
      title: '产品',
      dataIndex: 'product',
      width: '20%',
      className: 'erp-progress-line-product',
      render: (product, row) => (
        <ProgressLineProduct row={row}>
          <ProgressOpenButton row={row} onOpen={() => onOpen(row, 'lines')}>
            <SearchMatch>{product || '产品名称未填写'}</SearchMatch>
          </ProgressOpenButton>
        </ProgressLineProduct>
      ),
    },
    {
      title: '交付日期',
      dataIndex: 'due_date',
      width: '13%',
      render: (_, row) => <ProgressLineDueDate row={row} />,
    },
    {
      title: '订购数量',
      dataIndex: 'ordered_quantity',
      align: 'right',
      render: (value, row) => `${progressQuantity(value)} ${row.unit}`,
    },
    {
      title: '实际出货',
      dataIndex: 'shipped_quantity',
      align: 'right',
      render: (value, row) => (
        <ProgressMetricHint row={row} metric={progressDeliveryDetails(row)}>
          {value == null ? '待核对' : `${progressQuantity(value)} ${row.unit}`}
        </ProgressMetricHint>
      ),
    },
    {
      title: '剩余待交',
      dataIndex: 'remaining_quantity',
      align: 'right',
      render: (_, row) => <ProgressLineRemaining row={row} />,
    },
    {
      title: '交付状态',
      dataIndex: 'status',
      width: '14%',
      render: (_, row) => <ProgressLineStatus row={row} snapshotAt={snapshotAt} />,
    },
  ]
}
