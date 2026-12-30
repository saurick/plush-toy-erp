import React from 'react'
import { Tag } from 'antd'
import { BOM_VERSION_LABEL } from '../../config/businessModules.mjs'
import { BOM_STATUS_LABELS } from '../../utils/masterDataLabels.mjs'
import ProductIdentity from '../master-data/ProductIdentity.jsx'

import { formatUnixDate } from '../../utils/masterDataOrderView.mjs'
import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'
import { referenceLabel } from '../../utils/referenceSelectOptions.mjs'

export const BOM_MODULE_KEY = 'material-bom'

export const BOM_STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  ...Object.entries(BOM_STATUS_LABELS).map(([value, label]) => ({ value, label })),
]

export { BOM_STATUS_LABELS }

const BOM_STATUS_COLORS = {
  DRAFT: 'gold',
  ACTIVE: 'green',
  ARCHIVED: 'default',
}

export function bomStatusText(status, { emptyText = '-' } = {}) {
  const key = String(status || '')
    .trim()
    .toUpperCase()
  return BOM_STATUS_LABELS[key] || (key ? 'BOM 状态' : emptyText)
}

function bomStatusTag(status) {
  const key = String(status || '')
    .trim()
    .toUpperCase()
  return (
    <Tag color={BOM_STATUS_COLORS[key] || 'default'}>{bomStatusText(key)}</Tag>
  )
}

export function buildBOMVersionColumns({ productOptions = [] }) {
  const productsByID = new Map(productOptions.map((option) => [option.value, option]))
  const renderProduct = (value) => {
    const option = productsByID.get(Number(value))
    return (
      <ProductIdentity
        productId={value}
        name={option?.identity?.name || referenceLabel(productOptions, value, '产品')}
        code={option?.identity?.code}
        copyCode={{ label: '产品编号' }}
      />
    )
  }
  return applyBusinessColumnSorters([
    {
      align: 'left',
      defaultPriority: 10,
      title: '产品',
      exportTitle: '产品',
      dataIndex: 'product_id',
      width: 260,
      sortType: 'text',
      sortValue: (row) => {
        const identity = productsByID.get(Number(row.product_id))?.identity
        return [identity?.name || referenceLabel(productOptions, row.product_id, '产品', { emptyText: '' }), identity?.code].filter(Boolean).join(' ')
      },
      sortTieBreaker: (row) => row.product_id,
      className: 'erp-product-identity-cell',
      render: renderProduct,
      detailValue: (record) => renderProduct(record.product_id),
      exportValue: (record) =>
        record?.product_label ?? referenceLabel(productOptions, record?.product_id, '产品', { emptyText: '' }),
    },
    {
      defaultPriority: 20,
      align: 'center',
      title: BOM_VERSION_LABEL,
      exportTitle: 'BOM 版本',
      dataIndex: 'version',
      detailLabel: BOM_VERSION_LABEL,
      copyable: { label: BOM_VERSION_LABEL },
      width: 180,
      sorter: (a, b) =>
        String(a?.version || '').localeCompare(String(b?.version || '')),
    },
    {
      defaultPriority: 30,
      align: 'center',
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'status',
      width: 110,
      sortValue: (record) => bomStatusText(record.status),
      render: bomStatusTag,
      exportValue: (record) => bomStatusText(record.status, { emptyText: '' }),
    },
    {
      defaultPriority: 60,
      title: '来源订单号',
      exportTitle: '来源订单号',
      dataIndex: 'source_order_no',
      copyable: true,
      width: 150,
      sorter: (a, b) =>
        String(a?.source_order_no || '').localeCompare(
          String(b?.source_order_no || '')
        ),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 70,
      title: '设计师',
      exportTitle: '设计师',
      dataIndex: 'designer',
      copyable: true,
      width: 110,
      sorter: (a, b) =>
        String(a?.designer || '').localeCompare(String(b?.designer || '')),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 80,
      align: 'center',
      title: '制表日期',
      exportTitle: '制表日期',
      dataIndex: 'print_date',
      width: 130,
      sortType: 'date',
      render: formatUnixDate,
      exportValue: (record) => formatUnixDate(record.print_date, { emptyText: '' }),
    },
    {
      align: 'left',
      title: '备注',
      exportTitle: '备注',
      dataIndex: 'note',
      width: 220,
      sortable: false,
      render: (value) => value || '-',
    },
    ...[
      ['quantity_text', '订单数量', 130],
      ['spare_text', '备品', 130],
      ['maker', '制表', 120],
      ['auditor', '审核', 120],
      ['hair_direction', '毛向', 180],
    ].map(([dataIndex, title, width]) => ({
      title,
      dataIndex,
      width,
      defaultHidden: true,
      render: (value) => value || '—',
    })),
  ])
}
