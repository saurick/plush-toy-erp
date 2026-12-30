import React from 'react'
import { Space, Typography } from 'antd'
import BusinessSourceDocument from '../business-list/BusinessSourceDocument.jsx'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColors } from '../../utils/businessStatusTone.mjs'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { inspectionGroupLabels } from './qualityInspectionGroups.mjs'
import { QUALITY_RESULT_OPTIONS } from './qualityInspectionResultOptions.mjs'
import { QUALITY_STATUS_LABELS, QUALITY_RESULT_LABELS } from '../../utils/qualityInspectionLabels.mjs'

import { formatUnixDate } from '../../utils/masterDataOrderView.mjs'
import { applyBusinessColumnSorters } from '../../utils/moduleTableColumns.mjs'
import { formatQualityDefectRate } from '../../utils/qualityDefectRate.mjs'
import { businessSubjectLabel, referenceLabel, inventoryLotStatusLabel, productReferenceLabel } from '../../utils/referenceSelectOptions.mjs'
import { getTaskOverviewProducts } from '../../utils/workflowTaskIdentity.mjs'

const { Text } = Typography
function inspectionSubjectTitle(group) {
  if (group === 'INCOMING') return '来料材料'
  if (group === 'PROCESS') return businessSubjectLabel('WIP')
  if (group === 'FINAL' || group === 'FINISHED_GOODS') return '产品'
  return '检验对象'
}

export const QUALITY_INSPECTIONS_MODULE_KEY = 'quality-inspections'

export const QUALITY_RESULT_FILTER_OPTIONS = [
  { label: '全部结果', value: '' },
  ...QUALITY_RESULT_OPTIONS,
]

// FINISHED_GOODS 在检验类型中指向出货单，在生产关口中指向手工完工批次。
export const QUALITY_INSPECTION_TYPE_LABELS = Object.freeze({
  INCOMING: '采购来料',
  OUTSOURCING_RETURN: inspectionGroupLabels.OUTSOURCING_RETURN,
  FINISHED_GOODS: inspectionGroupLabels.FINISHED_GOODS,
  PRODUCTION_STAGE: '生产分段质检',
})

export const QUALITY_INSPECTION_TYPE_FILTER_OPTIONS = Object.entries(
  QUALITY_INSPECTION_TYPE_LABELS
).map(([value, label]) => ({ value, label }))

export const QUALITY_PRODUCTION_GATE_LABELS = Object.freeze({
  CUT_PIECE: '裁片检验',
  SHELL: '皮套检验',
  FINISHED_GOODS: '成品检验（FQC）',
  SAMPLING: '抽检',
  CUSTOMER_ACCEPTANCE: '客户验货',
})

export const QUALITY_DATE_FILTER_OPTIONS = [
  { label: '质检日期', value: 'inspected_at' },
]

const QUALITY_STATUS_COLORS = statusTagColors('quality_inspection')

const QUALITY_RESULT_COLORS = statusTagColors('quality_result')

function lotStatusText(status) {
  return inventoryLotStatusLabel(status)
}

function qualityStatusTag(status) {
  const key = String(status || '').trim()
  return (
    <BusinessStatusTag color={QUALITY_STATUS_COLORS[key] || 'default'}>
      {QUALITY_STATUS_LABELS[key] || (key ? '质检状态' : '-')}
    </BusinessStatusTag>
  )
}

function qualityResultTag(result) {
  const key = String(result || '').trim()
  if (!key) return '-'
  return (
    <BusinessStatusTag color={QUALITY_RESULT_COLORS[key] || 'default'}>
      {QUALITY_RESULT_LABELS[key] || '质检结果'}
    </BusinessStatusTag>
  )
}

function renderStackCell(primary, secondaryItems = []) {
  const secondary = secondaryItems
    .map((item) => React.isValidElement(item) ? item : String(item || '').trim())
    .filter(Boolean)
  return (
    <Space direction="vertical" size={0}>
      <span>{primary || '-'}</span>
      {secondary.map((item, index) => (
        <Text type="secondary" key={index}>
          {item}
        </Text>
      ))}
    </Space>
  )
}

function inspectorLabel(record, { emptyText = '—' } = {}) {
  return record?.inspector_name || (record?.inspector_id ? '姓名待核对' : emptyText)
}

function inspectionTypeLabel(record) {
  const key = String(record?.inspection_type || '').toUpperCase()
  return QUALITY_INSPECTION_TYPE_LABELS[key] || '质量检验'
}

function visibleBusinessText(value, { emptyText = '—' } = {}) {
  if (value === undefined || value === null) return emptyText
  return String(value).trim() || emptyText
}

export function productionQualityGateLabel(gateCode, { emptyText = '—' } = {}) {
  const key = String(gateCode || '')
    .trim()
    .toUpperCase()
  if (key === 'NEEDLE') return '针检（历史）'
  return QUALITY_PRODUCTION_GATE_LABELS[key] || emptyText
}

export function isProductionStageQualityInspection(record) {
  return (
    String(record?.inspection_type || '').toUpperCase() ===
      'PRODUCTION_STAGE' ||
    ['PRODUCTION_WIP', 'PRODUCTION_STAGE'].includes(String(record?.source_type || '').toUpperCase())
  )
}

function productionWipProductLabel(record, options) {
  const code = String(record?.product_code ?? '').trim()
  const name = String(record?.product_name ?? '').trim()
  return visibleBusinessText([options?.overviewNumbers?.has(code) ? '' : code, name].filter(Boolean).join(' '), options)
}

function productionWipSourceParts(record, options) {
  return [
    ['生产订单', visibleBusinessText(record?.production_order_no, options)],
    ['生产工序', visibleBusinessText(record?.operation_name, options)],
    ['质量关口', productionQualityGateLabel(record?.gate_code, options)],
  ].filter(([, value]) => value).map(([label, value]) => `${label}：${value}`)
}

function productionWipDetails(record) {
  const quantity = visibleBusinessText(record?.batch_quantity, { emptyText: '' })
  return quantity ? [`批次数量：${quantity}`] : []
}

function productionWipBatchNumber(record) {
  return record?.wip_batch_no
}

export function inspectionBatchNumber(record, lotNumbers, emptyText = '') {
  const number = isProductionStageQualityInspection(record)
    ? productionWipBatchNumber(record)
    : record?.lot_no ?? lotNumbers?.get(Number(record?.inventory_lot_id))
  return visibleBusinessText(number, { emptyText })
}

function qualityDefectRateText(record, options) {
  return formatQualityDefectRate(record, options)
}

function qualityInspectorText(record, options) {
  return inspectorLabel(record, options)
}

function qualityRemarkText(record, options) {
  return visibleBusinessText(record?.decision_note, options)
}

function sourceParts(
  record,
  purchaseReceiptOptions,
  allPurchaseReceiptItemOptions,
  options
) {
  const sourceType = String(record?.source_type || '').toUpperCase()
  const sourceNo = String(record?.source_no || '').trim()
  if (isProductionStageQualityInspection(record)) {
    return productionWipSourceParts(record, options)
  }
  if (sourceType === 'PURCHASE_RECEIPT') {
    return [
      sourceNo ||
        referenceLabel(
          purchaseReceiptOptions,
          record?.source_id || record?.purchase_receipt_id,
          '采购入库',
          options
        ),
      referenceLabel(
        allPurchaseReceiptItemOptions,
        record?.purchase_receipt_item_id,
        '入库行',
        options
      ),
    ]
  }
  if (sourceNo) return [sourceNo]
  if (sourceType === 'OUTSOURCING_FACT') {
    return ['委外回货记录已关联']
  }
  if (sourceType === 'SHIPMENT') {
    return ['出货记录已关联']
  }
  return !sourceType && options?.emptyText === '' ? [] : ['业务来源已关联']
}

function renderInspectionSource(record, receiptOptions, itemOptions) {
  const [first, ...details] = sourceParts(record, receiptOptions, itemOptions)
  const production = isProductionStageQualityInspection(record)
  const type = production ? 'PRODUCTION_ORDER' : String(record.source_type || '').toUpperCase()
  const id = production ? record.production_order_id
    : type === 'PURCHASE_RECEIPT' ? record.source_id || record.purchase_receipt_id : record.source_id
  // 引用未加载时，保留“已关联”文案，不把占位文字当单号。
  const number = production ? record.production_order_no : String(record.source_no || '').trim() ||
    (type === 'PURCHASE_RECEIPT' && receiptOptions.some((option) => option.value === Number(id)) && first)
  const document = number ? (
    <>
      {production && '生产订单：'}
      <BusinessSourceDocument type={type} id={id} number={number} showType={false} />
    </>
  ) : first
  return renderStackCell(inspectionTypeLabel(record), [document, ...details])
}

export function qualityInspectionSubjectType(record) {
  return String(record?.subject_type || '').trim().toUpperCase() ||
    (Number(record?.material_id) > 0 ? 'MATERIAL' : '')
}

function subjectLabel(record, materialOptions, productOptions, options) {
  if (isProductionStageQualityInspection(record)) {
    return productionWipProductLabel(record, options)
  }
  const subjectType = qualityInspectionSubjectType(record)
  if (subjectType === 'PRODUCT') {
    return productReferenceLabel(productOptions, record?.subject_id, options)
  }
  if (subjectType === 'MATERIAL') {
    return referenceLabel(materialOptions, record?.material_id || record?.subject_id, '材料', options)
  }
  return options?.emptyText ?? '-'
}

export function buildQualityInspectionExportColumns({
  allPurchaseReceiptItemOptions = [],
  activeGroup,
  lotNumbers,
  materialOptions = [],
  productOptions = [],
  purchaseReceiptOptions = [],
  warehouseOptions = [],
}) {
  const subjectTitle = inspectionSubjectTitle(activeGroup)
  const batchNumber = (record) => inspectionBatchNumber(record, lotNumbers)
  return [
    {
      title: '质检单号',
      exportTitle: '质检单号',
      dataIndex: 'inspection_no',
      width: 170,
    },
    {
      align: 'center',
      title: '状态',
      exportTitle: '状态',
      dataIndex: 'status',
      width: 110,
      exportValue: (record) =>
        QUALITY_STATUS_LABELS[record?.status] ||
        (record?.status ? '质检状态' : ''),
      render: qualityStatusTag,
    },
    {
      align: 'center',
      title: '判定',
      exportTitle: '判定',
      dataIndex: 'result',
      width: 120,
      exportValue: (record) =>
        QUALITY_RESULT_LABELS[record?.result] ||
        (record?.result ? '质检结果' : ''),
      render: qualityResultTag,
    },
    {
      align: 'right',
      title: '估算不良比例',
      exportTitle: '估算不良比例',
      dataIndex: 'defect_rate_percent',
      width: 140,
      sortable: false,
      exportValue: (record) => qualityDefectRateText(record, { emptyText: '' }),
      render: (_value, record) => qualityDefectRateText(record),
    },
    {
      align: 'left',
      title: '检验来源',
      exportTitle: '检验来源',
      dataIndex: 'inspection_type',
      width: 240,
      exportValue: (record) =>
        [
          inspectionTypeLabel(record),
          ...sourceParts(record, purchaseReceiptOptions, allPurchaseReceiptItemOptions, { emptyText: '' }),
        ].filter(Boolean).join(' '),
    },
    {
      align: 'left',
      title: subjectTitle,
      exportTitle: subjectTitle,
      dataIndex: 'subject_type',
      width: 220,
      exportValue: (record) =>
        subjectLabel(record, materialOptions, productOptions, { emptyText: '' }),
    },
    {
      title: '仓库',
      exportTitle: '仓库',
      dataIndex: 'warehouse_id',
      width: 110,
      sortType: 'number',
      render: (value, record) =>
        isProductionStageQualityInspection(record)
          ? '—'
          : referenceLabel(warehouseOptions, value, '仓库'),
      exportValue: (record) =>
        isProductionStageQualityInspection(record)
          ? ''
          : referenceLabel(warehouseOptions, record?.warehouse_id, '仓库', { emptyText: '' }),
    },
    {
      align: 'center',
      title: '批次',
      exportTitle: '批次',
      dataIndex: 'inventory_lot_id',
      width: 170,
      sortType: 'text',
      sortValue: batchNumber,
      render: (_value, record) => batchNumber(record) || '—',
      exportValue: batchNumber,
    },
    {
      align: 'center',
      title: '原批次状态',
      exportTitle: '原批次状态',
      dataIndex: 'original_lot_status',
      width: 120,
      render: (value, record) =>
        isProductionStageQualityInspection(record)
          ? '—'
          : lotStatusText(value) || '-',
      exportValue: (record) =>
        isProductionStageQualityInspection(record)
          ? ''
          : lotStatusText(record?.original_lot_status),
    },
    {
      align: 'center',
      title: '检验时间',
      exportTitle: '检验时间',
      dataIndex: 'inspected_at',
      width: 150,
      sortType: 'date',
      render: formatUnixDate,
      exportValue: (record) => formatUnixDate(record?.inspected_at, { emptyText: '' }),
    },
    {
      title: '检验人',
      exportTitle: '检验人',
      dataIndex: 'inspector_id',
      width: 100,
      sortType: 'number',
      render: (_value, record) => qualityInspectorText(record),
      exportValue: (record) => qualityInspectorText(record, { emptyText: '' }),
    },
    {
      align: 'center',
      title: '记录效力',
      exportTitle: '记录效力',
      dataIndex: 'superseded_at',
      exportValue: (record) => record?.superseded_at ? '已替代' : '当前记录',
      render: (_value, record) => record?.superseded_at ? '已替代' : '当前记录',
    },
    { title: '更正原单', exportTitle: '更正原单', dataIndex: 'correction_of_inspection_no' },
    { title: '替代本单', exportTitle: '替代本单', dataIndex: 'corrected_inspection_no' },
    { title: '更正原因', exportTitle: '更正原因', dataIndex: 'superseded_reason' },
    {
      align: 'left',
      title: '判定备注',
      exportTitle: '判定备注',
      dataIndex: 'decision_note',
      width: 220,
      render: (_value, record) => qualityRemarkText(record),
      exportValue: (record) => qualityRemarkText(record, { emptyText: '' }),
    },
  ]
}

export function buildQualityInspectionDataColumns(options) {
  const {
    activeGroup,
    allPurchaseReceiptItemOptions = [],
    materialOptions = [],
    productOptions = [],
    purchaseReceiptOptions = [],
  } = options
  const fields = Object.fromEntries(buildQualityInspectionExportColumns(options).map((column) => [column.dataIndex, column]))
  const renderSubject = (record, overviewTask) => {
    const productID = isProductionStageQualityInspection(record)
      ? record.product_id
      : record.subject_type === 'PRODUCT'
        ? record.subject_id
        : 0
    const overview = getTaskOverviewProducts(overviewTask, 'quality_inspection', record.id).get(productID)
    const subject = subjectLabel(record, materialOptions, productOptions, { overviewNumbers: overview?.numbers })
    const secondary = isProductionStageQualityInspection(record) ? productionWipDetails(record) : []
    return productID ? (
      <ProductIdentity productId={productID} name={subject}>
        {renderStackCell(subject, secondary)}
      </ProductIdentity>
    ) : (
      renderStackCell(subject, secondary)
    )
  }
  return applyBusinessColumnSorters([
    {
      defaultPriority: 10,
      title: '质检单号',
      exportTitle: '质检单号',
      dataIndex: 'inspection_no',
      copyable: true,
      detailCopyable: true,
      width: 170,
    },
    { ...fields.status, defaultPriority: 20, sortValue: fields.status.exportValue },
    { ...fields.result, defaultPriority: 25, sortValue: fields.result.exportValue },
    { ...fields.superseded_at, defaultPriority: 30, width: 120, sortValue: fields.superseded_at.exportValue },
    { ...fields.defect_rate_percent, defaultPriority: 60 },
    {
      ...fields.inspection_type,
      defaultPriority: 35,
      sortValue: fields.inspection_type.exportValue,
      widthGrow: 1,
      copyable: {
        resolveValue: (_value, record) => sourceParts(record, purchaseReceiptOptions, allPurchaseReceiptItemOptions, { emptyText: '' }),
      },
      detailCopyable: true,
      render: (_value, record) => renderInspectionSource(record, purchaseReceiptOptions, allPurchaseReceiptItemOptions),
    },
    {
      ...fields.subject_type,
      defaultPriority: 40,
      sortType: 'text',
      sortValue: fields.subject_type.exportValue,
      width: 260,
      widthGrow: 2,
      className: 'erp-product-identity-cell',
      render: (_value, record) => renderSubject(record),
      detailLabel: (record) => activeGroup && !['ALL', 'OUTSOURCING_RETURN'].includes(activeGroup)
        ? fields.subject_type.title
        : businessSubjectLabel(qualityInspectionSubjectType(record), '检验对象'),
      detailValue: renderSubject,
      taskDetailValue: (record, _task, overviewTask) => renderSubject(record, overviewTask),
    },
    {
      ...fields.inspected_at,
      title: '检验日期',
      exportTitle: '检验日期',
      align: 'center',
      defaultPriority: 70,
      width: 128,
      render: (value) => formatUnixDate(value, { emptyText: '—' }),
    },
    fields.decision_note,
    { ...fields.warehouse_id, defaultHidden: true, sortType: 'text', sortValue: fields.warehouse_id.exportValue },
    {
      ...fields.inventory_lot_id,
      defaultPriority: 45,
      copyable: { label: '批次号', resolveValue: (_value, record) => fields.inventory_lot_id.exportValue(record) },
      detailCopyable: true,
    },
    { ...fields.original_lot_status, defaultHidden: true, sortValue: fields.original_lot_status.exportValue },
    {
      ...fields.inspector_id,
      defaultPriority: 80,
      width: 120,
      sortType: 'text',
      sortValue: fields.inspector_id.exportValue,
    },
  ])
}
