import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Space, Tag } from 'antd'
import { DownloadOutlined, SettingOutlined } from '@ant-design/icons'
import {
  useSearchParams,
} from 'react-router-dom'
import BusinessAttachmentModalButton from '../business-list/BusinessAttachmentModalButton.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  listSalesOrderSummary,
  listAllSalesOrderSummary,
} from '../../api/masterDataOrderApi.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
} from '../business-list/BusinessListLayout.jsx'
import { SALES_ORDER_DATE_FILTER_OPTIONS } from '../sales-orders/salesOrderPageConfig.mjs'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import SalesOrderSummaryPartyFilters from './SalesOrderSummaryPartyFilters.jsx'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import ProductAttachmentThumbnail from '../media/ProductAttachmentThumbnail.jsx'
import useBusinessListExport from '../../hooks/useBusinessListExport.js'
import { useBusinessColumnOrder } from '../business-list/BusinessListToolbarActions.jsx'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../../utils/moduleTableColumns.mjs'
import {
  hasActionPermission,
  unixToDateInputValue,
} from '../../utils/masterDataOrderView.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import {
  orderSheetColumns,
  readSalesSummaryFilters,
  SALES_SUMMARY_STATUSES,
  SALES_SUMMARY_SORT_FIELDS,
  updateSummarySearch,
} from '../../utils/workbenchSummary.mjs'

const valueOrDash = (value) => value ?? '—'
const dateLabel = (value) => unixToDateInputValue(value) || '—'
const productName = (row, { emptyText = '未填写产品名称' } = {}) =>
  row.requested_product_name || row.product_name_snapshot || emptyText

const statusLabel = (row) => {
  const order =
    SALES_SUMMARY_STATUSES.find((item) => item.value === row.lifecycle_status)
      ?.label || '状态待确认'
  const line = { closed: '明细已关闭', canceled: '明细已取消' }[row.line_status]
  return line ? `${order} · ${line}` : order
}

export default function SalesOrderSummaryPanel({
  refreshRevision = 0,
  summaryTypeControl = null,
}) {
  const { adminProfile } = useBusinessPageContext() || {}
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => readSalesSummaryFilters(params), [params])
  const compare = params.get('sales.layout') === 'sheet'
  const expanded = compare || params.get('sales.layout') === 'full' || filters.offset > 0
  const hasDateRange = Boolean(filters.date_from || filters.date_to)
  const requestFilters = hasDateRange ? filters : { ...filters, date_field: 'order_date' }
  const requestKey = JSON.stringify(requestFilters)
  const [result, setResult] = useState({ items: [], total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const update = (values) =>
    setParams(updateSummarySearch(params, 'sales', values), { replace: true })
  const applyDateRange = (from, to, date) => {
    if (!hasDateRange && !from && !to) {
      update({ date, page: params.get('sales.page') })
      return
    }
    update({ date, from, to })
  }

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    listSalesOrderSummary(JSON.parse(requestKey), { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(getActionErrorMessage(cause, '读取销售订单汇总'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [requestKey, revision, refreshRevision])

  const columns = useMemo(
    () => [
      {
        title: '订单编号',
        dataIndex: 'order_no',
        width: 180,
        render: (value, row) => hasActionPermission(adminProfile, PermissionCode.SALES_ORDER_READ) && row.sales_order_id ? (
          <BusinessAttachmentModalButton
            ownerType="sales_order"
            ownerId={row.sales_order_id}
            buttonText={value}
            buttonProps={{ type: 'link', icon: null, 'aria-label': `${value} 的订单附件` }}
            modalTitle={`${value} · 订单附件`}
            canUpload={false}
            canWithdraw={false}
          />
        ) : value,
      },
      { align: 'left', title: '客户', dataIndex: 'customer_name', width: 150 },
      {
        align: 'left',
        title: '产品名称',
        dataIndex: 'product',
        width: 220,
        render: (_, row) => {
          const name = productName(row)
          const product = {
            kind: 'product',
            name,
            productID: row.product_id,
            imageAttachmentID: row.product_image_attachment_id,
          }
          const picture = (
            <ProductAttachmentThumbnail
              item={product}
              preview={false}
              state={product.imageAttachmentID ? 'empty' : 'album'}
            />
          )
          return (
            <span className="erp-workbench-summaries__product">
              {product.productID > 0 ? (
                <BusinessProductGallery
                  products={[product]}
                  title={name}
                  triggerLabel={product.imageAttachmentID ? undefined : `查看产品图：${name}`}
                  compact
                >
                  {picture}
                </BusinessProductGallery>
              ) : picture}
              <span>{name}</span>
            </span>
          )
        },
        exportValue: (record) => productName(record, { emptyText: '' }),
      },
      {
        title: '客户款号',
        dataIndex: 'customer_product_no',
        width: 160,
        render: valueOrDash,
      },
      {
        title: '计划交付日期',
        dataIndex: 'planned_delivery_date',
        width: 140,
        render: dateLabel,
        exportValue: (row) => unixToDateInputValue(row.planned_delivery_date),
      },
      {
        title: '订单数量',
        dataIndex: 'ordered_quantity',
        width: 110,
        align: 'right',
      },
      {
        title: '未出货数',
        dataIndex: 'unshipped_quantity',
        width: 110,
        align: 'right',
        render: valueOrDash,
      },
      { title: '单位', dataIndex: 'unit_name', width: 80 },
      {
        title: '订单状态',
        dataIndex: 'lifecycle_status',
        width: 110,
        render: (_, row) => <Tag>{statusLabel(row)}</Tag>,
        exportValue: statusLabel,
      },
      {
        title: '下单日期',
        dataIndex: 'order_date',
        width: 120,
        render: dateLabel,
        exportValue: (row) => unixToDateInputValue(row.order_date),
      },
      {
        title: '客户订单号',
        dataIndex: 'customer_order_no',
        width: 160,
        render: valueOrDash,
      },
      {
        title: '船头版',
        dataIndex: 'pre_shipment_sample_quantity',
        width: 100,
        align: 'right',
      },
      {
        title: '生产数量',
        dataIndex: 'production_quantity',
        width: 110,
        align: 'right',
      },
      {
        title: '跟单业务人员',
        dataIndex: 'sales_owner',
        width: 140,
        render: valueOrDash,
      },
      {
        title: '类别',
        dataIndex: 'order_category',
        defaultHidden: true,
        width: 90,
        render: (value) => value === 'REPEAT' ? '返单' : value === 'NEW' ? '新单' : '—',
        exportValue: (row) =>
          row.order_category === 'REPEAT' ? '返单' : row.order_category === 'NEW' ? '新单' : '',
      },
      ...(hasActionPermission(adminProfile, PermissionCode.FIELD_SALES_COMMERCIAL_READ)
        ? [
            {
              title: '单价',
              dataIndex: 'unit_price',
              width: 110,
              align: 'right',
              render: valueOrDash,
            },
            ...(hasActionPermission(
              adminProfile,
              PermissionCode.FIELD_FINANCE_SETTLEMENT_READ
            )
              ? [{ title: '币种', dataIndex: 'currency', width: 85 }]
              : []),
          ]
        : []),
      {
        title: '设计师',
        dataIndex: 'designer',
        defaultHidden: true,
        width: 120,
        render: valueOrDash,
      },
      {
        align: 'left',
        title: '备注',
        dataIndex: 'note',
        defaultHidden: true,
        width: 220,
        render: valueOrDash,
      },
      {
        align: 'left',
        title: '工艺',
        dataIndex: 'process_requirement',
        defaultHidden: true,
        width: 220,
        render: valueOrDash,
      },
    ],
    [adminProfile]
  )
  const { tableColumns, exportColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'sales-order-summary',
      moduleTitle: '销售订单汇总',
      columns,
    })

  const sheetColumns = useMemo(() => {
    const product = exportColumns.find((column) => column.dataIndex === 'product' && !column.hiddenByEffectiveFieldPolicy)
    const sheet = orderSheetColumns(exportColumns)
    if (!product) return sheet
    const name = sheet.find((column) => column.dataIndex === 'product')
    name.render = (_, row) => productName(row)
    const index = sheet.findIndex((column) => column.dataIndex === 'sales_owner')
    if (hasActionPermission(adminProfile, PermissionCode.PRODUCT_READ)) {
      sheet.splice(index >= 0 ? index + 1 : sheet.indexOf(name) + 1, 0, {
        title: '图片（产品图）',
dataIndex: 'picture',
width: 120,
        render: (_, row) => row.product_id ? <ProductAttachmentThumbnail item={{
          kind: 'product', name: productName(row), productID: row.product_id, imageAttachmentID: row.product_image_attachment_id,
        }}
        /> : '—',
        exportValue: (row) => row.product_image_attachment_id ? '有产品图' : '',
      })
    }
    return sheet
  }, [adminProfile, exportColumns])
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: `sales-summary:${requestKey}`,
    loadRows: async (options) =>
      (await listAllSalesOrderSummary(requestFilters, options)).items,
    filename: () => `销售订单汇总-${currentBusinessDate()}`,
    columns: compare ? sheetColumns : exportColumns,
    recordLabel: '产品明细',
  })
  return (
    <>
      <BusinessOperationPanel
        compact
        activeFilterCount={[
          filters.customer_id || filters.customer,
          filters.sales_owner_name || filters.sales_owner,
          filters.lifecycle_status,
          filters.date_from || filters.date_to,
        ].filter(Boolean).length}
        filters={
          <>
            {summaryTypeControl}
            <BusinessSearchInput
              type="search"
              aria-label="搜索订单号、产品名称或款号"
              placeholder="订单号、产品或款号"
              allowClear
              maxLength={100}
              value={filters.keyword}
              onSearch={(q) => update({ q })}
            />
            <SalesOrderSummaryPartyFilters filters={filters} update={update} refreshRevision={refreshRevision} />
            <SelectFilter
              aria-label="订单状态"
              value={filters.lifecycle_status}
              options={SALES_SUMMARY_STATUSES}
              onChange={(status) => update({ status })}
            />
            <DateRangeFilter
              value={filters.date_field}
              options={SALES_ORDER_DATE_FILTER_OPTIONS}
              startValue={filters.date_from?.slice(0, 10) || ''}
              endValue={filters.date_to?.slice(0, 10) || ''}
              onRangeChange={applyDateRange}
            />
          </>
        }
        onClearFilters={() =>
          update({
            customer_id: '',
            customer: '',
            owner_name: '',
            owner: '',
            status: '',
            date: '',
            from: '',
            to: '',
          })
        }
        actions={
          <Space wrap>
            <Button aria-pressed={compare} onClick={() => update({ layout: compare ? 'full' : 'sheet', page: params.get('sales.page') })}>
              {compare ? '返回汇总' : '按原表核对'}
            </Button>
            {!compare && (
              <Button icon={<SettingOutlined aria-hidden="true" />} onClick={openColumnOrder}>列设置</Button>
            )}
            <Button
              icon={<DownloadOutlined aria-hidden="true" />}
              loading={exporting}
              disabled={loading || Boolean(error)}
              onClick={exportRows}
            >
              导出当前筛选
            </Button>
          </Space>
        }
      />
      {compare && (
        <p className="erp-workbench-summary-note">
          产品编号对应客户款号，出货日期指计划交付。生产数量含船头版，未出货数按实际出货核算。产品图和设计师取系统资料，点订单编号可在本页查看订单附件。
        </p>
      )}
      {error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button onClick={() => setRevision((value) => value + 1)}>
              重新加载
            </Button>
          }
        />
      ) : (
        <BusinessDataTable
          rowKey="id"
          columns={applyBusinessServerColumnSorters(compare ? sheetColumns : tableColumns, SALES_SUMMARY_SORT_FIELDS, filters)}
          onChange={(_pagination, _filters, sorter, extra) => {
            if (extra.action === 'sort') update(readBusinessServerTableSort(sorter, SALES_SUMMARY_SORT_FIELDS) || { sort_by: '', sort_direction: '' })
          }}
          dataSource={expanded ? result.items : result.items.slice(0, 5)}
          loading={loading}
          emptyDescription="暂无符合条件的销售订单明细"
          pagination={expanded && {
            current: filters.offset / filters.limit + 1,
            pageSize: filters.limit,
            total: result.total,
            showSizeChanger: false,
            onChange: (page) => update({ page, layout: compare ? 'sheet' : 'full' }),
          }}
        />
      )}
      {!compare && !error && result.total > 5 && (
        <Button type="link" disabled={loading} onClick={() => update({ layout: expanded ? '' : 'full' })}>
          {expanded ? '返回优先摘要' : `查看全部 ${result.total} 条明细`}
        </Button>
      )}
      {columnOrderModal}
    </>
  )
}
