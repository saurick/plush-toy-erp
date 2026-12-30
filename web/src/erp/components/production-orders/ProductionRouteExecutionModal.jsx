import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Radio,
  Space,
  Spin,
  Steps,
  Tag,
  Typography,
} from 'antd'

import { BranchesOutlined, ReloadOutlined } from '@ant-design/icons'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import Select from '@/common/components/select/AppSelect'
import useBusinessNavigate from '../../hooks/useBusinessNavigate.js'
import { BUSINESS_ROUTE_PATHS } from '../../utils/masterDataOrderView.mjs'
import { routeWithQuery } from '../../utils/routeQuery.mjs'
import useCreatedDocumentNotice from '../business-list/useCreatedDocumentNotice.jsx'
import useWorkflowTaskBusinessResult from '../../hooks/useWorkflowTaskBusinessResult.js'
import { workflowTaskReturnNavigation } from '../../utils/workflowTaskNavigation.mjs'
import { productionTaskWipAction } from '../../utils/productionTaskHandling.mjs'
import { ProductionWIPStatus } from '../../../common/consts/statuses.generated.mjs'
import { unitQuantityRuleFromOptions } from '../../utils/unitQuantity.mjs'
import useQuantityUnits from '../../hooks/useQuantityUnits.mjs'
import Table from '@/common/components/table/AppTable'
import ProductIdentity from '../master-data/ProductIdentity.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import ProductionOutsourcingPrepareModal from './ProductionOutsourcingPrepareModal.jsx'

import { message, useModal } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'

import {
  getProductionWip,
} from '../../api/productionWipApi.mjs'
import {
  PRODUCTION_WIP_ACTION,
  PRODUCTION_WIP_EXECUTION_MODE,
  PRODUCTION_WIP_EXECUTION_MODE_META,
  PRODUCTION_WIP_FLOW_TYPE,
  PRODUCTION_WIP_QUANTITY_MAX_LENGTH,
  PRODUCTION_WIP_ROUTE_CODE,
  buildProductionWipFabricContractOptions,
  buildProductionWipOutsourcingCandidateOptions,
  compareProductionWipQuantity,
  currentProductionWipOperation,
  isProductionBatchActionEntry,
  nextProductionWipOperation,
  normalizeProductionWipQuantity,
  positiveSafeInteger,
  productionWipBatchForOperation,
  productionWipBatchLabel,
  productionWipBatchNumber,
  productionWipBatchLineageMeta,
  productionWipCompletionEligibility,
  productionWipFabricMaterialRequirements,
  productionWipOperationDisplayLabel as productionWipOperationLabel,
  productionWipOperationsForBatch,
  productionWipActionRelevant,
  productionWipOrderItem,
  productionWipOutputLabel,
  productionWipPackagingConfirmationForBatch,
  productionWipPackagingReceiptChoices,
  productionWipTransferRemainingQuantity,
  productionWipQualitySummary,
  productionWipStatusMeta,
} from '../../utils/productionWipModel.mjs'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import useProductionRouteSubmission from './useProductionRouteSubmission.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'
import {
  actionButtonEnabled,
  canRunProductionRouteAction,
  operationStepStatus,
  packagingConfirmationText,
  qualityGateText,
  resolveProductionRouteReadOnly,
} from './productionRouteExecutionModel.mjs'
import useProductionOutsourcingSources from './useProductionOutsourcingSources.mjs'

const { Text, Title } = Typography

const ACTION_SUCCESS_TEXT = Object.freeze({
  [PRODUCTION_WIP_ACTION.SPLIT_BATCH]: '在制批次已拆分',
  [PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION]: '加工安排已保存',
  [PRODUCTION_WIP_ACTION.CANCEL_BATCH]: '在制批次已取消',
  [PRODUCTION_WIP_ACTION.START_OPERATION]: '当前工序已开始',
  [PRODUCTION_WIP_ACTION.COMPLETE_OPERATION]: '本厂完工已登记',
  [PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN]: '外发回仓已登记',
  [PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION]: '已转入下道工序',
  [PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL]: '包材要求已确认',
})

const ACTION_TITLE = Object.freeze({
  [PRODUCTION_WIP_ACTION.SPLIT_BATCH]: '拆分在制批次',
  [PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION]: '安排本厂或外发加工',
  [PRODUCTION_WIP_ACTION.CANCEL_BATCH]: '取消在制批次',
  [PRODUCTION_WIP_ACTION.START_OPERATION]: '开始当前工序',
  [PRODUCTION_WIP_ACTION.COMPLETE_OPERATION]: '登记本厂完工',
  [PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN]: '登记外发回仓',
  [PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION]: '转入下道工序',
  [PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL]: '确认包材要求',
})
const PACKAGING_ASSIGNMENT_LABEL = '安排查货包装'

export default function ProductionRouteExecutionModal({
  open,
  productionOrder,
  assignmentOnly = false,
  originReworkFactID = null,
  canAssign = false,
  canExecute = false,
  canReceiveReturn = false,
  canCreateCompletion = false,
  completionLoading = false,
  canWarehousePackaging = false,
  canIssueCutting = false,
  initialBatchID = null,
  initialItemID = null,
  initialAction = '',
  initialFinishedGoodsReceiptID = null,
  onReturnToExecution,
  canConfirmPackaging = false,
  canReadOutsourcingContracts = false,
  onCancel,
  onChanged,
  onCreateCompletion,
}) {
  const outlet = useBusinessPageContext()
  const taskNavigation = outlet?.workflowTaskNavigation
  const sourceTask = outlet?.taskBusiness?.task
  const handling = useMemo(() => taskNavigation?.productionHandling ||
    (sourceTask && ['production_wip_batch', 'production_packaging_confirmation'].includes(sourceTask.source_type)
      ? { taskID: sourceTask.id, group: sourceTask.task_group, sourceID: sourceTask.source_id, sourceType: sourceTask.source_type } : null), [taskNavigation?.productionHandling, sourceTask])
  const packagingConfirmationOnly = handling?.sourceType === 'production_packaging_confirmation'
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const navigate = useBusinessNavigate()
  const modal = useModal()
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const directEntryRef = useRef('')
  const [actionForm] = Form.useForm()
  const quantityUnitOptions = useQuantityUnits(open)
  const [aggregate, setAggregate] = useState(null)
  const [selectedBatchID, setSelectedBatchID] = useState(null)
  const [activeAction, setActiveAction] = useState('')
  const [prepareOutsourcingOpen, setPrepareOutsourcingOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const { saving, submit, resetSubmission } = useProductionRouteSubmission()
  const [entrySaved, setEntrySaved] = useState(false)
  const [loadError, setLoadError] = useState('')
  const requestSequenceRef = useRef(0)
  const loadedRequestSequenceRef = useRef(0)
  const executionMode = Form.useWatch('execution_mode', actionForm)
  const selectedFabricRequirementIDs = Form.useWatch(
    'fabric_requirement_ids',
    actionForm
  )
  const selectedOutsourcingItemID = Form.useWatch(
    'outsourcing_order_item_id',
    actionForm
  )
  const selectedFabricContractID = Form.useWatch(
    'fabric_contract_order_id',
    actionForm
  )
  const orderID = Number(productionOrder?.id || 0)
  const hasProcessEntry = !handling && isProductionBatchActionEntry(initialBatchID, initialAction)
  const focusedEntry = Boolean(handling || hasProcessEntry)
  const authoritativeOrder = aggregate?.productionOrder || productionOrder
  const orderStatus = String(authoritativeOrder?.status || '')
    .trim()
    .toUpperCase()
  const batchScopeEnabled = originReworkFactID !== null
  const readOnly = resolveProductionRouteReadOnly({
    taskReadOnly: outlet?.taskBusiness?.readOnly === true,
    assignmentOnly,
    canAssign,
    canExecute,
    canReceiveReturn,
    canCreateCompletion,
    canWarehousePackaging,
    canIssueCutting,
    canConfirmPackaging,
  })
  const scopedReworkFactID = Number(originReworkFactID || 0)
  const {
    abortOutsourcingSources,
    loadOutsourcingSources,
    outsourcingLoadError,
    outsourcingLoadState,
    outsourcingSources,
    resetOutsourcingSources,
  } = useProductionOutsourcingSources(canReadOutsourcingContracts)

  const loadCurrentRoute = useCallback(
    async ({ signal } = {}) => {
      if (!positiveSafeInteger(orderID)) return
      const requestSequence = requestSequenceRef.current + 1
      requestSequenceRef.current = requestSequence
      setLoading(true)
      setLoadError('')
      try {
        const nextAggregate = await getProductionWip(orderID, { signal })
        if (requestSequenceRef.current !== requestSequence) return
        loadedRequestSequenceRef.current = requestSequence
        setAggregate(nextAggregate)
      } catch (error) {
        if (
          isRpcAbortError(error) ||
          requestSequenceRef.current !== requestSequence
        ) {
          return
        }
        setLoadError(getActionErrorMessage(error, '加载生产工序'))
      } finally {
        if (requestSequenceRef.current === requestSequence) setLoading(false)
      }
    },
    [orderID]
  )

  useEffect(() => {
    resetSubmission()
    if (!open || !positiveSafeInteger(orderID)) return undefined
    const controller = new AbortController()
    setAggregate(null)
    setSelectedBatchID(initialBatchID)
    setActiveAction('')
    setDirty(false)
    setEntrySaved(false)
    directEntryRef.current = ''
    resetOutsourcingSources()
    setPrepareOutsourcingOpen(false)
    actionForm.resetFields()
    loadCurrentRoute({ signal: controller.signal })
    return () => {
      requestSequenceRef.current += 1
      controller.abort()
      abortOutsourcingSources()
    }
    // Opening a different order is a new source context; stale form values and
    // route responses must not cross that boundary.
  }, [
    actionForm,
    loadCurrentRoute,
    open,
    orderID,
    initialBatchID,
    initialItemID,
    initialFinishedGoodsReceiptID,
    abortOutsourcingSources,
    resetOutsourcingSources,
    resetSubmission,
  ])

  const displayedBatches = useMemo(() => {
    const allBatches = Array.isArray(aggregate?.batches) ? aggregate.batches : []
    const batches = handling?.sourceType === 'production_wip_batch'
      ? allBatches.filter((batch) => Number(batch.id) === handling.sourceID)
      : packagingConfirmationOnly
        ? allBatches.filter((batch) => Number(batch.production_order_item_id) === Number(initialItemID))
        : hasProcessEntry ? allBatches.filter((batch) => Number(batch.id) === Number(initialBatchID)) : allBatches
    if (!batchScopeEnabled) return batches
    if (!positiveSafeInteger(scopedReworkFactID)) return []
    return batches.filter(
      (batch) => batch.origin_rework_fact_id === scopedReworkFactID
    )
  }, [aggregate, batchScopeEnabled, scopedReworkFactID, handling, packagingConfirmationOnly, initialItemID, hasProcessEntry, initialBatchID])
  const scopedBatchMissing = Boolean(
    aggregate?.initialized && batchScopeEnabled && displayedBatches.length === 0
  )

  useEffect(() => {
    if (selectedBatchID === undefined) return
    if (displayedBatches.length === 0) {
      setSelectedBatchID(null)
      return
    }
    if (!displayedBatches.some((batch) => batch.id === selectedBatchID)) {
      const selectableBatches =
        orderStatus === 'CLOSED'
          ? displayedBatches.filter((batch) =>
              positiveSafeInteger(batch.origin_rework_fact_id)
            )
          : displayedBatches
      const linkedBatch =
        selectableBatches.find(
          (batch) => Number(batch.id) === Number(initialBatchID)
        ) ||
        selectableBatches.find(
          (batch) =>
            Number(batch.production_order_item_id) === Number(initialItemID)
        )
      const preferredBatch = [...selectableBatches]
        .reverse()
        .find((batch) =>
          [
            ProductionWIPStatus.PLANNED,
            ProductionWIPStatus.IN_PROGRESS,
            ProductionWIPStatus.OUTSOURCED,
            ProductionWIPStatus.WAITING_QUALITY,
            ProductionWIPStatus.REJECTED,
          ].includes(batch.status)
        )
      setSelectedBatchID(
        linkedBatch?.id ||
          preferredBatch?.id ||
          selectableBatches.at(-1)?.id ||
          null
      )
    }
  }, [
    displayedBatches,
    orderStatus,
    selectedBatchID,
    initialBatchID,
    initialItemID,
  ])

  const selectedBatch = useMemo(
    () =>
      displayedBatches.find((batch) => batch.id === selectedBatchID) || null,
    [displayedBatches, selectedBatchID]
  )
  const currentOperation = useMemo(
    () => currentProductionWipOperation(aggregate, selectedBatch),
    [aggregate, selectedBatch]
  )
  const selectedOrderItem = useMemo(
    () => productionWipOrderItem(aggregate, selectedBatch),
    [aggregate, selectedBatch]
  )
  const selectedPackagingConfirmation = useMemo(
    () => productionWipPackagingConfirmationForBatch(aggregate, selectedBatch),
    [aggregate, selectedBatch]
  )
  const canReceiveFinishedGoods = Boolean(
    !readOnly && !assignmentOnly &&
      (!handling || (handling.group === 'handoff_production_completion' && !taskNavigation.businessReceipt)) &&
      canCreateCompletion &&
      onCreateCompletion &&
      selectedBatch &&
      selectedOrderItem &&
      productionWipCompletionEligibility(aggregate, selectedOrderItem, {
        orderStatus,
        productionWipBatchID: selectedBatch.id,
      }).eligible
  )
  const nextOperation = useMemo(() => {
    const candidate = nextProductionWipOperation(aggregate, selectedBatch)
    if (!candidate) return null
    return compareProductionWipQuantity(productionWipTransferRemainingQuantity(aggregate, selectedBatch, candidate), '0') > 0 ? candidate : null
  }, [aggregate, selectedBatch])
  const canRunAction = useCallback(
    (action) =>
      canRunProductionRouteAction({
        action,
        assignmentOnly,
        readOnly,
        currentOperation,
        canWarehousePackaging,
        canIssueCutting,
        canAssign,
        canConfirmPackaging,
        canExecute,
        canReceiveReturn,
      }),
    [
      assignmentOnly,
      readOnly,
      currentOperation,
      canWarehousePackaging,
      canIssueCutting,
      canAssign,
      canConfirmPackaging,
      canExecute,
      canReceiveReturn,
    ]
  )

  const visibleOperations = useMemo(
    () => productionWipOperationsForBatch(aggregate, selectedBatch),
    [aggregate, selectedBatch]
  )
  const isNormalFabricBatch =
    currentOperation?.operation_code === 'FABRIC_PROCESSING' &&
    [PRODUCTION_WIP_FLOW_TYPE.NORMAL, PRODUCTION_WIP_FLOW_TYPE.REMAKE].includes(selectedBatch?.flow_type)
  const availableFabricRequirements = useMemo(
    () => productionWipFabricMaterialRequirements(aggregate, selectedBatch),
    [aggregate, selectedBatch]
  )
  const fabricMaterialRequirements = useMemo(
    () =>
      availableFabricRequirements.filter((item) =>
        selectedFabricRequirementIDs?.includes(item.id)
      ),
    [availableFabricRequirements, selectedFabricRequirementIDs]
  )
  const fabricContractOptions = useMemo(
    () =>
      buildProductionWipFabricContractOptions(outsourcingSources, {
        requirements: fabricMaterialRequirements,
        operation: currentOperation,
        batch: selectedBatch,
      }),
    [currentOperation, fabricMaterialRequirements, outsourcingSources, selectedBatch]
  )
  const selectedFabricContract = useMemo(
    () =>
      fabricContractOptions.find(
        (option) => option.value === selectedFabricContractID
      ) || null,
    [fabricContractOptions, selectedFabricContractID]
  )
  const normalizedOutsourcingItemOptions = useMemo(
    () =>
      buildProductionWipOutsourcingCandidateOptions(outsourcingSources, {
        productionOrderItem: selectedOrderItem,
        operation: currentOperation,
        batch: selectedBatch,
      }),
    [currentOperation, outsourcingSources, selectedBatch, selectedOrderItem]
  )
  const selectedOutsourcingOption = useMemo(
    () =>
      normalizedOutsourcingItemOptions.find(
        (option) => option.value === selectedOutsourcingItemID
      ) || null,
    [normalizedOutsourcingItemOptions, selectedOutsourcingItemID]
  )
  const executionModeOptions = useMemo(() => {
    const options = []
    if (currentOperation?.inhouse_allowed) {
      options.push({
        label: '本厂生产',
        value: PRODUCTION_WIP_EXECUTION_MODE.IN_HOUSE,
      })
    }
    if (currentOperation?.outsourcing_allowed) {
      options.push({
        label: '外发加工',
        value: PRODUCTION_WIP_EXECUTION_MODE.OUTSOURCED,
        disabled: !canReadOutsourcingContracts,
      })
    }
    return options
  }, [canReadOutsourcingContracts, currentOperation])

  const activeActionTitle = currentOperation?.operation_code === 'PACKAGING'
    ? ({ [PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION]: PACKAGING_ASSIGNMENT_LABEL, [PRODUCTION_WIP_ACTION.START_OPERATION]: '查货完成，开始包装', [PRODUCTION_WIP_ACTION.COMPLETE_OPERATION]: '确认包装完成' }[activeAction] || ACTION_TITLE[activeAction])
    : activeAction === PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION && nextOperation?.operation_code === 'PACKAGING' ? PACKAGING_ASSIGNMENT_LABEL : ACTION_TITLE[activeAction]
  const activeActionSuccess = currentOperation?.operation_code === 'PACKAGING' && activeAction === PRODUCTION_WIP_ACTION.COMPLETE_OPERATION ? '包装已完成，库存不重复入库' : ACTION_SUCCESS_TEXT[activeAction]

  const selectAction = async (action) => {
    if (dirtyRef.current && !(await confirmLeave())) return
    if (
      !actionButtonEnabled(
        action,
        selectedBatch,
        currentOperation,
        nextOperation,
        selectedPackagingConfirmation,
        canRunAction(action),
        authoritativeOrder
      )
    ) {
      message.warning(
        orderStatus === 'CLOSED'
          ? '已关闭订单只能继续办理成品返工补制批次'
          : '当前批次状态已变化，暂不能办理该操作'
      )
      return
    }
    const receiptScopedTransfer = initialFinishedGoodsReceiptID && action === PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION && nextOperation?.operation_code === 'PACKAGING'
    const focusedReceipt = receiptScopedTransfer ? productionWipPackagingReceiptChoices(aggregate, selectedBatch).find((receipt) => Number(receipt.id) === Number(initialFinishedGoodsReceiptID)) : null
    if (receiptScopedTransfer && !focusedReceipt) {
      message.warning('当前成品入库记录已无可包装数量，请返回刷新后核对')
      return
    }
    resetSubmission()
    setDirty(false)
    actionForm.resetFields()
    const selectedExecutionMode = executionModeOptions.some(
      (option) =>
        !option.disabled && option.value === selectedBatch?.execution_mode
    )
      ? selectedBatch.execution_mode
      : executionModeOptions.find((option) => !option.disabled)?.value
    actionForm.setFieldsValue({
      quantity: action === PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION
        ? focusedReceipt?.remaining_quantity || productionWipTransferRemainingQuantity(aggregate, selectedBatch, nextOperation)
        : undefined,
      finished_goods_receipt_id: focusedReceipt?.id,
      execution_mode: selectedExecutionMode,
      outsourcing_order_item_id: undefined,
      fabric_contract_order_id: undefined,
      fabric_outsourcing_item_ids: {},
      target_operation_id: undefined,
      reason: '',
      packaging_version_snapshot:
        selectedPackagingConfirmation?.packaging_version_snapshot || '',
      note: selectedPackagingConfirmation?.note || '',
    })
    setActiveAction(action)
    if (selectedExecutionMode === PRODUCTION_WIP_EXECUTION_MODE.OUTSOURCED) {
      loadOutsourcingSources()
    }
  }

  const directAction = handling
    ? productionTaskWipAction(handling, selectedBatch)
    : Object.values(PRODUCTION_WIP_ACTION).includes(initialAction) ? initialAction : ''
  const directEntry = useRef(null)
  directEntry.current = () => {
    if (handling?.group === 'handoff_production_completion' || (!handling && initialAction === 'completion')) {
      if (canReceiveFinishedGoods) onCreateCompletion(selectedBatch)
      return
    }
    if (directAction && actionButtonEnabled(directAction, selectedBatch, currentOperation, nextOperation, selectedPackagingConfirmation, canRunAction(directAction), authoritativeOrder)) selectAction(directAction)
  }
  useEffect(() => {
    // A reopened dialog must wait for its own read before selecting the direct action.
    if (!open || loading || loadedRequestSequenceRef.current !== requestSequenceRef.current || !aggregate || !selectedBatch || (!handling && (!initialAction || Number(selectedBatch.id) !== Number(initialBatchID))) || taskNavigation?.businessReceipt) return
    const key = `${handling?.taskID || `process:${initialAction}`}:${selectedBatch.id}`
    if (directEntryRef.current === key) return
    directEntryRef.current = key
    directEntry.current?.()
  }, [open, loading, aggregate, selectedBatch, handling, initialAction, initialBatchID, taskNavigation?.businessReceipt])

  const confirmLeave = useCallback(({ overlay } = {}) => {
    if (saving) return Promise.resolve(false)
    if (!dirtyRef.current) return Promise.resolve(true)
    return new Promise((resolve) => modal.confirm({
      maskClosable: true,
      getContainer: overlay === 'workspace' ? () => globalThis.document.body : undefined,
      title: '离开当前办理？',
      content: '尚未保存的填写内容将丢失。',
      okText: '离开',
cancelText: '继续填写',
      onOk: () => resolve(true),
onCancel: () => resolve(false),
    }))
  }, [modal, saving])
  const [outsourcingNotice, showOutsourcing] = useCreatedDocumentNotice(
    open && selectedBatch?.id, canReadOutsourcingContracts
  )
  // 页面守卫覆盖路由、刷新和关闭，弹窗仅在没有页面守卫的容器中接管离开确认。
  const registerLeave = outlet?.registerPageLeaveGuard
  useEffect(() => {
    if (!open) return undefined
    return registerLeave?.(confirmLeave)
  }, [open, registerLeave, confirmLeave])
  const close = async () => { if (await confirmLeave()) onCancel?.() }
  const returnToTask = () => {
    const target = workflowTaskReturnNavigation(taskNavigation, window.history.state?.idx)
    navigate(target.to, target.options)
  }

  const submitAction = async () => {
    if (!activeAction || !selectedBatch || !currentOperation) return
    if (!canRunAction(activeAction)) {
      message.warning('当前岗位没有办理该工序的权限')
      setActiveAction('')
      return
    }
    if (
      !actionButtonEnabled(
        activeAction,
        selectedBatch,
        currentOperation,
        nextOperation,
        selectedPackagingConfirmation,
        true,
        authoritativeOrder
      )
    ) {
      message.warning('当前订单或批次状态已变化，请重新选择后办理')
      setActiveAction('')
      actionForm.resetFields()
      return
    }
    const nextAggregate = await submit({
      form: actionForm,
      title: activeActionTitle,
      context: {
        action: activeAction,
        orderID,
        batch: selectedBatch,
        nextOperation,
        packagingConfirmation: selectedPackagingConfirmation,
        isNormalFabricBatch,
        materialRequirements: fabricMaterialRequirements,
      },
    })
    if (!nextAggregate) return
    setAggregate(nextAggregate)
    setActiveAction('')
    setDirty(false)
    actionForm.resetFields()
    setEntrySaved(true)
    message.success(activeActionSuccess)
    const confirmedRecord = activeAction === PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL
      ? nextAggregate.packagingConfirmations.find((item) => item.id === selectedPackagingConfirmation?.id)
      : nextAggregate.batches.find((item) => item.id === selectedBatch.id)
    const receiptRecord = confirmedRecord
      ? { ...confirmedRecord, order_no: nextAggregate.productionOrder.order_no }
      : nextAggregate.productionOrder
    onChanged?.(nextAggregate)
    try {
      await reportBusinessResult(activeActionSuccess, receiptRecord)
    } catch {
      message.warning('工序已办理，任务回执暂未更新，请刷新任务核对')
    }
  }

  const currentStatusMeta = productionWipStatusMeta(selectedBatch?.status)
  const completionAction =
    selectedBatch?.execution_mode === PRODUCTION_WIP_EXECUTION_MODE.OUTSOURCED
      ? PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN
      : PRODUCTION_WIP_ACTION.COMPLETE_OPERATION
  const actionVisible = (action) =>
    (!handling || (!taskNavigation.businessReceipt && action === directAction)) &&
    canRunAction(action) &&
    productionWipActionRelevant({
      action,
      order: authoritativeOrder,
      batch: selectedBatch,
      operation: currentOperation,
      nextOperation,
      packagingConfirmation: selectedPackagingConfirmation,
    })
  const batchColumns = [
    {
      align: 'left',
      title: '在制批次',
      key: 'batch',
      width: 300,
      render: (_, batch) => {
        const lineage = productionWipBatchLineageMeta(batch)
        return (
          <Space size={4} wrap>
            <BusinessCopyField label="在制批次号" value={productionWipBatchNumber(batch)}>
              {productionWipBatchLabel(
                batch,
                productionWipOrderItem(aggregate, batch)
              )}
            </BusinessCopyField>
            {lineage ? <Tag color={lineage.color}>{lineage.label}</Tag> : null}
          </Space>
        )
      },
    },
    {
      align: 'right',
      title: '数量',
      key: 'quantity',
      width: 130,
      render: (_, batch) => {
        const item = productionWipOrderItem(aggregate, batch)
        return `${batch.quantity}${item?.unit_name_snapshot ? ` ${item.unit_name_snapshot}` : ''}`
      },
    },
    {
      title: '生产安排',
      dataIndex: 'execution_mode',
      width: 130,
      render: (value) =>
        value ? (
          <Tag color={PRODUCTION_WIP_EXECUTION_MODE_META[value]?.color}>
            {PRODUCTION_WIP_EXECUTION_MODE_META[value]?.label || '安排待核对'}
          </Tag>
        ) : (
          '待安排'
        ),
    },
    {
      title: '当前工序',
      key: 'current_operation',
      width: 160,
      render: (_, batch) =>
        productionWipOperationLabel(
          currentProductionWipOperation(aggregate, batch)
        ),
    },
    {
      title: '质量关口',
      key: 'quality_gate',
      width: 260,
      render: (_, batch) => productionWipQualitySummary(aggregate, batch),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 120,
      render: (value) => {
        const meta = productionWipStatusMeta(value)
        return <Tag color={meta.color}>{meta.label}</Tag>
      },
    },
  ]

  const actionPanel = activeAction ? (
    <Card
      size="small"
      title={
        activeAction === PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION &&
        isNormalFabricBatch
          ? '安排布料整单外发'
          : activeActionTitle
      }
    >
      <BusinessForm name="production-route-execution-action" form={actionForm} layout="vertical" disabled={saving} onValuesChange={() => setDirty(true)}>
        {activeAction === PRODUCTION_WIP_ACTION.SPLIT_BATCH ? (
          <Form.Item
            name="quantity"
            label="拆出数量"
            extra={`当前批次数量：${selectedBatch?.quantity || '-'}`}
            rules={[
              unitQuantityRuleFromOptions(
                quantityUnitOptions,
                selectedOrderItem?.unit_id
              ),
              { required: true, message: '请填写拆出数量' },
              {
                validator: async (_, value) => {
                  try {
                    if (
                      compareProductionWipQuantity(
                        value,
                        selectedBatch?.quantity
                      ) >= 0
                    ) {
                      throw new Error('拆分数量必须小于当前批次数量')
                    }
                  } catch (error) {
                    throw new Error(error?.message || '拆分数量必须大于 0')
                  }
                },
              },
            ]}
          >
            <Input
              inputMode="decimal"
              maxLength={PRODUCTION_WIP_QUANTITY_MAX_LENGTH}
              placeholder="填写要独立安排的数量"
            />
          </Form.Item>
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION ? (
          <>
            <Form.Item
              name="execution_mode"
              label="加工方式"
              rules={[{ required: true, message: '请选择加工方式' }]}
            >
              <Radio.Group
                options={executionModeOptions}
                onChange={(event) => {
                  if (
                    event.target.value ===
                    PRODUCTION_WIP_EXECUTION_MODE.OUTSOURCED
                  ) {
                    loadOutsourcingSources()
                  }
                }}
              />
            </Form.Item>
            {currentOperation?.outsourcing_allowed &&
            !canReadOutsourcingContracts ? (
              <Alert
                showIcon
                type="warning"
                message="当前岗位或客户配置未开放加工合同查看，暂不能安排外发。"
              />
            ) : null}
            {executionMode === PRODUCTION_WIP_EXECUTION_MODE.OUTSOURCED ? (
              <>
                {isNormalFabricBatch ? (
                  <Form.Item
                    name="fabric_requirement_ids"
                    label="本次外发的材料"
                    rules={[
                      { required: true, message: '请选择本次外发的材料' },
                    ]}
                  >
                    <Select
                      placeholder="请选择本次外发的材料"
                      mode="multiple"
                      optionFilterProp="label"
                      options={availableFabricRequirements.map((item) => ({
                        value: item.id,
                        label: `${item.material_name_snapshot || item.material_code_snapshot} / ${item.planned_quantity} ${item.unit_name_snapshot || ''}`,
                      }))}
                      onChange={() =>
                        actionForm.setFieldsValue({
                          fabric_contract_order_id: undefined,
                          fabric_contract_items: {},
                        })
                      }
                    />
                  </Form.Item>
                ) : null}
                {outsourcingNotice}
                {canAssign && canReadOutsourcingContracts ? (
                  <Button
                    className="erp-icon-action"
                    icon={recordActionIcons.create}
                    disabled={saving || !selectedBatch}
                    onClick={() => setPrepareOutsourcingOpen(true)}
                  >
                    按加工安排生成委外草稿
                  </Button>
                ) : null}
                {outsourcingLoadState === 'loading' ? (
                  <div className="erp-business-inline-note" role="status">
                    正在读取已确认加工合同的未关闭明细…
                  </div>
                ) : null}
                {outsourcingLoadState === 'error' ? (
                  <Alert
                    showIcon
                    type="error"
                    message={outsourcingLoadError}
                    action={
                      <Button
                        className="erp-icon-action"
                        icon={recordActionIcons.reload}
                        onClick={() => loadOutsourcingSources({ force: true })}
                      >
                        重新读取
                      </Button>
                    }
                  />
                ) : null}
                {outsourcingLoadState === 'loaded' ? (
                  isNormalFabricBatch ? (
                    <>
                      {fabricMaterialRequirements.length === 0 ? (
                        <Alert
                          showIcon
                          type="error"
                          message="请先选择本次外发的材料；其余材料按后续车缝、手工安排领用。"
                        />
                      ) : fabricContractOptions.length === 0 ? (
                        <Alert
                          showIcon
                          type="warning"
                          message={`暂无一份已确认加工合同能同时覆盖 ${fabricMaterialRequirements.length} 项布料需求。`}
                        />
                      ) : (
                        <div className="erp-business-inline-note" role="note">
                          已找到 {fabricContractOptions.length} 份可完整覆盖{' '}
                          {fabricMaterialRequirements.length}{' '}
                          项布料需求的合同，提交时会再次核对。
                        </div>
                      )}
                      <Form.Item
                        name="fabric_contract_order_id"
                        label="布料加工合同"
                        extra="全部布料须使用同一份合同；合同明细的材料、工序、单位和数量须与需求一致。"
                        preserve={false}
                        rules={[
                          { required: true, message: '请选择布料加工合同' },
                          {
                            validator: async (_, value) => {
                              if (
                                value &&
                                !fabricContractOptions.some(
                                  (option) => option.value === value
                                )
                              ) {
                                throw new Error(
                                  '所选合同已不能完整覆盖布料需求'
                                )
                              }
                            },
                          },
                        ]}
                      >
                        <Select
                          showSearch
                          options={fabricContractOptions}
                          placeholder="选择加工合同"
                          disabled={fabricContractOptions.length === 0}
                          filterOption={(input, option) =>
                            String(option?.searchText || option?.label || '')
                              .toLocaleLowerCase('zh-CN')
                              .includes(
                                String(input || '')
                                  .trim()
                                  .toLocaleLowerCase('zh-CN')
                              )
                          }
                          onChange={() => {
                            actionForm.setFieldsValue({
                              fabric_outsourcing_item_ids: {},
                            })
                          }}
                        />
                      </Form.Item>
                      {selectedFabricContract
                        ? fabricMaterialRequirements.map((requirement) => {
                            const entry =
                              selectedFabricContract.requirementOptions.find(
                                (candidate) =>
                                  candidate.requirementID === requirement.id
                              )
                            const material = [
                              requirement.material_code_snapshot,
                              requirement.material_name_snapshot,
                            ]
                              .filter(Boolean)
                              .join(' ')
                            return (
                              <Form.Item
                                key={requirement.id}
                                name={[
                                  'fabric_outsourcing_item_ids',
                                  String(requirement.id),
                                ]}
                                label={material || '布料需求'}
                                extra={`冻结需求：${requirement.planned_quantity} ${requirement.unit_name_snapshot}`}
                                preserve={false}
                                rules={[
                                  {
                                    required: true,
                                    message: '请选择对应合同材料明细',
                                  },
                                  {
                                    validator: async (_, value) => {
                                      if (
                                        value &&
                                        !entry?.options.some(
                                          (option) => option.value === value
                                        )
                                      ) {
                                        throw new Error(
                                          '所选材料明细已不再匹配'
                                        )
                                      }
                                      const selected = Object.values(
                                        actionForm.getFieldValue(
                                          'fabric_outsourcing_item_ids'
                                        ) || {}
                                      ).filter(positiveSafeInteger)
                                      if (
                                        value &&
                                        selected.filter(
                                          (itemID) => itemID === value
                                        ).length > 1
                                      ) {
                                        throw new Error(
                                          '每条合同材料明细只能对应一项冻结需求'
                                        )
                                      }
                                    },
                                  },
                                ]}
                              >
                                <Select
                                  showSearch
                                  options={entry?.options || []}
                                  placeholder="选择合同明细"
                                  filterOption={(input, option) =>
                                    String(
                                      option?.searchText || option?.label || ''
                                    )
                                      .toLocaleLowerCase('zh-CN')
                                      .includes(
                                        String(input || '')
                                          .trim()
                                          .toLocaleLowerCase('zh-CN')
                                      )
                                  }
                                />
                              </Form.Item>
                            )
                          })
                        : null}
                      <div className="erp-business-inline-note" role="note">
                        布料加工按生产明细整单外发，不在首道拆批。保存安排后，外发开工前还必须把合同对应材料发料过账。
                      </div>
                    </>
                  ) : (
                    <>
                      {normalizedOutsourcingItemOptions.length === 0 ? (
                        <Alert
                          showIcon
                          type="warning"
                          message="暂无完全匹配的加工合同明细。候选必须来自已确认合同的未关闭产品行，且产品、规格、工序、单位和数量与当前批次一致。"
                        />
                      ) : (
                        <div className="erp-business-inline-note" role="note">
                          已筛出 {normalizedOutsourcingItemOptions.length}{' '}
                          条匹配当前批次的合同明细，提交时会再次核对。
                        </div>
                      )}
                      <Form.Item
                        name="outsourcing_order_item_id"
                        label="关联加工合同明细"
                        preserve={false}
                        rules={[
                          {
                            required: true,
                            message: '请选择关联加工合同明细',
                          },
                          {
                            validator: async (_, value) => {
                              if (
                                value &&
                                !normalizedOutsourcingItemOptions.some(
                                  (option) => option.value === value
                                )
                              ) {
                                throw new Error(
                                  '所选合同明细已不再匹配，请重新选择'
                                )
                              }
                            },
                          },
                        ]}
                      >
                        <Select
                          showSearch
                          options={normalizedOutsourcingItemOptions}
                          placeholder="选择合同明细"
                          filterOption={(input, option) =>
                            String(option?.searchText || option?.label || '')
                              .toLocaleLowerCase('zh-CN')
                              .includes(
                                String(input || '')
                                  .trim()
                                  .toLocaleLowerCase('zh-CN')
                              )
                          }
                        />
                      </Form.Item>
                      {selectedOutsourcingOption ? (
                        <Text type="secondary">
                          匹配核对：{selectedOutsourcingOption.matchSummary}
                        </Text>
                      ) : null}
                    </>
                  )
                ) : null}
              </>
            ) : (
              <div className="erp-business-inline-note" role="note">
                本厂生产使用车间移交；外发加工完成返回才登记回仓。需要分开安排时，请先拆分批次。
              </div>
            )}
          </>
        ) : null}

        {[
          PRODUCTION_WIP_ACTION.COMPLETE_OPERATION,
          PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN,
        ].includes(activeAction) ? (
          <Alert
            showIcon
            type="info"
            message={
              activeAction === PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN
                ? '仓库先清点本批次实收数量，点数一致后交品质人员检验。当前按整批回货；少收、多收请先与业务及加工厂核对，不能按应收数量代填。'
                : '按当前批次登记本厂完工，系统随后生成正式质量检验；检验合格后才能转下道。'
            }
          />
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.RECEIVE_OUTSOURCING_RETURN ? (
          <Form.Item
            name="quantity"
            label="仓库实点数量"
            extra={`本批次应收 ${selectedBatch?.quantity || '—'}；请按实物清点后填写。`}
            rules={[
            { required: true, message: '请填写仓库实点数量' },
            { validator: async (_, value) => {
              if (!value) return
              if (compareProductionWipQuantity(normalizeProductionWipQuantity(value), selectedBatch.quantity) !== 0) throw new Error('实点数量与本批次不一致，请先核对，暂不能整批送检')
            } },
          ]}
          >
            <Input inputMode="decimal" maxLength={PRODUCTION_WIP_QUANTITY_MAX_LENGTH} placeholder="实物清点后填写" />
          </Form.Item>
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.START_OPERATION ? (
          <div className="erp-business-inline-note" role="note">
            开始后该批次进入当前工序，后续工序仍需按顺序办理。
          </div>
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.CANCEL_BATCH ? (
          <>
            <Alert
              showIcon
              type="warning"
              message="取消只终止当前尚未开工的批次，不会重新拆分数量，也不会撤销已经形成的发料、库存或质检记录。"
            />
            <Form.Item
              name="reason"
              label="取消原因"
              rules={[
                { required: true, whitespace: true, message: '请填写取消原因' },
              ]}
            >
              <Input.TextArea rows={3} maxLength={255} showCount />
            </Form.Item>
          </>
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION ? (
          <>
            <div className="erp-business-inline-note" role="note">
              {nextOperation?.operation_code === 'PACKAGING'
                ? '选择已入库的成品，仓库查货后办理包装。包装完成后才可发货。'
                : `移交进入${productionWipOperationLabel(nextOperation)}，可分批办理。`}
            </div>
            {nextOperation?.operation_code === 'PACKAGING' ? (
              <Form.Item name="finished_goods_receipt_id" label="成品入库单" rules={[{ required: true, message: '请选择已入库且尚有待包装数量的成品' }]}>
                <Select
                  placeholder="选择成品入库单"
                  disabled={Boolean(initialFinishedGoodsReceiptID)}
                  options={productionWipPackagingReceiptChoices(aggregate, selectedBatch).filter((receipt) => !initialFinishedGoodsReceiptID || Number(receipt.id) === Number(initialFinishedGoodsReceiptID)).map((receipt) => ({ value: receipt.id, label: `${receipt.fact_no} · 可包装 ${receipt.remaining_quantity}` }))}
                  onChange={(id) => actionForm.setFieldValue('quantity', productionWipPackagingReceiptChoices(aggregate, selectedBatch).find((receipt) => receipt.id === id)?.remaining_quantity)}
                />
              </Form.Item>
            ) : null}
            <Form.Item
              name="quantity"
              label="本次移交数量"
              rules={[
              unitQuantityRuleFromOptions(quantityUnitOptions, selectedOrderItem?.unit_id),
              { required: true, message: '请填写本次移交数量' },
              { validator: async (_, value) => {
                const remaining = nextOperation?.operation_code === 'PACKAGING'
                  ? productionWipPackagingReceiptChoices(aggregate, selectedBatch).find((receipt) => receipt.id === actionForm.getFieldValue('finished_goods_receipt_id'))?.remaining_quantity
                  : productionWipTransferRemainingQuantity(aggregate, selectedBatch, nextOperation)
                if (!remaining || compareProductionWipQuantity(value, remaining) > 0) throw new Error('不能超过当前可移交数量，请核对入库和已移交记录')
              } },
            ]}
            >
              <Input inputMode="decimal" maxLength={PRODUCTION_WIP_QUANTITY_MAX_LENGTH} />
            </Form.Item>
          </>
        ) : null}

        {activeAction === PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL ? (
          <>
            <Form.Item
              name="packaging_version_snapshot"
              label="包装版本"
              extra="填写已确认的彩盒、吊牌或包装版次"
              rules={[
                {
                  required: true,
                  whitespace: true,
                  message: '请填写已确认的包装版本',
                },
              ]}
            >
              <Input maxLength={128} placeholder="例如：彩盒 V3" />
            </Form.Item>
            <Form.Item name="note" label="确认说明">
              <BusinessTextArea
                minRows={2}
                maxLength={BusinessTextPolicy.noteMaxCharacters}
                showCount
                placeholder="填写核对说明"
              />
            </Form.Item>
          </>
        ) : null}

        {!outlet?.taskBusiness ? (
          <Space wrap>
            <Button className="erp-icon-action" icon={recordActionIcons.confirm} type="primary" aria-label="确认办理" loading={saving} onClick={submitAction}>
              确认办理
            </Button>
            <Button
              className="erp-icon-action"
              icon={recordActionIcons.back}
              disabled={saving}
              onClick={async () => {
              if (!(await confirmLeave())) return
              resetSubmission()
              actionForm.resetFields()
              setDirty(false)
              setActiveAction('')
            }}
            >
              返回工序
            </Button>
          </Space>
        ) : null}
      </BusinessForm>
    </Card>
  ) : null

  return (
    <BusinessFormModal
      taskInline
      form={actionForm}
      dirty={dirty && !registerLeave}
      open={open}
      loading={loading}
      confirmLoading={saving}
      size={focusedEntry || assignmentOnly ? 'localAction' : 'lineItems'}
      title={
        focusedEntry ? activeActionTitle || (readOnly ? '查看本次生产资料' : '生产事项办理') : assignmentOnly
          ? '安排本厂或外发加工'
          : (
            <BusinessHelpLabel
              label={readOnly
                ? orderStatus === 'CLOSED'
                  ? '查看返工工序'
                  : '查看生产工序'
                : orderStatus === 'CLOSED'
                  ? '返工工序办理'
                  : '生产工序办理'}
              description="按批次办理布料加工、缝制、手工制作和包装；质检放行后才能收仓，由仓库登记并确认，包装完成后才可发货。"
            />
          )
      }
      description={
        focusedEntry ? '核对当前批次，完成本次办理。' : assignmentOnly
          ? '只为当前返工任务关联的在制批次选择生产方式。'
          : undefined
      }
      icon={<BranchesOutlined aria-hidden="true" />}
      footer={
        <Space>
          <Button className="erp-icon-action" icon={outlet?.taskBusiness ? recordActionIcons.back : recordActionIcons.close} disabled={saving} onClick={close}>{sourceTask && handling ? '返回原任务' : outlet?.taskBusiness ? '返回办理' : '关闭'}</Button>
          {outlet?.taskBusiness && activeAction && !readOnly ? <Button className="erp-icon-action" icon={recordActionIcons.confirm} type="primary" aria-label="确认办理" loading={saving} onClick={submitAction}>确认办理</Button> : null}
          {taskNavigation?.businessReceipt ? <Button className="erp-icon-action" icon={recordActionIcons.view} type="primary" onClick={outlet?.taskBusiness?.viewResult || returnToTask}>{outlet?.taskBusiness ? '查看办理结果' : '办完返回原任务'}</Button> : null}
          {!handling && onReturnToExecution ? <Button className="erp-icon-action" icon={recordActionIcons.back} type={entrySaved ? 'primary' : 'default'} disabled={saving} onClick={async () => { if (await confirmLeave()) onReturnToExecution() }}>{entrySaved ? '办完返回生产执行' : '返回生产执行'}</Button> : null}
        </Space>
      }
      maskClosable={!saving}
      keyboard={!saving}
      onCancel={saving ? undefined : registerLeave ? close : onCancel}
      destroyOnHidden
    >
      {taskNavigation?.businessReceipt && !outlet?.taskBusiness ? <Alert type="success" showIcon message={taskNavigation.businessReceipt.message} /> : null}
      {focusedEntry ? null : assignmentOnly ? (
        <div className="erp-business-inline-note" role="note">
          保存后只更新加工安排，不会自动完成当前任务，也不会登记完工、回仓、质检或库存。
        </div>
      ) : (
        <div className="erp-business-inline-note" role="note">
          裁片 → 车缝 → 手工 → 成品质检 → 成品入库 → 查货与包装。车缝、手工可本厂或委外；质检放行后才能收仓，由仓库登记并确认，包装完成后才可发货。质量判定在“质量检验”办理。
        </div>
      )}
      {orderStatus === 'CLOSED' ? (
        <div className="erp-business-inline-note" role="note">
          当前订单已关闭；原生产批次只读，仅“成品返工补制”批次可以继续办理。成品返工如需撤销，请回到返工记录办理。
        </div>
      ) : null}
      <Descriptions
        size="small"
        column={{ xs: 1, md: 2 }}
        items={[
          {
            key: 'order',
            label: '生产订单',
            children:
              aggregate?.productionOrder?.order_no ||
              productionOrder?.order_no ||
              '生产订单待核对',
          },
          ...(!assignmentOnly
            ? [
                {
                  key: 'route',
                  label: '工序路线',
                  children: '标准毛绒生产路线',
                },
              ]
            : []),
          ...(selectedOrderItem?.product_id
            ? [
                {
                  key: 'product-image',
                  label: '产品参考',
                  children: (
                    <ProductIdentity
                      productId={selectedOrderItem.product_id}
                      name={selectedOrderItem.product_name_snapshot}
                      code={selectedOrderItem.product_code_snapshot}
                    />
                  ),
                },
              ]
            : []),
          ...(packagingConfirmationOnly && positiveSafeInteger(selectedOrderItem?.line_no)
            ? [{ key: 'line', label: '订单明细', children: `第 ${selectedOrderItem.line_no} 行` }]
            : []),
          ...(!packagingConfirmationOnly
            ? [
                {
                  key: 'batch',
                  label: '当前在制批次',
                  children: selectedBatch ? (
                    <BusinessCopyField label="在制批次号" value={productionWipBatchNumber(selectedBatch)}>
                      {productionWipBatchLabel(selectedBatch, selectedOrderItem)}
                    </BusinessCopyField>
                  ) : '尚未选择',
                },
                ...(selectedBatch?.finished_goods_receipt_id ? [{ key: 'finished-goods-receipt', label: '成品入库单', children: aggregate?.finishedGoodsReceipts?.find((receipt) => Number(receipt.id) === Number(selectedBatch.finished_goods_receipt_id))?.fact_no || '收仓来源待核对' }] : []),
              ]
            : []),
          ...(!assignmentOnly
            ? [
                {
                  key: 'packaging',
                  label: '包材要求',
                  children: packagingConfirmationText(
                    selectedPackagingConfirmation
                  ),
                },
              ]
            : []),
        ]}
      />

      {focusedEntry && !loading ? actionPanel : null}
      {loading ? (
        <div style={{ padding: 48, textAlign: 'center' }}>
          <Space direction="vertical" align="center">
            <Spin />
            <Text type="secondary">正在加载生产工序</Text>
          </Space>
        </div>
      ) : loadError ? (
        <Alert
          showIcon
          type="error"
          message={loadError}
          action={
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              onClick={() => loadCurrentRoute()}
            >
              重新加载
            </Button>
          }
        />
      ) : aggregate && !aggregate.initialized ? (
        <Empty
          description={
            aggregate.items.some(
              (item) => item.route_code === PRODUCTION_WIP_ROUTE_CODE
            )
              ? '当前生产订单的工序路线不完整'
              : '当前生产订单未启用标准工序路线'
          }
        >
          {aggregate.items.some(
            (item) => item.route_code === PRODUCTION_WIP_ROUTE_CODE
          ) ? (
            <Text type="secondary">
              标准路线只在生产订单发布时冻结；请核对工序档案的标准路线绑定，并由管理员处理这条异常订单。
            </Text>
          ) : null}
        </Empty>
      ) : scopedBatchMissing ? (
        <Empty
          description="未找到与当前返工任务一致的在制批次"
        >
          <Text type="secondary">
            请返回任务详情刷新后重试；仍无法办理时，到电脑端生产订单核对返工进度。
          </Text>
        </Empty>
      ) : aggregate?.initialized && !packagingConfirmationOnly ? (
        <Space direction="vertical" size="large" style={{ width: '100%' }}>
          <section>
            <Title level={5}>{assignmentOnly ? '返工批次' : '在制批次'}</Title>
            {assignmentOnly || focusedEntry ? (
              <Select
                aria-label={assignmentOnly ? '返工批次' : '在制批次'}
                value={selectedBatch?.id}
                style={{ width: '100%' }}
                options={displayedBatches.map((batch) => ({
                  value: batch.id,
                  label: productionWipBatchLabel(
                    batch,
                    productionWipOrderItem(aggregate, batch)
                  ),
                }))}
                onChange={async (batchID) => {
                  if (batchID === selectedBatchID || !(await confirmLeave())) return
                  setDirty(false)
                  setActiveAction('')
                  actionForm.resetFields()
                  resetSubmission()
                  setSelectedBatchID(batchID)
                }}
                placeholder={assignmentOnly ? '选择返工批次' : '选择在制批次'}
              />
            ) : (
              <Table
                size="small"
                rowKey="id"
                columns={batchColumns}
                dataSource={displayedBatches}
                pagination={false}
                scroll={{ x: 800, y: 'min(28dvh, 240px)' }}
                rowSelection={{
                  type: 'radio',
                  selectedRowKeys: selectedBatch ? [selectedBatch.id] : [],
                  onChange: async (_, rows) => {
                    if (rows[0]?.id === selectedBatchID || !(await confirmLeave())) return
                    setDirty(false)
                    setActiveAction('')
                    actionForm.resetFields()
                    resetSubmission()
                    setSelectedBatchID(rows[0]?.id || null)
                  },
                }}
                onRow={(batch) => ({
                  onClick: async (event) => {
                    if (event.target.closest('button,input,label,.ant-radio-wrapper') || batch.id === selectedBatchID || !(await confirmLeave())) return
                    setDirty(false)
                    setActiveAction('')
                    actionForm.resetFields()
                    resetSubmission()
                    setSelectedBatchID(batch.id)
                  },
                })}
              />
            )}
          </section>

          {selectedBatch ? (
            <section>
              <Space
                align="center"
                style={{ width: '100%', justifyContent: 'space-between' }}
                wrap
              >
                <div>
                  <Title level={5} style={{ marginBottom: 4 }}>
                    当前批次工序
                  </Title>
                  <Space wrap>
                    <Tag color={currentStatusMeta.color}>
                      {currentStatusMeta.label}
                    </Tag>
                    <Text type="secondary">
                      当前：{productionWipOperationLabel(currentOperation)}
                    </Text>
                  </Space>
                </div>
                <Space wrap>
                  {canReceiveFinishedGoods ? (
                    <Button
                      className="erp-icon-action"
                      icon={recordActionIcons.receive}
                      type="primary"
                      loading={completionLoading}
                      disabled={saving || loading || completionLoading}
                      onClick={() => onCreateCompletion(selectedBatch)}
                    >
                      登记成品收仓
                    </Button>
                  ) : null}
                  {(canAssign || canWarehousePackaging) ? (
                    <>
                      {actionVisible(PRODUCTION_WIP_ACTION.SPLIT_BATCH) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.route}
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              PRODUCTION_WIP_ACTION.SPLIT_BATCH,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(PRODUCTION_WIP_ACTION.SPLIT_BATCH),
                              authoritativeOrder
                            )
                          }
                          onClick={() =>
                            selectAction(PRODUCTION_WIP_ACTION.SPLIT_BATCH)
                          }
                        >
                          拆分批次
                        </Button>
                      ) : null}
                      {actionVisible(PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.route}
                          type="primary"
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION),
                              authoritativeOrder
                            )
                          }
                          onClick={() =>
                            selectAction(PRODUCTION_WIP_ACTION.ASSIGN_EXECUTION)
                          }
                        >
                          {currentOperation?.operation_code === 'PACKAGING' ? PACKAGING_ASSIGNMENT_LABEL : '安排加工'}
                        </Button>
                      ) : null}
                      {actionVisible(PRODUCTION_WIP_ACTION.CANCEL_BATCH) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.cancel}
                          danger
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              PRODUCTION_WIP_ACTION.CANCEL_BATCH,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(PRODUCTION_WIP_ACTION.CANCEL_BATCH),
                              authoritativeOrder
                            )
                          }
                          onClick={() =>
                            selectAction(PRODUCTION_WIP_ACTION.CANCEL_BATCH)
                          }
                        >
                          取消批次
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {(canExecute || canReceiveReturn || canWarehousePackaging || canIssueCutting) && !assignmentOnly ? (
                    <>
                      {actionVisible(PRODUCTION_WIP_ACTION.START_OPERATION) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.resume}
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              PRODUCTION_WIP_ACTION.START_OPERATION,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(PRODUCTION_WIP_ACTION.START_OPERATION),
                              authoritativeOrder
                            )
                          }
                          onClick={() =>
                            selectAction(PRODUCTION_WIP_ACTION.START_OPERATION)
                          }
                        >
                          {currentOperation?.operation_code === 'PACKAGING' ? '查货完成，开始包装' : currentOperation?.operation_code === 'FABRIC_PROCESSING' ? '确认外发裁片' : '开始工序'}
                        </Button>
                      ) : null}
                      {actionVisible(completionAction) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.confirm}
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              completionAction,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(completionAction),
                              authoritativeOrder
                            )
                          }
                          onClick={() => selectAction(completionAction)}
                        >
                          {currentOperation?.operation_code === 'PACKAGING' ? '完成包装' : ACTION_TITLE[completionAction]}
                        </Button>
                      ) : null}
                      {actionVisible(
                        PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION
                      ) ? (
                        <Button
                          className="erp-icon-action"
                          icon={recordActionIcons.handover}
                          type="primary"
                          disabled={
                            saving ||
                            !actionButtonEnabled(
                              PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION,
                              selectedBatch,
                              currentOperation,
                              nextOperation,
                              selectedPackagingConfirmation,
                              canRunAction(PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION),
                              authoritativeOrder
                            )
                          }
                          onClick={() =>
                            selectAction(
                              PRODUCTION_WIP_ACTION.TRANSFER_TO_NEXT_OPERATION
                            )
                          }
                        >
                          {nextOperation?.operation_code === 'PACKAGING' ? PACKAGING_ASSIGNMENT_LABEL : '移交下道工序'}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {actionVisible(
                    PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL
                  ) ? (
                    <Button
                      className="erp-icon-action"
                      icon={recordActionIcons.confirm}
                      disabled={
                        saving ||
                        !actionButtonEnabled(
                          PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL,
                          selectedBatch,
                          currentOperation,
                          nextOperation,
                          selectedPackagingConfirmation,
                          canConfirmPackaging,
                          authoritativeOrder
                        )
                      }
                      onClick={() =>
                        selectAction(
                          PRODUCTION_WIP_ACTION.CONFIRM_PACKAGING_MATERIAL
                        )
                      }
                    >
                      确认包材要求
                    </Button>
                  ) : null}
                  {selectedBatch?.status === ProductionWIPStatus.REJECTED ? <Text type="warning">检验不合格，请由业务在质检单发起异常方案，审批后继续办理。</Text> : null}
                </Space>
              </Space>
              {isNormalFabricBatch ? (
                <div className="erp-business-inline-note" role="note">
                  布料加工按当前批次外发；补料重做须使用本批次新合同重新发料。裁片检验合格后再移交缝制。
                </div>
              ) : currentOperation?.operation_code === 'FABRIC_PROCESSING' ? (
                <div className="erp-business-inline-note" role="note">
                  裁片返工按当前返工批次关联一条产品加工合同明细，不重复生成布料发料要求。
                </div>
              ) : null}
              {!assignmentOnly && !focusedEntry ? (
                <Steps
                  direction="vertical"
                  size="small"
                  current={Math.max(
                    0,
                    visibleOperations.findIndex(
                      (operation) => operation.id === currentOperation?.id
                    )
                  )}
                  items={visibleOperations.map((operation) => {
                    const operationBatch = productionWipBatchForOperation(
                      aggregate,
                      selectedBatch,
                      operation
                    )
                    const allowedModes = [
                      operation.inhouse_allowed ? '本厂' : '',
                      operation.outsourcing_allowed ? '外发' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                    return {
                      key: operation.id,
                      title: (
                        <Space wrap>
                          <span>{productionWipOperationLabel(operation)}</span>
                          <Tag color="blue">{allowedModes}</Tag>
                          {operation.required_quality_gates.length > 0 ? (
                            <Tag color="gold">需品质检验</Tag>
                          ) : null}
                          {operation.business_confirmation_code ===
                          'PACKAGING_MATERIAL' ? (
                            <Tag color="purple">需业务确认包材</Tag>
                          ) : null}
                        </Space>
                      ),
                      description: [
                        `产出：${productionWipOutputLabel(operation)}`,
                        qualityGateText(aggregate, operation, operationBatch),
                        `环节状态：${operationBatch ? productionWipStatusMeta(operationBatch.status).label : '尚未到达'}`,
                      ]
                        .filter(Boolean)
                        .join('；'),
                      status: operationStepStatus(
                        operationBatch,
                        operation,
                        currentOperation?.id
                      ),
                    }
                  })}
                  style={{ marginTop: 16 }}
                />
              ) : null}
            </section>
          ) : null}

          {!focusedEntry ? actionPanel : null}
          <ProductionOutsourcingPrepareModal
            open={prepareOutsourcingOpen}
            batch={selectedBatch}
            operation={currentOperation}
            requirements={availableFabricRequirements}
            onCancel={() => setPrepareOutsourcingOpen(false)}
            onPrepared={(result) => {
              setPrepareOutsourcingOpen(false)
              showOutsourcing({
                message: '已生成委外草稿，待核价并确认合同',
                number: result.outsourcing_order_no,
                label: '打开加工合同',
                to: routeWithQuery(BUSINESS_ROUTE_PATHS.processingContracts, {
                  outsourcing_order_id: result.outsourcing_order_id,
                }),
              })
              onChanged?.()
            }}
          />
        </Space>
      ) : null}
    </BusinessFormModal>
  )
}
