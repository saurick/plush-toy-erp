import React from 'react'

import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import {
  OUTSOURCING_ORDER_STATUS_COLORS,
  OUTSOURCING_ORDER_STATUS_LABELS,
  formatUnixDate,
  statusText,
} from '../../utils/masterDataOrderView.mjs'
import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'

export function renderOutsourcingOrderStatusTag(status) {
  const key = String(status || '').trim()
  return (
    <BusinessStatusTag color={OUTSOURCING_ORDER_STATUS_COLORS[key] || 'default'}>
      {statusText(key, OUTSOURCING_ORDER_STATUS_LABELS)}
    </BusinessStatusTag>
  )
}

export function buildOutsourcingOrderColumns({ resolveSupplierName }) {
  return applyBusinessColumnSorters([
    {
      defaultPriority: 10,
      title: '加工合同号',
      exportTitle: '加工合同号',
      dataIndex: 'outsourcing_order_no',
      taskDetailRole: 'identity',
      copyable: true,
      detailCopyable: true,
      width: 180,
      fixed: 'left',
      sortType: 'text',
    },
    {
      align: 'left',
      defaultPriority: 20,
      title: '加工厂',
      exportTitle: '加工厂',
      dataIndex: 'supplier_id',
      copyable: {
        resolveValue: (_value, record) => {
          const supplierName = resolveSupplierName(record)
          return supplierName === '未指定加工厂' ? '' : supplierName
        },
      },
      width: 180,
      sortValue: resolveSupplierName,
      render: (_, record) => resolveSupplierName(record),
      exportValue: (record) => record?.supplier_id || record?.supplier_snapshot?.name || record?.supplier_snapshot?.short_name ? resolveSupplierName(record) : '',
    },
    {
      defaultPriority: 30,
      align: 'center',
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'lifecycle_status',
      width: 110,
      sortValue: (record) =>
        statusText(record?.lifecycle_status, OUTSOURCING_ORDER_STATUS_LABELS),
      render: renderOutsourcingOrderStatusTag,
      exportValue: (record) =>
        statusText(record?.lifecycle_status, OUTSOURCING_ORDER_STATUS_LABELS, undefined, { emptyText: '' }),
    },
    {
      defaultPriority: 60,
      title: '来源订单',
      exportTitle: '来源订单',
      dataIndex: 'source_order_no',
      copyable: true,
      detailCopyable: true,
      width: 160,
      sortType: 'text',
      render: (value) => value || '-',
      exportValue: (record) => record?.source_order_no || '',
    },
    {
      defaultPriority: 50,
      align: 'center',
      title: '下单日期',
      exportTitle: '下单日期',
      dataIndex: 'order_date',
      width: 140,
      render: formatUnixDate,
      sortType: 'number',
      exportValue: (record) => formatUnixDate(record?.order_date, { emptyText: '' }),
    },
    {
      defaultPriority: 40,
      align: 'center',
      title: '预计回货日期',
      exportTitle: '预计回货日期',
      dataIndex: 'expected_return_date',
      width: 140,
      render: formatUnixDate,
      sortType: 'number',
      exportValue: (record) => formatUnixDate(record?.expected_return_date, { emptyText: '' }),
    },
    {
      align: 'left',
      title: '备注',
      exportTitle: '备注',
      dataIndex: 'note',
      width: 220,
      render: (value) => value || '-',
      exportValue: (record) => record?.note || '',
    },
  ])
}
