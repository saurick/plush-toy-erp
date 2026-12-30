import React from 'react'
import BusinessSourceDocument from '../business-list/BusinessSourceDocument.jsx'
import { getBusinessDocumentTitle } from '../../config/businessModules.mjs'
import { OperationalFactStatus, ShipmentStatus, StockReservationStatus } from '../../../common/consts/statuses.generated.mjs'
import {
  cancelFinanceFact,
  cancelOutsourcingFact,
  cancelProductionFact,
  cancelShipment,
  listAllFinanceFacts,
  listAllOutsourcingFacts,
  listAllProductionFacts,
  listAllShipments,
  listAllStockReservations,
  listFinanceFacts,
  listOutsourcingFacts,
  listProductionFacts,
  listShipments,
  listStockReservations,
  postFinanceFact,
  postOutsourcingFact,
  postProductionFact,
  releaseStockReservation,
  settleFinanceFact,
  shipShipment,
} from '../../api/operationalFactApi.mjs'
import {
  formatUnixDate,
  BUSINESS_ROUTE_PATHS,
} from '../../utils/masterDataOrderView.mjs'
import { financeCancelAuditText as buildFinanceCancelAuditText } from '../../utils/financeCancellation.mjs'
import {
  financeInvoiceCategoryText,
  financePaymentTermText,
} from '../../utils/financeFactDisplay.mjs'
import { normalizeNumeric20Scale6 } from '../../utils/numeric20Scale6.mjs'
import {
  ACTION_PERMISSIONS,
  FINANCE_INVOICE_CATEGORY_LABELS,
  FINANCE_PAYMENT_TERM_LABELS,
  formatQuantity,
  businessSourceRouteFor,
  statusTag,
} from './OperationalFactForms.jsx'
import { compareOperationalFactDecimalValues } from './operationalFactDecimal.mjs'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import BusinessCellStack from '../business-list/BusinessCellStack.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import { DEFAULT_BUSINESS_PAGE_SIZE } from '../../utils/businessPagination.mjs'
import { businessSubjectLabel } from '../../utils/referenceSelectOptions.mjs'
import { getTaskOverviewProducts } from '../../utils/workflowTaskIdentity.mjs'

export const DEFAULT_OPERATIONAL_FACT_PAGINATION = Object.freeze({
  current: 1,
  pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
})

export const STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  { label: '草稿', value: OperationalFactStatus.DRAFT },
  { label: '已过账', value: OperationalFactStatus.POSTED },
  { label: '已发货', value: ShipmentStatus.SHIPPED },
  { label: '已结清', value: OperationalFactStatus.SETTLED },
  { label: '生效中', value: StockReservationStatus.ACTIVE },
  { label: '已释放', value: StockReservationStatus.RELEASED },
  { label: '已消耗', value: StockReservationStatus.CONSUMED },
  { label: '已取消', value: OperationalFactStatus.CANCELLED },
]

export const FINANCE_STATUS_OPTIONS = STATUS_OPTIONS.filter(({ value }) =>
  ['', OperationalFactStatus.DRAFT, OperationalFactStatus.POSTED, OperationalFactStatus.SETTLED, OperationalFactStatus.CANCELLED].includes(value)
)

export const PRODUCTION_STATUS_OPTIONS = STATUS_OPTIONS.filter(({ value }) =>
  !value || [OperationalFactStatus.DRAFT, OperationalFactStatus.POSTED, OperationalFactStatus.CANCELLED].includes(value)
)
export const RESERVATION_STATUS_OPTIONS = STATUS_OPTIONS.filter(({ value }) =>
  !value || Object.values(StockReservationStatus).includes(value)
)

export const OCCURRED_DATE_FILTER_OPTIONS = [
  { label: '发生日期', value: 'occurred_at' },
]

const SHIPMENT_DATE_FILTER_OPTIONS = [
  { label: '计划出货日期', value: 'planned_ship_at', upcoming: true },
  { label: '实际出货日期', value: 'shipped_at' },
]

const RESERVED_DATE_FILTER_OPTIONS = [
  { label: '预留日期', value: 'reserved_at' },
]

export const EMPTY_VIEW_OVERRIDES = Object.freeze({})

export const financeCancelAuditText = (record, options) =>
  buildFinanceCancelAuditText(record, formatUnixDate, options)

const FACT_TYPE_LABELS = Object.freeze({
  MATERIAL_ISSUE: '发料',
  MATERIAL_RETURN: '余料退仓',
  FINISHED_GOODS_RECEIPT: '成品入库',
  REWORK: '返工',
  RETURN_RECEIPT: '回料',
  RECEIVABLE: '应收',
  PAYABLE: '应付',
  INVOICE: '发票',
  PAYMENT: '收付款',
  RECONCILIATION: '对账',
})

const SOURCE_TYPE_LABELS = Object.freeze({
  FINANCE_FACT: '财务记录',
  PRODUCTION_ORDER: getBusinessDocumentTitle('production_order'),
  OUTSOURCING_ORDER: '工序委外合同',
  SHIPMENT: getBusinessDocumentTitle('shipment'),
  PRODUCTION_FACT: getBusinessDocumentTitle('production_fact'),
  OUTSOURCING_FACT: getBusinessDocumentTitle('outsourcing_fact'),
  PURCHASE_RECEIPT: getBusinessDocumentTitle('purchase_receipt'),
  SALES_ORDER: getBusinessDocumentTitle('sales_order'),
})

export const productionRecordTypes = [
  { value: '', label: '全部类型' },
  ...['MATERIAL_ISSUE', 'MATERIAL_RETURN', 'FINISHED_GOODS_RECEIPT', 'REWORK'].map((value) => ({
    value, label: value === 'MATERIAL_ISSUE' ? '生产领料' : FACT_TYPE_LABELS[value],
  })),
]

export const payableSourceTypes = [
  { value: '', label: '全部来源' },
  { value: 'PURCHASE_RECEIPT', label: '采购入库' },
  { value: 'OUTSOURCING_FACT', label: '普通委外回货' },
  { value: 'OUTSOURCING_ORDER', label: '工序委外合同' },
]

const COUNTERPARTY_TYPE_LABELS = Object.freeze({
  CUSTOMER: '客户',
  SUPPLIER: '供应商',
  OTHER: '其他',
})

const FINANCE_COLUMN_KEYS_BY_FACT_TYPE = Object.freeze({
  RECEIVABLE: Object.freeze([
    'counterparty',
    'amount',
    'outstanding_amount',
    'fee_amount',
    'currency',
    'payment_term',
    'due_at',
  ]),
  PAYABLE: Object.freeze([
    'counterparty',
    'amount',
    'outstanding_amount',
    'fee_amount',
    'currency',
    'payment_term',
    'due_at',
  ]),
  INVOICE: Object.freeze([
    'counterparty',
    'amount',
    'currency',
    'invoice_category',
  ]),
  RECONCILIATION: Object.freeze([
    'counterparty',
    'amount',
    'fee_amount',
    'currency',
  ]),
})

function formatAccountAmount(value) {
  return normalizeNumeric20Scale6(value) || '—'
}

const FINANCE_COUNTERPARTY_COLUMN_TITLES = Object.freeze({
  RECEIVABLE: '客户',
  PAYABLE: '供应商',
  INVOICE: '客户',
  RECONCILIATION: '往来方',
})

const FINANCE_SETTLEMENT_ACTIONS = Object.freeze({
  RECONCILIATION: Object.freeze({
    label: '完成核对',
    confirmTitle: '确认完成当前对账核对？',
  }),
})

function readableRef(label, value, { emptyText = '-' } = {}) {
  return value === null || value === undefined || value === ''
    ? emptyText
    : `${label}已关联`
}

function safeRefText(label, value, options) {
  return readableRef(label, value, options)
}

function normalizeText(value) {
  return String(value ?? '').trim()
}

function sourceDocumentRef(record = {}) {
  const sourceNo =
    normalizeText(record.source_no) ||
    normalizeText(record.source_document_no) ||
    normalizeText(record.document_no)
  return sourceNo || '来源单据已关联'
}

function sourceColumnText(record = {}) {
  if (!record.source_type) return ''
  return `${sourceTypeLabel(record.source_type)} ${sourceDocumentRef(record)}`
}

function subjectColumnText(record = {}, options = {}) {
  return [
    namedBusinessReference(record.subject_name, record.subject_code, safeRefText(
      businessSubjectLabel(record.subject_type, '业务记录'),
      record.subject_id || record.product_id,
      options
    )),
    normalizeText(record.sku_code_snapshot),
  ].filter(Boolean).join(' ')
}

export function operationalFactProductID(view, record) {
  if (record?.subject_type !== 'PRODUCT' || !(record.subject_id > 0)) return 0
  if (view === 'production' && ['FINISHED_GOODS_RECEIPT', 'REWORK'].includes(record.fact_type)) {
    return record.subject_id
  }
  return view === 'outsourcing' && record.fact_type === 'RETURN_RECEIPT'
    ? record.subject_id
    : 0
}

function renderOperationalFactSubject(view, record, { detail = false, overviewTask } = {}) {
  const productId = operationalFactProductID(view, record)
  if (!productId || (view === 'production' && !detail && record.status !== OperationalFactStatus.DRAFT)) {
    return subjectColumnText(record)
  }
  const code = normalizeText(record.subject_code)
  const name = normalizeText(record.subject_name) || code || '产品已关联'
  const overview = getTaskOverviewProducts(overviewTask, view === 'production' ? 'production_fact' : 'outsourcing_fact', record.id).get(productId)
  const extraCode = code !== name && !overview?.numbers.has(code) ? code : ''
  return React.createElement(
    ProductIdentity,
    { productId, name },
    React.createElement(BusinessCellStack, {
      primary: name,
      secondary: [extraCode, normalizeText(record.sku_code_snapshot)].filter(Boolean).join(' · '),
    })
  )
}

function stockContextParts(record = {}, options = {}) {
  return [
    namedBusinessReference(record.warehouse_name, record.warehouse_code, safeRefText('仓库', record.warehouse_id, options)),
    normalizeText(record.lot_no) || safeRefText('批次', record.lot_id, options),
  ]
}

function stockContextText(record = {}, options = {}) {
  return stockContextParts(record, options).filter(Boolean).join(' ')
}

function namedBusinessReference(name, code, fallback) {
  const normalizedName = normalizeText(name)
  const normalizedCode = normalizeText(code)
  if (normalizedName && normalizedCode) {
    return `${normalizedName}（${normalizedCode}）`
  }
  return normalizedName || normalizedCode || fallback
}

function reservationSalesOrderText(record = {}, { emptyText = '-' } = {}) {
  return (
    normalizeText(record.sales_order_no) ||
    (record.sales_order_id ? '销售订单已关联' : emptyText)
  )
}

function reservationSalesOrderLineText(record = {}, { emptyText = '-' } = {}) {
  const lineNo = Number(record.sales_order_line_no || 0)
  if (Number.isSafeInteger(lineNo) && lineNo > 0) {
    return `第 ${lineNo} 行`
  }
  return record.sales_order_item_id ? '订单行已关联' : emptyText
}

function reservationProductParts(record = {}, { emptyText = '-' } = {}) {
  const product = namedBusinessReference(
    record.product_name,
    record.product_code,
    record.product_id ? '产品已关联' : emptyText
  )
  const sku = namedBusinessReference(
    record.product_sku_name,
    record.product_sku_code,
    record.product_sku_id ? '规格已关联' : ''
  )
  return [product, sku]
}

function reservationProductText(record = {}, options = {}) {
  return reservationProductParts(record, options).filter(Boolean).join(' ')
}

function reservationWarehouseLotParts(record = {}, { emptyText = '-' } = {}) {
  const warehouse = namedBusinessReference(
    record.warehouse_name,
    record.warehouse_code,
    record.warehouse_id ? '仓库已关联' : emptyText
  )
  const lot =
    normalizeText(record.lot_no) || (record.lot_id ? '批次已关联' : '无批次')
  return [warehouse, lot]
}

function reservationWarehouseLotText(record = {}, options = {}) {
  return reservationWarehouseLotParts(record, options).filter(Boolean).join(' ')
}

function reservationUnitText(record = {}, { emptyText = '-' } = {}) {
  return namedBusinessReference(
    record.unit_name,
    record.unit_code,
    record.unit_id ? '单位已关联' : emptyText
  )
}

function supplierColumnText(record = {}, options = {}) {
  return record.supplier_name || safeRefText('供应商', record.supplier_id, options)
}

function customerColumnText(record = {}, options = {}) {
  return record.customer_snapshot || safeRefText('客户', record.customer_id, options)
}

function counterpartyColumnText(record = {}, { emptyText = '-' } = {}) {
  if (!record.counterparty_type) return emptyText
  if (record.counterpartyDisplayName) return record.counterpartyDisplayName
  const fallback = safeRefText('往来方', record.counterparty_id, { emptyText })
  if (fallback === emptyText) return fallback
  const label = counterpartyTypeLabel(record.counterparty_type)
  return label === '往来方' ? fallback : `${label}已关联`
}

export function factTypeLabel(value, { emptyText = '-' } = {}) {
  return FACT_TYPE_LABELS[value] || (value ? '业务记录' : emptyText)
}

export function sourceTypeLabel(value) {
  return SOURCE_TYPE_LABELS[value] || '来源'
}

function counterpartyTypeLabel(value) {
  return COUNTERPARTY_TYPE_LABELS[value] || '往来方'
}

function normalizeFinanceFactType(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
}

export function financeSettlementActionFor(factType) {
  return FINANCE_SETTLEMENT_ACTIONS[normalizeFinanceFactType(factType)] || null
}

export function buildOperationalFactViewConfigs() {
  return {
    production: {
      title: getBusinessDocumentTitle('production_fact'),
      listKey: 'production_facts',
      list: listProductionFacts,
      listAll: listAllProductionFacts,
      post: postProductionFact,
      cancel: cancelProductionFact,
      readPermissions: ACTION_PERMISSIONS.productionRead,
      postPermissions: ACTION_PERMISSIONS.productionPost,
      cancelPermissions: ACTION_PERMISSIONS.productionCancel,
      dateOptions: OCCURRED_DATE_FILTER_OPTIONS,
      defaultDateField: 'occurred_at',
    },
    outsourcing: {
      title: getBusinessDocumentTitle('outsourcing_fact'),
      listKey: 'outsourcing_facts',
      list: listOutsourcingFacts,
      listAll: listAllOutsourcingFacts,
      post: postOutsourcingFact,
      cancel: cancelOutsourcingFact,
      readPermissions: ACTION_PERMISSIONS.outsourcingRead,
      postPermissions: ACTION_PERMISSIONS.outsourcingPost,
      cancelPermissions: ACTION_PERMISSIONS.outsourcingCancel,
      dateOptions: OCCURRED_DATE_FILTER_OPTIONS,
      defaultDateField: 'occurred_at',
    },
    shipments: {
      title: getBusinessDocumentTitle('shipment'),
      listKey: 'shipments',
      list: listShipments,
      listAll: listAllShipments,
      post: shipShipment,
      cancel: cancelShipment,
      writePermissions: ACTION_PERMISSIONS.shipmentWrite,
      postPermissions: ACTION_PERMISSIONS.shipmentPost,
      cancelPermissions: ACTION_PERMISSIONS.shipmentCancel,
      dateOptions: SHIPMENT_DATE_FILTER_OPTIONS,
      defaultDateField: 'planned_ship_at',
    },
    reservations: {
      title: '库存预留',
      listKey: 'stock_reservations',
      list: listStockReservations,
      listAll: listAllStockReservations,
      release: releaseStockReservation,
      releasePermissions: ACTION_PERMISSIONS.reservationRelease,
      dateOptions: RESERVED_DATE_FILTER_OPTIONS,
      defaultDateField: 'reserved_at',
    },
    finance: {
      title: '财务记录',
      listKey: 'finance_facts',
      list: listFinanceFacts,
      listAll: listAllFinanceFacts,
      post: postFinanceFact,
      settle: settleFinanceFact,
      cancel: cancelFinanceFact,
      dateOptions: OCCURRED_DATE_FILTER_OPTIONS,
      defaultDateField: 'occurred_at',
    },
  }
}

export function buildOperationalFactColumns(activeKey, factType = '') {
  const subjectTitle = activeKey === 'outsourcing' ? '加工对象'
    : ['MATERIAL_ISSUE', 'MATERIAL_RETURN'].includes(factType) ? '材料'
      : ['FINISHED_GOODS_RECEIPT', 'REWORK'].includes(factType) ? '产品' : '作业对象'
  const baseColumns = [
    {
      defaultPriority: 10,
      title: '单号',
      dataIndex:
        activeKey === 'shipments'
          ? 'shipment_no'
          : activeKey === 'reservations'
            ? 'reservation_no'
            : 'fact_no',
      copyable: { label: '单号' },
      detailCopyable: true,
      taskDetailRole: 'identity',
      width: 260,
      sortType: 'text',
    },
    {
      defaultPriority: 20,
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'status',
      width: 110,
      sortType: 'text',
      render: statusTag,
    },
  ]

  // 来源和日期沿用原位置生成个人列键，单位追加在末尾，用优先级排在数量之后。
  const unitColumn = {
    key: 'unit',
    defaultPriority: 55,
    title: '单位',
    width: 90,
    sortValue: reservationUnitText,
    render: (_, record) => reservationUnitText(record),
    exportValue: (record) => reservationUnitText(record, { emptyText: '' }),
  }
  const quantityColumns = [
    {
      align: 'left',
      defaultPriority: 40,
      title: subjectTitle,
      exportTitle: subjectTitle,
      width: 260,
      className: 'erp-product-identity-cell',
      sortValue: subjectColumnText,
      render: (_, record) => renderOperationalFactSubject(activeKey, record),
      detailLabel: (record) => businessSubjectLabel(record?.subject_type, subjectTitle),
      detailValue: (record) => renderOperationalFactSubject(activeKey, record, { detail: true }),
      taskDetailValue: (record, _task, overviewTask) => renderOperationalFactSubject(activeKey, record, { detail: true, overviewTask }),
      exportValue: (record) => subjectColumnText(record, { emptyText: '' }),
    },
    {
      align: 'left',
      defaultPriority: 60,
      title: '仓库与批次',
      exportTitle: '仓库与批次',
      width: 220,
      sortValue: stockContextText,
      render: (_, record) => {
        const [warehouse, lot] = stockContextParts(record, { emptyText: '' })
        return React.createElement(BusinessCellStack, {
          primary: warehouse,
          secondary: lot,
        })
      },
      exportValue: (record) => stockContextText(record, { emptyText: '' }),
    },
    {
      align: 'right',
      defaultPriority: 50,
      title: '数量',
      exportTitle: '数量',
      dataIndex: 'quantity',
      width: 120,
      sorter: (left, right) =>
        compareOperationalFactDecimalValues(left?.quantity, right?.quantity),
      render: formatQuantity,
      exportValue: (record) => (record?.quantity ?? ''),
    },
  ]

  const sourceColumns = [
    {
      align: 'left',
      defaultPriority: 90,
      title: '来源',
      exportTitle: '来源',
      width: 240,
      sortValue: sourceColumnText,
      render: (_, record) => record.source_type ? React.createElement(BusinessSourceDocument, {
        type: record.source_type,
        id: record.source_id,
        label: sourceTypeLabel(record.source_type),
        number: record.source_no || record.source_document_no,
        fallback: sourceDocumentRef(record),
        source: activeKey === 'finance' ? 'finance-fact' : 'operational-fact',
      }) : '-',
      exportValue: sourceColumnText,
    },
    {
      defaultPriority: 80,
      title: '日期',
      exportTitle: '日期',
      width: 120,
      sortValue: (record) =>
        Number(
          record.occurred_at ||
            record.planned_ship_at ||
            record.reserved_at ||
            0
        ),
      render: (_, record) =>
        formatUnixDate(
          record.occurred_at || record.planned_ship_at || record.reserved_at
        ),
      exportValue: (record) =>
        formatUnixDate(record.occurred_at || record.planned_ship_at || record.reserved_at, { emptyText: '' }),
    },
    {
      align: 'left',
      title: '备注',
      dataIndex: 'note',
      width: 300,
      sortable: false,
    },
  ]

  const normalizedFinanceFactType = normalizeFinanceFactType(factType)
  const isReceivableOrPayable = ['RECEIVABLE', 'PAYABLE'].includes(normalizedFinanceFactType)
  const amountTitle = isReceivableOrPayable ? '原金额' : '金额'
  const financeColumnByKey = {
    counterparty: {
      align: 'left',
      defaultPriority: 30,
      key: 'counterparty',
      title:
        FINANCE_COUNTERPARTY_COLUMN_TITLES[normalizedFinanceFactType] ||
        '往来方',
      width: 170,
      sortValue: counterpartyColumnText,
      render: (_, record) => counterpartyColumnText(record),
      exportValue: (record) => counterpartyColumnText(record, { emptyText: '' }),
    },
    amount: {
      align: 'right',
      defaultPriority: 50,
      title: amountTitle,
      exportTitle: amountTitle,
      dataIndex: 'amount',
      width: 120,
      sorter: (left, right) =>
        compareOperationalFactDecimalValues(left?.amount, right?.amount),
      render: isReceivableOrPayable ? formatAccountAmount : formatQuantity,
      exportValue: (record) => (record?.amount ?? ''),
    },
    ...(isReceivableOrPayable ? {
      outstanding_amount: {
        align: 'right',
        defaultPriority: 55,
        title: '未结金额',
        dataIndex: 'outstanding_amount',
        width: 125,
        sorter: (left, right) =>
          compareOperationalFactDecimalValues(left?.outstanding_amount, right?.outstanding_amount),
        render: formatAccountAmount,
        exportValue: (record) => (record?.outstanding_amount ?? ''),
      },
    } : {}),
    fee_amount: {
      defaultHidden: true,
      align: 'right',
      defaultPriority: 70,
      title: '手续费',
      exportTitle: '手续费',
      dataIndex: 'fee_amount',
      width: 120,
      sorter: (left, right) =>
        compareOperationalFactDecimalValues(
          left?.fee_amount,
          right?.fee_amount
        ),
      render: formatQuantity,
      exportValue: (record) => (record?.fee_amount ?? ''),
    },
    currency: {
      defaultPriority: 60,
      title: '币种',
      dataIndex: 'currency',
      width: 90,
      sortType: 'text',
    },
    payment_term: {
      defaultHidden: true,
      title: React.createElement(BusinessHelpLabel, {
        label: '账期',
        pageKey:
          normalizedFinanceFactType === 'PAYABLE' ? 'payables' : 'receivables',
        itemKey: 'payment-term',
      }),
      exportTitle: '账期',
      dataIndex: 'payment_term',
      width: 150,
      sortType: 'text',
      render: (_, record) =>
        financePaymentTermText(record, FINANCE_PAYMENT_TERM_LABELS),
      exportValue: (record) =>
        financePaymentTermText(record, FINANCE_PAYMENT_TERM_LABELS, { emptyText: '' }),
    },
    due_at: {
      defaultPriority: 40,
      title: '到期日期',
      dataIndex: 'due_at',
      width: 120,
      sorter: (left, right) =>
        Number(left?.due_at || 0) - Number(right?.due_at || 0),
      render: formatUnixDate,
      exportValue: (record) => formatUnixDate(record?.due_at, { emptyText: '' }),
    },
    invoice_category: {
      title: '发票类别',
      dataIndex: 'invoice_category',
      width: 130,
      sortType: 'text',
      render: (value) =>
        financeInvoiceCategoryText(value, FINANCE_INVOICE_CATEGORY_LABELS),
      exportValue: (record) =>
        financeInvoiceCategoryText(record?.invoice_category, FINANCE_INVOICE_CATEGORY_LABELS, { emptyText: '' }),
    },
  }
  const financeColumnKeys =
    FINANCE_COLUMN_KEYS_BY_FACT_TYPE[normalizedFinanceFactType] ||
    Object.keys(financeColumnByKey)
  const financeColumns = [
    ...baseColumns,
    ...(FINANCE_COLUMN_KEYS_BY_FACT_TYPE[normalizedFinanceFactType]
      ? []
      : [
          {
            defaultPriority: 30,
            title: '类型',
            dataIndex: 'fact_type',
            width: 150,
            sortType: 'text',
            render: factTypeLabel,
            exportValue: (record) => factTypeLabel(record?.fact_type, { emptyText: '' }),
          },
        ]),
    ...financeColumnKeys.map((key) => financeColumnByKey[key]),
    {
      align: 'left',
      title: '取消记录',
      key: 'cancellation',
      width: 180,
      sortable: false,
      render: (_, record) => financeCancelAuditText(record),
      exportValue: (record) => financeCancelAuditText(record, { emptyText: '' }),
    },
    ...sourceColumns.map((column) => column.dataIndex === 'note' ? { ...column, defaultHidden: true } : column),
  ]

  const columnsByKey = {
    production: [
      ...baseColumns,
      {
        defaultPriority: 30,
        title: '类型',
        dataIndex: 'fact_type',
        width: 170,
        sortType: 'text',
        render: factTypeLabel,
        exportValue: (record) => factTypeLabel(record?.fact_type, { emptyText: '' }),
      },
      ...quantityColumns,
      ...sourceColumns,
      unitColumn,
    ],
    outsourcing: [
      ...baseColumns,
      {
        defaultPriority: 30,
        title: '类型',
        dataIndex: 'fact_type',
        width: 160,
        sortType: 'text',
        render: factTypeLabel,
        exportValue: (record) => factTypeLabel(record?.fact_type, { emptyText: '' }),
      },
      {
        align: 'left',
        defaultPriority: 35,
        title: '供应商',
        width: 220,
        sortValue: supplierColumnText,
        render: (_, record) => supplierColumnText(record),
        exportValue: (record) => supplierColumnText(record, { emptyText: '' }),
      },
      ...quantityColumns,
      ...sourceColumns,
      unitColumn,
    ],
    shipments: [
      ...baseColumns,
      {
        defaultPriority: 70,
        title: '销售订单',
        dataIndex: 'sales_order_id',
        width: 150,
        sortType: 'number',
        render: (value) => (value ? '销售订单已关联' : '-'),
        exportValue: (record) =>
          record?.sales_order_id ? '销售订单已关联' : '',
      },
      {
        align: 'left',
        defaultPriority: 30,
        title: '客户',
        dataIndex: 'customer_id',
        width: 240,
        sortValue: customerColumnText,
        render: (_, record) => customerColumnText(record),
        exportValue: (record) => customerColumnText(record, { emptyText: '' }),
      },
      {
        align: 'right',
        title: '行数',
        width: 90,
        sortValue: (record) => record.items?.length || 0,
        render: (_, record) => record.items?.length || 0,
      },
      ...sourceColumns,
    ],
    reservations: [
      ...baseColumns,
      {
        defaultPriority: 70,
        title: '销售订单',
        width: 190,
        sortValue: reservationSalesOrderText,
        render: (_, record) => reservationSalesOrderText(record),
        exportValue: (record) => reservationSalesOrderText(record, { emptyText: '' }),
      },
      {
        defaultPriority: 75,
        title: '来源行',
        width: 100,
        sortValue: reservationSalesOrderLineText,
        render: (_, record) => reservationSalesOrderLineText(record),
        exportValue: (record) => reservationSalesOrderLineText(record, { emptyText: '' }),
      },
      {
        align: 'left',
        defaultPriority: 40,
        title: '产品与规格',
        width: 300,
        sortValue: reservationProductText,
        className: 'erp-product-identity-cell',
        render: (_, record) => {
          const [product, sku] = reservationProductParts(record)
          return React.createElement(
            ProductIdentity,
            {
              productId: record.product_id,
              name: record.product_name || record.product_code || '产品',
              compact: true,
            },
            React.createElement(BusinessCellStack, {
              primary: product === '-' ? '' : product,
              secondary: sku,
            })
          )
        },
        exportValue: (record) => reservationProductText(record, { emptyText: '' }),
      },
      {
        align: 'left',
        defaultPriority: 65,
        title: '仓库与批次',
        width: 240,
        sortValue: reservationWarehouseLotText,
        render: (_, record) => {
          const [warehouse, lot] = reservationWarehouseLotParts(record)
          return React.createElement(BusinessCellStack, {
            primary: warehouse === '-' ? '' : warehouse,
            secondary: lot,
          })
        },
        exportValue: (record) => reservationWarehouseLotText(record, { emptyText: '' }),
      },
      {
        align: 'right',
        defaultPriority: 50,
        title: React.createElement(BusinessHelpLabel, {
          label: '预留数量',
          pageKey: 'outbound',
          itemKey: 'reservation-vs-shipment',
        }),
        exportTitle: '预留数量',
        dataIndex: 'quantity',
        width: 120,
        sorter: (left, right) =>
          compareOperationalFactDecimalValues(left?.quantity, right?.quantity),
        render: formatQuantity,
        exportValue: (record) => (record?.quantity ?? ''),
      },
      {
        defaultPriority: 55,
        title: '单位',
        width: 110,
        sortValue: reservationUnitText,
        render: (_, record) => reservationUnitText(record),
        exportValue: (record) => reservationUnitText(record, { emptyText: '' }),
      },
      {
        defaultPriority: 80,
        title: '预留日期',
        dataIndex: 'reserved_at',
        width: 120,
        sortType: 'number',
        render: formatUnixDate,
        exportValue: (record) => formatUnixDate(record?.reserved_at, { emptyText: '' }),
      },
      {
        align: 'left',
        title: '备注',
        dataIndex: 'note',
        width: 260,
        sortable: false,
      },
    ],
    finance: financeColumns,
  }

  return columnsByKey[activeKey] || []
}

export function getOperationalFactAttachmentOwnerType(activeKey) {
  return (
    {
      production: 'production_fact',
      outsourcing: 'outsourcing_fact',
      finance: 'finance_fact',
      shipments: 'shipment',
    }[activeKey] || ''
  )
}

export function buildOperationalFactRelatedMenuItems({
  activeKey,
  activeSelectedRow,
  canOpenPath = () => true,
}) {
  if (!activeSelectedRow) return []
  const items = []
  if (
    ['shipments', 'reservations'].includes(activeKey) &&
    activeSelectedRow.sales_order_id &&
    canOpenPath(BUSINESS_ROUTE_PATHS.salesOrders)
  ) {
    items.push({ key: 'sales-order', label: '销售订单' })
  }
  if (
    ['production', 'outsourcing', 'shipments'].includes(activeKey) &&
    canOpenPath(BUSINESS_ROUTE_PATHS.inventory)
  ) {
    items.push({ key: 'inventory', label: '库存台账' })
  }
  if (activeKey === 'shipments' && canOpenPath(BUSINESS_ROUTE_PATHS.receivables)) {
    items.push({ key: 'receivables', label: '应收管理' })
  }
  if (activeKey === 'shipments' && canOpenPath(BUSINESS_ROUTE_PATHS.invoices)) {
    items.push({ key: 'invoices', label: '发票管理' })
  }
  const sourceRoute = businessSourceRouteFor(
    activeSelectedRow.source_type,
    activeSelectedRow.source_id
  )
  if (
    ['production', 'outsourcing', 'finance'].includes(activeKey) &&
    sourceRoute &&
    canOpenPath(sourceRoute)
  ) {
    items.push({ key: 'source', label: '来源单据' })
  }
  return items
}
