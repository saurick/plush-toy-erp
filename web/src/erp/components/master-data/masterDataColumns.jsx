import React from 'react'
import { Tag } from 'antd'
import ProductIdentity from './ProductIdentity.jsx'
import DeliveryInfoCell from '../business-list/DeliveryInfoCell.jsx'
import { SUPPLIER_TYPE_LABELS } from '../../utils/masterDataLabels.mjs'
import { materialStockCategoryLabel } from '../../utils/warehouseClassification.mjs'

import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'
import {
  formatProductUnitNetWeight,
  purchaseInvoicePreferenceText,
} from '../../utils/masterDataOrderView.mjs'
import { formatPaymentCondition } from '../../utils/paymentConditions.mjs'
import { compareNumeric20Scale6Values } from '../../utils/numeric20Scale6.mjs'
import { referenceLabel } from '../../utils/referenceSelectOptions.mjs'
import { formatDeliverySnapshotCopy, formatDeliverySnapshotText } from '../../utils/sourcePartySnapshots.mjs'

export { SUPPLIER_TYPE_OPTIONS } from '../../utils/masterDataLabels.mjs'

const PRODUCTION_ROUTE_OPERATION_LABELS = Object.freeze({
  FABRIC_PROCESSING: '布料加工（首道）',
  SEWING: '车缝',
  HANDWORK: '手工',
  PACKAGING: '包装',
})

function compareText(a, b) {
  return String(a || '').localeCompare(String(b || ''))
}

function compareBoolean(a, b) {
  return Number(Boolean(a)) - Number(Boolean(b))
}

function activeTag(active) {
  return active === false ? (
    <Tag color="red">停用</Tag>
  ) : (
    <Tag color="green">启用</Tag>
  )
}

function booleanExportText(value, trueText = '是', falseText = '否') {
  if (value === true) return trueText
  if (value === false) return falseText
  return ''
}

function statusColumn() {
  return {
    defaultPriority: 30,
    align: 'center',
    title: '状态',
    exportTitle: '状态',
    dataIndex: 'is_active',
    width: 90,
    sorter: (a, b) => compareBoolean(a?.is_active, b?.is_active),
    exportValue: (record) => booleanExportText(record?.is_active, '启用', '停用'),
    render: activeTag,
  }
}

function unitColumn(unitDisplay) {
  return {
    defaultPriority: 70,
    align: 'center',
    title: '默认单位',
    exportTitle: '默认单位',
    dataIndex: 'default_unit_id',
    width: 90,
    sorter: (a, b) =>
      compareText(
        unitDisplay(a?.default_unit_id),
        unitDisplay(b?.default_unit_id)
      ),
    render: (value) => unitDisplay(value),
    exportValue: (record) => Number(record?.default_unit_id) > 0 ? unitDisplay(record?.default_unit_id) : '',
  }
}

function productColumns({ unitDisplay }) {
  return [
    {
      defaultPriority: 10,
      align: 'center',
      title: '产品编号',
      exportTitle: '产品编号',
      dataIndex: 'code',
      copyable: true,
      detailCopyable: true,
      width: 150,
      widthGrow: 1,
      sorter: (a, b) => compareText(a?.code, b?.code),
    },
    {
      align: 'left',
      defaultPriority: 20,
      title: '产品名称',
      exportTitle: '产品名称',
      dataIndex: 'name',
      copyable: true,
      width: 260,
      widthGrow: 2,
      sorter: (a, b) => compareText(a?.name, b?.name),
      className: 'erp-product-identity-cell',
      render: (value, record) => (
        <ProductIdentity productId={record.id} name={value} />
      ),
      detailValue: (record) => (
        <ProductIdentity productId={record.id} name={record.name} />
      ),
      exportValue: (record) => record.name || '',
    },
    {
      align: 'left',
      title: '英文品名',
      exportTitle: '英文品名',
      dataIndex: 'english_name',
      defaultHidden: true,
      copyable: true,
      width: 220,
      sorter: (a, b) => compareText(a?.english_name, b?.english_name),
      render: (value) => value || '-',
    },
    {
      align: 'center',
      title: '海关编码（HS Code）',
      exportTitle: '海关编码（HS Code）',
      dataIndex: 'hs_code',
      defaultHidden: true,
      copyable: true,
      detailCopyable: true,
      width: 180,
      sorter: (a, b) => compareText(a?.hs_code, b?.hs_code),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 40,
      align: 'center',
      title: '内部款号',
      exportTitle: '内部款号',
      dataIndex: 'style_no',
      copyable: true,
      detailCopyable: true,
      width: 160,
      widthGrow: 1,
      sorter: (a, b) => compareText(a?.style_no, b?.style_no),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 50,
      align: 'center',
      title: '客户款号',
      exportTitle: '客户款号',
      dataIndex: 'customer_style_no',
      copyable: true,
      detailCopyable: true,
      width: 160,
      widthGrow: 1,
      sorter: (a, b) => compareText(a?.customer_style_no, b?.customer_style_no),
      render: (value) => value || '-',
    },
    unitColumn(unitDisplay),
    {
      align: 'right',
      title: '产品单重（净重）',
      exportTitle: '产品单重（克）',
      dataIndex: 'unit_net_weight_g',
      width: 150,
      sorter: (a, b) =>
        compareNumeric20Scale6Values(
          a?.unit_net_weight_g,
          b?.unit_net_weight_g
        ),
      render: (value) => formatProductUnitNetWeight(value),
      exportValue: (record) => String(record?.unit_net_weight_g ?? '').trim(),
    },
    statusColumn(),
  ]
}

function productSKUColumns({ productOptions, unitDisplay }) {
  return [
    {
      align: 'left',
      defaultPriority: 10,
      title: '产品',
      exportTitle: '产品',
      dataIndex: 'product_id',
      width: 280,
      sortType: 'text',
      sortValue: (row) => referenceLabel(productOptions, row.product_id, '产品', { emptyText: '' }),
      sortTieBreaker: (row) => row.product_id,
      className: 'erp-product-identity-cell',
      render: (value) => (
        <ProductIdentity
          productId={value}
          name={referenceLabel(productOptions, value, '产品')}
        />
      ),
      detailValue: (record) => (
        <ProductIdentity
          productId={record.product_id}
          name={referenceLabel(productOptions, record.product_id, '产品')}
        />
      ),
      exportValue: (record) =>
        record.productLabel ?? referenceLabel(productOptions, record?.product_id, '产品', { emptyText: '' }),
    },
    {
      defaultPriority: 20,
      align: 'center',
      title: '规格编号（SKU）',
      exportTitle: 'SKU 编号',
      dataIndex: 'sku_code',
      copyable: true,
      detailCopyable: true,
      width: 160,
      sorter: (a, b) => compareText(a?.sku_code, b?.sku_code),
    },
    {
      align: 'left',
      defaultPriority: 25,
      title: '规格名称（SKU）',
      exportTitle: '规格名称（SKU）',
      dataIndex: 'sku_name',
      copyable: true,
      width: 200,
      sorter: (a, b) => compareText(a?.sku_name, b?.sku_name),
      render: (value) => value || '-',
    },
    {
      align: 'center',
      title: '条码',
      exportTitle: '条码',
      dataIndex: 'barcode',
      copyable: true,
      detailCopyable: true,
      width: 160,
      sorter: (a, b) => compareText(a?.barcode, b?.barcode),
      render: (value) => value || '-',
    },
    {
      align: 'center',
      title: '客户规格编号',
      exportTitle: '客户规格编号',
      dataIndex: 'customer_sku',
      copyable: true,
      detailCopyable: true,
      width: 160,
      sorter: (a, b) => compareText(a?.customer_sku, b?.customer_sku),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 40,
      align: 'center',
      title: '颜色',
      exportTitle: '颜色',
      dataIndex: 'color',
      width: 120,
      sorter: (a, b) => compareText(a?.color, b?.color),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 45,
      align: 'center',
      title: '色号',
      exportTitle: '色号',
      dataIndex: 'color_no',
      copyable: true,
      detailCopyable: true,
      width: 120,
      sorter: (a, b) => compareText(a?.color_no, b?.color_no),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 50,
      align: 'center',
      title: '尺码',
      exportTitle: '尺码',
      dataIndex: 'size',
      width: 110,
      sorter: (a, b) => compareText(a?.size, b?.size),
      render: (value) => value || '-',
    },
    {
      defaultPriority: 60,
      align: 'center',
      title: '包装版本',
      exportTitle: '包装版本',
      dataIndex: 'packaging_version',
      width: 140,
      sorter: (a, b) => compareText(a?.packaging_version, b?.packaging_version),
      render: (value) => value || '-',
    },
    unitColumn(unitDisplay),
    {
      align: 'right',
      title: '规格单重（净重）',
      exportTitle: '规格单重（克）',
      dataIndex: 'unit_net_weight_g',
      width: 200,
      sortable: false,
      render: (value) => formatProductUnitNetWeight(value),
      exportValue: (record) => String(record?.unit_net_weight_g ?? '').trim(),
    },
    statusColumn(),
  ]
}

function processColumns() {
  return [
    {
      defaultPriority: 10,
      align: 'center',
      title: '环节编号',
      exportTitle: '环节编号',
      dataIndex: 'code',
      copyable: true,
      detailCopyable: true,
      width: 150,
      widthGrow: 1,
      sorter: (a, b) => compareText(a?.code, b?.code),
    },
    {
      align: 'left',
      defaultPriority: 20,
      title: '环节名称',
      exportTitle: '环节名称',
      dataIndex: 'name',
      copyable: true,
      width: 220,
      widthGrow: 2,
      sorter: (a, b) => compareText(a?.name, b?.name),
    },
    {
      defaultPriority: 40,
      align: 'center',
      title: '环节类别',
      exportTitle: '环节类别',
      dataIndex: 'category',
      width: 120,
      widthGrow: 1,
      sorter: (a, b) => compareText(a?.category, b?.category),
      render: (value) => value || '-',
    },
    {
      align: 'center',
      title: '标准路线位置',
      exportTitle: '标准路线位置',
      dataIndex: 'production_route_operation_code',
      width: 150,
      widthGrow: 1,
      sorter: (a, b) =>
        compareText(
          PRODUCTION_ROUTE_OPERATION_LABELS[a?.production_route_operation_code],
          PRODUCTION_ROUTE_OPERATION_LABELS[b?.production_route_operation_code]
        ),
      exportValue: (record) =>
        PRODUCTION_ROUTE_OPERATION_LABELS[
          record?.production_route_operation_code
        ] || '',
      render: (value) =>
        value ? (
          <Tag color="purple">
            {PRODUCTION_ROUTE_OPERATION_LABELS[value] || value}
          </Tag>
        ) : (
          '-'
        ),
    },
    {
      align: 'center',
      title: '可委外',
      exportTitle: '可委外',
      dataIndex: 'outsourcing_enabled',
      width: 90,
      sorter: (a, b) =>
        compareBoolean(a?.outsourcing_enabled, b?.outsourcing_enabled),
      exportValue: (record) => booleanExportText(record?.outsourcing_enabled),
      render: (value) =>
        value === true ? <Tag color="blue">是</Tag> : <Tag>否</Tag>,
    },
    {
      align: 'center',
      title: '可内制',
      exportTitle: '可内制',
      dataIndex: 'inhouse_enabled',
      width: 90,
      sorter: (a, b) => compareBoolean(a?.inhouse_enabled, b?.inhouse_enabled),
      exportValue: (record) => booleanExportText(record?.inhouse_enabled),
      render: (value) =>
        value === true ? <Tag color="green">是</Tag> : <Tag>否</Tag>,
    },
    statusColumn(),
  ]
}

function supplierProcessLabels(processIDs, processOptions) {
  return (Array.isArray(processIDs) ? processIDs : [])
    .map((processID) => referenceLabel(processOptions, processID, '工序'))
    .filter(Boolean)
}

function customerDefaultDelivery(record) {
  return {
    recipient: record?.default_delivery_recipient,
    phone: record?.default_delivery_phone,
    address: record?.default_delivery_address,
  }
}

function baseColumns({ type, unitDisplay, processOptions }) {
  return [
    {
      defaultPriority: 10,
      align: 'center',
      title: type === 'materials' ? '系统物料编号' : '编号',
      exportTitle: type === 'materials' ? '系统物料编号' : '编号',
      dataIndex: 'code',
      copyable: true,
      detailCopyable: true,
      effectiveFieldKey:
        type === 'customers'
          ? 'customer_code'
          : type === 'suppliers'
            ? 'supplier_code'
            : undefined,
      width: 140,
      widthGrow: type === 'customers' ? 1 : undefined,
      sorter: (a, b) => compareText(a?.code, b?.code),
    },
    {
      align: 'left',
      defaultPriority: 20,
      title: '名称',
      exportTitle: '名称',
      dataIndex: 'name',
      copyable: true,
      width: 260,
      widthGrow: type === 'customers' ? 2 : undefined,
      sorter: (a, b) => compareText(a?.name, b?.name),
    },
    ...(type === 'materials'
      ? [
          {
            defaultPriority: 45,
            align: 'center',
            title: '库存类别',
            dataIndex: 'stock_category',
            width: 110,
            render: materialStockCategoryLabel,
            exportValue: (record) =>
              materialStockCategoryLabel(record.stock_category),
          },
          {
            align: 'left',
            defaultPriority: 80,
            title: '厂商',
            exportTitle: '厂商',
            dataIndex: 'supplier_name',
            width: 160,
            sorter: (a, b) => compareText(a?.supplier_name, b?.supplier_name),
            render: (value) => value || '-',
          },
          {
            defaultPriority: 90,
            align: 'center',
            title: '厂商料号',
            exportTitle: '厂商料号',
            dataIndex: 'supplier_item_no',
            copyable: true,
            detailCopyable: true,
            width: 240,
            sorter: (a, b) =>
              compareText(a?.supplier_item_no, b?.supplier_item_no),
            render: (value) => value || '-',
          },
        ]
      : [
          {
            align: 'left',
            defaultPriority: 40,
            title: '简称',
            defaultHidden: type === 'suppliers',
            exportTitle: '简称',
            dataIndex: 'short_name',
            copyable: true,
            effectiveFieldKey:
              type === 'customers' ? 'display_name' : undefined,
            width: 140,
            widthGrow: type === 'customers' ? 1 : undefined,
            sorter: (a, b) => compareText(a?.short_name, b?.short_name),
            render: (value) => value || '-',
          },
        ]),
    ...(type === 'customers'
      ? [
          {
            align: 'left',
            defaultPriority: 80,
            title: '付款条件',
            exportTitle: '付款条件',
            dataIndex: 'default_payment_method',
            width: 180,
            sorter: (a, b) =>
              compareText(a?.default_payment_method, b?.default_payment_method),
            render: (value, record) => {
              const termDays = record?.default_payment_term_days
              if (value && termDays != null) return `${value} ${termDays}天`
              if (value) return value
              if (termDays != null) return `${termDays}天`
              return '-'
            },
            exportValue: (record) => {
              const method = record?.default_payment_method
              const termDays = record?.default_payment_term_days
              if (method && termDays != null) return `${method} ${termDays}天`
              return method || (termDays != null ? `${termDays}天` : '')
            },
          },
          {
            defaultPriority: 50,
            title: '国家 / 地区',
            exportTitle: '国家 / 地区',
            dataIndex: 'country_region',
            width: 140,
            widthGrow: 1,
            sorter: (a, b) => compareText(a?.country_region, b?.country_region),
            render: (value) => value || '-',
          },
          {
            align: 'left',
            title: '默认收货信息',
            exportTitle: '默认收货信息',
            key: 'default_delivery',
            copyable: { resolveValue: (_value, record) => formatDeliverySnapshotCopy(customerDefaultDelivery(record)) },
            detailCopyable: true,
            defaultHidden: true,
            width: 320,
            widthGrow: 2,
            sorter: (a, b) =>
              compareText(
                formatDeliverySnapshotText(customerDefaultDelivery(a), { emptyText: '' }),
                formatDeliverySnapshotText(customerDefaultDelivery(b), { emptyText: '' })
              ),
            render: (_, record) => <DeliveryInfoCell snapshot={customerDefaultDelivery(record)} />,
            exportValue: (record) => formatDeliverySnapshotText(customerDefaultDelivery(record), { emptyText: '' }),
          },
        ]
      : []),
    ...(type === 'materials'
      ? [
          {
            align: 'center',
            title: '分类',
            exportTitle: '分类',
            dataIndex: 'category',
            width: 140,
            sorter: (a, b) => compareText(a?.category, b?.category),
            render: (value) => value || '-',
          },
          {
            align: 'left',
            defaultPriority: 40,
            title: '规格',
            exportTitle: '规格',
            dataIndex: 'spec',
            copyable: true,
            width: 180,
            sorter: (a, b) => compareText(a?.spec, b?.spec),
            render: (value) => value || '-',
          },
          {
            defaultPriority: 50,
            align: 'center',
            title: '颜色',
            exportTitle: '颜色',
            dataIndex: 'color',
            width: 120,
            sorter: (a, b) => compareText(a?.color, b?.color),
            render: (value) => value || '-',
          },
          unitColumn(unitDisplay),
        ]
      : []),
    ...(type === 'suppliers'
      ? [
          {
            defaultPriority: 40,
            align: 'center',
            title: '类型',
            exportTitle: '类型',
            dataIndex: 'supplier_type',
            effectiveFieldKey: 'supplier_type',
            width: 140,
            sorter: (a, b) => compareText(a?.supplier_type, b?.supplier_type),
            render: (value) =>
              SUPPLIER_TYPE_LABELS[value] || (value ? '供应商类型' : '-'),
            exportValue: (record) =>
              SUPPLIER_TYPE_LABELS[record?.supplier_type] ||
              (record?.supplier_type ? '供应商类型' : ''),
          },
          {
            align: 'left',
            defaultPriority: 50,
            title: '主联系人',
            exportTitle: '主联系人',
            dataIndex: ['primary_contact', 'name'],
            copyable: true,
            width: 140,
            sorter: (a, b) =>
              compareText(a?.primary_contact?.name, b?.primary_contact?.name),
            render: (value) => value || '-',
            exportValue: (record) => record?.primary_contact?.name || '',
          },
          {
            defaultPriority: 60,
            title: '联系电话',
            exportTitle: '联系电话',
            dataIndex: ['primary_contact', 'mobile'],
            copyable: {
              resolveValue: (_value, record) =>
                record?.primary_contact?.mobile ||
                record?.primary_contact?.phone ||
                '',
            },
            width: 160,
            sorter: (a, b) =>
              compareText(
                a?.primary_contact?.mobile || a?.primary_contact?.phone,
                b?.primary_contact?.mobile || b?.primary_contact?.phone
              ),
            render: (_value, record) =>
              record?.primary_contact?.mobile ||
              record?.primary_contact?.phone ||
              '-',
            exportValue: (record) =>
              record?.primary_contact?.mobile ||
              record?.primary_contact?.phone ||
              '',
          },
          {
            align: 'left',
            title: '经营 / 加工地址',
            exportTitle: '经营 / 加工地址',
            dataIndex: 'address',
            defaultHidden: true,
            width: 240,
            sorter: (a, b) => compareText(a?.address, b?.address),
            render: (value) => value || '-',
          },
          {
            defaultPriority: 80,
            align: 'center',
            title: '默认付款方式',
            exportTitle: '默认付款方式',
            dataIndex: 'default_payment_method',
            width: 140,
            sorter: (a, b) =>
              compareText(a?.default_payment_method, b?.default_payment_method),
            render: (value) => value || '-',
          },
          {
            title: '默认付款周期',
            exportTitle: '默认付款周期',
            dataIndex: 'default_payment_term_days',
            width: 120,
            sortType: 'number',
            render: (value) =>
              formatPaymentCondition({ payment_term_days: value }),
            exportValue: (record) =>
              formatPaymentCondition({
                payment_term_days: record?.default_payment_term_days,
              }, { emptyText: '' }),
          },
          {
            title: '默认发票要求',
            defaultHidden: true,
            exportTitle: '默认发票要求',
            key: 'default_invoice_preference',
            width: 220,
            sorter: (a, b) =>
              compareText(
                purchaseInvoicePreferenceText(
                  a?.default_invoice_required,
                  a?.default_invoice_category
                ),
                purchaseInvoicePreferenceText(
                  b?.default_invoice_required,
                  b?.default_invoice_category
                )
              ),
            render: (_, record) =>
              purchaseInvoicePreferenceText(
                record?.default_invoice_required,
                record?.default_invoice_category
              ),
            exportValue: (record) =>
              purchaseInvoicePreferenceText(record?.default_invoice_required, record?.default_invoice_category, { emptyText: '' }),
          },
          {
            align: 'left',
            title: '可加工工序',
            exportTitle: '可加工工序',
            dataIndex: 'process_ids',
            width: 260,
            sorter: (a, b) =>
              compareText(
                supplierProcessLabels(a?.process_ids, processOptions).join(
                  '、'
                ),
                supplierProcessLabels(b?.process_ids, processOptions).join('、')
              ),
            render: (value) =>
              supplierProcessLabels(value, processOptions).join('、') || '-',
            exportValue: (record) =>
              supplierProcessLabels(record?.process_ids, record.processOptions || processOptions).join(
                '、'
              ),
          },
        ]
      : []),
    ...(type === 'materials'
      ? []
      : [
          {
            title: '税号',
            exportTitle: '税号',
            dataIndex: 'tax_no',
            defaultHidden: true,
            copyable: true,
            detailCopyable: true,
            width: 180,
            sorter: (a, b) => compareText(a?.tax_no, b?.tax_no),
            render: (value) => value || '-',
          },
        ]),
    statusColumn(),
  ]
}

export function buildMasterDataRecordColumns({
  type,
  productOptions,
  processOptions = [],
  unitDisplay,
}) {
  if (type === 'products') {
    return applyBusinessColumnSorters(productColumns({ unitDisplay }))
  }
  if (type === 'product_skus') {
    return applyBusinessColumnSorters(
      productSKUColumns({ productOptions, unitDisplay })
    )
  }
  if (type === 'processes') {
    return applyBusinessColumnSorters(processColumns())
  }
  return applyBusinessColumnSorters(
    baseColumns({ type, unitDisplay, processOptions })
  )
}
