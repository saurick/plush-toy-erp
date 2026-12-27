import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Tag } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColor } from '../../utils/businessStatusTone.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { SalesOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import { BUSINESS_SEARCH_SCOPES } from '../../utils/businessSearchScopes.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { listEngineeringMaterialRequests } from '../../api/masterDataOrderApi.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
} from '../business-list/BusinessListLayout.jsx'
import EngineeringMaterialRequestModal from '../sales-orders/EngineeringMaterialRequestModal.jsx'
import BusinessProductGallery from '../media/BusinessProductGallery.jsx'
import ProductIdentity, { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import { normalizeGalleryProducts } from '../../utils/businessProductGallery.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../../utils/moduleTableColumns.mjs'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../business-list/BusinessListToolbarActions.jsx'
import {
  canListEngineeringMaterial,
  ENGINEERING_MATERIAL_STATUS,
  engineeringMaterialStatusLabel,
  getEngineeringMaterialPermissions,
} from '../../utils/engineeringMaterialTask.mjs'
import {
  summaryPage,
  updateSummarySearch,
  MATERIAL_SUMMARY_SORT_FIELDS,
  readSummarySort,
} from '../../utils/workbenchSummary.mjs'

const STATUS_OPTIONS = [
  { value: '', label: '全部审批状态' },
  ...Object.entries(ENGINEERING_MATERIAL_STATUS)
    .filter(([key]) => key !== 'PREVIEW')
    .map(([value, label]) => ({ value, label })),
]
const formatTime = (value) =>
  new Date(value).toLocaleString('zh-CN', { hour12: false })

const galleryThumbnail = (product) => (
  <ProductThumbnail productId={product.productID} name={product.name} code={product.code} preview={false} />
)

function MaterialSummaryProductCell({ record }) {
  const { adminProfile } = useBusinessPageContext() || {}
  const names = record.products.join('、') || '未填写产品名称'
  if (!hasActionPermission(adminProfile, PermissionCode.PRODUCT_READ)) return names
  const products = normalizeGalleryProducts(record.product_refs)
  if (!products.length) return names
  return (
    <ProductIdentity
      compact
      thumbnail={
        <BusinessProductGallery compact products={products} title={record.order_no} renderThumbnail={galleryThumbnail}>
          {galleryThumbnail(products[0])}
        </BusinessProductGallery>
      }
    >
      <span>{names}</span>
      {products.length > 1 && <small>共 {products.length} 款产品</small>}
    </ProductIdentity>
  )
}

const statusTag = (record) => (
  <span>
    <BusinessStatusTag color={statusTagColor('engineering_material_request', record.status)}>
      {engineeringMaterialStatusLabel(record.status)}
    </BusinessStatusTag>
    {record.order_status !== SalesOrderStatus.ACTIVE ? <Tag>订单已结束</Tag> : null}
  </span>
)

export default function EngineeringMaterialSummaryPanel({
  refreshRevision = 0,
  summaryTypeControl = null,
}) {
  const { adminProfile } = useBusinessPageContext() || {}
  const [params, setParams] = useSearchParams()
  const keyword = (params.get('materials.q') || '').slice(0, 100)
  const status = STATUS_OPTIONS.some(
    ({ value }) => value === params.get('materials.status')
  )
    ? params.get('materials.status')
    : ''
  const page = summaryPage(params.get('materials.page'))
  const sort = readSummarySort(params, 'materials', MATERIAL_SUMMARY_SORT_FIELDS)
  const requestKey = JSON.stringify({ keyword, status, page, limit: 20, ...sort })
  const [result, setResult] = useState({ items: [], total: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState(null)
  const requestID = Number(params.get('materials.request'))
  const orderID = Number(params.get('materials.order'))
  const linked = Number.isSafeInteger(requestID) && requestID > 0 && Number.isSafeInteger(orderID) && orderID > 0
  const current = linked ? { sales_order_id: orderID, id: requestID } : selected
  const closeRequest = () => {
    setSelected(null)
    if (linked) setParams(updateSummarySearch(params, 'materials', { order: '', request: '', page: params.get('materials.page') }), { replace: true })
  }
  const canRead = canListEngineeringMaterial(adminProfile)

  useEffect(() => {
    const controller = new AbortController()
    setResult({ items: [], total: 0 })
    setError('')
    setLoading(canRead)
    if (canRead) {
      listEngineeringMaterialRequests(
        JSON.parse(requestKey),
        { signal: controller.signal }
      )
        .then((value) => {
          if (!controller.signal.aborted) setResult(value)
        })
        .catch((cause) => {
          if (!controller.signal.aborted) {
            setError(getActionErrorMessage(cause, '读取材料汇总清单'))
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }
    return () => controller.abort()
  }, [canRead, requestKey, reload, refreshRevision, adminProfile])

  const updateFilter = (key, value) => {
    setParams(updateSummarySearch(params, 'materials', { [key]: value }), {
      replace: true,
    })
  }
  const search = {
    value: keyword,
    onSearch: (value) => updateFilter('q', value),
  }

  const filters = (
    <>
      {summaryTypeControl}
      <BusinessSearchInput
        type="search"
        aria-label={BUSINESS_SEARCH_SCOPES.engineering.searchHint}
        {...BUSINESS_SEARCH_SCOPES.engineering}
        {...search}
        allowClear
        maxLength={100}
      />
      <SelectFilter
        aria-label="审批状态"
        value={status}
        options={STATUS_OPTIONS}
        onChange={(value) => updateFilter('status', value)}
      />
    </>
  )
  const columns = useMemo(
    () => [
      {
        title: '订单号',
        dataIndex: 'order_no',
        width: 220,
        render: (value, record) => (
          <Button type="link" onClick={() => setSelected(record)}>
            {value}
          </Button>
        ),
      },
      {
        align: 'left',
        title: '产品',
        dataIndex: 'products',
        width: 240,
        render: (_, record) => <MaterialSummaryProductCell record={record} />,
      },
      {
        title: '审批状态',
        key: 'status',
        width: 190,
        render: (_, record) => statusTag(record),
      },
      {
        title: '提交时间',
        dataIndex: 'submitted_at',
        width: 180,
        render: formatTime,
      },
    ],
    []
  )
  const { tableColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'engineering-material-summary',
      moduleTitle: '工程材料汇总',
      columns,
    })

  const accessError = !canRead ? '当前账号未开放材料汇总查看权限' : error
  const modal =
    canRead && current ? (
      <EngineeringMaterialRequestModal
        key={current.id}
        orderID={current.sales_order_id}
        requestID={current.id}
        readOnly
        permissions={getEngineeringMaterialPermissions(adminProfile)}
        onCancel={closeRequest}
      />
    ) : null

  return (
    <>
      <BusinessOperationPanel
        compact
        activeFilterCount={Number(Boolean(status))}
        onClearFilters={() => updateFilter('status', '')}
        filters={filters}
        actions={
          <BusinessListToolbarActions
            showExport={false}
            onOpenColumnOrder={openColumnOrder}
            columnOrderDisabled={!canRead}
          />
        }
      />
      {accessError ? (
        <Alert
          type="error"
          showIcon
          message={accessError}
          action={
            canRead ? (
              <Button onClick={() => setReload((value) => value + 1)}>
                重新加载
              </Button>
            ) : null
          }
        />
      ) : (
        <BusinessDataTable
          loading={loading}
          rowKey="id"
          dataSource={result.items}
          onOpenRecord={setSelected}
          onChange={(_pagination, _filters, sorter, extra) => {
            if (extra.action !== 'sort') return
            const next = readBusinessServerTableSort(sorter, MATERIAL_SUMMARY_SORT_FIELDS)
            setParams(updateSummarySearch(params, 'materials', next || { sort_by: '', sort_direction: '' }), { replace: true })
          }}
          columns={[
            ...applyBusinessServerColumnSorters(tableColumns, MATERIAL_SUMMARY_SORT_FIELDS, sort),
            {
              key: 'actions',
              align: 'center',
              title: '操作',
              width: 150,
              render: (_, record) => (
                <Button onClick={() => setSelected(record)}>
                  查看材料汇总
                </Button>
              ),
            },
          ]}
          emptyDescription="暂无符合条件的材料汇总"
          pagination={{
            current: page,
            pageSize: 20,
            total: result.total,
            showSizeChanger: false,
            onChange: (value) => updateFilter('page', value),
          }}
        />
      )}
      {columnOrderModal}
      {modal}
    </>
  )
}
