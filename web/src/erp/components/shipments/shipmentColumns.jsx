import React from 'react'
import BusinessSourceDocument from '../business-list/BusinessSourceDocument.jsx'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColors } from '../../utils/businessStatusTone.mjs'
import BusinessCellStack from '../business-list/BusinessCellStack.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import DeliveryInfoCell from '../business-list/DeliveryInfoCell.jsx'
import { ShipmentStatus } from '../../../common/consts/statuses.generated.mjs'

import { formatUnixDate } from '../../utils/masterDataOrderView.mjs'
import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'
import { formatNumeric20Scale6Summary } from '../../utils/numeric20Scale6.mjs'
import { hasFinalShipmentWeight } from '../../utils/shipmentWeight.mjs'
import { shipmentApprovalState } from '../../utils/shipmentApproval.mjs'
import { formatDeliverySnapshotCopy, formatDeliverySnapshotText } from '../../utils/sourcePartySnapshots.mjs'

export const SHIPMENTS_MODULE_KEY = 'shipments'

export const SHIPMENT_STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  { label: '草稿', value: ShipmentStatus.DRAFT },
  { label: '已出货', value: ShipmentStatus.SHIPPED },
  { label: '已取消', value: ShipmentStatus.CANCELLED },
]

export const SHIPMENT_DATE_FILTER_OPTIONS = [
  { label: '计划出货日期', value: 'planned_ship_at', upcoming: true },
  { label: '实际出货日期', value: 'shipped_at' },
]

export const SHIPMENT_STATUS_LABELS = Object.freeze({
  [ShipmentStatus.DRAFT]: '草稿',
  [ShipmentStatus.SHIPPED]: '已出货',
  [ShipmentStatus.CANCELLED]: '已取消',
})

const SHIPMENT_STATUS_COLORS = statusTagColors('shipment')

export function shipmentStatusText(status, { emptyText = '-' } = {}) {
  const key = String(status || '').trim()
  return SHIPMENT_STATUS_LABELS[key] || (key ? '出货状态' : emptyText)
}

export function shipmentStatusTag(status) {
  const key = String(status || '').trim()
  return (
    <BusinessStatusTag color={SHIPMENT_STATUS_COLORS[key] || 'default'}>
      {shipmentStatusText(key)}
    </BusinessStatusTag>
  )
}

function transportText(record = {}, { emptyText = '-' } = {}) {
  return (
    [record.transport_method, record.carrier_name, record.tracking_no]
      .filter(Boolean)
      .join(' ') || emptyText
  )
}

function packageText(record = {}, { emptyText = '-', includeZero = false } = {}) {
  const packageCount = Number(record.package_count || 0)
  const hasPackageCount = packageCount > 0 || (
    includeZero && record.package_count != null && String(record.package_count).trim() !== ''
  )
  const parts = [
    hasPackageCount ? `${packageCount} 件 / 箱` : '',
    record.gross_weight_kg || (includeZero && record.gross_weight_kg === 0) ? `毛重 ${record.gross_weight_kg} 千克` : '',
    record.volume_m3 || (includeZero && record.volume_m3 === 0) ? `体积 ${record.volume_m3} 立方米` : '',
  ]
  return parts.filter(Boolean).join(' ') || emptyText
}

function freightText(record = {}, fallback = '-') {
  const amount = String(record.freight_amount ?? '').trim()
  if (!amount) return fallback
  return `${record.freight_currency || ''} ${formatNumeric20Scale6Summary(
    amount,
    2
  )}`.trim()
}

function shipmentWeightText(value, record) {
  const weight = String(value ?? '').trim()
  if (!weight) {
    if (record?.status === ShipmentStatus.DRAFT) return '待确认'
    if (hasFinalShipmentWeight(record?.status)) return '未记录'
    return '-'
  }
  if (hasFinalShipmentWeight(record?.status)) return `最终 ${weight} 克`
  if (record?.status === ShipmentStatus.DRAFT) return `实际 ${weight} 克`
  return `${weight} 克`
}

function shipmentWeightEmptyValue(record) {
  if (!Object.hasOwn(record, 'total_net_weight_g') || String(record.total_net_weight_g ?? '').trim() !== '') return null
  if (record.status === ShipmentStatus.DRAFT) return { text: '待确认', tone: 'warning' }
  if (hasFinalShipmentWeight(record.status)) return { text: '未记录', tone: 'neutral' }
  return null
}

function shipmentDatesText(record = {}, { emptyText = '-' } = {}) {
  const planned = formatUnixDate(record.planned_ship_at, { emptyText })
  const actual = formatUnixDate(record.shipped_at, { emptyText })
  if (planned === emptyText && actual === emptyText) return emptyText
  return [planned && `计划 ${planned}`, actual && `实际 ${actual}`].filter(Boolean).join('\n')
}

export function buildShipmentColumns({ salesOrdersByID }) {
  const sourceNumber = (value) => {
    const order = salesOrdersByID.get(Number(value || 0))
    return order?.order_no || order?.customer_order_no || ''
  }
  return applyBusinessColumnSorters([
    {
      defaultPriority: 10,
      title: '出货单号',
      exportTitle: '出货单号',
      dataIndex: 'shipment_no',
      taskDetailRole: 'identity',
      copyable: true,
      detailCopyable: true,
      width: 180,
      sortType: 'text',
    },
    {
      defaultPriority: 20,
      align: 'center',
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'status',
      taskDetailRole: 'status',
      width: 110,
      sortValue: (record) => shipmentStatusText(record.status),
      render: shipmentStatusTag,
      exportValue: (record) => shipmentStatusText(record?.status, { emptyText: '' }),
    },
    {
      defaultPriority: 25,
      align: 'center',
      title: '财务审批',
      dataIndex: 'finance_release_status',
      taskDetailOrder: 40,
      width: 110,
      sortValue: (record) => shipmentApprovalState(record).label,
      render: (_, record) => {
        const state = shipmentApprovalState(record)
        return <BusinessStatusTag color={state.color}>{state.label}</BusinessStatusTag>
      },
      exportValue: (record) => shipmentApprovalState(record).label,
    },
    {
      align: 'left',
      defaultPriority: 50,
      title: '销售订单',
      exportTitle: '销售订单',
      dataIndex: 'sales_order_id',
      taskDetailOrder: 10,
      detailCopyable: true,
      copyable: { resolveValue: sourceNumber },
      width: 160,
      sortType: 'text',
      sortValue: (row) => sourceNumber(row.sales_order_id),
      sortTieBreaker: (row) => row.sales_order_id,
      render: (value) => (
        <BusinessSourceDocument
          type="SALES_ORDER"
          id={value}
          number={sourceNumber(value)}
          showType={false}
          fallback={value ? '已关联订单' : '—'}
        />
      ),
      exportValue: (record) => sourceNumber(record.sales_order_id) || (record.sales_order_id ? '已关联订单' : ''),
    },
    {
      align: 'left',
      defaultPriority: 30,
      title: '客户',
      exportTitle: '客户',
      taskDetailOrder: 20,
      detailCopyable: true,
      copyable: {
        label: '客户',
        resolveValue: (_value, record) => record?.customer_snapshot || '',
      },
      width: 180,
      sortValue: (record) =>
        record.customer_snapshot || (record.customer_id ? '客户已关联' : ''),
      render: (_, record) =>
        record.customer_snapshot || (record.customer_id ? '客户已关联' : '-'),
      exportValue: (record) =>
        record.customer_snapshot || (record.customer_id ? '客户已关联' : ''),
    },
    {
      exportTitle: '明细行',
      key: 'item_count',
      hidden: true,
      exportValue: (record) => record.items?.length || 0,
    },
    {
      align: 'right',
      defaultPriority: 60,
      title: '总净重（克）',
      exportTitle: '总净重（克）',
      dataIndex: 'total_net_weight_g',
      taskDetailOrder: 30,
      width: 140,
      sortable: false,
      render: shipmentWeightText,
      detailValue: (record) => shipmentWeightText(record?.total_net_weight_g, record),
      taskDetailEmptyValue: shipmentWeightEmptyValue,
      exportValue: (record) => String(record?.total_net_weight_g ?? '').trim(),
    },
    {
      align: 'left',
      defaultPriority: 100,
      title: '收货信息',
      exportTitle: '收货信息',
      dataIndex: 'delivery_snapshot',
      copyable: { resolveValue: formatDeliverySnapshotCopy },
      detailCopyable: true,
      width: 220,
      sortValue: (record) => formatDeliverySnapshotText(record?.delivery_snapshot),
      render: (value) => <DeliveryInfoCell snapshot={value} />,
      exportValue: (record) => formatDeliverySnapshotText(record?.delivery_snapshot, { emptyText: '' }),
    },
    {
      align: 'left',
      defaultPriority: 80,
      title: '物流信息',
      exportTitle: '物流信息',
      key: 'transport',
      width: 300,
      sortValue: transportText,
      render: (_, record) => {
        const trackingNo = String(record.tracking_no ?? '').trim()
        return (
          <BusinessCellStack
            primary={[record.carrier_name, record.transport_method].filter(Boolean).join(' ')}
            secondary={trackingNo ? <BusinessCopyField label="物流单号" value={trackingNo} /> : null}
          />
        )
      },
      exportValue: (record) => transportText(record, { emptyText: '' }),
    },
    {
      align: 'left',
      defaultPriority: 90,
      title: '包装信息',
      exportTitle: '包装信息',
      key: 'package_summary',
      defaultHidden: true,
      width: 280,
      sortable: false,
      render: (_, record) => packageText(record),
      exportValue: (record) => packageText(record, { emptyText: '', includeZero: true }),
    },
    {
      align: 'right',
      defaultPriority: 70,
      title: '实际运费',
      exportTitle: '实际运费',
      key: 'freight',
      defaultHidden: true,
      width: 150,
      sortable: false,
      render: (_, record) => freightText(record),
      exportValue: (record) => freightText(record, ''),
    },
    {
      align: 'left',
      defaultPriority: 110,
      title: '唛头',
      exportTitle: '唛头',
      dataIndex: 'shipping_mark',
      defaultHidden: true,
      width: 220,
      sortable: false,
      render: (value) => value || '-',
    },
    {
      defaultPriority: 40,
      align: 'center',
      title: '出货日期',
      exportTitle: '出货日期',
      width: 140,
      sortValue: (record) => record.shipped_at || record.planned_ship_at,
      sortType: 'date',
      render: (_, record) => (
        <span style={{ whiteSpace: 'pre-line' }}>
          {shipmentDatesText(record)}
        </span>
      ),
      exportValue: (record) => shipmentDatesText(record, { emptyText: '' }),
    },
    {
      align: 'left',
      title: '备注',
      exportTitle: '备注',
      dataIndex: 'note',
      taskDetailOrder: 60,
      width: 160,
      sortable: false,
    },
  ])
}
