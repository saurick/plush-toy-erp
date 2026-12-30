import React, { useMemo, useRef, useState } from 'react'
import { Alert, Button, Result, Space, Tag } from 'antd'
import { CalculatorOutlined } from '@ant-design/icons'
import RemoteReferenceSelect from '../components/RemoteReferenceSelect.jsx'
import { listAllCustomers, listAllSuppliers } from '../api/masterDataOrderApi.mjs'
import TemplateDraftImport from '../components/business-list/TemplateDraftImport.jsx'
import { isEffectiveFieldVisible } from '../utils/adminProfileSync.mjs'
import { paymentDraft, paymentHeaders } from '../utils/draftWorkbooks.mjs'
import { paymentSheets } from '../utils/operationWorkbooks.mjs'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { getBusinessDocumentTitle } from '../config/businessModules.mjs'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import { financePaymentActionPresentation } from '../utils/businessFactActionPresentation.mjs'

import FinanceWorkspace from '../components/finance/FinanceWorkspace.jsx'
import FinancePaymentTotalsModal from '../components/finance/FinancePaymentTotalsModal.jsx'
import { DateRangeFilter } from '../components/business-list/BusinessDateInputs.jsx'
import {
  BUSINESS_CURRENCY_OPTIONS,
  hasActionPermission,
} from '../utils/masterDataOrderView.mjs'
import { BusinessPageStateScopeProvider } from '../hooks/useBusinessPageState.js'
import { searchParamPositiveInt } from '../utils/routeQuery.mjs'
import { clearLinkedDocumentParams } from '../utils/relatedDocumentNavigation.mjs'
import useBusinessSearchParams from '../hooks/useBusinessSearchParams.js'

import WorkflowSourceProgressButton from '../components/workflow/WorkflowSourceProgressButton.jsx'
import {
  FinancePaymentKind,
  FinancePaymentStatus,
} from '../../common/consts/statuses.generated.mjs'

import { PermissionCode } from '../../common/consts/permissions.generated.mjs'

import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import { BUSINESS_SEARCH_SCOPES } from '../utils/businessSearchScopes.mjs'

import { getFinancePaymentApprovalProcess } from '../api/customerConfigApi.mjs'

import {
  BusinessActionTooltip,
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  SelectFilter,
  BusinessSearchInput,
  SelectionActionBar,
  SelectionClearAction,
  ToolbarButton,
} from '../components/business-list/BusinessListLayout.jsx'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../components/business-list/BusinessListToolbarActions.jsx'

import ExceptionProcessRecoveryButton from '../components/workflow/ExceptionProcessRecoveryButton.jsx'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import { createBusinessTablePagination } from '../utils/businessPagination.mjs'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../utils/moduleTableColumns.mjs'

import { createSourceBusinessActionAttemptStore } from '../utils/sourceBusinessAction.mjs'
import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../utils/numeric20Scale6.mjs'

import { resolveFinancePaymentActionAvailability } from '../utils/operationalActionAvailability.mjs'
import {
  PAYMENT_KIND_FILTERS,
  PAYMENT_STORAGE_PREFIX,
  FINANCE_PAYMENT_COLUMN_ORDER_KEY,
  PAYMENT_STATUS_META,
  PAYMENT_STATUS_OPTIONS,
  PAYMENT_DIRECTION_OPTIONS,
  paymentStatusLabel,
  financeFactTypeLabel,
} from '../components/finance/financePaymentPresentation.jsx'
import useFinancePaymentCreation from '../components/finance/useFinancePaymentCreation.mjs'
import useFinancePaymentAllocation from '../components/finance/useFinancePaymentAllocation.mjs'
import useFinancePaymentAdjustments from '../components/finance/useFinancePaymentAdjustments.mjs'
import useFinancePaymentColumns from '../components/finance/useFinancePaymentColumns.jsx'
import useFinancePaymentExports from '../components/finance/useFinancePaymentExports.mjs'
import useFinancePaymentRecords from '../components/finance/useFinancePaymentRecords.mjs'
import { FinancePaymentEditor } from '../components/finance/FinancePaymentEditor.jsx'
import { FinanceAllocationEditor } from '../components/finance/FinanceAllocationEditor.jsx'
import {
  FinanceAllocationReversalModal,
  FinancePaymentCancelModal,
  FinancePaymentReversalModal,
} from '../components/finance/FinancePaymentAdjustmentModals.jsx'
import { FinancePaymentDetails } from '../components/finance/FinancePaymentDetails.jsx'

const PAYMENT_SORT_FIELDS = { payment_no: 'payment_no', amount: 'amount', occurred_at: 'occurred_at' }

export default function FinancePaymentsPage() {
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const linkedFinancePaymentID = searchParamPositiveInt(searchParams, 'finance_payment_id')
  const linkedFinanceFactID = searchParamPositiveInt(searchParams, 'finance_fact_id')
  const invalidLink = (searchParams.has('finance_payment_id') && !linkedFinancePaymentID) ||
    (searchParams.has('finance_fact_id') && !linkedFinanceFactID) ||
    Boolean(linkedFinanceFactID && linkedFinancePaymentID)
  const clearLocation = () => {
    const next = clearLinkedDocumentParams(searchParams)
    next.delete('finance_payment_id')
    next.delete('finance_fact_id')
    setSearchParams(next, { replace: true })
  }
  const scope = linkedFinanceFactID ? `payment-fact-${linkedFinanceFactID}` : ''
  return (
    <FinanceWorkspace moduleKey="finance-payments">
      {invalidLink ? (
        <Result status="warning" title="收付款定位条件无效" extra={<Button onClick={clearLocation}>清除定位</Button>} />
      ) : (
        <BusinessPageStateScopeProvider key={scope} value={scope}>
          <FinancePaymentRecords
            linkedFinancePaymentID={linkedFinancePaymentID}
            linkedFinanceFactID={linkedFinanceFactID}
            clearLocation={clearLocation}
          />
        </BusinessPageStateScopeProvider>
      )}
    </FinanceWorkspace>
  )
}

function FinancePaymentRecords({ linkedFinancePaymentID, linkedFinanceFactID, clearLocation }) {
  const outletContext = useBusinessPageContext()
  const adminProfile = outletContext?.adminProfile || {}
  const customerKey = adminProfile?.effective_session?.customer?.key || ''
  const adminID = Number(adminProfile?.id || 0)
  const storageKey = adminID && !linkedFinanceFactID
    ? `${PAYMENT_STORAGE_PREFIX}${adminID}:${customerKey || 'default'}`
    : ''
  const [loading, setLoading] = useState(false)

  const [paymentDetail, setPaymentDetail] = useState(null)
  const [totalsOpen, setTotalsOpen] = useState(false)

  // 未确认的提交尝试归页面持有，关闭表单后仍可恢复。
  const localAttemptsRef = useRef(createSourceBusinessActionAttemptStore())
  const attemptsRef =
    outletContext?.financeWorkspace?.attemptsRef || localAttemptsRef

  const beginLatestRequest = useLatestRequestCoordinator()

  const canCreatePayment = hasActionPermission(
    adminProfile,
    PermissionCode.FINANCE_PAYMENT_CREATE
  )
  const canPostPayment = hasActionPermission(
    adminProfile,
    PermissionCode.FINANCE_PAYMENT_POST
  )
  const canCancelPayment = canCreatePayment
  const canReversePayment = hasActionPermission(
    adminProfile,
    PermissionCode.FINANCE_PAYMENT_REVERSE
  )
  const canRecoverProcess = hasActionPermission(
    adminProfile,
    PermissionCode.PROCESS_RUNTIME_RECOVER
  )

  const {
    recordSort,
    displayedSort,
    changeRecordSort,
    currentPayment: selection,
    listFailed,
    paymentRecovery,
    payments,
    setFinanceFacts,
    customers,
    suppliers,
    tableLoading,
    referenceLoading,
    paymentTotal,
    paymentTotals,
    paymentFilters,
    setPaymentFilters,
    paymentStatusCounts,
    paymentPagination,
    setPaymentPagination,
    paymentKeyword,
    setPaymentKeyword,
    paymentStatusFilter,
    setPaymentStatusFilter,
    paymentDirectionFilter,
    setPaymentDirectionFilter,
    rememberPayment,
    clearPaymentSelection,
    recoverPayment,
    loadReferences,
    allocationCandidates,
  } = useFinancePaymentRecords({
    outletContext,
    storageKey,
    linkedFinancePaymentID,
    linkedFinanceFactID,
    beginLatestRequest,
  })

  const exactPayment = linkedFinancePaymentID > 0 && selection?.id === linkedFinancePaymentID
  const blocked = !exactPayment && (tableLoading.payments || listFailed || !payments.some((row) => row.id === selection?.id))
  const currentPayment = blocked ? null : selection

  const {
    paymentOpen,
    setPaymentOpen,
    refundSource,
    paymentForm,
    paymentKind,
    partyIsCustomer,
    partyOptions,
    openPayment,
    createPayment,
    openRefund,
  } = useFinancePaymentCreation({
    customerKey,
    currentPayment,
    customers,
    suppliers,
    setLoading,
    attemptsRef,
    rememberPayment,
    loadReferences,
  })

  const {
    allocationOpen,
    allocationLoading,
    closeAllocation,
    allocationForm,
    ensurePaymentApprovalProcess,
    openAllocation,
    initializeAllocationForm,
    postPayment,
  } = useFinancePaymentAllocation({
    customerKey,
    currentPayment,
    setFinanceFacts,
    setLoading,
    attemptsRef,
    rememberPayment,
    recoverPayment,
    loadReferences,
    allocationCandidates,
  })

  const {
    checking,
    unallocateOpen,
    setUnallocateOpen,
    unallocateForm,
    cancelOpen,
    setCancelOpen,
    reverseOpen,
    setReverseOpen,
    cancelForm,
    reverseForm,
    reverseAllocation,
    openCancel,
    cancelPayment,
    reversePayment,
  } = useFinancePaymentAdjustments({
    blocked: blocked || tableLoading.payments,
    customerKey,
    currentPayment,
    setLoading,
    rememberPayment,
    recoverPayment,
    loadReferences,
  })

  const { paymentColumns } = useFinancePaymentColumns({
    direction: paymentDirectionFilter,
    customers,
    suppliers,
  })

  const {
    tableColumns: paymentTableColumns,
    visibleColumns: taskDetailColumns,
    exportColumns: paymentExportColumns,
    openColumnOrder: openPaymentColumnOrder,
    columnOrderModal: paymentColumnOrderModal,
  } = useBusinessColumnOrder({
    adminProfile,
    moduleKey: FINANCE_PAYMENT_COLUMN_ORDER_KEY,
    moduleTitle: getBusinessDocumentTitle('finance_payment'),
    columns: paymentColumns,
  })
  const sortedPaymentColumns = useMemo(
    () => applyBusinessServerColumnSorters(paymentTableColumns, PAYMENT_SORT_FIELDS, displayedSort),
    [paymentTableColumns, displayedSort]
  )
  const handleTableChange = (_pagination, _filters, sorter, { action }) => {
    if (action === 'sort') changeRecordSort(readBusinessServerTableSort(sorter, PAYMENT_SORT_FIELDS))
  }
  const { exportingTab, exportPaymentRows, loadPaymentRows } = useFinancePaymentExports({
    adminProfile,
    linkedFinanceFactID,
    recordSort,
    paymentKeyword,
    paymentFilters,
    paymentStatusFilter,
    paymentDirectionFilter,
    beginLatestRequest,
    paymentExportColumns,
  })

  const changePaymentFilter = (patch) => {
    setPaymentFilters((current) => ({ ...current, ...patch }))
    setPaymentPagination((current) => ({ ...current, current: 1 }))
  }
  const [partyType, partyID] = (paymentFilters.party || '').split(':')
  const partyFilters = [
    { value: '', label: '全部往来方' },
    ...customers.map((item) => ({ value: `CUSTOMER:${item.id}`, label: `客户 · ${item.name}` })),
    ...suppliers.map((item) => ({ value: `SUPPLIER:${item.id}`, label: `供应商 · ${item.name}` })),
  ]
  React.useLayoutEffect(() => {
    if (refundSource && (refundSource.id !== currentPayment?.id || refundSource.version !== currentPayment?.version)) {
      setPaymentOpen(false)
    }
  }, [currentPayment, refundSource, setPaymentOpen])

  const busy = loading || checking || tableLoading.payments
  const balanceReason = !currentPayment ? '请选择一条收付款记录'
    : currentPayment.status !== FinancePaymentStatus.POSTED ? '请选择已入账的收付款'
      : currentPayment.kind === FinancePaymentKind.REFUND ? '退款记录不能再次退款或撤销抵扣'
        : busy ? '请等待当前操作完成' : ''
  const refundReason = balanceReason || (!isPositiveNumeric20Scale6Units(numeric20Scale6Units(currentPayment?.available_amount)) ? '没有可退余额' : '')
  const unallocateReason = balanceReason || (!isPositiveNumeric20Scale6Units(numeric20Scale6Units(currentPayment?.allocated_amount)) ? '没有可撤销的抵扣金额' : '')
  const cashOnly = currentPayment?.status === FinancePaymentStatus.APPROVED &&
    [FinancePaymentKind.ADVANCE, FinancePaymentKind.REFUND].includes(currentPayment.kind)
  const paymentActionAvailability = {
    allocation: resolveFinancePaymentActionAvailability({
      action: 'allocation',
      authorized: canPostPayment,
      payment: currentPayment,
      pendingAllocation: Boolean(
        attemptsRef.current.peek(`finance-allocation:${currentPayment?.id}`)
      ),
      busy,
      referenceLoading: referenceLoading || allocationLoading,
    }),
    approval: resolveFinancePaymentActionAvailability({
      action: 'approval',
      authorized: canCreatePayment,
      payment: currentPayment,
      busy,
    }),
    cancel: resolveFinancePaymentActionAvailability({
      action: 'cancel',
      authorized: canCancelPayment,
      payment: currentPayment,
      busy,
    }),
    reverse: resolveFinancePaymentActionAvailability({
      action: 'reverse',
      authorized: canReversePayment,
      payment: currentPayment,
      busy,
    }),
  }

  const retryPaymentRecovery = async () => {
    setLoading(true)
    try {
      await recoverPayment(paymentRecovery.id)
    } finally {
      setLoading(false)
    }
  }
  return (
    <BusinessPageLayout className="erp-finance-payments-page" inWorkspace>
      <BusinessOperationPanel
        lineage={{ pageKey: 'finance-payments' }}
        inWorkspace
        compact
        activeFilterCount={
          Number(!outletContext?.taskBusiness && Boolean(linkedFinanceFactID || linkedFinancePaymentID)) +
          Number(Boolean(paymentDirectionFilter)) +
          Object.values(paymentFilters).filter(Boolean).length
        }
        onClearFilters={() => {
          if (!outletContext?.taskBusiness && (linkedFinanceFactID || linkedFinancePaymentID)) clearLocation()
          setPaymentDirectionFilter('')
          setPaymentFilters({})
          setPaymentPagination((current) => ({ ...current, current: 1 }))
        }}
        filters={
          <>
            {!outletContext?.taskBusiness && (linkedFinanceFactID || linkedFinancePaymentID) ? (
              <Tag closable onClose={clearLocation}>
                {linkedFinanceFactID ? '已按关联账款筛选' : '已定位收付款单'}
              </Tag>
            ) : null}
            <BusinessSearchInput
              {...BUSINESS_SEARCH_SCOPES.payment}
              value={paymentKeyword}
              onSearch={(value) => {
                setPaymentKeyword(value)
                setPaymentPagination((current) => ({
                  ...current,
                  current: 1,
                }))
              }}
            />
            <BusinessStatusFilter
              inline
              aria-label="收付款状态"
              counts={paymentStatusCounts}
              loading={tableLoading.payments}
              value={paymentStatusFilter}
              options={PAYMENT_STATUS_OPTIONS}
              onChange={(value) => {
                setPaymentStatusFilter(value || '')
                setPaymentPagination((current) => ({
                  ...current,
                  current: 1,
                }))
              }}
            />
            <SelectFilter
              aria-label="收付款币种"
              value={paymentFilters.currency || ''}
              options={[
                { value: '', label: '全部币种' },
                ...BUSINESS_CURRENCY_OPTIONS,
              ]}
              onChange={(value) => changePaymentFilter({ currency: value })}
            />
            <SelectFilter
              aria-label="款项用途筛选"
              value={paymentFilters.kind || ''}
              options={PAYMENT_KIND_FILTERS}
              onChange={(value) => changePaymentFilter({ kind: value })}
            />
            <SelectFilter
              aria-label="往来方类别"
              value={partyType}
              options={[
                { value: '', label: '全部往来方' },
                ...(hasActionPermission(adminProfile, PermissionCode.CUSTOMER_READ) ? [{ value: 'CUSTOMER', label: '客户' }] : []),
                ...(hasActionPermission(adminProfile, PermissionCode.SUPPLIER_READ) ? [{ value: 'SUPPLIER', label: '供应商' }] : []),
              ]}
              onChange={(value) => changePaymentFilter({ party: value || '' })}
            />
            {partyType && <RemoteReferenceSelect
              component={SelectFilter}
              referenceType={partyType === 'CUSTOMER' ? 'customers' : 'suppliers'}
              params={{ lifecycle_scope: 'all', active_only: false }}
              aria-label="收付款往来方"
              value={Number(partyID) || undefined}
              placeholder="搜索往来方"
              onChange={(value) => changePaymentFilter({ party: value ? `${partyType}:${value}` : partyType })}
            />}
            <DateRangeFilter
              options={[{ value: 'occurred', label: '收付日期' }]}
              value="occurred"
              startValue={paymentFilters.dateFrom}
              endValue={paymentFilters.dateTo}
              onRangeChange={(dateFrom, dateTo) => changePaymentFilter({ dateFrom, dateTo })}
            />
            <SelectFilter
              aria-label="收付款方向"
              className="erp-business-filter-control--status"
              value={paymentDirectionFilter}
              options={PAYMENT_DIRECTION_OPTIONS}
              onChange={(value) => {
                setPaymentDirectionFilter(value || '')
                setPaymentPagination((current) => ({
                  ...current,
                  current: 1,
                }))
              }}
            />
          </>
        }
        actions={
          <Space wrap>
            {canCreatePayment && !outletContext?.taskBusiness && (
            <TemplateDraftImport
              key={adminID}
              title="收付款"
              headers={paymentHeaders}
              guide="每份文件一笔普通结算。方向填收款或付款，往来方分别填写客户或供应商编号。"
              action="带入收付款表单"
              disabled={referenceLoading || paymentOpen}
              prepare={async (rows, signal) => paymentDraft(
                rows,
                hasActionPermission(adminProfile, PermissionCode.CUSTOMER_READ) && isEffectiveFieldVisible(adminProfile, 'customers.default', 'customer_code') ? (await listAllCustomers({}, { signal })).customers : [],
                hasActionPermission(adminProfile, PermissionCode.SUPPLIER_READ) && isEffectiveFieldVisible(adminProfile, 'suppliers.default', 'supplier_code') ? (await listAllSuppliers({}, { signal })).suppliers : []
              )}
              apply={(draft) => {
                openPayment()
                paymentForm.setFieldsValue(draft.values)
              }}
            />
          )}
            <BusinessListToolbarActions
              dialogItems={[{
              key: 'payment-totals',
              icon: <CalculatorOutlined />,
              label: '查看金额汇总',
              onClick: () => setTotalsOpen(true),
            }]}
              exportItems={!outletContext?.taskBusiness && hasActionPermission(adminProfile, PermissionCode.FINANCE_PAYMENT_READ) ? [{
              key: 'allocations',
              label: '导出核销明细',
              source: loadPaymentRows,
              note: '收付款金额按单列一次，核销记录按关联单号逐笔列出，冲销记录单独标明。',
              load: async (signal) => paymentSheets(await loadPaymentRows({ signal }), {
                paymentStatusLabel,
                financeFactTypeLabel,
                directionLabel: (value) => PAYMENT_DIRECTION_OPTIONS.find((item) => item.value === value)?.label,
              }),
            }] : []}
              onExport={exportPaymentRows}
              exportDisabled={
              tableLoading.payments ||
              referenceLoading ||
              paymentTotal === 0 ||
              Boolean(exportingTab)
            }
              exportState={{ exporting: exportingTab, loading: tableLoading.payments || referenceLoading, failed: listFailed }}
              onOpenColumnOrder={openPaymentColumnOrder}
            />
          </Space>
        }
        primaryAction={
          canCreatePayment ? (
            <ToolbarButton
              type="primary"
              className="erp-business-list-toolbar__primary-action"
              onClick={openPayment}
            >
              登记收付款
            </ToolbarButton>
          ) : null
        }
      >
        <SelectionActionBar
          embedded
          nodeHint={paymentActionAvailability.allocation.disabled ? undefined : cashOnly
            ? financePaymentActionPresentation(currentPayment, 'post', { cashOnly: true }).label
            : currentPayment?.status === FinancePaymentStatus.POSTED ? '抵扣应收 / 应付' : '选择应收 / 应付核销'}
          selectedCount={currentPayment ? 1 : 0}
          selectedLabel={
            currentPayment
              ? `${currentPayment.payment_no || '收付款已登记'} / ${
                  PAYMENT_STATUS_META[currentPayment.status]?.[0] ||
                  '状态待核对'
                }`
              : '请选择一条收付款记录'
          }
          boundaryText="审批通过后由财务确认实际收付；首款保留余额，后续抵扣同一订单账款；退款须另行审批。"
        >
          <SelectionClearAction
            selectedCount={currentPayment ? 1 : 0}
            selectionLabel="收付款记录"
            onClear={clearPaymentSelection}
          />
          <BusinessActionTooltip
            disabled={!currentPayment}
            disabledReason="请先选择一条收付款记录"
          >
            <Button
              icon={recordActionIcons.view}
              data-business-action-key="payment-details"
              data-business-action-role="view"
              disabled={!currentPayment}
              onClick={() => setPaymentDetail(currentPayment)}
            >
              查看详情
            </Button>
          </BusinessActionTooltip>
          <WorkflowSourceProgressButton
            sourceType="finance_payment"
            sourceID={currentPayment?.id}
            profile={adminProfile}
            disabled={busy}
          />
          {canPostPayment ? (
            <BusinessActionTooltip
              disabled={paymentActionAvailability.allocation.disabled}
              disabledReason={
                paymentActionAvailability.allocation.disabledReason
              }
            >
              <Button
                icon={recordActionIcons.postPayment}
                type={
                  currentPayment?.status === FinancePaymentStatus.APPROVED
                    ? 'primary'
                    : 'default'
                }
                className="erp-business-module-status-action"
                data-business-action-key="payment-allocation"
                data-business-action-role="primary"
                disabled={paymentActionAvailability.allocation.disabled}
                onClick={() => cashOnly ? postPayment(true) : openAllocation()}
              >
                入账与核销
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canCreatePayment ? (
            <BusinessActionTooltip disabled={Boolean(refundReason)} disabledReason={refundReason}>
              <Button icon={recordActionIcons.refund} disabled={Boolean(refundReason)} onClick={openRefund}>登记实际退款</Button>
            </BusinessActionTooltip>
          ) : null}
          {canReversePayment ? (
            <BusinessActionTooltip selectionActionPriority={5} disabled={Boolean(unallocateReason)} disabledReason={unallocateReason}>
              <Button
                icon={recordActionIcons.reverse}
                data-business-action-group="lifecycle"
                disabled={Boolean(unallocateReason)}
                onClick={() => {
                  unallocateForm.resetFields()
                  setUnallocateOpen(true)
                }}
              >
                撤销抵扣
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canCreatePayment ? (
            <BusinessActionTooltip
              disabled={paymentActionAvailability.approval.disabled}
              disabledReason={paymentActionAvailability.approval.disabledReason}
            >
              <Button
                icon={recordActionIcons.approve}
                data-business-action-key="payment-approval"
                data-business-action-role="primary"
                data-business-action-group="collaboration"
                type="primary"
                disabled={paymentActionAvailability.approval.disabled}
                onClick={ensurePaymentApprovalProcess}
              >
                核对审批流
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canCancelPayment ? (
            <BusinessActionTooltip
              disabled={paymentActionAvailability.cancel.disabled}
              disabledReason={paymentActionAvailability.cancel.disabledReason}
            >
              <Button
                icon={recordActionIcons.cancel}
                danger
                data-business-action-key="payment-cancel"
                data-business-action-role="danger"
                disabled={paymentActionAvailability.cancel.disabled}
                onClick={openCancel}
              >
                取消收付款登记
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canReversePayment ? (
            <BusinessActionTooltip
              disabled={paymentActionAvailability.reverse.disabled}
              disabledReason={paymentActionAvailability.reverse.disabledReason}
            >
              <Button
                icon={recordActionIcons.reverse}
                danger
                className="erp-business-module-status-action"
                data-business-action-key="payment-reverse"
                data-business-action-role="danger"
                disabled={paymentActionAvailability.reverse.disabled}
                onClick={() => {
                  if (paymentActionAvailability.reverse.disabled) return
                  reverseForm.resetFields()
                  setReverseOpen(true)
                }}
              >
                冲销收付款入账
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canRecoverProcess ? (
            <ExceptionProcessRecoveryButton
              canRecover={canRecoverProcess}
              disabled={!currentPayment || busy}
              disabledReason={currentPayment ? '当前操作完成后可核对异常流程' : '请先选择一条收付款记录'}
              loadProcess={() =>
                getFinancePaymentApprovalProcess({
                  ...(customerKey ? { customer_key: customerKey } : {}),
                  finance_payment_id: currentPayment.id,
                })
              }
              onRecovered={async () => {
                await recoverPayment(currentPayment.id)
                await loadReferences()
              }}
            />
          ) : null}
          <BusinessActionTooltip
            disabled={!currentPayment || busy}
            disabledReason={
              busy ? '当前操作完成后可重新读取' : '请先选择一条收付款记录'
            }
          >
            <Button
              icon={recordActionIcons.reload}
              data-business-action-key="payment-reload"
              data-business-action-role="recovery"
              data-business-action-group="query"
              disabled={!currentPayment || busy}
              onClick={() => recoverPayment(currentPayment?.id)}
            >
              重新读取
            </Button>
          </BusinessActionTooltip>
        </SelectionActionBar>
      </BusinessOperationPanel>
      {paymentRecovery &&
      (!currentPayment || currentPayment.id === paymentRecovery.id) ? (
        <Alert
          type="error"
          showIcon
          message="尚未核对收付款最新结果"
          description={paymentRecovery.message}
          action={
            <Button loading={busy} onClick={retryPaymentRecovery}>
              重新读取
            </Button>
          }
        />
      ) : null}
      <BusinessDataTable
        interactionBlocked={tableLoading.payments || loading}
        rowKey="id"
        loading={tableLoading.payments}
        columns={sortedPaymentColumns}
        taskDetailColumns={taskDetailColumns}
        onChange={handleTableChange}
        dataSource={outletContext?.taskBusiness && linkedFinancePaymentID > 0 ? (exactPayment ? [currentPayment] : []) : payments}
        pagination={createBusinessTablePagination({
          pagination: paymentPagination,
          total: paymentTotal,
          onChange: (current, pageSize) =>
            setPaymentPagination({ current, pageSize }),
        })}
        scroll={{ x: 1450 }}
        rowSelection={{
          type: 'radio',
          selectedRowKeys: currentPayment?.id ? [currentPayment.id] : [],
          onChange: (_, rows) => rememberPayment(rows[0] || null),
        }}
        onRow={(record) => ({
          onClick: () => rememberPayment(record),
        })}
        onOpenRecord={(record) => setPaymentDetail(record)}
        emptyDescription="暂无收付款记录"
      />
      {paymentColumnOrderModal}
      {!outletContext?.taskBusiness && (
        <FinancePaymentTotalsModal
          open={totalsOpen}
          onClose={() => setTotalsOpen(false)}
          loading={tableLoading.payments}
          totals={paymentTotals}
          total={paymentTotal}
          filterLabels={[
            linkedFinanceFactID > 0 && '关联账款',
            paymentKeyword.trim(),
            paymentFilters.currency,
            paymentDirectionFilter && PAYMENT_DIRECTION_OPTIONS.find((option) => option.value === paymentDirectionFilter)?.label,
            PAYMENT_STATUS_META[paymentStatusFilter]?.[0],
            paymentFilters.kind && PAYMENT_KIND_FILTERS.find((option) => option.value === paymentFilters.kind)?.label,
            paymentFilters.party && partyFilters.find((option) => option.value === paymentFilters.party)?.label,
            paymentFilters.dateFrom && `自 ${paymentFilters.dateFrom}`,
            paymentFilters.dateTo && `至 ${paymentFilters.dateTo}`,
          ]}
        />
      )}

      <FinancePaymentEditor
        accountSuggestions={payments.map((item) => item.account_ref)}
        adminProfile={adminProfile}
        customerKey={customerKey}
        loading={loading}
        referenceLoading={referenceLoading}
        paymentOpen={paymentOpen}
        setPaymentOpen={setPaymentOpen}
        refundSource={refundSource}
        paymentForm={paymentForm}
        paymentKind={paymentKind}
        partyIsCustomer={partyIsCustomer}
        partyOptions={partyOptions}
        createPayment={createPayment}
      />

      <FinanceAllocationReversalModal
        currentPayment={currentPayment}
        loading={loading}
        unallocateOpen={unallocateOpen}
        setUnallocateOpen={setUnallocateOpen}
        unallocateForm={unallocateForm}
        reverseAllocation={reverseAllocation}
      />

      <FinanceAllocationEditor
        currentPayment={currentPayment}
        loading={loading}
        allocationOpen={allocationOpen}
        closeAllocation={closeAllocation}
        allocationForm={allocationForm}
        attemptsRef={attemptsRef}
        allocationCandidates={allocationCandidates}
        initializeAllocationForm={initializeAllocationForm}
        postPayment={postPayment}
      />

      <FinancePaymentCancelModal
        currentPayment={currentPayment}
        loading={loading}
        cancelOpen={cancelOpen}
        setCancelOpen={setCancelOpen}
        cancelForm={cancelForm}
        cancelPayment={cancelPayment}
      />

      <FinancePaymentReversalModal
        currentPayment={currentPayment}
        loading={loading}
        reverseOpen={reverseOpen}
        setReverseOpen={setReverseOpen}
        reverseForm={reverseForm}
        reversePayment={reversePayment}
      />

      <FinancePaymentDetails
        canUploadEvidence={canCreatePayment || canPostPayment}
        canWithdrawEvidence={canPostPayment}
        paymentDetail={paymentDetail}
        setPaymentDetail={setPaymentDetail}
        paymentColumns={paymentColumns}
      />
    </BusinessPageLayout>
  )
}
