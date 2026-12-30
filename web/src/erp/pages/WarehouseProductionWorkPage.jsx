import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { Alert, Button, Checkbox, Descriptions, Form, Input, Tag } from 'antd'
import { BusinessCopyField } from '../components/business-list/BusinessCopyButton.jsx'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import {
  OperationalFactStatus,
  WarehouseProductionKind as Kind,
  WarehouseProductionStage as Stage,
} from '../../common/consts/statuses.generated.mjs'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { isMutationResultUnknown } from '../utils/mutationAttempt.mjs'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { listWarehouseProductionWork } from '../api/warehouseProductionApi.mjs'
import { postProductionFact } from '../api/operationalFactApi.mjs'
import { operationalFactActionPresentation } from '../utils/businessFactActionPresentation.mjs'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import useBusinessPageState from '../hooks/useBusinessPageState.js'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import useWorkflowTaskBusinessBusy from '../hooks/useWorkflowTaskBusinessBusy.js'
import { hasActionPermission } from '../utils/masterDataOrderView.mjs'
import { compareProductionWipQuantity } from '../utils/productionWipModel.mjs'
import {
  warehouseProductionStageLabels,
  warehouseProductionStageOptions,
  warehouseProductionActionLabel,
  warehouseProductionNextStep,
} from '../utils/warehouseProductionWork.mjs'
import {
  createBusinessTablePagination,
  DEFAULT_BUSINESS_PAGE_SIZE,
} from '../utils/businessPagination.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  BusinessActionTooltip,
  BusinessSearchInput,
  SelectionActionBar,
  SelectionClearAction,
} from '../components/business-list/BusinessListLayout.jsx'
import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import BusinessFormModal from '../components/business-list/BusinessFormModal.jsx'
import BusinessForm from '../components/business-list/BusinessForm.jsx'
import BusinessDetailsModal from '../components/business-list/BusinessDetailsModal.jsx'
import BusinessSourceDocument from '../components/business-list/BusinessSourceDocument.jsx'
import BusinessCellStack from '../components/business-list/BusinessCellStack.jsx'
import ProductIdentity from '../components/master-data/ProductIdentity.jsx'
import ProductionRouteExecutionModal from '../components/production-orders/ProductionRouteExecutionModal.jsx'
import ProductionCompletionModal from '../components/production-orders/ProductionCompletionModal.jsx'
import { useProductionFactActions } from '../components/production-orders/useProductionFactActions.mjs'

import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../utils/moduleTableColumns.mjs'

const EMPTY_PAGE = { items: [], total: 0, counts: null }
const RECEIPT_ACTION = operationalFactActionPresentation('production', { fact_type: 'FINISHED_GOODS_RECEIPT' })
const WAREHOUSE_WORK_SORT_FIELDS = { quantity: 'quantity' }

function warehouseWorkProduct(row = {}) {
  const name = row.product_name || '来源产品待核对'
  const identity = (
    <BusinessCellStack
      primary={name}
      secondary={[row.product_code, row.sku_code].filter(Boolean).join(' · ')}
    />
  )
  return row.product_id > 0 ? (
    <ProductIdentity productId={row.product_id} name={name}>
      {identity}
    </ProductIdentity>
  ) : identity
}

function ReceiptReviewInitialization({ receipt, recheck }) {
  const form = Form.useFormInstance()
  useLayoutEffect(() => {
    // Initialize the connected form before input; opening animations must not reset a count.
    form.resetFields()
    form.setFieldsValue({ quantity: recheck ? undefined : receipt.quantity, checked: false })
  }, [form, receipt, recheck])
  return null
}

const stageIcons = {
  [Stage.RETURN]: recordActionIcons.handover,
  [Stage.INBOUND]: recordActionIcons.receive,
  [Stage.PACKAGING]: recordActionIcons.package,
}

export default function WarehouseProductionWorkPage({ kind }) {
  const context = useBusinessPageContext() || {}
  const pageKey = kind === Kind.RECEIPT ? 'inbound' : 'production-progress'
  const { registerPageRefresh } = context
  const profile = context.adminProfile || {}
  const allowed = (permission) => hasActionPermission(profile, permission)
  const [query, setQuery] = useBusinessPageState('warehouseProductionQuery', {
    keyword: '',
    stage: '',
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })
  const [selectionID, setSelectionID] = useBusinessPageState(
    'warehouseProductionSelection',
    null
  )
  const [page, setPage] = useState(EMPTY_PAGE)
  const [displayedSort, setDisplayedSort] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [routeRecord, setRouteRecord] = useState(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [receiptReview, setReceiptReview] = useState(null)
  // 取消只关闭弹窗。失败的单据在本页重开时仍需重新实点，不能用最新版代填。
  const [rechecks, setRechecks] = useState(() => new Map())
  const recheck = rechecks.get(receiptReview?.fact_id)
  useLayoutEffect(() => {
    setReceiptReview(null)
    setRechecks((pending) => pending.size ? new Map() : pending)
  }, [profile.id, kind])
  const clearReceiptAccess = useCallback(() => {
    setPage(EMPTY_PAGE)
    setSelectionID(null)
    setReceiptReview(null)
    // 同一账号暂时失权时清掉数量、单位和上次结果，不能解除其他单据的手填约束。
    setRechecks((pending) => new Map(Array.from(pending.keys(), (id) => [id, { previous: null }])))
  }, [setSelectionID])
  const finishReceipt = (id) => {
    setReceiptReview(null)
    setRechecks((pending) => {
      if (!pending.has(id)) return pending
      const next = new Map(pending)
      next.delete(id)
      return next
    })
  }
  const [saving, setSaving] = useState(false)
  const [reviewForm] = Form.useForm()
  const beginLatestRequest = useLatestRequestCoordinator()
  const selected = page.items.find((row) => row.id === selectionID) || null
  const title = kind === Kind.RETURN ? '工序回货' : '成品入库'
  const readPermission =
    kind === Kind.RETURN
      ? PermissionCode.PRODUCTION_WIP_READ
      : PermissionCode.PRODUCTION_FACT_READ
  const canRead = allowed(readPermission)
  const canReadWip = allowed(PermissionCode.PRODUCTION_WIP_READ)
  const canPostReceipt = allowed(PermissionCode.WAREHOUSE_INBOUND_CONFIRM)
  const canReceive = allowed(PermissionCode.OUTSOURCING_RETURN_RECEIPT_CREATE)
  const canPack = allowed(PermissionCode.WAREHOUSE_PACKAGING_EXECUTE)
  const hasWorkAction =
    !selected ||
    [Stage.RETURN, Stage.INBOUND, Stage.PACKAGING].includes(selected.stage)
  useWorkflowTaskBusinessBusy(saving)

  const loadRows = useCallback(async () => {
    const request = beginLatestRequest('warehouse-production-list')
    if (!canRead) {
      clearReceiptAccess()
      setLoading(false)
      request.finish()
      return null
    }
    setLoading(true)
    try {
      const result = await listWarehouseProductionWork(
        {
          kind,
          keyword: query.keyword,
          stage: query.stage,
          ...(query.sort || {}),
          limit: query.pageSize,
          offset: (query.current - 1) * query.pageSize,
        },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return null
      setPage(result)
      setDisplayedSort(query.sort ?? null)
      setLoadError('')
      return result.items
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return null
      if (isReadAccessDenied(error)) clearReceiptAccess()
      else {
        setPage(EMPTY_PAGE)
        setSelectionID(null)
      }
      setLoadError(getActionErrorMessage(error, `读取${title}`))
      return false
    } finally {
      if (request.isCurrent()) setLoading(false)
      request.finish()
    }
  }, [beginLatestRequest, canRead, clearReceiptAccess, kind, query, setSelectionID, title])
  useEffect(() => {
    loadRows()
  }, [loadRows])
  useEffect(
    () => registerPageRefresh?.(async () => {
      const rows = await loadRows()
      return Array.isArray(rows) ? true : rows
    }),
    [registerPageRefresh, loadRows]
  )
  const changeQuery = (values) =>
    setQuery((current) => ({ ...current, ...values, current: 1 }))
  const drafts = useProductionFactActions({
    adminProfile: profile,
    loadRows,
    canCreateProductionRework: false,
    canViewProductionReworkProgress: false,
    resetPaginationForKey: () => {},
  })
  const factFor = (row) => ({
    id: row.fact_id,
    version: row.fact_version,
    status: row.fact_status,
    fact_type: 'FINISHED_GOODS_RECEIPT',
    source_type: 'PRODUCTION_ORDER',
    source_id: row.production_order_id,
    source_line_id: row.production_order_item_id,
    production_wip_batch_id: row.production_wip_batch_id,
  })
  const canEditReceipt =
    selected?.stage === Stage.INBOUND &&
    selected.production_order_id > 0 &&
    (canPostReceipt || allowed(PermissionCode.PRODUCTION_COMPLETION_CREATE))
  const sourceUnavailable =
    selected &&
    (!selected.production_order_id ||
      !selected.production_order_item_id ||
      !selected.production_wip_batch_id ||
      (selected.kind === Kind.RECEIPT &&
        (!selected.fact_id || !selected.fact_version)))
  const actionDisabledReason = !selected
    ? '请先选择一条记录'
    : loading || saving
      ? '当前操作完成后可继续'
      : sourceUnavailable && hasWorkAction
        ? '办理来源不完整，请先核对原生产记录'
        : selected.stage === Stage.INBOUND && !canPostReceipt
          ? '当前账号不能确认成品入库'
          : [Stage.RETURN, Stage.PACKAGING].includes(selected.stage) &&
              !canReadWip
            ? '当前账号不能读取工序明细'
            : selected.stage === Stage.RETURN && !canReceive
              ? '当前账号不能登记工序回货'
              : selected.stage === Stage.PACKAGING && !canPack
                ? '当前账号不能办理查货包装'
                : selected.stage === Stage.PACKAGING &&
                    !selected.packaging_confirmed
                  ? '等待业务确认包装资料，当前可查看进度'
                  : ''

  const openAction = () => {
    if (!selected) return
    if (selected.stage === Stage.INBOUND) {
      setReceiptReview(selected)
      return
    }
    if (
      [Stage.RETURN, Stage.PACKAGING].includes(selected.stage) &&
      selected.action &&
      selected.action_batch_id > 0
    ) {
      setRouteRecord(selected)
      return
    }
    setDetailsOpen(true)
  }
  const refreshReceipt = async (previous) => {
    const rows = await loadRows()
    if (!rows) return
    const matches = (row) => row.kind === previous.kind && row.fact_id === previous.fact_id
    let latest = rows.find(matches)
    // A posted receipt may have disappeared from the current status filter.
    if (!latest && previous.fact_no) {
      try {
        const result = await listWarehouseProductionWork({
          kind, keyword: previous.fact_no, stage: '', limit: DEFAULT_BUSINESS_PAGE_SIZE, offset: 0,
        })
        latest = result.items.find(matches)
      } catch (error) {
        if (isReadAccessDenied(error)) {
          clearReceiptAccess()
          setLoadError('当前账号权限已变化，请重新读取。')
        }
        message.error(getActionErrorMessage(error, '核对最新收仓单'))
        return
      }
    }
    if (!latest || latest.stage !== Stage.INBOUND || latest.fact_status !== OperationalFactStatus.DRAFT) {
      if (latest) {
        finishReceipt(previous.fact_id)
        message.info(`收仓单当前状态为「${warehouseProductionStageLabels[latest.stage]}」，无需再次确认入库。`)
      } else {
        setReceiptReview(null)
        message.warning('未能核实本单最新状态，请按收仓单号查询后再办理。')
      }
      return
    }
    setReceiptReview(latest)
  }
  const currentReceipt = receiptReview && page.items.find((row) => row.fact_id === receiptReview.fact_id)
  const receiptBlocked = !canRead || !canPostReceipt || loading || saving || !receiptReview?.fact_version ||
    !currentReceipt || currentReceipt.stage !== Stage.INBOUND ||
    currentReceipt.warehouse_id !== receiptReview.warehouse_id || currentReceipt.lot_no !== receiptReview.lot_no ||
    currentReceipt.quantity !== receiptReview.quantity ||
    currentReceipt.fact_version !== receiptReview.fact_version || currentReceipt.fact_status !== OperationalFactStatus.DRAFT
  const confirmReceipt = async () => {
    try {
      await reviewForm.validateFields()
    } catch (error) {
      if (!error?.errorFields) {
        message.error(getActionErrorMessage(error, '核对成品入库'))
      }
      return
    }
    if (receiptBlocked) return
    setSaving(true)
    try {
      await postProductionFact({
        id: receiptReview.fact_id,
        expected_version: receiptReview.fact_version,
      })
      message.success(RECEIPT_ACTION.success)
      finishReceipt(receiptReview.fact_id)
      await loadRows()
    } catch (error) {
      message.error(getActionErrorMessage(error, RECEIPT_ACTION.label))
      if (isReadAccessDenied(error)) {
        clearReceiptAccess()
        setLoadError('当前账号权限已变化，请重新读取。')
        return
      }
      const { fact_id: factID, quantity: previousQuantity, unit_name: unitName } = receiptReview
      const reminder = {
        previous: { quantity: previousQuantity, unit_name: unitName },
        unknown: isMutationResultUnknown(error),
      }
      setRechecks((pending) => new Map(pending).set(factID, reminder))
      await refreshReceipt(receiptReview)
    } finally {
      setSaving(false)
    }
  }
  const columns = useMemo(
    () => [
      {
        title: '业务单据与来源',
        key: 'source',
        copyable: { resolveValue: (_, row) => [row.fact_no, row.order_no, row.batch_no] },
        detailCopyable: true,
        width: 230,
        render: (_, row) => {
          const order = row.order_no && (
            <BusinessSourceDocument type="PRODUCTION_ORDER" id={row.production_order_id} number={row.order_no} showType={false} />
          )
          const fact = row.fact_no && (
            <BusinessSourceDocument type="PRODUCTION_FACT" id={row.fact_id} number={row.fact_no} showType={false} />
          )
          const secondary = fact ? order : row.operation_name
          return (
            <BusinessCellStack
              primary={fact || order}
              secondary={secondary && row.batch_no ? <>{secondary} · {row.batch_no}</> : secondary || row.batch_no}
            />
          )
        },
      },
      {
        title: '存货与规格',
        key: 'product',
        copyable: { resolveValue: (_, row) => [row.product_code, row.sku_code] },
        detailCopyable: true,
        width: 260,
        className: 'erp-product-identity-cell',
        render: (_, row) => warehouseWorkProduct(row),
      },
      {
        title: '仓库与批次',
        key: 'warehouse',
        copyable: { resolveValue: (_, row) => row.lot_no || row.batch_no },
        detailCopyable: true,
        width: 180,
        render: (_, row) => (
          <BusinessCellStack
            primary={row.warehouse_name || row.operation_name}
            secondary={row.lot_no || row.batch_no}
          />
        ),
      },
      {
        align: 'right',
        title: '本次数量',
        dataIndex: 'quantity',
        width: 130,
        showSorterTooltip: { title: '同单位内按数量排序', target: 'sorter-icon' },
        render: (quantity, row) => `${quantity} ${row.unit_name}`,
      },
      {
        align: 'center',
title: '办理状态',
        key: 'stage',
        width: 150,
        render: (_, row) => (
          <Tag
            color={
              row.stage === Stage.READY
                ? 'green'
                : [Stage.REJECTED, Stage.CANCELLED].includes(row.stage)
                  ? 'default'
                  : 'gold'
            }
          >
            {warehouseProductionStageLabels[row.stage]}
          </Tag>
        ),
      },
    ],
    []
  )
  const sortedColumns = useMemo(
    () => applyBusinessServerColumnSorters(columns, WAREHOUSE_WORK_SORT_FIELDS, displayedSort),
    [columns, displayedSort]
  )
  const handleTableChange = (_pagination, _filters, sorter, { action }) => {
    if (action === 'sort') changeQuery({ sort: readBusinessServerTableSort(sorter, WAREHOUSE_WORK_SORT_FIELDS) })
  }
  const quantity = Form.useWatch('quantity', reviewForm)
  const checked = Form.useWatch('checked', reviewForm)
  let quantityMismatch = false
  try {
    quantityMismatch = Boolean(
      receiptReview &&
      quantity !== undefined &&
      compareProductionWipQuantity(quantity, receiptReview.quantity) !== 0
    )
  } catch {
    quantityMismatch = true
  }

  return (
    <BusinessPageLayout
      inWorkspace
      className="erp-warehouse-production-workspace"
    >
      {loadError ? (
        <Alert
          type="error"
          showIcon
          message={loadError}
          description="数量暂不可用，请重新读取。"
          action={<Button onClick={loadRows}>重新读取</Button>}
        />
      ) : null}
      <BusinessOperationPanel
        lineage={{ pageKey, viewKey: kind === Kind.RECEIPT ? 'completion' : 'process-return' }}
        inWorkspace
        moduleKey={pageKey}
        compact
        filters={
          <>
            <BusinessSearchInput
              value={query.keyword}
              placeholder="搜来源单号、存货或批次"
              title="可搜索来源单号、产品名称或编号、规格、仓库、批次与工序"
              onSearch={(keyword) => changeQuery({ keyword })}
            />
            <BusinessStatusFilter
              inline
              value={query.stage}
              counts={page.counts}
              allCount={page.counts?.[''] ?? (page.counts && page.total === 0 ? 0 : null)}
              loading={loading}
              options={warehouseProductionStageOptions(kind)}
              aria-label={`${title}办理状态`}
              onChange={(stage) => changeQuery({ stage })}
            />
          </>
        }
      >
        <SelectionActionBar
          embedded
          selectedCount={selected ? 1 : 0}
          nodeHint={selected && warehouseProductionNextStep(selected)}
          selectedLabel={selected?.fact_no || selected?.order_no || ''}
        >
          <SelectionClearAction
            selectedCount={selected ? 1 : 0}
            selectionLabel="仓库办理记录"
            onClear={() => setSelectionID(null)}
          />
          {[
            kind === Kind.RETURN && canReadWip && canReceive && Stage.RETURN,
            kind === Kind.RECEIPT && canPostReceipt && Stage.INBOUND,
            canReadWip && canPack && Stage.PACKAGING,
          ].filter(Boolean).map((stage) => {
            const reason = selected && selected.stage !== stage
              ? `当前为“${warehouseProductionNextStep(selected)}”，只有${warehouseProductionActionLabel({ stage })}环节可办理`
              : actionDisabledReason
            return (
              <BusinessActionTooltip key={stage} disabled={Boolean(reason)} disabledReason={reason}>
                <Button
                  icon={stageIcons[stage]}
                  type="primary"
                  data-business-action-key={`warehouse-handle-${stage}`}
                  data-business-action-role="primary"
                  disabled={Boolean(reason)}
                  onClick={openAction}
                >
                  {warehouseProductionActionLabel({ stage })}
                </Button>
              </BusinessActionTooltip>
            )
          })}
          <Button
            icon={recordActionIcons.progress}
            data-business-action-key="view-details"
            data-business-action-role="view"
            disabled={!selected}
            onClick={() => setDetailsOpen(true)}
          >
            查看处理进度
          </Button>
          {kind === Kind.RECEIPT && (canPostReceipt || allowed(PermissionCode.PRODUCTION_COMPLETION_CREATE)) ? (
            <BusinessActionTooltip disabled={!canEditReceipt || saving} disabledReason={saving ? '请等待当前操作完成' : '仅有来源工单的待入库收仓草稿可编辑'}>
              <Button
                icon={recordActionIcons.edit}
                disabled={!canEditReceipt || saving}
                data-business-action-key="edit"
                data-business-action-role="edit"
                onClick={() => drafts.openProductionDraftEditor(factFor(selected))}
              >
                编辑收仓草稿
              </Button>
            </BusinessActionTooltip>
          ) : null}
        </SelectionActionBar>
      </BusinessOperationPanel>
      <BusinessDataTable
        rowKey="id"
        loading={loading}
        columns={sortedColumns}
        onChange={handleTableChange}
        dataSource={page.items}
        rowSelection={{
          type: 'radio',
          selectedRowKeys: selected ? [selected.id] : [],
          onChange: (_, rows) => setSelectionID(rows[0]?.id || null),
        }}
        onRow={(row) => ({ onClick: () => setSelectionID(row.id) })}
        onOpenRecord={(row) => {
          setSelectionID(row.id)
          setDetailsOpen(true)
        }}
        pagination={createBusinessTablePagination({
          pagination: { current: query.current, pageSize: query.pageSize },
          total: page.total,
          onChange: (current, pageSize) =>
            setQuery((value) => ({ ...value, current, pageSize })),
        })}
        emptyDescription={loadError ? '暂时无法显示记录，请重新读取' : (
          <BusinessLineageEmptyState
            pageKey={pageKey}
            viewKey={kind === Kind.RECEIPT ? 'completion' : 'process-return'}
            filtered={Boolean(query.keyword || query.stage)}
            onClear={() => changeQuery({ keyword: '', stage: '' })}
          />
        )}
      />
      <BusinessDetailsModal
        title={`${title}处理进度`}
        summaryTitle="办理信息"
        open={detailsOpen && Boolean(selected)}
        record={selected}
        onClose={() => setDetailsOpen(false)}
        columns={[
          ...columns.filter((column) => ['source', 'product', 'warehouse'].includes(column.key)),
          { title: '当前状态', detailValue: (row) => warehouseProductionStageLabels[row.stage] },
          { title: '本次数量', detailValue: (row) => `${row.quantity} ${row.unit_name}` },
          ...(kind === Kind.RECEIPT
            ? [
                { title: '待检数量', detailValue: (row) => `${row.pending_inspection_quantity} ${row.unit_name}` },
                { title: '待包装数量', detailValue: (row) => `${row.pending_packaging_quantity} ${row.unit_name}` },
                { title: '包装资料', detailValue: (row) => row.packaging_confirmed ? '业务已确认' : '等待业务确认' },
              ]
            : []),
        ]}
        description={kind === Kind.RETURN
          ? '工序回货先核对实点，再交品质检验，不增加成品库存。'
          : '成品正式入库后增加账面库存；检验与查货包装完成后才能发货。包装不重复入库。'}
      />
      <BusinessFormModal
        title={RECEIPT_ACTION.label}
        open={Boolean(receiptReview)}
        destroyOnHidden
        confirmLoading={saving}
        okText={RECEIPT_ACTION.label}
        okButtonProps={{ disabled: receiptBlocked || Boolean(recheck && (!checked || !quantity || quantityMismatch)) }}
        onOk={confirmReceipt}
        onCancel={() => {
          if (!saving) setReceiptReview(null)
        }}
      >
        <Descriptions
          column={1}
          size="small"
          items={[
            {
              key: 'source',
              label: '成品收仓单',
              children: <BusinessCopyField value={receiptReview?.fact_no} label="成品收仓单号" />,
            },
            {
              key: 'product',
              label: '存货与规格',
              children: receiptReview ? (
                <BusinessCopyField label="产品与规格编号" value={[receiptReview.product_code, receiptReview.sku_code]}>
                  {warehouseWorkProduct(receiptReview)}
                </BusinessCopyField>
              ) : null,
            },
            {
              key: 'warehouse',
              label: '入库仓库与批次',
              children: (
                <BusinessCopyField label="入库批次" value={receiptReview?.lot_no}>
                  {[receiptReview?.warehouse_name, receiptReview?.lot_no].filter(Boolean).join(' · ')}
                </BusinessCopyField>
              ),
            },
            {
              key: 'expected',
              label: '本单收仓数量',
              children: `${receiptReview?.quantity || '—'} ${receiptReview?.unit_name || ''}`,
            },
          ]}
        />
        {(recheck || (receiptBlocked && !saving && !loading)) && receiptReview && (
          <Alert
            type="warning"
            showIcon
            message={receiptBlocked ? '尚未核实最新状态，请关闭后重新读取' : recheck?.unknown ? '上次提交结果待核对，请重新核实' : '请按最新收仓单重新核对'}
            description={receiptBlocked ? null : recheck.previous
              ? `上次核对 ${recheck.previous.quantity} ${recheck.previous.unit_name} → 最新 ${receiptReview.quantity} ${receiptReview.unit_name}。请核实仓库、批次并重新填写实收数量。`
              : '请核实最新仓库和批次，重新实点并手填实收数量。'}
          />
        )}
        <BusinessForm
          name="warehouse-finished-goods-confirmation"
          form={reviewForm}
          clearOnDestroy
          layout="vertical"
        >
          <Form.Item
            name="quantity"
            label={`仓库实收数量${receiptReview?.unit_name ? `（${receiptReview.unit_name}）` : ''}`}
            rules={[
              { required: true, message: '请填写仓库实收数量' },
              {
                validator: async (_, value) => {
                  try {
                    if (
                      compareProductionWipQuantity(
                        value,
                        receiptReview?.quantity
                      ) === 0
                    ) {
                      return
                    }
                  } catch {
                    /* Validation keeps malformed quantities out of the confirmation. */
                  }
                  throw new Error(
                    '实收数量与收仓单不一致，请先核对并编辑收仓草稿'
                  )
                },
              },
            ]}
          >
            <Input inputMode="decimal" />
          </Form.Item>
          {quantityMismatch ? (
            <div className="erp-business-inline-note" role="status">
              数量不一致，请先核对来源；当前不能确认入库。
            </div>
          ) : null}
          <Form.Item
            name="checked"
            valuePropName="checked"
            rules={[
              {
                validator: async (_, value) => {
                  if (!value) throw new Error('请先核对实物、仓库和批次')
                },
              },
            ]}
          >
            <Checkbox>实物、仓库、批次与本次来源一致</Checkbox>
          </Form.Item>
          {receiptReview ? (
            <ReceiptReviewInitialization receipt={receiptReview} recheck={recheck} />
          ) : null}
        </BusinessForm>
        <p className="erp-business-inline-note">
          确认时复核本批质检放行结果，入库后还需查货包装才能发货。
        </p>
      </BusinessFormModal>
      <ProductionRouteExecutionModal
        open={Boolean(routeRecord)}
        productionOrder={
          routeRecord ? { id: routeRecord.production_order_id } : null
        }
        initialBatchID={routeRecord?.action_batch_id}
        initialAction={routeRecord?.action || ''}
        initialFinishedGoodsReceiptID={
          routeRecord?.kind === Kind.RECEIPT ? routeRecord.fact_id : null
        }
        canReceiveReturn={canReceive}
        canWarehousePackaging={canPack}
        onCancel={() => setRouteRecord(null)}
        onChanged={loadRows}
      />
      <ProductionCompletionModal
        mode="edit"
        open={drafts.productionDraftEditContext?.kind === 'completion'}
        initialValues={drafts.productionDraftEditContext?.initialValues}
        excludeFactID={drafts.productionDraftEditContext?.record?.id}
        order={drafts.productionDraftEditContext?.order}
        items={drafts.productionDraftEditContext?.items}
        facts={drafts.productionDraftEditContext?.facts}
        wipAggregate={drafts.productionDraftEditContext?.wipAggregate}
        warehouseOptions={drafts.productionDraftEditContext?.warehouseOptions}
        lots={drafts.productionDraftEditContext?.lots}
        loading={drafts.productionDraftEditLoading}
        onCancel={drafts.closeProductionDraftEditor}
        onSubmit={drafts.submitProductionDraftEdit}
      />
    </BusinessPageLayout>
  )
}
