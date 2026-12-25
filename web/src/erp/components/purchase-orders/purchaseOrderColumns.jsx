import React from 'react'
import { Button } from 'antd'
import { purchasePurposeLabel } from './purchasePurpose.mjs'

import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import {
  PURCHASE_ORDER_STATUS_COLORS,
  PURCHASE_ORDER_STATUS_LABELS,
  formatUnixDate,
  purchaseInvoicePreferenceText,
  statusText,
} from '../../utils/masterDataOrderView.mjs'
import { formatPaymentCondition } from '../../utils/paymentConditions.mjs'
import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'
import { purchaseOrderReceiptProgressText } from './purchaseOrderReceiptProgress.mjs'
import './purchaseOrderReceiptProgress.css'

function compareText(a, b) {
  return String(a || '').localeCompare(String(b || ''))
}

function compareNumber(a, b) {
  return Number(a || 0) - Number(b || 0)
}

function statusTag(status) {
  const key = String(status || '').trim()
  return (
    <BusinessStatusTag color={PURCHASE_ORDER_STATUS_COLORS[key] || 'default'}>
      {statusText(key, PURCHASE_ORDER_STATUS_LABELS)}
    </BusinessStatusTag>
  )
}

export function buildPurchaseOrderReceiptProgressColumn(onOpen) {
  return {
    defaultPriority: 35,
    title: '收货进度',
    dataIndex: 'receipt_progress',
    width: 272,
    sortable: false,
    exportable: false,
    render: (_value, order) => {
      const label = purchaseOrderReceiptProgressText(order)
      if (!label) return '—'
      return (
        <Button
          type="link"
          size="small"
          className="erp-purchase-receipt-progress-trigger"
          title={label}
          aria-label={`${order.purchase_order_no} 收货进度，${label}`}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.stopPropagation()
            onOpen(order)
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {label}
        </Button>
      )
    },
  }
}

export function buildPurchaseOrderColumns({ resolveSupplierName }) {
  return applyBusinessColumnSorters([
    {
      defaultPriority: 10,
      title: '采购单号',
      exportTitle: '采购单号',
      dataIndex: 'purchase_order_no',
      taskDetailRole: 'identity',
      copyable: true,
      detailCopyable: true,
      width: 180,
      fixed: 'left',
      sorter: (a, b) => compareText(a?.purchase_order_no, b?.purchase_order_no),
    },
    {
      align: 'left',
      defaultPriority: 20,
      title: '供应商',
      exportTitle: '供应商',
      dataIndex: 'supplier_id',
      copyable: {
        resolveValue: (_value, record) => {
          const supplierName = resolveSupplierName(record)
          return supplierName === '未指定供应商' ? '' : supplierName
        },
      },
      width: 160,
      sortValue: resolveSupplierName,
      render: (_value, record) => resolveSupplierName(record),
      exportValue: (record) => record?.supplier_id || record?.supplier_snapshot?.name || record?.supplier_snapshot?.short_name ? resolveSupplierName(record) : '',
    },
    {
      defaultPriority: 30,
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'lifecycle_status',
      width: 110,
      sortValue: (record) =>
        statusText(record?.lifecycle_status, PURCHASE_ORDER_STATUS_LABELS),
      render: statusTag,
      exportValue: (record) =>
        statusText(record?.lifecycle_status, PURCHASE_ORDER_STATUS_LABELS, undefined, { emptyText: '' }),
    },
    {
      defaultPriority: 70,
      title: '币种',
      exportTitle: '币种',
      dataIndex: 'currency',
      width: 90,
      sorter: (a, b) => compareText(a?.currency, b?.currency),
      render: (value) => value || '-',
    },
    {
      align: 'left',
      defaultPriority: 80,
      title: '付款条件',
      exportTitle: '付款条件',
      key: 'payment_condition',
      width: 180,
      sorter: (a, b) =>
        compareText(formatPaymentCondition(a), formatPaymentCondition(b)),
      render: (_, record) => formatPaymentCondition(record),
      exportValue: (record) => formatPaymentCondition(record, { emptyText: '' }),
    },
    {
      defaultPriority: 90,
      title: '发票要求',
      exportTitle: '发票要求',
      key: 'invoice_preference',
      width: 220,
      sorter: (a, b) =>
        compareText(
          purchaseInvoicePreferenceText(
            a?.invoice_required,
            a?.invoice_category
          ),
          purchaseInvoicePreferenceText(
            b?.invoice_required,
            b?.invoice_category
          )
        ),
      render: (_, record) =>
        purchaseInvoicePreferenceText(
          record?.invoice_required,
          record?.invoice_category
        ),
      exportValue: (record) =>
        purchaseInvoicePreferenceText(record?.invoice_required, record?.invoice_category, { emptyText: '' }),
    },
    {
      defaultPriority: 60,
      title: '下单日期',
      exportTitle: '下单日期',
      dataIndex: 'purchase_date',
      width: 130,
      sorter: (a, b) => compareNumber(a?.purchase_date, b?.purchase_date),
      render: formatUnixDate,
      exportValue: (record) => formatUnixDate(record?.purchase_date, { emptyText: '' }),
    },
    {
      defaultPriority: 40,
      title: '预计到货日期',
      exportTitle: '预计到货日期',
      dataIndex: 'expected_arrival_date',
      width: 130,
      sorter: (a, b) =>
        compareNumber(a?.expected_arrival_date, b?.expected_arrival_date),
      render: formatUnixDate,
      exportValue: (record) => formatUnixDate(record?.expected_arrival_date, { emptyText: '' }),
    },
    {
      defaultPriority: 50,
      title: '供应商确认到货日期',
      exportTitle: '供应商确认到货日期',
      dataIndex: 'supplier_confirmed_arrival_date',
      width: 170,
      sorter: (a, b) =>
        compareNumber(
          a?.supplier_confirmed_arrival_date,
          b?.supplier_confirmed_arrival_date
        ),
      render: formatUnixDate,
      exportValue: (record) =>
        formatUnixDate(record?.supplier_confirmed_arrival_date, { emptyText: '' }),
    },
    {
      title: '采购用途',
      dataIndex: 'purchase_purpose',
      width: 108,
      render: purchasePurposeLabel,
      exportValue: (row) => purchasePurposeLabel(row.purchase_purpose),
    },
    {
      align: 'left',
      title: '收货地址',
      exportTitle: '收货地址',
      dataIndex: 'delivery_address',
      defaultHidden: true,
      width: 320,
      sorter: (a, b) => compareText(a?.delivery_address, b?.delivery_address),
      render: (value) => value || '-',
    },
  ])
}
