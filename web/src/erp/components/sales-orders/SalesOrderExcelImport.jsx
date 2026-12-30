import React, { useEffect, useMemo, useRef, useState } from 'react'
import { UploadOutlined } from '@ant-design/icons'
import { Button, Space, Typography } from 'antd'
import Select from '@/common/components/select/AppSelect'
import { customerOption } from '../../utils/referenceSelectOptions.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Table from '@/common/components/table/AppTable'
import SalesOrderBatchImportEditor from './SalesOrderBatchImportEditor.jsx'
import { SalesOrderImportImage } from './SalesOrderSourceEvidence.jsx'
import { SalesOrderSourcePaymentRecords } from './SalesOrderSourcePaymentSection.jsx'
import { BUSINESS_CURRENCY_OPTIONS } from '../../utils/masterDataOrderView.mjs'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import BusinessModal from '../business-list/BusinessModal.jsx'
import SourceImportPickerModal from '../business-list/SourceImportPickerModal.jsx'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import {
  MAX_XLSX_FILE_BYTES,
  XlsxImportError,
} from '../../utils/xlsxWorkbook.mjs'
import {
  buildSalesOrderImportDraft,
  parseSalesOrderXlsx,
} from '../../utils/salesOrderXlsxImport.mjs'

const columns = [
  { title: '订单编号', dataIndex: 'order_no', width: 180 },
  { align: 'left', title: '原表客户', dataIndex: 'customer', width: 140 },
  { title: '下单日期', dataIndex: 'order_date', width: 120 },
  {
    align: 'right',
    title: '明细',
    key: 'line_count',
    width: 70,
    render: (_, order) => `${order.lines.length} 条`,
  },
]

const detailColumns = [
  { title: '原表行', dataIndex: 'rowNumber', width: 70 },
  {
    title: '图片',
    key: 'image',
    width: 90,
    render: (_, line) => (
      <SalesOrderImportImage
        image={line.images[0]}
        name={line.item.requested_product_name}
      />
    ),
  },
  ...[
    ['customer_product_no', '原表产品编号', 130, 'center'],
    ['requested_product_name', '产品名称', 220, 'left'],
    ['ordered_quantity', '订单数量', 95, 'right'],
    ['pre_shipment_sample_quantity', '船头版', 80, 'right'],
    ['unit_price', '单价', 80, 'right'],
    ['planned_delivery_date', '交付日期', 120, 'center'],
    ['order_category', '类别', 80, 'center'],
    ['process_requirement', '工艺', 150, 'left'],
    ['note', '备注', 220, 'left'],
  ].map(([key, title, width, align]) => ({
    title,
    key,
    width,
    align,
    render: (_, line) =>
      key === 'order_category'
        ? line.item[key] === 'REPEAT'
          ? '返单'
          : '新单'
        : line.item[key] || '—',
  })),
  ...['设计师', '生产数量', '未出货数'].map((label) => ({
    title: label,
    key: label,
    width: 110,
    align: label === '设计师' ? 'center' : 'right',
    render: (_, line) =>
      line.item.import_source.cells.find((cell) => cell.label === label)
        ?.value || '未填写',
  })),
]

function renderOrderLines(order) {
  return (
    <Space direction="vertical" size="middle" style={{ display: 'flex' }}>
      <Table
        size="small"
        rowKey={(line) => `${line.sheetName}:${line.rowNumber}`}
        dataSource={order.lines}
        columns={detailColumns}
        pagination={false}
        scroll={{ x: 1800, y: 340 }}
      />
      <SalesOrderSourcePaymentRecords
        showTitle
        items={order.lines.map((line) => line.item)}
      />
    </Space>
  )
}

export default function SalesOrderExcelImport({
  customers,
  units,
  unitOptions,
  disabled,
  disabledReason = '',
  onSaved,
  loadReferenceData,
  productSKUs = [],
  salesOwnerOptions = [],
  customerKey,
}) {
  const inputRef = useRef(null)
  const readSequence = useRef(0)
  const referenceRequest = useRef(null)
  const readingRef = useRef(false)
  const [reading, setReading] = useState(false)
  const [previewOrderNo, setPreviewOrderNo] = useState(null)
  const [workbook, setWorkbook] = useState(null)
  const [defaultUnitID, setDefaultUnitID] = useState(undefined)
  const [defaultCurrency, setDefaultCurrency] = useState(undefined)
  const [customerMappings, setCustomerMappings] = useState({})
  const [drafts, setDrafts] = useState(null)
  const [sourceCustomer, setSourceCustomer] = useState(undefined)
  const [reviewOnly, setReviewOnly] = useState(false)
  const previewOrders = useMemo(() => (workbook?.orders || []).map((order) => {
    const draft = buildSalesOrderImportDraft(order, { customers, units, defaultUnitID, defaultCurrency, customerMappings })
    const issues = [
      draft.review.missingCustomer && '待选择客户',
      draft.review.missingUnitCount > 0 && `${draft.review.missingUnitCount} 条明细待补单位`,
      !draft.values.currency && '待补币种',
      ...(draft.review.warnings || []),
    ].filter(Boolean)
    return { ...order, reviewIssues: issues }
  }), [workbook, customers, units, defaultUnitID, defaultCurrency, customerMappings])

  useEffect(
    () => () => {
      readSequence.current += 1
      referenceRequest.current?.abort()
    },
    []
  )

  useEffect(() => {
    if (disabled) {
      readSequence.current += 1
      referenceRequest.current?.abort()
      readingRef.current = false
      setReading(false)
      setWorkbook(null)
    }
  }, [disabled])

  const readFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || disabled || readingRef.current) return
    const sequence = ++readSequence.current
    const abort = new AbortController()
    referenceRequest.current = abort
    readingRef.current = true
    setReading(true)
    setWorkbook(null)
    setDefaultUnitID(undefined)
    setDefaultCurrency(undefined)
    setCustomerMappings({})
    setSourceCustomer(undefined)
    setReviewOnly(false)
    try {
      if (file.size > MAX_XLSX_FILE_BYTES) {
        throw new XlsxImportError(
          `Excel 文件超过 ${MAX_XLSX_FILE_BYTES / 1024 / 1024}MB，请精简图片或拆分后再导入`
        )
      }
      const parsed = await parseSalesOrderXlsx(await file.arrayBuffer(), {
        fileName: file.name,
      })
      // File matching needs the complete customer name set; defer that read
      // until an import is actually requested rather than loading it per page.
      if (sequence !== readSequence.current) return
      await loadReferenceData?.({ signal: abort.signal })
      if (sequence !== readSequence.current) return
      setWorkbook(parsed)
    } catch (error) {
      if (sequence !== readSequence.current) return
      message.error(getActionErrorMessage(error, '读取销售订单 Excel'))
    } finally {
      if (sequence === readSequence.current) {
        readingRef.current = false
        setReading(false)
      }
    }
  }

  const importOrders = (orders) => {
    if (!orders.length || disabled) return
    setDrafts(
      orders.map((order) =>
        buildSalesOrderImportDraft(order, {
          customers,
          units,
          defaultUnitID,
          defaultCurrency,
          customerMappings,
          fileName: workbook.fileName,
        })
      )
    )
    setWorkbook(null)
  }
  const previewOrder = previewOrders.find((order) => order.order_no === previewOrderNo)
  const previewColumns = [
    ...columns,
    {
      align: 'left',
      title: '保存到客户',
      key: 'mapped_customer',
      width: 240,
      render: (_, order) => {
        const matched = buildSalesOrderImportDraft(order, {
          customers,
          customerMappings,
        }).values.customer_id
        return (
          <Select
            aria-label={`订单 ${order.order_no} 的客户`}
            style={{ width: '100%' }}
            showSearch
            allowClear
            optionFilterProp="label"
            value={matched}
            placeholder="请选择对应客户"
            options={customers
              .filter((customer) => customer.is_active !== false)
              .map(customerOption)}
            onChange={(id) =>
              setCustomerMappings((current) => ({
                ...current,
                [order.customer]: id,
              }))
            }
          />
        )
      },
    },
    { title: '核对提示', key: 'review', width: 180, render: (_, order) => order.reviewIssues.join('；') || '已补全，仍需核对明细' },
  ]

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx"
        hidden
        onChange={readFile}
        data-sales-order-import-input
      />
      {disabled && disabledReason ? (
        <Typography.Text type="secondary" role="status">{disabledReason}</Typography.Text>
      ) : null}
      <ToolbarButton
        aria-label="导入 Excel"
        icon={<UploadOutlined />}
        loading={reading}
        disabled={disabled || reading || Boolean(drafts)}
        onClick={() => inputRef.current?.click()}
      >
        导入 Excel
      </ToolbarButton>
      <SourceImportPickerModal
        open={Boolean(workbook) && !disabled}
        title="导入销售订单 Excel"
        description={
          <Space direction="vertical" style={{ width: '100%' }}>
            <Typography.Text>
              已识别 {workbook?.orders.length || 0} 张订单、
              {workbook?.lineCount || 0}{' '}
              条明细。可多选或全选，进入所选订单核对明细，再批量保存草稿。
            </Typography.Text>
            <Typography.Text type="secondary">
              同一订单编号的行归入同一张订单；缺失资料在下一步补齐后才能保存。图片随单保存为附件；原表资料保留供核对。
            </Typography.Text>
            {workbook?.ignoredSheets.length ? (
              <Typography.Text type="secondary">
                未作为订单读取的工作表：{workbook.ignoredSheets.join('、')}
              </Typography.Text>
            ) : null}
            <Select
              label="原表缺少单位时使用"
              aria-label="原表缺少单位时使用"
              placeholder="选择补缺单位"
              style={{ width: '100%' }}
              allowClear
              showSearch
              optionFilterProp="searchText"
              options={unitOptions}
              value={defaultUnitID}
              onChange={setDefaultUnitID}
            />
            <Select
              label="原表缺少币种时使用"
              aria-label="原表缺少币种时使用"
              placeholder="选择补缺币种"
              style={{ width: '100%' }}
              allowClear
              options={BUSINESS_CURRENCY_OPTIONS}
              value={defaultCurrency}
              onChange={setDefaultCurrency}
            />
          </Space>
        }
        searchPlaceholder="搜订单、客户、产品"
        searchHint="可搜索：订单编号、客户、产品名称"
        rows={previewOrders}
        emptyDescription="文件中没有可核对的订单"
        filteredEmptyDescription={reviewOnly ? '当前范围没有待核对订单' : '没有符合条件的订单'}
        filterResetKey={JSON.stringify([sourceCustomer, reviewOnly])}
        filterRow={(order) => (sourceCustomer === undefined || order.customer === sourceCustomer) && (!reviewOnly || order.reviewIssues.length > 0)}
        renderFilters={({ selectedRows }) => [
          <Button
            key="details"
            disabled={selectedRows.length !== 1}
            aria-haspopup="dialog"
            title="请选择一张订单"
            onClick={() => setPreviewOrderNo(selectedRows[0].order_no)}
          >查看明细
          </Button>,
          <Select
            key="customer"
            aria-label="原表客户筛选"
            placeholder="按原表客户筛选"
            allowClear
            showSearch
            optionFilterProp="label"
            value={sourceCustomer}
            onChange={setSourceCustomer}
            options={[...new Set(previewOrders.map((order) => order.customer))].map((customer) => ({ value: customer, label: customer || '未填写客户' }))}
          />,
          <FilterChipGroup
            allowClear
            key="review"
            label="核对状态"
            emptyValue="all"
            aria-label="订单核对筛选"
            value={reviewOnly ? 'review' : 'all'}
            onChange={(value) => setReviewOnly(value === 'review')}
            options={[{ value: 'review', label: `待核对（${previewOrders.filter((order) => order.reviewIssues.length).length}）` }]}
          />,
        ]}
        hasActiveFilters={sourceCustomer !== undefined || reviewOnly}
        onClearFilters={() => { setSourceCustomer(undefined); setReviewOnly(false) }}
        columns={previewColumns}
        rowKey="order_no"
        multiple
        allowSelectAll
        selectedNoun="订单"
        getSelectedLabel={(order) => order.order_no}
        getSearchText={(order) =>
          [
            order.order_no,
            order.customer,
            ...order.lines.map((line) => line.item.requested_product_name),
          ].join(' ')
        }
        importText="核对所选订单"
        importDisabled={disabled}
        importDisabledReason={disabledReason}
        onImport={importOrders}
        onCancel={() => { setPreviewOrderNo(null); setWorkbook(null) }}
      />
      {previewOrder ? (
        <BusinessModal title={`订单 ${previewOrder.order_no} · 原表明细`} open onCancel={() => setPreviewOrderNo(null)} footer={null} size="recordDetails" destroyOnHidden>
          {renderOrderLines(previewOrder)}
        </BusinessModal>
      ) : null}
      {drafts ? (
        <SalesOrderBatchImportEditor
          container={inputRef.current?.closest('.erp-business-page-layout')}
          drafts={drafts}
          customers={customers}
          units={units}
          unitOptions={unitOptions}
          productSKUs={productSKUs}
          salesOwnerOptions={salesOwnerOptions}
          customerKey={customerKey}
          onClose={() => setDrafts(null)}
          onSaved={onSaved}
        />
      ) : null}
    </>
  )
}
