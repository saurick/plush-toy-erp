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
  SelectionActionBar,
  SelectionClearAction,
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
} from '../business-list/BusinessListLayout.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import useBusinessSingleSelection from '../business-list/useBusinessSingleSelection.js'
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
import { createWorkCenterTablePagination, normalizeWorkCenterPageSize } from '../../utils/workCenterPagination.mjs'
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
  const limit = normalizeWorkCenterPageSize(params.get('materials.size'))
  const sort = readSummarySort(params, 'materials', MATERIAL_SUMMARY_SORT_FIELDS)
  const requestKey = JSON.stringify({ keyword, status, page, limit, ...sort })
  const [result, setResult] = useState({ items: [], total: 0, page, limit })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { record, rowSelection, clear } = useBusinessSingleSelection(result.items, 'id', loading)
  const [selected, setSelected] = useState(null)
  const requestID = Number(params.get('materials.request'))
  const orderID = Number(params.get('materials.order'))
  const linked = Number.isSafeInteger(requestID) && requestID > 0 && Number.isSafeInteger(orderID) && orderID > 0
  const current = linked ? { sales_order_id: orderID, id: requestID } : selected
  const update = (values) =>
    setParams(updateSummarySearch(params, 'materials', values), { replace: true })
  const closeRequest = () => {
    setSelected(null)
    if (linked) update({ order: '', request: '', page: params.get('materials.page') })
  }
  const canRead = canListEngineeringMaterial(adminProfile)

  useEffect(() => {
    clear()
    const controller = new AbortController()
    setError('')
    setLoading(canRead)
    if (canRead) {
      const request = JSON.parse(requestKey)
      listEngineeringMaterialRequests(request, { signal: controller.signal })
        .then((value) => {
          if (!controller.signal.aborted) {
            setResult({ ...value, page: request.page, limit: request.limit })
          }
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
  }, [canRead, clear, requestKey, reload, refreshRevision, adminProfile])

  const search = {
    value: keyword,
    onSearch: (value) => update({ q: value }),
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
        onChange={(value) => update({ status: value })}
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
        onClearFilters={() => update({ status: '' })}
        filters={filters}
        actions={
          <BusinessListToolbarActions
            showExport={false}
            onOpenColumnOrder={openColumnOrder}
            columnOrderDisabled={!canRead}
          />
        }
      >
        {!accessError && result.items.length > 0 && (
          <SelectionActionBar embedded selectedCount={record ? 1 : 0} selectedLabel={record?.order_no}>
            <SelectionClearAction selectedCount={record ? 1 : 0} onClear={clear} />
            <Button data-business-action-key="view-material-summary" data-business-action-role="view" icon={recordActionIcons.view} disabled={!record || loading} onClick={() => setSelected(record)}>
              查看材料汇总
            </Button>
          </SelectionActionBar>
        )}
      </BusinessOperationPanel>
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
            update(next || { sort_by: '', sort_direction: '' })
          }}
          rowSelection={rowSelection}
          columns={applyBusinessServerColumnSorters(tableColumns, MATERIAL_SUMMARY_SORT_FIELDS, sort)}
          emptyDescription="暂无符合条件的材料汇总"
          pagination={createWorkCenterTablePagination({
            current: result.page,
            pageSize: result.limit,
            total: result.total,
            onChange: (page, size) => update({ page, size }),
          })}
        />
      )}
      {columnOrderModal}
      {modal}
    </>
  )
}
