import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircleOutlined, CloseCircleOutlined, FileDoneOutlined, InboxOutlined, QuestionCircleOutlined, StopOutlined } from '@ant-design/icons'
import { Alert, Button } from 'antd'
import {
  useNavigate,
  useOutletContext,
  useSearchParams,
} from 'react-router-dom'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { BusinessStatusTag } from '../components/business-list/BusinessEventMark.jsx'
import { businessTagColor } from '../utils/businessStatusTone.mjs'

import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import {
  listCustomers,
  listMaterials,
  listOutsourcingOrders,
  listProductSKUs,
  listProducts,
  listProcesses,
  listPurchaseOrders,
  listSalesOrders,
  exportSalesOrders,
  listSuppliers,
} from '../api/masterDataOrderApi.mjs'
import { listBOMVersions } from '../api/bomApi.mjs'
import { listProductionOrders } from '../api/productionOrderApi.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  PageHeaderCard,
  BusinessSearchInput,
  SelectionActionBar,
  SelectionClearAction,
  BusinessActionTooltip,
  SelectFilter,
} from '../components/business-list/BusinessListLayout.jsx'
import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import RecordDetailLayout, { recordDetailRow, useRecordDetailLayout } from '../components/business-list/RecordDetailLayout.jsx'
import BusinessRecordDetails from '../components/business-list/BusinessRecordDetails.jsx'
import { useDocumentStatusHistory } from '../components/business-list/DocumentStatusHistory.jsx'
import BusinessDetailsModal from '../components/business-list/BusinessDetailsModal.jsx'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import { hasActionPermission } from '../utils/masterDataOrderView.mjs'
import {
  buildHistoryListParams,
  resolveHistoryStatusCounts,
  getHistoryCenterSources,
  normalizeHistoryRecords,
  validHistoryStatus,
} from '../utils/historyRecordCatalog.mjs'
import { buildHistorySourceSelectOptions } from '../utils/historySourceSelectOptions.mjs'
import {
  createBusinessTablePagination,
  normalizeBusinessPageSize,
} from '../utils/businessPagination.mjs'

import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../components/business-list/BusinessListToolbarActions.jsx'
import useBusinessListExport from '../hooks/useBusinessListExport.js'
import { listAllPaginatedRecords } from '../utils/referencePagination.mjs'
import { currentBusinessDate } from '../utils/businessDate.mjs'

const HISTORY_SOURCE_LOADERS = Object.freeze({
  customers: listCustomers,
  suppliers: listSuppliers,
  materials: listMaterials,
  products: listProducts,
  product_skus: listProductSKUs,
  processes: listProcesses,
  sales_orders: listSalesOrders,
  purchase_orders: listPurchaseOrders,
  outsourcing_orders: listOutsourcingOrders,
  production_orders: listProductionOrders,
  bom_versions: listBOMVersions,
})

function formatHistoryTime(value, { emptyText = '-' } = {}) {
  const timestamp = Number(value || 0)
  if (!Number.isFinite(timestamp) || timestamp <= 0) return emptyText
  return new Date(timestamp * 1000).toLocaleString('zh-CN', { hour12: false })
}

const statusIcons = {
  closed: FileDoneOutlined,
  danger: CloseCircleOutlined,
  success: CheckCircleOutlined,
  neutral: QuestionCircleOutlined,
}

function renderHistoryStatus(label, record) {
  const Icon = record.sourceKey === 'bom_versions' && record.statusTone === 'closed' ? InboxOutlined
    : record.inactive ? StopOutlined : statusIcons[record.statusTone]
  return <BusinessStatusTag color={businessTagColor(record.statusTone)} icon={<Icon aria-hidden="true" />}>{label}</BusinessStatusTag>
}

export default function HistoryRecordsPage() {
  const context = useOutletContext()
  const access = adminAccessRequestIdentity(context?.adminProfile)
  // Revoke the previous reader's selection and in-flight reads synchronously.
  return <HistoryWorkspace key={JSON.stringify([access, context?.visibleMenuPaths])} context={context} />
}

function HistoryWorkspace({ context: outletContext }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const beginLatestRequest = useLatestRequestCoordinator()
  const adminProfile = useMemo(
    () => outletContext?.adminProfile || {},
    [outletContext?.adminProfile]
  )
  const visibleMenuPaths = useMemo(
    () => outletContext?.visibleMenuPaths || [],
    [outletContext?.visibleMenuPaths]
  )
  const availableSources = useMemo(
    () =>
      getHistoryCenterSources({
        visibleMenuPaths,
        isSuperAdmin: adminProfile.is_super_admin === true,
        canReadPermission: (permission) =>
          hasActionPermission(adminProfile, permission),
      }),
    [adminProfile, visibleMenuPaths]
  )
  const sourceKey = searchParams.get('source')
  const keyword = searchParams.get('keyword') || ''
  const requestedStatus = searchParams.get('status') || ''
  const pageValue = Number(searchParams.get('page'))
  const currentPage =
    Number.isSafeInteger(pageValue) && pageValue > 0 ? pageValue : 1
  const pageSize = normalizeBusinessPageSize(searchParams.get('size'))
  const [records, setRecords] = useState([])
  const [total, setTotal] = useState(0)
  const [statusCounts, setStatusCounts] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [selectedKey, setSelectedKey] = useState(null)
  const preview = useRecordDetailLayout('plush_erp_history_detail_width')
  const trigger = useRef(null)
  const [detailView, setDetailView] = useState(null)
  const selectedRecord =
    records.find((record) => record.key === selectedKey) || null
  const activeSource = useMemo(
    () => sourceKey === '' ? null :
      availableSources.find((source) => source.key === sourceKey) ||
      availableSources[0] ||
      null,
    [availableSources, sourceKey]
  )
  const status = validHistoryStatus(activeSource, requestedStatus)
  const updateQuery = useCallback(
    (values) => {
      setSelectedKey(null)
      setDetailView(null)
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous)
          Object.entries(values).forEach(([key, value]) => {
            if (key === 'source') next.set(key, value ?? '')
            else if (value === '' || value == null) next.delete(key)
            else next.set(key, String(value))
          })
          return next
        },
        { replace: true }
      )
    },
    [setSearchParams]
  )
  const sourceOptions = useMemo(
    () => buildHistorySourceSelectOptions(availableSources),
    [availableSources]
  )

  useEffect(() => {
    if (activeSource && activeSource.key !== sourceKey) {
      updateQuery({ source: activeSource.key, status: '', page: '', ...(sourceKey ? { keyword: '' } : {}) })
    } else if (requestedStatus !== status) {
      updateQuery({ status: '', page: '' })
    }
  }, [activeSource, sourceKey, requestedStatus, status, updateQuery])

  const listParams = useMemo(
    () => buildHistoryListParams(activeSource, { keyword, status }),
    [activeSource, keyword, status]
  )
  const loadRecords = useCallback(async () => {
    const request = beginLatestRequest('history-records')
    setLoading(true)
    setLoadError('')
    setRecords([])
    setTotal(0)
    setStatusCounts(null)
    setSelectedKey(null)
    setDetailView(null)
    try {
      if (!activeSource || activeSource.key !== sourceKey || status !== requestedStatus) return false
      const loader = HISTORY_SOURCE_LOADERS[activeSource.key]
      const data = await loader(
        {
          ...listParams,
          ...(activeSource.statusCounts ? { include_status_counts: true } : {}),
          limit: pageSize,
          offset: (currentPage - 1) * pageSize,
        },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return false
      const sourceRows = data?.[activeSource.responseKey]
      const nextTotal = data?.total
      if (!Array.isArray(sourceRows) || !Number.isSafeInteger(nextTotal) || nextTotal < sourceRows.length) {
        throw new Error('Invalid history page')
      }
      setRecords(normalizeHistoryRecords(activeSource, sourceRows))
      setTotal(nextTotal)
      const lastPage = Math.max(1, Math.ceil(nextTotal / pageSize))
      if (currentPage > lastPage) updateQuery({ page: lastPage })
      setStatusCounts(resolveHistoryStatusCounts(activeSource, data))
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return false
      setLoadError(getActionErrorMessage(error, `加载${activeSource.label}`))
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [
    activeSource,
    beginLatestRequest,
    currentPage,
    listParams,
    pageSize,
    requestedStatus,
    status,
    sourceKey,
    updateQuery,
  ])

  useEffect(() => {
    loadRecords()
  }, [loadRecords])

  useEffect(
    () => outletContext?.registerPageRefresh?.(loadRecords),
    [loadRecords, outletContext]
  )

  const columns = useMemo(
    () => [
      {
        title: '记录类型',
        dataIndex: 'sourceLabel',
        width: 120,
        defaultHidden: true,
        detailHidden: true,
      },
      {
        align: 'left',
        title: activeSource?.primaryLabel || '编号 / 名称',
        dataIndex: 'primary',
        copyable: { label: activeSource?.primaryLabel || '编号或名称' },
        width: 180,
        widthGrow: 1,
      },
      {
        align: 'left',
        title: activeSource?.secondaryLabel || '名称 / 往来方',
        dataIndex: 'secondary',
        copyable: activeSource?.key === 'production_orders' ? false : { label: activeSource?.secondaryLabel || '名称或往来方' },
        width: 180,
        widthGrow: 2,
      },
      {
        title: '历史状态',
        dataIndex: 'status',
        width: 120,
        render: renderHistoryStatus,
        exportValue: (record) => record.status,
      },
      { align: 'left', title: '摘要', dataIndex: 'summary', width: 260, widthGrow: 2 },
      {
        title: '最后更新',
        dataIndex: 'updatedAt',
        width: 180,
        render: formatHistoryTime,
        exportValue: (record) => formatHistoryTime(record.updatedAt, { emptyText: '' }),
      },
    ],
    [activeSource]
  )
  const detailColumns = useMemo(() => [
    ...columns.slice(0, -1),
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      render: (value) => formatHistoryTime(value, { emptyText: '未记录' }),
    },
    columns.at(-1),
  ], [columns])
  const { tableColumns, exportColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'history-records',
      moduleTitle: '历史记录中心',
      columns,
    })
  const loadExportRows = useCallback(
    async ({ signal }) => {
      if (!activeSource) return []
      if (activeSource.key === 'sales_orders') {
        const rows = await exportSalesOrders(listParams, { signal })
        return normalizeHistoryRecords(activeSource, rows, { emptyText: '' })
      }
      const result = await listAllPaginatedRecords(
        HISTORY_SOURCE_LOADERS[activeSource.key],
        listParams,
        activeSource.responseKey,
        { signal }
      )
      return normalizeHistoryRecords(
        activeSource,
        result[activeSource.responseKey],
        { emptyText: '' }
      )
    },
    [activeSource, listParams]
  )
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: 'history-records-export',
    loadRows: loadExportRows,
    filename: `${activeSource?.label || '历史记录'}-历史记录-${currentBusinessDate()}`,
    columns: exportColumns,
    recordLabel: '历史记录',
  })
  const detailRecord = detailView ? selectedRecord : null
  const detailTitle = `${detailRecord?.sourceLabel || '历史记录'}详情`
  const showingHistory = detailView === 'history' && Boolean(detailRecord?.documentType)
  const history = useDocumentStatusHistory({
    type: showingHistory ? detailRecord.documentType : undefined,
    id: showingHistory ? detailRecord.documentID : undefined,
    number: detailRecord?.primary,
  })
  const openDetail = (record, row) => {
    trigger.current = row
    row?.focus({ preventScroll: true })
    setSelectedKey(record.key)
    setDetailView('details')
  }
  const closeDetail = () => {
    setDetailView(null)
    trigger.current?.focus({ preventScroll: true })
  }
  const returnToDetail = () => {
    setDetailView('details')
    if (preview.wide) {
      window.requestAnimationFrame(() => document.getElementById(preview.id)?.focus({ preventScroll: true }))
    }
  }
  const openHistory = () => setDetailView('history')
  const clearSelection = () => {
    setSelectedKey(null)
    setDetailView(null)
  }
  const onRecordRow = (record) => recordDetailRow(
    preview, detailRecord?.key === record.key, (row) => openDetail(record, row)
  )
  const statusButton = detailRecord?.documentType && (
    <Button onClick={openHistory}>状态记录</Button>
  )

  return (
    <BusinessPageLayout className="erp-history-records-page">
      <PageHeaderCard compact title="历史记录中心" />
      <BusinessOperationPanel
        compact
        contentSwitch={
          <SelectFilter
            aria-label="历史记录类型"
            prefix="记录类型"
            value={activeSource?.key}
            options={sourceOptions}
            placeholder="选择记录类型"
            disabled={!availableSources.length}
            onChange={(nextSourceKey) =>
              updateQuery({
                source: nextSourceKey,
                keyword: '',
                status: '',
                page: '',
              })
            }
          />
        }
        filters={
          <>
            {activeSource?.documentType ? (
              <BusinessStatusFilter
                inline
                allLabel="全部历史状态"
                counts={statusCounts}
                loading={loading}
                aria-label="历史状态"
                value={status}
                options={activeSource.historyStatusOptions}
                onChange={(nextStatus) =>
                  updateQuery({ status: nextStatus || '', page: '' })
                }
              />
            ) : activeSource ? (
              <BusinessStatusTag color={businessTagColor(activeSource.kind === 'master' ? 'neutral' : 'closed')} icon={activeSource.kind === 'master' ? <StopOutlined aria-hidden="true" /> : <InboxOutlined aria-hidden="true" />}>
                {activeSource.kind === 'master' ? '已停用' : '已归档'}{!loading && !loadError ? ` · ${total.toLocaleString('zh-CN')} 条` : ''}
              </BusinessStatusTag>
            ) : null}
            <BusinessSearchInput
              resetKey={sourceKey}
              disabled={!activeSource}
              value={keyword}
              placeholder="搜索历史记录"
              searchHint={activeSource ? `搜索${activeSource.label}的编号、名称或业务摘要` : '请先选择记录类型'}
              onSearch={(value) =>
                updateQuery({ keyword: value, page: '' })
              }
            />
          </>
        }
        actions={
          <BusinessListToolbarActions
            onExport={exportRows}
            exportDisabled={loading || exporting || !total}
            onOpenColumnOrder={openColumnOrder}
          />
        }
      >
        <SelectionActionBar
          embedded
          selectedCount={selectedRecord ? 1 : 0}
          selectedLabel={selectedRecord?.primary}
        >
          <SelectionClearAction
            selectedCount={selectedRecord ? 1 : 0}
            selectionLabel="历史记录"
            onClear={clearSelection}
          />
          {(activeSource ? activeSource.documentType : availableSources.some((source) => source.documentType)) && (
            <Button
              icon={recordActionIcons.history}
              size="small"
              disabled={loading || !selectedRecord?.documentType}
              title={!selectedRecord?.documentType ? '请选择支持状态追踪的历史单据' : undefined}
              data-business-action-key="history-view-status"
              data-business-action-group="query"
              onClick={openHistory}
            >
              状态记录
            </Button>
          )}
          <BusinessActionTooltip
            disabled={!selectedRecord || loading}
            disabledReason={selectedRecord ? '请等待历史记录加载完成' : '请先选择一条历史记录'}
          >
            <Button
              icon={recordActionIcons.openSource}
              size="small"
              disabled={!selectedRecord || loading}
              data-business-action-key="history-source-module"
              data-business-action-group="query"
              onClick={() => navigate(selectedRecord.link)}
            >
              前往所属模块
            </Button>
          </BusinessActionTooltip>
        </SelectionActionBar>
      </BusinessOperationPanel>
      {loadError ? (
        <Alert
          type="error"
          showIcon
          message="历史记录加载失败"
          description={loadError}
          action={
            <Button size="small" onClick={loadRecords} disabled={loading}>
              重新加载
            </Button>
          }
        />
      ) : null}
      <RecordDetailLayout
        layout={preview}
        rows={records}
        selected={detailRecord}
        rowKey={(record) => record.key}
        onSelect={openDetail}
        onClose={showingHistory ? returnToDetail : closeDetail}
        title={showingHistory ? '状态记录' : detailTitle}
        detail={showingHistory ? history : (
          <BusinessRecordDetails columns={detailColumns} record={detailRecord} column={1} />
        )}
        footer={showingHistory && <Button onClick={returnToDetail}>返回详情</Button>}
      >
        {(onChange) => (
          <BusinessDataTable
            loading={loading}
            rowKey="key"
            columns={tableColumns}
            dataSource={records}
            onChange={onChange}
            rowSelection={{
              type: 'radio',
              selectedRowKeys: selectedRecord ? [selectedRecord.key] : [],
              onSelect: (record, _selected, _rows, event) => {
                const row = event.target.closest('tr')
                if (preview.wide) openDetail(record, row)
                else {
                  trigger.current = row
                  setSelectedKey(record.key)
                }
              },
            }}
            onRow={onRecordRow}
            emptyDescription={
              !availableSources.length
                ? '当前账号没有可查询的历史记录类型'
                : !activeSource ? '请选择记录类型'
                : loadError
                  ? '历史记录读取失败，请重新加载'
                  : '当前筛选没有匹配的历史记录'
            }
            pagination={{
              ...createBusinessTablePagination({
                pagination: { current: currentPage, pageSize },
                total,
                onChange: (current, size) => updateQuery({ page: current, size }),
              }),
            }}
          />
        )}
      </RecordDetailLayout>
      {columnOrderModal}
      <BusinessDetailsModal
        subview={showingHistory && !preview.wide ? {
          key: 'document-history',
          title: '状态记录',
          fitContent: true,
          content: history,
          onBack: returnToDetail,
        } : null}
        summaryTitle={activeSource?.kind === 'master' ? '档案信息' : detailRecord?.documentType ? '单据信息' : '版本信息'}
        open={!preview.wide && Boolean(detailRecord)}
        record={detailRecord}
        columns={detailColumns}
        title={detailTitle}
        onClose={closeDetail}
        extraActions={
          <>
            {statusButton}
            {detailRecord?.link && (
              <Button type="primary" onClick={() => navigate(detailRecord.link)}>
                前往所属模块查看完整记录
              </Button>
            )}
          </>
        }
      />
    </BusinessPageLayout>
  )
}
