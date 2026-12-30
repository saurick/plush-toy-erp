import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Form, Input, Tag } from 'antd'
import useSelectionPrecheck from '../../hooks/useSelectionPrecheck.js'
import BusinessForm from '../business-list/BusinessForm.jsx'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColor } from '../../utils/businessStatusTone.mjs'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'
import { ProcessStatus, ProductionExceptionExecutionStatus, ProductionExceptionStatus } from '../../../common/consts/statuses.generated.mjs'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import WorkflowSourceProgressButton from '../workflow/WorkflowSourceProgressButton.jsx'
import { useProcessSubmissionReceipt } from '../workflow/ProcessSubmissionReceipt.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import BusinessFormModal from '@/erp/components/business-list/BusinessFormModal.jsx'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'

import {
  cancelProductionException,
  getProductionException,
  listProductionExceptions,
  reverseProductionException,
} from '../../api/operationalFactApi.mjs'
import {
  executeProductionExceptionProcess,
  findExceptionProcessActiveNode,
  getProductionExceptionApprovalProcess,
  startProductionExceptionApprovalProcess,
} from '../../api/customerConfigApi.mjs'
import ExceptionProcessRecoveryButton from '../workflow/ExceptionProcessRecoveryButton.jsx'
import {
  BusinessActionTooltip,
  BusinessDataTable,
  BusinessOperationPanel,
  SelectionActionBar,
  SelectionClearAction,
  SelectFilter,
  BusinessSearchInput,
} from '../business-list/BusinessListLayout.jsx'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../business-list/BusinessListToolbarActions.jsx'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import {
  canReadProductionExceptionDecisions, productionExceptionSummary, productionExceptionExecutionLabel, productionExceptionExecutionColor,
  PRODUCTION_EXCEPTION_APPROVAL_LABELS, PRODUCTION_EXCEPTION_EXECUTION_LABELS,
} from '../../utils/productionRecordViews.mjs'
import ProductionRecordDrawer from '../production-records/ProductionRecordDrawer.jsx'
import BusinessCellStack from '../business-list/BusinessCellStack.jsx'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import { BUSINESS_SEARCH_SCOPES } from '../../utils/businessSearchScopes.mjs'
import { resolveProductionExceptionActionAvailability } from '../../utils/operationalActionAvailability.mjs'
import { getTaskOverviewProducts } from '../../utils/workflowTaskIdentity.mjs'
import { isSourceBusinessActionResultUnknown } from '../../utils/sourceBusinessAction.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import {
  DEFAULT_BUSINESS_PAGE_SIZE,
  createBusinessTablePagination,
  resetBusinessPaginationCurrent,
} from '../../utils/businessPagination.mjs'
import {
  buildProductionExceptionListQuery,
  productionExceptionHandlingKey,
  productionExceptionApprovalCounts,
  PRODUCTION_EXCEPTION_HANDLING_OPTIONS,
  reconcileProductionExceptionPage,
  requireProductionExceptionPage,
  requireProductionExceptionRecord,
} from '../../utils/productionExceptionListModel.mjs'

function renderExceptionSource(record, { showPhoto = false, overviewTask } = {}) {
  const source = record?.source_identity
  if (!source || !(source.subject_id > 0)) return '处置对象待核对'
  const name = source.name || source.code || (source.subject_type === 'MATERIAL' ? '材料已关联' : '产品已关联')
  const overview = source.subject_type === 'PRODUCT'
    ? getTaskOverviewProducts(overviewTask, 'production_exception_decision', record.id).get(source.subject_id)
    : undefined
  const extraCode = source.code !== name && !overview?.numbers.has(source.code?.trim()) ? source.code : ''
  const label = (
    <BusinessCellStack
      primary={name}
      secondary={[extraCode, source.sku_code, source.batch_no].filter(Boolean).join(' · ')}
    />
  )
  return showPhoto && source.subject_type === 'PRODUCT' ? (
    <ProductIdentity productId={source.subject_id} name={name}>{label}</ProductIdentity>
  ) : label
}

const TYPE_LABELS = {
  SCRAP: '放弃本批（报废）',
  REWORK_ORIGINAL: '原厂／本厂返工',
  REWORK_SWITCH: '换厂返工',
  REMAKE: '补料重做',
  OVER_ISSUE: '超领申请',
  WIP_CONCESSION: '在制品让步',
}
const TYPE_FILTER_OPTIONS = [
  { label: '全部异常类型', value: '' },
  ...['SCRAP', 'REWORK_ORIGINAL', 'REWORK_SWITCH', 'REMAKE'].map((value) => ({ label: TYPE_LABELS[value], value })),
  { label: TYPE_LABELS.OVER_ISSUE, value: 'OVER_ISSUE' },
  { label: TYPE_LABELS.WIP_CONCESSION, value: 'WIP_CONCESSION' },
]
const EXECUTION_FILTER_OPTIONS = [
  { label: '全部业务状态', value: '' },
  { label: '待办理 / 额度生效', value: ProductionExceptionExecutionStatus.PENDING },
  { label: PRODUCTION_EXCEPTION_EXECUTION_LABELS.APPLIED, value: ProductionExceptionExecutionStatus.APPLIED },
  { label: PRODUCTION_EXCEPTION_EXECUTION_LABELS.REVERSED, value: ProductionExceptionExecutionStatus.REVERSED },
]
function mutationReceiptMatches(item, action, reason, actorID) {
  const record = action?.record
  if (
    !item?.id ||
    Number(item.id) !== Number(record?.id) ||
    Number(item.version) !== Number(record?.version) + 1
  ) {
    return false
  }
  if (action.targetStatus && item.status !== action.targetStatus) return false
  if (
    action.targetExecutionStatus &&
    item.execution_status !== action.targetExecutionStatus
  ) {
    return false
  }
  if (
    action.actorField &&
    Number(item[action.actorField]) !== Number(actorID)
  ) {
    return false
  }
  if (
    action.reasonField &&
    String(item[action.reasonField] || '').trim() !== reason
  ) {
    return false
  }
  return true
}

export default function ProductionExceptionDecisionPanel({ adminProfile }) {
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const { taskBusiness, registerPageRefresh } = useBusinessPageContext() || {}
  const inTask = Boolean(taskBusiness)
  const showProcessSubmissionReceipt = useProcessSubmissionReceipt()
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const beginLatestRequest = useLatestRequestCoordinator()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useBusinessPageState('exceptionPagination', { current: 1, pageSize: DEFAULT_BUSINESS_PAGE_SIZE })
  const [listFailed, setListFailed] = useState(false)
  const [listLoading, setListLoading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [action, setAction] = useState(null)
  const [selectedID, setSelectedID] = useBusinessPageState('exceptionSelectedID', null)
  const [detailID, setDetailID] = useState(null)
  const linkedDetailOpenedRef = useRef(0)
  const [reasonForm] = Form.useForm()
  const reason = Form.useWatch('reason', reasonForm) || ''
  const [decisionTypeFilter, setDecisionTypeFilter] = useBusinessPageState('exceptionType', '')
  const [keyword, setKeyword] = useBusinessPageState('exceptionKeyword', '')
  const [statusCounts, setStatusCounts] = useState(null)
  const [handlingStatus, setHandlingStatus] = useBusinessPageState('exceptionHandlingStatus', '')
  const [executionStatusFilter, setExecutionStatusFilter] = useBusinessPageState('exceptionExecutionStatus', '')
  const canRead = canReadProductionExceptionDecisions(adminProfile)
  const canExecute = taskBusiness?.readOnly !== true && hasActionPermission(adminProfile, PermissionCode.PRODUCTION_EXCEPTION_EXECUTE)
  const canRecoverProcess = !taskBusiness && hasActionPermission(
    adminProfile,
    PermissionCode.PROCESS_RUNTIME_RECOVER
  )
  const adminID = Number(adminProfile?.id || 0)
  const customerKey =
    adminProfile?.effective_session?.customer?.key || undefined
  const linkedProductionExceptionID = Number(
    searchParams.get('production_exception_id') || 0
  )
  const routeProductionOrderID = Number(
    searchParams.get('production_order_id') || 0
  )
  const hasRouteProductionOrder = Boolean(
    Number.isSafeInteger(routeProductionOrderID) && routeProductionOrderID > 0
  )
  const hasListFilters = Boolean(
    keyword || handlingStatus || decisionTypeFilter || executionStatusFilter
  )
  const hasExactContext = Boolean(
    !hasListFilters &&
      Number.isSafeInteger(linkedProductionExceptionID) &&
      linkedProductionExceptionID > 0
  )
  const activeFilterCount = [
    decisionTypeFilter,
    executionStatusFilter,
    hasRouteProductionOrder,
    hasExactContext,
  ].filter(Boolean).length

  useEffect(() => {
    if (!Number.isSafeInteger(linkedProductionExceptionID) || linkedProductionExceptionID <= 0) {
      linkedDetailOpenedRef.current = 0
      return
    }
    setHandlingStatus('')
    setKeyword('')
    setDecisionTypeFilter('')
    setExecutionStatusFilter('')
    resetBusinessPaginationCurrent(setPagination)
  }, [linkedProductionExceptionID, setHandlingStatus, setKeyword, setDecisionTypeFilter, setExecutionStatusFilter, setPagination])

  const load = useCallback(async (external = false) => {
    setListFailed(false)
    const request = beginLatestRequest('production-exception-decisions')
    setStatusCounts(null)
    if (!canRead) {
      if (request.isCurrent()) {
        setRows([])
        setTotal(0)
        setSelectedID(null)
        setListLoading(false)
        request.finish()
      }
      return []
    }
    setListLoading(true)
    try {
      if (hasExactContext) {
        const linked = await getProductionException(
          { id: linkedProductionExceptionID },
          { signal: request.signal }
        )
        if (!request.isCurrent()) return null
        const exactRecord = requireProductionExceptionRecord(linked, {
          id: linkedProductionExceptionID,
          productionOrderID: hasRouteProductionOrder
            ? routeProductionOrderID
            : 0,
        })
        setStatusCounts(resolveBusinessStatusCounts(null, { hasExactContext: true, exactRecord: { status: productionExceptionHandlingKey(exactRecord) } }))
        setRows([exactRecord])
        setTotal(1)
        setSelectedID(exactRecord.id)
        if (!inTask && linkedDetailOpenedRef.current !== exactRecord.id) {
          linkedDetailOpenedRef.current = exactRecord.id
          setDetailID(exactRecord.id)
        }
        return [exactRecord]
      }

      const query = buildProductionExceptionListQuery({
        keyword,
        handlingStatus,
        decisionType: decisionTypeFilter,
        executionStatus: executionStatusFilter,
        productionOrderID: hasRouteProductionOrder
          ? routeProductionOrderID
          : 0,
        pagination,
      })
      const data = await listProductionExceptions({ ...query, include_status_counts: true }, {
        signal: request.signal,
      })
      if (!request.isCurrent()) return null
      const page = requireProductionExceptionPage(data, {
        limit: query.limit,
        productionOrderID: hasRouteProductionOrder
          ? routeProductionOrderID
          : 0,
      })
      const pageState = reconcileProductionExceptionPage({
        records: page.records,
        total: page.total,
        pagination,
      })
      setStatusCounts(resolveBusinessStatusCounts(data))
      setRows(pageState.records)
      setTotal(page.total)
      setSelectedID((current) =>
        reconcileProductionExceptionPage({
          records: page.records,
          total: page.total,
          pagination,
          selectedID: current,
        }).selectedID
      )
      if (pageState.shouldRetreat) {
        setPagination((current) => ({
          ...current,
          current: pageState.current,
        }))
      }
      return pageState.records
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return null
      setRows([])
      setTotal(0)
      setSelectedID(null)
      setListFailed(true)
      if (external) throw error
      message.error(getActionErrorMessage(error, '读取生产异常处置申请'))
      return null
    } finally {
      if (request.isCurrent()) {
        setListLoading(false)
        request.finish()
      }
    }
  }, [
    inTask,
    keyword,
    handlingStatus,
    beginLatestRequest,
    canRead,
    decisionTypeFilter,
    executionStatusFilter,
    setPagination,
    setSelectedID,
    hasExactContext,
    hasRouteProductionOrder,
    linkedProductionExceptionID,
      pagination,
    routeProductionOrderID,
  ])
  useEffect(() => {
    if (!inTask && canRead) return registerPageRefresh?.(async () => (await load(true)) ? true : null)
  }, [canRead, inTask, load, registerPageRefresh])
  useEffect(() => {
    load()
  }, [load])

  const selectedRecord = rows.find((item) => item.id === selectedID) || null
  const precheck = useSelectionPrecheck(selectedRecord, customerKey, listLoading || listFailed)
  const busy = loading || listLoading || precheck.checking
  React.useLayoutEffect(() => {
    setAction(null)
  }, [customerKey, selectedRecord?.id, selectedRecord?.version])

  const openCancellation = async (record) => {
    const check = precheck.begin()
    if (!check) return
    try {
      const processData = await getProductionExceptionApprovalProcess({
        ...(customerKey ? { customer_key: customerKey } : {}),
        production_exception_id: record.id,
      })
      const latest = processData.source_readback
      if (!check.current()) return
      if (!check.accepts(latest)) {
        message.warning('生产异常申请已变化，请重新核对')
        await load()
        return
      }
      if (
        latest?.status !== ProductionExceptionStatus.SUBMITTED ||
        (processData.process_context &&
          processData.process_context.process_instance.status !== ProcessStatus.BLOCKED)
      ) {
        message.warning(
          latest?.status === ProductionExceptionStatus.SUBMITTED
            ? '该异常审批仍在办理，请先在任务中心驳回或阻塞流程'
            : '当前状态不能撤回生产异常申请'
        )
        await load()
        return
      }
      setAction({
        record: latest,
        kind: 'cancel',
        run: cancelProductionException,
        success: '生产异常申请已取消',
        targetStatus: 'CANCELLED',
        actorField: 'decided_by',
        reasonField: 'decision_reason',
      })
    } catch (error) {
      if (check.current()) message.error(getActionErrorMessage(error, '核对生产异常撤回条件'))
    } finally {
      check.finish()
    }
  }

  const ensureApprovalProcess = async (record) => {
    if (
      !record?.id ||
      record.status !== ProductionExceptionStatus.SUBMITTED ||
      Number(record.requested_by) !== adminID
    ) {
      return
    }
    setLoading(true)
    try {
      let processData = await getProductionExceptionApprovalProcess({
        ...(customerKey ? { customer_key: customerKey } : {}),
        production_exception_id: record.id,
      })
      const alreadyStarted = Boolean(processData?.process_context)
      if (!alreadyStarted) {
        try {
          processData = await startProductionExceptionApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            production_exception_id: record.id,
            idempotency_key: `production-exception-approval/${record.id}`,
          })
        } catch (error) {
          if (!isSourceBusinessActionResultUnknown(error)) throw error
          processData = await getProductionExceptionApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            production_exception_id: record.id,
          })
          if (!processData?.process_context) throw error
        }
      }
      if (!processData?.process_context || !processData?.source_readback?.id) {
        throw Object.assign(new Error('生产异常审批流结果暂时无法确认'), {
          isInvalidResponse: true,
        })
      }
      await load()
      showProcessSubmissionReceipt({ result: processData, record: processData.source_readback, title: alreadyStarted ? '生产异常审批流已存在' : '生产异常审批流已恢复发起' })
    } catch (error) {
      message.error(getActionErrorMessage(error, '核对生产异常审批流'))
    } finally {
      setLoading(false)
    }
  }

  const submit = async (values) => {
    const text = values.reason.trim()
    if (!text || !action?.record?.id) return
    setLoading(true)
    try {
      const params = {
        id: action.record.id,
        expected_version: action.record.version,
        reason: text,
      }
      let next
      if (action.kind === 'execute') {
        const processData = await getProductionExceptionApprovalProcess({
          ...(customerKey ? { customer_key: customerKey } : {}),
          production_exception_id: action.record.id,
        })
        const node = findExceptionProcessActiveNode(
          processData,
          ['execute_production_exception', 'execute_warehouse_production_exception']
        )
        const execution = await executeProductionExceptionProcess({
          ...(customerKey ? { customer_key: customerKey } : {}),
          process_instance_id: processData.process_context.process_instance.id,
          process_node_instance_id: node.id,
          expected_version: node.version,
          production_exception_id: action.record.id,
          idempotency_key: `production-exception-execute/${action.record.id}/${node.id}`,
          reason: text,
        })
        next = execution.source_readback
      } else {
        next = await action.run(params)
      }
      if (!mutationReceiptMatches(next, action, text, adminID)) {
        throw Object.assign(new Error('生产异常处置结果暂时无法确认'), {
          isInvalidResponse: true,
        })
      }
      setAction(null)
      await load()
      reportBusinessResult(action.success, next)
      message.success(action.success)
    } catch (error) {
      if (isSourceBusinessActionResultUnknown(error)) {
        let latest = null
        if (action?.kind === 'execute') {
          latest = await getProductionExceptionApprovalProcess({
            ...(customerKey ? { customer_key: customerKey } : {}),
            production_exception_id: action.record.id,
          })
            .then((data) => data.source_readback)
            .catch(() => null)
        }
        if (!latest) {
          latest = await getProductionException({
            id: action?.record?.id,
          }).catch(() => null)
        }
        if (mutationReceiptMatches(latest, action, text, adminID)) {
          setAction(null)
          await load()
          reportBusinessResult(action.success, latest)
          message.success('已重新读取生产异常处置结果')
          return
        }
        if (latest?.id) {
          await load()
          message.warning('生产异常状态已被其他操作更新，请核对后重试')
          return
        }
      }
      message.error(getActionErrorMessage(error, '办理生产异常处置'))
    } finally {
      setLoading(false)
    }
  }

  const columns = useMemo(
    () => [
      { defaultPriority: 10, title: '异常单号', dataIndex: 'decision_no', copyable: true, detailCopyable: true },
      {
        defaultPriority: 20,
        align: 'center',
        title: '异常类型',
        dataIndex: 'decision_type',
        render: (value) => TYPE_LABELS[value] || '生产异常',
      },
      {
        defaultPriority: 25,
        title: '处置对象与批次',
        key: 'source_identity',
        copyable: {
          resolveValue: (_, { source_identity: source }) =>
            source?.subject_id > 0 ? [source.code, source.sku_code, source.batch_no] : [],
        },
        detailCopyable: true,
        width: 255,
        render: (_, record) => renderExceptionSource(record),
        detailValue: (record) => renderExceptionSource(record, { showPhoto: true }),
        taskDetailValue: (record, _task, overviewTask) => renderExceptionSource(record, { showPhoto: true, overviewTask }),
      },
      {
        align: 'right',
        defaultPriority: 50,
        title: '申请数量',
        dataIndex: 'requested_quantity',
      },
      {
        align: 'center',
        title: '单位',
        key: 'quantity_unit',
        render: (_, record) => record.source_identity?.unit_name?.trim() || '待核对',
        detailValue: (record) => record.source_identity?.unit_name?.trim() || '待核对',
      },
      {
        defaultPriority: 30,
        align: 'center',
        title: '审批状态',
        dataIndex: 'status',
        render: (value) => <BusinessStatusTag color={statusTagColor('production_exception_decision', value)}>{PRODUCTION_EXCEPTION_APPROVAL_LABELS[value] || '状态待确认'}</BusinessStatusTag>,
      },
      {
        defaultPriority: 40,
        align: 'center',
        title: '业务状态',
        dataIndex: 'execution_status',
        render: (_, record) => <BusinessStatusTag color={productionExceptionExecutionColor(record)}>{productionExceptionExecutionLabel(record)}</BusinessStatusTag>,
      },
      { align: 'left', title: '原因', dataIndex: 'reason' },
    ],
    []
  )
  const { tableColumns, visibleColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'production-exceptions-decisions',
      moduleTitle: '生产异常处置申请',
      columns,
    })

  const detailColumns = useMemo(() => [
    ...visibleColumns,
    { title: '批准数量', dataIndex: 'approved_quantity' },
    { title: '审批意见', dataIndex: 'decision_reason' },
    { title: '执行原因', dataIndex: 'execution_reason' },
    { title: '冲正原因', dataIndex: 'reverse_reason' },
  ], [visibleColumns])

  if (!canRead) return null

  const canSubmitAny = [PermissionCode.PRODUCTION_OVER_ISSUE_SUBMIT, PermissionCode.PRODUCTION_EXCEPTION_SUBMIT]
    .some((permission) => hasActionPermission(adminProfile, permission))
  const canCancel = hasActionPermission(
    adminProfile,
    selectedRecord?.decision_type === 'OVER_ISSUE'
      ? PermissionCode.PRODUCTION_OVER_ISSUE_SUBMIT
      : PermissionCode.PRODUCTION_EXCEPTION_SUBMIT
  )
  const detailRecord = rows.find((item) => item.id === detailID) || null
  const selectedRequesterOwned = Boolean(
    selectedRecord && Number(selectedRecord.requested_by) === adminID
  )
  const actionAvailability = {
    approval: resolveProductionExceptionActionAvailability({
      action: 'approval',
      authorized: canSubmitAny,
      sourceAuthorized: canCancel,
      productionException: selectedRecord,
      requesterOwned: selectedRequesterOwned,
      busy,
    }),
    withdraw: resolveProductionExceptionActionAvailability({
      action: 'withdraw',
      authorized: canSubmitAny,
      sourceAuthorized: canCancel,
      productionException: selectedRecord,
      requesterOwned: selectedRequesterOwned,
      busy,
    }),
    execute: resolveProductionExceptionActionAvailability({
      action: 'execute',
      authorized: canExecute,
      productionException: selectedRecord,
      busy,
    }),
    reverse: resolveProductionExceptionActionAvailability({
      action: 'reverse',
      authorized: canExecute,
      productionException: selectedRecord,
      busy,
    }),
    revokeQuota: resolveProductionExceptionActionAvailability({
      action: 'revokeQuota',
      authorized: canExecute,
      productionException: selectedRecord,
      busy,
    }),
  }
  const clearFilters = () => {
    setDecisionTypeFilter('')
    setExecutionStatusFilter('')
    setSelectedID(null)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('production_exception_id')
    nextParams.delete('production_order_id')
    setSearchParams(nextParams, { replace: true })
    resetBusinessPaginationCurrent(setPagination)
  }
  const beginExecution = () => {
    if (!selectedRecord || !actionAvailability.execute.visible || actionAvailability.execute.disabled) return
    setDetailID(null)
    setAction({
      record: selectedRecord,
      kind: 'execute',
      success: '生产异常已执行',
      targetExecutionStatus: 'APPLIED',
      actorField: 'executed_by',
      reasonField: 'execution_reason',
    })
  }
  const reasonLabel = action?.kind === 'execute'
    ? '执行原因'
    : action?.targetExecutionStatus === 'REVERSED' ? '冲正或撤销原因' : '撤回原因'

  return (
    <>
      <BusinessOperationPanel
        lineage={{ pageKey: 'production-progress', viewKey: 'exceptions' }}
        inWorkspace
        compact
        filters={
          <>
            <BusinessStatusFilter
              inline
              aria-label="异常审批状态"
              value={handlingStatus}
              counts={productionExceptionApprovalCounts(statusCounts)}
              loading={listLoading}
              exact={hasExactContext}
              options={PRODUCTION_EXCEPTION_HANDLING_OPTIONS}
              onChange={(value) => {
                setHandlingStatus(value)
                setSelectedID(null)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <BusinessSearchInput
              value={keyword}
              {...BUSINESS_SEARCH_SCOPES.production_exception}
              onSearch={(value) => {
                setKeyword(value)
                setSelectedID(null)
                const nextParams = new URLSearchParams(searchParams)
                nextParams.delete('production_exception_id')
                setSearchParams(nextParams, { replace: true })
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <SelectFilter
              aria-label="异常类型"
              value={decisionTypeFilter}
              options={TYPE_FILTER_OPTIONS}
              onChange={(value) => {
                setDecisionTypeFilter(value || '')
                setSelectedID(null)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <SelectFilter
              aria-label="业务状态"
              value={executionStatusFilter}
              options={EXECUTION_FILTER_OPTIONS}
              onChange={(value) => {
                setExecutionStatusFilter(value || '')
                setSelectedID(null)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            {hasRouteProductionOrder ? (
              <Tag
                closable
                onClose={(event) => {
                  event.preventDefault()
                  const nextParams = new URLSearchParams(searchParams)
                  nextParams.delete('production_order_id')
                  setSearchParams(nextParams, { replace: true })
                  setSelectedID(null)
                  resetBusinessPaginationCurrent(setPagination)
                }}
              >
                已按生产订单筛选
              </Tag>
            ) : null}
            {hasExactContext ? (
              <Tag color="blue">已定位异常申请</Tag>
            ) : null}
          </>
        }
        onClearFilters={clearFilters}
        activeFilterCount={activeFilterCount}
        actions={
          <BusinessListToolbarActions
            showExport={false}
            onOpenColumnOrder={openColumnOrder}
          />
        }
      >
        <SelectionActionBar
          embedded
          selectedCount={selectedRecord ? 1 : 0}
          selectedLabel={
            selectedRecord?.decision_no || '请选择生产异常处置申请'
          }
        >
          <SelectionClearAction
            selectedCount={selectedRecord ? 1 : 0}
            selectionLabel="生产异常处置申请"
            onClear={() => setSelectedID(null)}
          />
          <Button icon={recordActionIcons.view} size="small" data-business-action-role="view" disabled={!selectedRecord} onClick={() => setDetailID(selectedID)}>查看异常详情</Button>
          <WorkflowSourceProgressButton sourceType="production_exception_decision" sourceID={selectedRecord?.id} profile={adminProfile} disabled={loading} />
          {actionAvailability.approval.visible ? (
            <BusinessActionTooltip
              disabled={actionAvailability.approval.disabled}
              disabledReason={actionAvailability.approval.disabledReason}
            >
              <Button
                icon={recordActionIcons.approve}
                className="erp-action-button"
                size="small"
                data-business-action-key="production-exception-approval"
                data-business-action-role="action"
                data-business-action-group="collaboration"
                disabled={actionAvailability.approval.disabled}
                onClick={() => ensureApprovalProcess(selectedRecord)}
              >
                核对审批流
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {actionAvailability.withdraw.visible ? (
            <BusinessActionTooltip
              disabled={actionAvailability.withdraw.disabled}
              disabledReason={actionAvailability.withdraw.disabledReason}
            >
              <Button
                icon={recordActionIcons.withdraw}
                className="erp-action-button"
                size="small"
                danger
                data-business-action-key="production-exception-withdraw"
                data-business-action-role="danger"
                disabled={actionAvailability.withdraw.disabled}
                onClick={() => openCancellation(selectedRecord)}
              >
                核对并撤回
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {actionAvailability.execute.visible ? (
            <BusinessActionTooltip
              disabled={actionAvailability.execute.disabled}
              disabledReason={actionAvailability.execute.disabledReason}
            >
              <Button
                icon={recordActionIcons.confirm}
                size="small"
                type="primary"
                data-business-action-key="production-exception-execute"
                data-business-action-role="primary"
                disabled={actionAvailability.execute.disabled}
                onClick={beginExecution}
              >
                确认执行
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {actionAvailability.reverse.visible ? (
            <BusinessActionTooltip
              disabled={actionAvailability.reverse.disabled}
              disabledReason={actionAvailability.reverse.disabledReason}
            >
              <Button
                icon={recordActionIcons.reverse}
                className="erp-action-button"
                size="small"
                danger
                data-business-action-key="production-exception-reverse"
                data-business-action-role="danger"
                disabled={actionAvailability.reverse.disabled}
                onClick={() =>
                  setAction({
                    record: selectedRecord,
                    run: reverseProductionException,
                    success: '生产异常已冲正',
                    targetExecutionStatus: 'REVERSED',
                    actorField: 'reversed_by',
                    reasonField: 'reverse_reason',
                  })
                }
              >
                确认冲正
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {actionAvailability.revokeQuota.visible ? (
            <BusinessActionTooltip
              disabled={actionAvailability.revokeQuota.disabled}
              disabledReason={actionAvailability.revokeQuota.disabledReason}
            >
              <Button
                icon={recordActionIcons.withdraw}
                className="erp-action-button"
                size="small"
                danger
                data-business-action-key="production-exception-revoke-quota"
                data-business-action-role="danger"
                disabled={actionAvailability.revokeQuota.disabled}
                onClick={() =>
                  setAction({
                    record: selectedRecord,
                    run: reverseProductionException,
                    success: '未使用的超领额度已撤销',
                    targetExecutionStatus: 'REVERSED',
                    actorField: 'reversed_by',
                    reasonField: 'reverse_reason',
                  })
                }
              >
                撤销额度
              </Button>
            </BusinessActionTooltip>
          ) : null}
          <ExceptionProcessRecoveryButton
            canRecover={canRecoverProcess}
            disabled={!selectedRecord || busy}
            disabledReason={selectedRecord ? '当前操作完成后可核对异常流程' : '请先选择一条生产异常处置申请'}
            loadProcess={() =>
              getProductionExceptionApprovalProcess({
                ...(customerKey ? { customer_key: customerKey } : {}),
                production_exception_id: selectedRecord.id,
              })
            }
            onRecovered={() => load()}
          />
        </SelectionActionBar>
      </BusinessOperationPanel>
      <BusinessDataTable
        interactionBlocked={listLoading || loading}
        rowKey="id"
        loading={listLoading}
        columns={tableColumns}
        taskDetailColumns={detailColumns}
        dataSource={rows}
        rowSelection={{
            type: 'radio',
            selectedRowKeys: selectedID ? [selectedID] : [],
            onChange: (keys) => setSelectedID(keys[0] || null),
          }}
        onRow={(record) => ({
            onClick: () => setSelectedID(record.id),
          })}
        onOpenRecord={(record) => { setSelectedID(record.id); setDetailID(record.id) }}
        rowClassName={(record) =>
            record.id === selectedID ? 'ant-table-row-selected' : ''
          }
        pagination={
            hasExactContext
              ? false
              : createBusinessTablePagination({
                  pagination,
                  total,
                  onChange: (current, pageSize) => {
                    setSelectedID(null)
                    setPagination({ current, pageSize })
                  },
                })
          }
        scroll={{ x: 960 }}
        emptyDescription={listFailed ? '处置申请读取失败，请刷新重试' : (
          <BusinessLineageEmptyState
            pageKey="production-progress"
            viewKey="exceptions"
            filtered={Boolean(hasListFilters || activeFilterCount)}
            onClear={() => { clearFilters(); setHandlingStatus(''); setKeyword('') }}
          >暂无生产异常处置申请
          </BusinessLineageEmptyState>
        )}
      />
      {columnOrderModal}
      <ProductionRecordDrawer
        documentType="production_exception_decision"
        open={Boolean(detailRecord)}
        onClose={() => setDetailID(null)}
        title="生产异常详情"
        record={detailRecord}
        summary={productionExceptionSummary(detailRecord || {})}
        columns={detailColumns}
        actions={detailID === selectedID && actionAvailability.execute.visible ? (
          <Button type="primary" disabled={actionAvailability.execute.disabled} onClick={beginExecution}>确认执行</Button>
        ) : null}
      />
      <BusinessFormModal
        taskInline
        size="confirm"
        title="确认生产异常处置"
        dirty={reason.length > 0}
        open={Boolean(action)}
        confirmLoading={loading}
        maskClosable={!loading}
        okText="确认办理"
        cancelText="返回"
        onCancel={() => {
          if (!loading) {
            setAction(null)
          }
        }}
        form={reasonForm}
        onOk={async () => submit(await reasonForm.validateFields())}
      >
        <div className="erp-production-exception-context">
          <strong>{action?.record?.decision_no || '异常申请待核对'} · {TYPE_LABELS[action?.record?.decision_type] || '生产异常'}</strong>
          {action?.record ? renderExceptionSource(action.record, { showPhoto: true }) : null}
          <p>{productionExceptionSummary(action?.record || {}).next}</p>
          {action?.kind === 'execute' && action.record.approved_quantity != null ? <p>批准数量：{action.record.approved_quantity} {action.record.source_identity?.unit_name?.trim() || '待核对'}</p> : null}
          {action?.record?.decision_reason ? <p>审批意见：{action.record.decision_reason}</p> : null}
          {action && (
            <BusinessForm form={reasonForm} layout="vertical" preserve={false} scrollToFirstError={{ focus: true }} onFinish={submit}>
              <Form.Item name="reason" label={reasonLabel} rules={[{ required: true, whitespace: true, message: `请填写${reasonLabel}` }]}>
                <Input.TextArea disabled={loading} aria-label={reasonLabel} rows={3} maxLength={255} showCount placeholder={`请填写${reasonLabel}`} />
              </Form.Item>
            </BusinessForm>
          )}
        </div>
      </BusinessFormModal>
    </>
  )
}
