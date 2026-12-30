import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Alert, Form } from 'antd'
import useSuggestedNumber from '../hooks/useSuggestedNumber.js'
import { purchaseExports } from '../components/business-list/orderWorkbookActions.mjs'
import SupplierDraftImport from '../components/business-list/SupplierDraftImport.jsx'
import { getBusinessDocumentTitle, ORDER_TITLES } from '../config/businessModules.mjs'
import useRelatedDocumentAccess from '../hooks/useRelatedDocumentAccess.js'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import useResponsiveSwitch from '@/common/components/navigation/useResponsiveSwitch.js'
import useTaskBusinessEditor from '../hooks/useTaskBusinessEditor.js'
import useWorkflowTaskBusinessBusy from '../hooks/useWorkflowTaskBusinessBusy.js'

import { canReadReference, loadReferenceIDs } from '../utils/remoteReferences.mjs'
import { ReferenceRecordsProvider } from '../components/RemoteReferenceSelect.jsx'
import { useReferenceRecords, useReferenceHydration } from '../hooks/useReferenceRecords.js'
import useBusinessSearchParams from '../hooks/useBusinessSearchParams.js'
import OrderQueryFeedback, { failedOrderQuery, useOrderQueryScope } from '../components/business-list/OrderQueryFeedback.jsx'
import { refreshPageReads, showPageLoadError } from '../components/PageLoadFeedback.jsx'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import useCreatedDocumentNotice from '../components/business-list/useCreatedDocumentNotice.jsx'
import { useProcessSubmissionReceipt } from '../components/workflow/ProcessSubmissionReceipt.jsx'
import useWorkflowTaskBusinessResult from '../hooks/useWorkflowTaskBusinessResult.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { orderSubmissionSuccessMessage } from '../utils/orderSubmissionMessage.mjs'
import { resolveBusinessStatusCounts } from '../utils/businessStatusCounts.mjs'
import useBusinessPageState from '../hooks/useBusinessPageState.js'
import { message, useModal } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import { currentBusinessDate } from '../utils/businessDate.mjs'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import {
  BusinessDataTable,
  BusinessPageLayout,
  BusinessToolbarWorkspace,
  PageHeaderCard,
} from '../components/business-list/BusinessListLayout.jsx'
import { useBusinessColumnOrder } from '../components/business-list/BusinessListToolbarActions.jsx'
import BusinessDetailsModal from '../components/business-list/BusinessDetailsModal.jsx'
import { purchaseMaterialLineGroupKey } from '../utils/sourceDocumentLineGroupKeys.mjs'
import SourceOrderLifecycleConfirmContent from '../components/business-list/SourceOrderLifecycleConfirmContent.jsx'
import {
  createBlankPurchaseLine,
  normalizePurchaseLineFormValue,
} from '../components/purchase-orders/PurchaseOrderForm.jsx'
import PurchaseOrderEditor from '../components/purchase-orders/PurchaseOrderEditor.jsx'
import PurchaseOrderTermsModal from '../components/purchase-orders/PurchaseOrderTermsModal.jsx'
import PurchaseOrderInboundDraftModal from '../components/purchase-orders/PurchaseOrderInboundDraftModal.jsx'
import PurchaseOrderReceiptProgressModal from '../components/purchase-orders/PurchaseOrderReceiptProgressModal.jsx'
import PurchaseOrderOperationPanel from '../components/purchase-orders/PurchaseOrderOperationPanel.jsx'
import { buildPurchaseOrderColumns, buildPurchaseOrderReceiptProgressColumn } from '../components/purchase-orders/purchaseOrderColumns.jsx'
import {
  listAllContactsByOwner,
  listAllPurchaseOrderItems,
  listAllPurchaseOrders,
  listPurchaseOrders,
  getPurchaseOrder,
  listAllUnits,
  listAllWarehouses,
  savePurchaseOrderWithItems,
} from '../api/masterDataOrderApi.mjs'
import {
  buildSelectedPurchaseOrderItems,
  canCreateInboundDraftFromPurchaseOrder,
  canEditPurchaseOrderSelection,
  getSingleSelectedPurchaseOrder,
  PURCHASE_ORDER_LIFECYCLE_ACTIONS,
  PURCHASE_ORDERS_MODULE_KEY,
  selectedPurchaseOrderDisplayText,
  todayInputValue,
} from '../components/purchase-orders/purchaseOrderPageConfig.mjs'
import { usePurchaseOrderContractPrint } from '../components/purchase-orders/usePurchaseOrderContractPrint.mjs'
import { usePurchaseOrderInboundDraft } from '../components/purchase-orders/usePurchaseOrderInboundDraft.mjs'
import PurchaseFollowupPanel from '../components/business-visualizations/PurchaseFollowupPanel.jsx'
import {
  BusinessViewSurface,
  BusinessViewSwitch,
} from '../components/business-visualizations/BusinessVisualizationFrame.jsx'
import usePurchaseFollowups from '../hooks/usePurchaseFollowups.js'
import { canReadPurchaseReceiptProgress, purchaseDetailState, purchaseFollowupParams } from '../utils/purchaseFollowup.mjs'
import { withoutBlankPurchaseOrderDraftLines } from '../utils/businessLineItems.mjs'
import {
  BUSINESS_ROUTE_PATHS,
  canRunPurchaseOrderLifecycleAction,
  formatUnixDate,
  hasActionPermission,
  PURCHASE_ORDER_ITEM_STATUS_LABELS,
  SOURCE_DOCUMENT_ITEM_STATUS_TONES,
  statusText,
  unixToDateInputValue,
} from '../utils/masterDataOrderView.mjs'
import {
  buildPurchaseOrderItemParams,
  buildPurchaseOrderParams,
} from '../utils/sourceOrderParams.mjs'
import { buildPurchaseOrderItemSourceValuesFromMaterial } from '../utils/sourceOrderLineValues.mjs'
import {
  buildPurchaseOrderSupplierDefaults,
  contractPartySnapshotFromPrintTemplateDefaults,
  buildSupplierSnapshot,
  buildSupplierSnapshotWithContacts,
  SUPPLIER_CONTACT_OWNER_TYPE,
} from '../utils/sourcePartySnapshots.mjs'
import {
  commitSourceDocumentSaveResult,
  createSourceDocumentOpenEditController,
  isMutationResultUnknown,
  isResourceVersionConflict,
  openSourceDocumentEditWithAccessGate,
  selectOpenSourceDocumentItems,
  settleSourceDocumentPostSaveEffect,
} from '../utils/sourceDocumentMutation.mjs'
import {
  parseBusinessSortValue,
} from '../utils/businessTableActions.mjs'
import {
  referenceLabel,
  supplierOption,
  uniqueReferenceOptions,
  unitOption,
  warehouseOptionFromRecord,
} from '../utils/referenceSelectOptions.mjs'
import { getEffectivePrintTemplateDefaults } from '../utils/adminProfileSync.mjs'
import { searchParamPositiveInt } from '../utils/routeQuery.mjs'
import {
  clearLinkedDocumentParams,
  linkedDocumentContext,
  linkedDocumentRequestKeyword,
  relatedDocumentRoute,
} from '../utils/relatedDocumentNavigation.mjs'
import useBusinessListExport from '../hooks/useBusinessListExport.js'
import {
  DEFAULT_BUSINESS_PAGE_SIZE,
  createBusinessTablePagination,
  resolveExactRecordPage,
} from '../utils/businessPagination.mjs'
import { resolveBusinessLifecycleActions } from '../utils/businessActionAvailability.mjs'
import { requireSourceActionRecord, createSourceBusinessActionAttemptStore } from '../utils/sourceBusinessAction.mjs'
import {
  normalizeSourceOrderLifecycleReason,
  prepareSourceOrderLifecycleAttempt,
} from '../utils/sourceOrderLifecycleAction.mjs'
import { MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY } from '../utils/printWorkspace.js'
import {
  LIFECYCLE_SCOPE,
  lifecycleScopeFromSearchParams,
  lifecycleScopeIncludesStatus,
  normalizeLifecycleStatus,
  withLifecycleScopeSearchParam,
} from '../utils/lifecycleScope.mjs'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'
import { sourceActionAccess } from '../utils/sourceActionAccess.mjs'
import SourceActionAccessNotice from '../components/SourceActionAccessNotice.jsx'

export default function PurchaseOrdersPage() {
  const modal = useModal()
  const outletContext = useBusinessPageContext()
  const { sourceOnly, reportSourceReadError } = outletContext?.taskBusiness || {}
  const showProcessSubmissionReceipt = useProcessSubmissionReceipt()
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const navigate = useBusinessNavigate()
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const adminProfile = useMemo(
    () => outletContext?.adminProfile || {},
    [outletContext?.adminProfile]
  )
  const activeCustomerKey = useMemo(
    () => adminProfile?.effective_session?.customer?.key || '',
    [adminProfile]
  )
  const [form] = Form.useForm()
  const [inboundDraftForm] = Form.useForm()
  const [termsOrder, setTermsOrder] = useState(null)
  const [deliveryOrder, setDeliveryOrder] = useState(null)
  const canRead = hasActionPermission(adminProfile, PermissionCode.PURCHASE_ORDER_READ)
  const canCreate = hasActionPermission(adminProfile, PermissionCode.PURCHASE_ORDER_CREATE)
  const canUpdate = hasActionPermission(adminProfile, PermissionCode.PURCHASE_ORDER_UPDATE)
  const canReadFollowups = canRead && !outletContext?.taskBusiness
  const canReadReceiptProgress = canReadPurchaseReceiptProgress(adminProfile) && !outletContext?.taskBusiness
  const [receiptProgressOrder, setReceiptProgressOrder] = useState(null)
  const scopedFollowup = searchParams.get('view') === 'followup' && searchParams.has('sales_order_id')
  const followupSalesID = searchParamPositiveInt(searchParams, 'sales_order_id')
  const canReadScopedFollowup = canReadFollowups && Boolean(followupSalesID) && hasActionPermission(adminProfile, PermissionCode.SALES_ORDER_READ)
  const receiptSourceAccess = sourceActionAccess(adminProfile, PurchaseSourceActions.receipt)
  const canCreatePurchaseReceipt = receiptSourceAccess.allowed
  const [loading, setLoading] = useState(false)
  const [itemsLoading, setItemsLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  useWorkflowTaskBusinessBusy(saving)
  const [orders, setOrders] = useState([])
  const [total, setTotal] = useState(0)
  const [statusCounts, setStatusCounts] = useState(null)
  const [selectedRecord, setSelectedOrder] = useState(null)
  const [queryFailure, setQueryFailure] = useState(null)
  const lastQuery = useRef(null)
  const blocked = loading || Boolean(queryFailure)
  const selectedOrder = blocked ? null : selectedRecord
  const [editorRevision, setEditorRevision] = useState(0)
  const [materialImportUndo, setMaterialImportUndo] = useState(null)
  const [selectionKeys, setSelectedRowKeys] = useState([])
  const selectedRowKeys = useMemo(() => blocked ? [] : selectionKeys, [blocked, selectionKeys])
  const selectedRowKeysRef = useRef([])
  const lifecycleInFlightRef = useRef(false)
  const lifecycleAttemptsRef = useRef(createSourceBusinessActionAttemptStore())
  const [suppliers, , mergeSuppliers] = useReferenceRecords(adminProfile)
  const [materials, , mergeMaterials] = useReferenceRecords(adminProfile)
  const [units, setUnits] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [referenceDataState, setReferenceDataState] = useState('loading')
  const [inboundReferenceDataState, setInboundReferenceDataState] =
    useState('loading')
  const [keyword, setKeyword] = useBusinessPageState('keyword', '')
  const [lifecycleScope, setLifecycleScope] = useState(() =>
    lifecycleScopeFromSearchParams(searchParams)
  )
  const [savedStatus, setStatus] = useBusinessPageState('status', '')
  const status = normalizeLifecycleStatus(lifecycleScope, savedStatus, [
    'closed',
    'canceled',
  ])
  useEffect(() => {
    if (savedStatus !== status) setStatus(status)
  }, [savedStatus, setStatus, status])
  const [purposeFilter, setPurposeFilter] = useBusinessPageState('purchasePurpose', '')
  const [supplierFilter, setSupplierFilter] = useBusinessPageState(
    'supplierFilter',
    ''
  )
  const [dateFilterField, setDateFilterField] = useBusinessPageState(
    'dateFilterField',
    'purchase_date'
  )
  const [dateFilterStart, setDateFilterStart] = useBusinessPageState(
    'dateFilterStart',
    ''
  )
  const [dateFilterEnd, setDateFilterEnd] = useBusinessPageState(
    'dateFilterEnd',
    ''
  )
  const [sortValue, setSortValue] = useBusinessPageState(
    'sortValue',
    'updated_at:desc'
  )
  const [savedView, setContentView] = useBusinessPageState(
    'purchaseView',
    'list'
  )
  const routePurchaseOrderID = searchParamPositiveInt(
    searchParams,
    'purchase_order_id'
  )
  const followupRoute = searchParams.get('view') === 'followup'
  // 来源链接只临时定位订单，不能让上一次的明细筛选遮住原单或改写返回时的视图。
  const contentView = !canReadFollowups || (routePurchaseOrderID && !followupRoute)
    ? 'list'
    : followupRoute ? 'followup' : savedView
  const purchaseViewTransition = useResponsiveSwitch(contentView, searchParams.toString())
  const [savedFollowup, setSavedFollowup] = useBusinessPageState(
    'followupViewState',
    {}
  )
  const [scopedFilters, setScopedFilters] = useState(null)
  const scopeKey = `${adminProfile.id}:${followupSalesID}`
  const localFilters = scopedFilters?.key === scopeKey ? scopedFilters : {}
  const updateScopedFilters = (changes) => setScopedFilters((current) => ({ ...(current?.key === scopeKey ? current : {}), ...changes, key: scopeKey }))
  const followupViewState = purchaseDetailState(scopedFollowup ? localFilters.view || {} : savedFollowup, hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ))
  const setFollowupViewState = scopedFollowup ? (view) => updateScopedFilters({ view }) : setSavedFollowup
  const [pagination, setPagination] = useBusinessPageState('pagination', {
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })
  const [editingOrder, setEditingOrder] = useState(null)
  const [detailOrder, setDetailOrder] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const orderAttachmentRef = useRef(null)
  const linkedKeyword = linkedDocumentContext(searchParams).keyword
  const resolvedRouteKeyword =
    routePurchaseOrderID &&
    Number(selectedOrder?.id || 0) === Number(routePurchaseOrderID)
      ? String(selectedOrder?.purchase_order_no || '').trim()
      : ''
  const canOpenRelatedPath = useRelatedDocumentAccess(adminProfile, outletContext?.allowedMenuPaths)
  const supplierOptions = useMemo(
    () => uniqueReferenceOptions(suppliers, supplierOption),
    [suppliers]
  )

  const applySelectedRowKeys = useCallback((nextKeys = []) => {
    const normalizedKeys = Array.isArray(nextKeys) ? nextKeys : []
    selectedRowKeysRef.current = normalizedKeys
    setSelectedRowKeys(normalizedKeys)
  }, [])

  const beginLatestRequest = useLatestRequestCoordinator()
  const sourceDocumentOpenEditController = useMemo(
    () =>
      createSourceDocumentOpenEditController({
        beginLatestRequest,
        setLoading: setItemsLoading,
      }),
    [beginLatestRequest]
  )

  const unitOptions = useMemo(
    () => uniqueReferenceOptions(units, unitOption),
    [units]
  )
  const getPurchaseOrderItemFields = useCallback(
    (item) => [
      {
        label: '下单材料名称',
        value: item?.material_name_snapshot,
        strong: true,
      },
      { label: '下单材料编码', copyable: true, value: item?.material_code_snapshot },
      { label: '下单颜色', value: item?.color_snapshot },
      {
        label: '行状态',
        tone: SOURCE_DOCUMENT_ITEM_STATUS_TONES[item?.line_status],
        value: statusText(
          item?.line_status,
          PURCHASE_ORDER_ITEM_STATUS_LABELS,
          '明细状态待核对'
        ),
      },
      { label: '采购数量', value: item?.purchased_quantity },
      {
        label: '单位',
        value: referenceLabel(unitOptions, item?.unit_id, '单位'),
      },
      {
        label: '预计到货日期',
        value: formatUnixDate(item?.expected_arrival_date),
        rowStart: true,
      },
      { label: '单价', value: item?.unit_price },
      { label: '金额', value: item?.amount },
      { label: '产品订单编号', copyable: true, value: item?.product_order_no_snapshot },
      { label: '产品编号', copyable: true, value: item?.product_no_snapshot },
      { label: '产品名称', value: item?.product_name_snapshot, strong: true },
      { label: '备注', value: item?.note, fullWidth: true },
    ],
    [unitOptions]
  )
  const loadPurchaseOrderDetailsItems = useCallback(
    async (order, { signal }) => {
      const data = await listAllPurchaseOrderItems(
        {
          purchase_order_id: order.id,
          expected_version: order.version,
        },
        { signal }
      )
      return {
        items: data?.purchase_order_items,
        total: data?.total,
      }
    },
    []
  )
  const warehouseOptions = useMemo(
    () => uniqueReferenceOptions(warehouses, warehouseOptionFromRecord),
    [warehouses]
  )

  const loadReferenceData = useCallback(async () => {
    const request = beginLatestRequest('reference-data')
    setReferenceDataState('loading')
    try {
      const unitData = await listAllUnits({}, { signal: request.signal })
      if (!request.isCurrent()) return null
      setUnits(unitData?.units || [])
      setReferenceDataState('ready')
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return null
      setReferenceDataState('error')
      showPageLoadError(error, '加载采购基础资料失败')
      return false
    } finally {
      if (request.isCurrent()) request.finish()
    }
  }, [beginLatestRequest])

  const loadInboundReferenceData = useCallback(async () => {
    const request = beginLatestRequest('inbound-reference-data')
    setInboundReferenceDataState('loading')
    try {
      const warehouseData = await listAllWarehouses(
        { active_only: true },
        { signal: request.signal }
      )
      if (!request.isCurrent()) return null
      setWarehouses(warehouseData?.warehouses || [])
      setInboundReferenceDataState('ready')
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return null
      setInboundReferenceDataState('error')
      showPageLoadError(error, '加载采购入库仓库资料失败')
      return false
    } finally {
      if (request.isCurrent()) request.finish()
    }
  }, [beginLatestRequest])

  const orderListParams = useMemo(() => {
    const { sortBy, sortDirection } = parseBusinessSortValue(sortValue)
    return {
      keyword: linkedDocumentRequestKeyword({
        localKeyword: keyword,
        linkedKeyword,
        hasExactContext: Boolean(routePurchaseOrderID),
      }),
      purchase_purpose: routePurchaseOrderID ? undefined : purposeFilter || undefined,
      supplier_id: supplierFilter || undefined,
      lifecycle_status: status,
      lifecycle_scope: lifecycleScope,
      date_field: dateFilterField,
      date_from: dateFilterStart || undefined,
      date_to: dateFilterEnd || undefined,
      sort_by: sortBy,
      sort_direction: sortDirection,
    }
  }, [
    dateFilterEnd,
    dateFilterField,
    dateFilterStart,
    keyword,
    linkedKeyword,
    lifecycleScope,
    routePurchaseOrderID,
    sortValue,
    status,
    purposeFilter,
    supplierFilter,
  ])

  const followupKeyword = scopedFollowup ? localFilters.keyword || '' : linkedKeyword || keyword
  const followupSupplier = scopedFollowup ? localFilters.supplier || '' : supplierFilter
  const followupParams = purchaseFollowupParams(followupViewState, { keyword: followupKeyword, supplierID: followupSupplier, orderID: routePurchaseOrderID, salesOrderID: scopedFollowup ? followupSalesID : null })
  const followupData = usePurchaseFollowups({
    enabled: canReadFollowups && contentView === 'followup' && (!scopedFollowup || canReadScopedFollowup),
    params: followupParams,
    profile: adminProfile,
  })
  const reloadFollowupData = followupData.reload
  useEffect(() => {
    if (!canReadFollowups && savedView !== 'list') setContentView('list')
  }, [canReadFollowups, savedView, setContentView])

  const scope = useOrderQueryScope(
    adminProfile, routePurchaseOrderID, sourceOnly, orderListParams, pagination, keyword, searchParams.toString(), sortValue
  )
  const restoreQuery = (previous) => {
    const { params } = previous
    setKeyword(previous.keyword)
    setLifecycleScope(params.lifecycle_scope)
    setStatus(params.lifecycle_status)
    setSupplierFilter(params.supplier_id || '')
    setPurposeFilter(params.purchase_purpose || '')
    setDateFilterField(params.date_field)
    setDateFilterStart(params.date_from || '')
    setDateFilterEnd(params.date_to || '')
    setSortValue(previous.sort)
    setPagination(previous.pagination)
    setSearchParams(previous.search, { replace: true })
  }

  const loadOrders = useCallback(async () => {
    const request = beginLatestRequest('orders')
    setLoading(true)
    setStatusCounts(null)
    if (lastQuery.current?.key !== scope.key) {
      setSelectedOrder(null)
      applySelectedRowKeys([])
      if (lastQuery.current?.source !== scope.source) {
        lastQuery.current = null
        setOrders([])
        setTotal(0)
        setQueryFailure(null)
      }
    }
    try {
      const routeSelectedID = Number(routePurchaseOrderID || 0)
      const hasLinkedOrder = routeSelectedID > 0
      const listParams = hasLinkedOrder
        ? { id: routeSelectedID, include_receipt_progress: true, limit: 1 }
        : {
            ...orderListParams,
            include_status_counts: true,
            include_receipt_progress: canReadReceiptProgress || undefined,
            limit: pagination.pageSize,
            offset: (pagination.current - 1) * pagination.pageSize,
          }
      const [data, routeOrder] = await Promise.all([
        sourceOnly || (hasLinkedOrder && !canReadReceiptProgress)
          ? null
          : listPurchaseOrders(listParams, { signal: request.signal }),
        hasLinkedOrder
          ? getPurchaseOrder(
              { id: routeSelectedID },
              { signal: request.signal }
            )
          : Promise.resolve(null),
      ])
      if (!request.isCurrent()) {
        return null
      }
      reportSourceReadError?.(null)
      const listedOrders = data?.purchase_orders || []
      const matchingSummary = routeOrder && listedOrders.find((order) => order.id === routeOrder.id && order.version === routeOrder.version)?.receipt_progress
      const exactOrder = matchingSummary ? { ...routeOrder, receipt_progress: matchingSummary } : routeOrder
      const exactPage = resolveExactRecordPage({
        records: listedOrders,
        exactRecord: exactOrder,
        hasExactContext: hasLinkedOrder,
        total: Number(data?.total || 0),
      })
      const nextOrders = exactPage.records
      lastQuery.current = scope
      setQueryFailure(null)
      setOrders(nextOrders)
      setTotal(exactPage.total)
      setStatusCounts(resolveBusinessStatusCounts(data, {
        hasExactContext: hasLinkedOrder, exactRecord: exactOrder, statusField: 'lifecycle_status',
      }))
      if (hasLinkedOrder) {
        applySelectedRowKeys(exactOrder ? [routeSelectedID] : [])
        setSelectedOrder(exactOrder)
        return true
      }
      const validKeys = selectedRowKeysRef.current.filter((key) =>
        nextOrders.some((item) => item.id === key)
      )
      applySelectedRowKeys(validKeys)
      if (validKeys.length === 1) {
        setSelectedOrder(nextOrders.find((item) => item.id === validKeys[0]))
      } else {
        setSelectedOrder(null)
      }
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) {
        return null
      }
      const failure = failedOrderQuery(lastQuery.current, scope, error, '加载采购订单')
      lastQuery.current = failure.previous
      setQueryFailure(failure)
      setSelectedOrder(null)
      applySelectedRowKeys([])
      if (!failure.previous) setOrders([])
      setTotal(0)
      if (reportSourceReadError) reportSourceReadError(error)
      else showPageLoadError(error, '加载采购订单失败')
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [
    applySelectedRowKeys,
    beginLatestRequest,
    canReadReceiptProgress,
    orderListParams,
    pagination,
    reportSourceReadError,
    scope,
    routePurchaseOrderID,
    sourceOnly,
  ])

  const loadOrderItems = useCallback(async (order, options = {}) => {
    if (!order?.id) {
      throw new Error('缺少采购订单，无法加载明细')
    }
    const data = await listAllPurchaseOrderItems(
      {
        purchase_order_id: order.id,
        expected_version: order.version,
      },
      options
    )
    return data.purchase_order_items
  }, [])

  useEffect(() => {
    loadReferenceData()
  }, [loadReferenceData])

  useEffect(() => {
    loadInboundReferenceData()
  }, [loadInboundReferenceData])

  useEffect(() => {
    if (contentView === 'list') loadOrders()
  }, [contentView, loadOrders])

  const refreshPageData = useCallback(async () => {
    return refreshPageReads(
      loadOrders(),
      loadReferenceData(),
      loadInboundReferenceData(),
      contentView === 'followup' ? reloadFollowupData() : true
    )
  }, [
    contentView,
    loadInboundReferenceData,
    loadOrders,
    loadReferenceData,
    reloadFollowupData,
  ])

  useEffect(() => {
    return outletContext?.registerPageRefresh?.(refreshPageData)
  }, [outletContext, refreshPageData])

  useSuggestedNumber(form, modalOpen && !editingOrder, 'purchase_orders', 'purchase_order_no')
  const openCreateModal = (draft) => {
    if (referenceDataState !== 'ready') {
      message.warning(
        referenceDataState === 'loading'
          ? '采购基础资料正在加载，请稍后再新建采购订单'
          : '采购基础资料加载失败，请先刷新当前页后重试'
      )
      return
    }
    sourceDocumentOpenEditController.invalidate()
    orderAttachmentRef.current?.clearPendingAttachments()
    setEditingOrder(null)
    setMaterialImportUndo(null)
    form.resetFields()
    form.setFieldsValue({
      supplier_id: undefined,
      currency: 'CNY',
      payment_method: '',
      payment_term_days: undefined,
      invoice_required: undefined,
      invoice_category: undefined,
      purchase_purpose: undefined,
      supplier_purchase_order_no: '',
      purchase_date: todayInputValue(),
      expected_arrival_date: '',
      supplier_confirmed_arrival_date: '',
      delivery_address: '',
      contract_party_snapshot: contractPartySnapshotFromPrintTemplateDefaults(
        purchasePrintTemplateDefaults,
        MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY
      ),
      note: '',
      ...(draft ? {
        ...buildPurchaseOrderSupplierDefaults(draft.partner),
        supplier_snapshot: buildSupplierSnapshot(draft.partner),
        ...draft.values,
      } : {}),
      items: draft ? draft.values.items.map((item) => ({ ...createBlankPurchaseLine(item.line_no), ...item })) : [createBlankPurchaseLine(1)],
    })
    setModalOpen(true)
  }

  const openEditModal = async (record) => {
    if (referenceDataState !== 'ready') {
      message.warning(
        referenceDataState === 'loading'
          ? '采购基础资料正在加载，请稍后再编辑采购订单'
          : '采购基础资料加载失败，请先刷新当前页后重试'
      )
      return
    }
    const editResult = await openSourceDocumentEditWithAccessGate({
      canUpdate,
      document: record,
      invalidatePending: () => sourceDocumentOpenEditController.invalidate(),
      isEditable: (order) =>
        canEditPurchaseOrderSelection({ canUpdate: true, order }),
      open: () =>
        sourceDocumentOpenEditController.open({
          loadItems: async ({ signal }) => {
            const lines = await loadOrderItems(record, { signal })
            const [supplierData, materialData] = await Promise.all([
              canReadReference(adminProfile, 'suppliers')
                ? loadReferenceIDs('suppliers', [record.supplier_id], { signal }) : { suppliers: [] },
              canReadReference(adminProfile, 'materials')
                ? loadReferenceIDs('materials', lines.map((row) => row.material_id), { signal }) : { materials: [] },
            ])
            if (!signal.aborted) {
              mergeSuppliers(supplierData.suppliers)
              mergeMaterials(materialData.materials)
            }
            return lines
          },
          enterEditing: (lines) => {
            const openLines = selectOpenSourceDocumentItems(lines).map(
              normalizePurchaseLineFormValue
            )
            orderAttachmentRef.current?.clearPendingAttachments()
            setEditingOrder(record)
            setMaterialImportUndo(null)
            form.resetFields()
            form.setFieldsValue({
              purchase_order_no: record.purchase_order_no || '',
              supplier_id: record.supplier_id,
              currency: record.currency,
              payment_method: record.payment_method || '',
              payment_term_days: record.payment_term_days,
              invoice_required:
                typeof record.invoice_required === 'boolean'
                  ? record.invoice_required
                  : undefined,
              invoice_category:
                record.invoice_required === true
                  ? record.invoice_category || undefined
                  : undefined,
              purchase_purpose: record.purchase_purpose || undefined,
              supplier_purchase_order_no:
                record.supplier_purchase_order_no || '',
              supplier_snapshot:
                record.supplier_snapshot &&
                typeof record.supplier_snapshot === 'object'
                  ? record.supplier_snapshot
                  : {},
              purchase_date: unixToDateInputValue(record.purchase_date),
              expected_arrival_date: unixToDateInputValue(
                record.expected_arrival_date
              ),
              supplier_confirmed_arrival_date: unixToDateInputValue(
                record.supplier_confirmed_arrival_date
              ),
              delivery_address: record.delivery_address || '',
              contract_party_snapshot:
                record.contract_party_snapshot &&
                typeof record.contract_party_snapshot === 'object'
                  ? record.contract_party_snapshot
                  : contractPartySnapshotFromPrintTemplateDefaults(
                      purchasePrintTemplateDefaults,
                      MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY
                    ),
              note: record.note || '',
              items:
                openLines.length > 0 ? openLines : [createBlankPurchaseLine(1)],
            })
            setModalOpen(true)
          },
        }),
    })
    if (editResult.status === 'blocked') {
      if (editResult.reason === 'forbidden') {
        message.warning('当前账号没有编辑采购订单的权限。')
      } else if (editResult.reason === 'not_editable') {
        message.warning('采购订单提交后已冻结，不能继续编辑。')
      }
      return
    }
    if (editResult.status === 'load_failed') {
      message.error(
        `${getActionErrorMessage(
          editResult.error,
          '加载采购订单明细失败'
        )}，未进入编辑`
      )
    }
  }

  const openPurchaseOrderDetails = (record) => {
    if (!record?.id) return
    sourceDocumentOpenEditController.invalidate()
    applySelectedRowKeys([record.id])
    setSelectedOrder(record)
    setDetailOrder(record)
  }

  const openPurchaseOrderRecord = (record) => {
    if (!record?.id) return
    applySelectedRowKeys([record.id])
    setSelectedOrder(record)
    if (canEditPurchaseOrderSelection({ canUpdate, order: record })) {
      setDetailOrder(null)
      openEditModal(record)
      return
    }
    openPurchaseOrderDetails(record)
  }

  const openPurchaseOrderRecordRef = useRef(openPurchaseOrderRecord)
  useLayoutEffect(() => {
    openPurchaseOrderRecordRef.current = openPurchaseOrderRecord
  })

  const resolveSupplierSnapshot = useCallback(
    async (supplier, options = {}) => {
      const baseSnapshot = buildSupplierSnapshot(supplier)
      if (!supplier?.id) {
        return baseSnapshot
      }
      try {
        const data = await listAllContactsByOwner({
          owner_type: SUPPLIER_CONTACT_OWNER_TYPE,
          owner_id: supplier.id,
          active_only: true,
        })
        return buildSupplierSnapshotWithContacts(supplier, data?.contacts || [])
      } catch (error) {
        if (options.notifyOnError) {
          message.warning(
            `${getActionErrorMessage(error, '加载供应商联系人')}，将仅保存供应商基本信息`
          )
        }
        return baseSnapshot
      }
    },
    []
  )

  const handleSupplierChange = (supplierID) => {
    const supplier = suppliers.find((item) => item.id === supplierID)
    form.setFieldsValue({ supplier_snapshot: buildSupplierSnapshot(supplier) })
    if (!editingOrder?.id) {
      form.setFieldsValue(buildPurchaseOrderSupplierDefaults(supplier))
    }
    resolveSupplierSnapshot(supplier).then((snapshot) => {
      if (
        String(form.getFieldValue('supplier_id') ?? '') !==
        String(supplierID ?? '')
      ) {
        return
      }
      form.setFieldsValue({ supplier_snapshot: snapshot })
    })
  }

  const handleMaterialChange = (fieldName, materialID) => {
    const material = materials.find((item) => item.id === materialID)
    const sourceValues =
      buildPurchaseOrderItemSourceValuesFromMaterial(material)
    form.setFields([
      { name: ['items', fieldName, 'unit_price'], value: '' },
      { name: ['items', fieldName, 'amount'], value: '' },
      { name: ['items', fieldName, 'unit_id'], value: sourceValues.unit_id },
      {
        name: ['items', fieldName, 'material_code_snapshot'],
        value: sourceValues.material_code_snapshot,
      },
      {
        name: ['items', fieldName, 'material_name_snapshot'],
        value: sourceValues.material_name_snapshot,
      },
      {
        name: ['items', fieldName, 'color_snapshot'],
        value: sourceValues.color_snapshot,
      },
    ])
  }

  const handleSave = async () => {
    if (referenceDataState !== 'ready') {
      message.warning('采购基础资料尚未就绪，本次未保存，请刷新后重试')
      return
    }
    const isCreatingOrder = !editingOrder?.id
    setSaving(true)
    try {
      let params
      try {
        const currentItems = form.getFieldValue('items') || []
        const items = withoutBlankPurchaseOrderDraftLines(currentItems)
        if (items.length === 0) {
          message.warning('请至少填写一条采购明细')
          return
        }
        if (items.length !== currentItems.length) {
          // 先卸载被移除的明细字段，避免校验读回旧行位置。
          flushSync(() => form.setFieldsValue({ items }))
        }
        const values = await form.validateFields()
        const supplier = suppliers.find(
          (item) => item.id === values.supplier_id
        )
        const supplierSnapshot = await resolveSupplierSnapshot(supplier, {
          notifyOnError: true,
        })
        params = buildPurchaseOrderParams(values, {
          id: editingOrder?.id,
          expected_version: editingOrder?.id ? editingOrder.version : undefined,
          supplier_snapshot: supplierSnapshot,
          items: (values.items || []).map((line, index) =>
            buildPurchaseOrderItemParams(line, {
              id: line.id,
              line_no: index + 1,
            })
          ),
        })
      } catch (error) {
        if (!error?.errorFields) {
          message.error(getActionErrorMessage(error, '准备采购订单保存'))
        }
        return
      }

      const saveResult = await commitSourceDocumentSaveResult({
        save: async () => {
          const result = await savePurchaseOrderWithItems(params)
          return result.purchase_order
        },
        bindSaved: (savedOrder) => {
          setMaterialImportUndo(null)
          setEditingOrder(savedOrder)
          setSelectedOrder(savedOrder)
          applySelectedRowKeys([savedOrder.id])
        },
      })
      if (saveResult.status === 'save_failed') {
        const saveError = saveResult.error
        if (isResourceVersionConflict(saveError)) {
          message.warning(
            '该单据已被其他人更新，本次内容没有覆盖最新数据。请核对最新单据后再保存。'
          )
        } else if (isMutationResultUnknown(saveError)) {
          setMaterialImportUndo(null)
          message.warning(
            '保存结果尚未确认，请先核对该单据的最新状态，不要连续重复提交。'
          )
        } else {
          message.error(getActionErrorMessage(saveError, '保存采购订单失败'))
        }
        return
      }

      const { saved } = saveResult
      const attachmentEffect = await settleSourceDocumentPostSaveEffect(() =>
        orderAttachmentRef.current?.flushPendingAttachments(saved.id)
      )
      const attachmentSaved =
        attachmentEffect.status === 'fulfilled' &&
        attachmentEffect.value !== false
      if (attachmentEffect.status === 'rejected') {
        message.warning(
          getActionErrorMessage(attachmentEffect.error, '上传采购订单附件')
        )
      }
      if (attachmentSaved || !outletContext?.taskBusiness) orderAttachmentRef.current?.clearPendingAttachments()
      if (!outletContext?.taskBusiness) setModalOpen(false)
      message.success(
        attachmentSaved
          ? '采购订单已保存'
          : outletContext?.taskBusiness ? '采购订单已保存，部分附件尚未上传，请保留当前内容重试' : '采购订单已保存，未上传的附件请重新选择'
      )
      if (outletContext?.taskBusiness) {
        const detailEffect = await settleSourceDocumentPostSaveEffect(() =>
          loadOrderItems(saved)
        )
        if (detailEffect.status === 'fulfilled') {
          form.setFieldValue('items', selectOpenSourceDocumentItems(detailEffect.value || []).map(normalizePurchaseLineFormValue))
          setEditorRevision((value) => value + 1)
        } else {
          message.warning(getActionErrorMessage(detailEffect.error, '刷新采购订单明细'))
        }
      }
      await reportBusinessResult(attachmentSaved ? '采购订单已保存' : '采购订单已保存，部分附件尚未上传', saved)
      if (isCreatingOrder) {
        reloadFollowupData()
        setPagination((current) => ({ ...current, current: 1 }))
      } else {
        const refreshEffect =
          await settleSourceDocumentPostSaveEffect(refreshPageData)
        if (refreshEffect.status === 'rejected') {
          message.warning(
            getActionErrorMessage(refreshEffect.error, '刷新采购订单列表')
          )
        }
      }
    } finally {
      setSaving(false)
    }
  }

  const runLifecycleAction = async (action, record, reason = '') => {
    if (lifecycleInFlightRef.current || !action || !record) {
      return
    }
    lifecycleInFlightRef.current = true
    setSaving(true)
    let lifecycleAttempt = null
    try {
      let params = { id: record.id }
      if (action.sourceLifecycle) {
        lifecycleAttempt = prepareSourceOrderLifecycleAttempt({
          action,
          attemptStore: lifecycleAttemptsRef.current,
          customerKey: activeCustomerKey,
          reason,
          record,
        })
        params = lifecycleAttempt.attempt.params
      }
      const updated = await action.run(params)
      if (action.returnsRecord !== false) requireSourceActionRecord(updated, record.id)
      if (lifecycleAttempt) {
        lifecycleAttemptsRef.current.settle(
          lifecycleAttempt.scope,
          lifecycleAttempt.attempt,
          null
        )
      }
      if (action.key === 'submit') {
        const title = orderSubmissionSuccessMessage('purchase_order', updated)
        await reportBusinessResult(title, { id: record.id, purchase_order_no: record.purchase_order_no }, getPurchaseOrder)
        showProcessSubmissionReceipt({ result: updated, title })
      } else {
        const title = action.successMessage || `采购订单已${action.label}`
        reportBusinessResult(title, updated)
        message.success(title)
      }
      if (updated && action.returnsRecord !== false) {
        setSelectedOrder(updated)
        applySelectedRowKeys([updated.id])
      }
      const refreshEffect = await settleSourceDocumentPostSaveEffect(refreshPageData)
      if (refreshEffect.status === 'rejected') {
        message.warning(
          getActionErrorMessage(refreshEffect.error, '刷新采购订单列表')
        )
      }
    } catch (error) {
      const resultUnknown = lifecycleAttempt
        ? lifecycleAttemptsRef.current.settle(
            lifecycleAttempt.scope,
            lifecycleAttempt.attempt,
            error
          )
        : false
      if (resultUnknown) {
        message.warning(
          '暂时无法确认订单是否处理成功，请刷新核对最新状态；内容不变时可安全重试'
        )
      } else {
        message.error(
          getActionErrorMessage(
            error,
            action.key === 'submit'
              ? '提交采购订单失败'
              : `${action.label}采购订单失败`
          )
        )
      }
    } finally {
      lifecycleInFlightRef.current = false
      setSaving(false)
    }
  }

  const requestLifecycleAction = (action, record) => {
    if (!action || !record || lifecycleInFlightRef.current || saving) {
      return
    }
    if (!action.confirmTitle) {
      runLifecycleAction(action, record)
      return
    }
    let reason = ''
    modal.confirm({
      maskClosable: true,
      centered: true,
      title: action.confirmTitle,
      content: (
        <SourceOrderLifecycleConfirmContent
          action={action}
          processKey="material_supply"
          customerKey={activeCustomerKey}
          onReasonChange={(value) => {
            reason = value
          }}
        />
      ),
      okText: action.okText || `确认${action.label}`,
      cancelText: '取消',
      okButtonProps: action.danger ? { danger: true } : undefined,
      onOk: (_close) => {
        try {
          normalizeSourceOrderLifecycleReason(action, reason)
        } catch (error) {
          message.warning(getActionErrorMessage(error, '校验业务原因'))
          return
        }
        return runLifecycleAction(action, record, reason)
      },
    })
  }

  const resolveSupplierName = useCallback(
    (record = {}) => {
      const source = record || {}
      return (
        source?.supplier_snapshot?.name ||
        suppliers.find((item) => item.id === source.supplier_id)?.name ||
        (source.supplier_id ? '供应商已关联' : '') ||
        '未指定供应商'
      )
    },
    [suppliers]
  )

  const dataColumns = useMemo(
    () => buildPurchaseOrderColumns({ resolveSupplierName }),
    [resolveSupplierName]
  )
  const orderListColumns = useMemo(() => canReadReceiptProgress
    ? [...dataColumns, buildPurchaseOrderReceiptProgressColumn()]
    : dataColumns, [canReadReceiptProgress, dataColumns])
  const receiptProgressVisible = canReadReceiptProgress && contentView === 'list'
  useEffect(() => {
    if (!receiptProgressVisible) setReceiptProgressOrder(null)
  }, [receiptProgressVisible])

  const {
    tableColumns: columns,
    visibleColumns: taskDetailColumns,
    exportColumns: visibleDataColumns,
    openColumnOrder,
    columnOrderModal,
  } = useBusinessColumnOrder({
    adminProfile,
    moduleKey: PURCHASE_ORDERS_MODULE_KEY,
    moduleTitle: '采购订单列表',
    columns: orderListColumns,
  })

  const loadExportOrders = useCallback(
    async ({ signal }) => {
      const routeSelectedID = Number(routePurchaseOrderID || 0)
      if (routeSelectedID > 0) {
        const order = await getPurchaseOrder(
          { id: routeSelectedID },
          { signal }
        )
        return order ? [order] : []
      }
      const result = await listAllPurchaseOrders(orderListParams, { signal })
      return result?.purchase_orders
    },
    [orderListParams, routePurchaseOrderID]
  )
  const { exporting, exportRows: exportOrders } = useBusinessListExport({
    requestKey: 'purchase-orders-export',
    loadRows: loadExportOrders,
    filename: `采购订单-${currentBusinessDate()}`,
    columns: visibleDataColumns,
    recordLabel: '采购订单',
  })

  const clearRouteContext = useCallback(
    (resetScope = false) => {
      const nextParams = clearLinkedDocumentParams(searchParams)
      nextParams.delete('purchase_order_id')
      setSearchParams(
        resetScope
          ? withLifecycleScopeSearchParam(nextParams, LIFECYCLE_SCOPE.CURRENT)
          : nextParams,
        { replace: true }
      )
      setPagination((current) => ({ ...current, current: 1 }))
    },
    [searchParams, setSearchParams, setPagination]
  )
  const clearFilters = useCallback(() => {
    setLifecycleScope(LIFECYCLE_SCOPE.CURRENT)
    setStatus((current) => lifecycleScopeIncludesStatus(LIFECYCLE_SCOPE.CURRENT, current, ['closed', 'canceled']) ? current : '')
    setSupplierFilter('')
    setPurposeFilter('')
    setDateFilterField('purchase_date')
    setDateFilterStart('')
    setDateFilterEnd('')
    setSortValue('updated_at:desc')
    setPagination((current) => ({ ...current, current: 1 }))
    setSearchParams((current) => withLifecycleScopeSearchParam(current, LIFECYCLE_SCOPE.CURRENT), { replace: true })
  }, [setLifecycleScope, setStatus, setSupplierFilter, setPurposeFilter, setDateFilterField, setDateFilterStart, setDateFilterEnd, setSortValue, setPagination, setSearchParams])
  const selectedOrders = useMemo(
    () => orders.filter((record) => selectedRowKeys.includes(record.id)),
    [orders, selectedRowKeys]
  )
  const singleSelectedOrder = getSingleSelectedPurchaseOrder({
    selectedOrder: contentView === 'list' ? selectedOrder : null,
    selectedOrders,
    selectedRowKeys,
  })
  const purchasePrintTemplateDefaults = useMemo(
    () =>
      getEffectivePrintTemplateDefaults(
        adminProfile,
        MATERIAL_PURCHASE_CONTRACT_TEMPLATE_KEY
      ),
    [adminProfile]
  )
  const { printPurchaseContract, printPurchaseContracts, printingContract } =
    usePurchaseOrderContractPrint({
      loadOrderItems,
      materials,
      printTemplateDefaults: purchasePrintTemplateDefaults,
      resolveSupplierSnapshot,
      suppliers,
      unitOptions,
      customerKey: activeCustomerKey,
      accountKey: adminProfile?.id,
      configRevision: adminProfile?.effective_session?.config_revision || '',
    })
  const [arrivalNotice, showArrival] = useCreatedDocumentNotice(singleSelectedOrder?.id, canReadReceiptProgress)
  const {
    closeInboundDraftModal,
    createInboundDraftFromOrder,
    generatingInboundDraft,
    hasInboundDraftRemaining,
    inboundDraftModalOpen,
    inboundDraftPreviewLoading,
    inboundDraftPreviewError,
    inboundDraftPreviewRows,
    openInboundDraftModal: openInboundDraftModalWithReadySource,
  } = usePurchaseOrderInboundDraft({
    form: inboundDraftForm,
    loadOrderItems,
    warehouseOptions,
    onRegistered: showArrival,
    selectedOrder: singleSelectedOrder,
    unitOptions,
  })
  const recordActionBusy =
    blocked ||
    saving ||
    generatingInboundDraft ||
    printingContract ||
    itemsLoading
  const inboundReferenceDataReady = inboundReferenceDataState === 'ready'
  const hasInboundWarehouse = warehouseOptions.length > 0
  const openInboundDraftModal = useCallback(
    (record) => {
      if (!inboundReferenceDataReady) {
        message.warning(
          inboundReferenceDataState === 'loading'
            ? '仓库资料正在加载，请稍后再登记到货'
            : '入库仓库资料加载失败，请先刷新当前页后重试'
        )
        return
      }
      if (!hasInboundWarehouse) {
        message.warning('请先维护至少一个启用的入库仓库')
        return
      }
      openInboundDraftModalWithReadySource(record)
    },
    [
      hasInboundWarehouse,
      inboundReferenceDataReady,
      inboundReferenceDataState,
      openInboundDraftModalWithReadySource,
    ]
  )
  const createInboundDraftWithReadySource = useCallback(() => {
    if (!inboundReferenceDataReady) {
      message.warning('入库仓库资料尚未就绪，本次未生成，请刷新后重试')
      return
    }
    if (!hasInboundWarehouse) {
      message.warning('请先维护至少一个启用的入库仓库')
      return
    }
    return createInboundDraftFromOrder()
  }, [
    createInboundDraftFromOrder,
    hasInboundWarehouse,
    inboundReferenceDataReady,
  ])
  const selectedOrderDisplayText = selectedPurchaseOrderDisplayText({
    resolveSupplierName,
    selectedOrders,
  })
  const selectedItems = buildSelectedPurchaseOrderItems({
    resolveSupplierName,
    selectedOrders,
  })
  const selectedOrderCanEdit = canEditPurchaseOrderSelection({
    canUpdate,
    order: singleSelectedOrder,
  })
  useTaskBusinessEditor({
    record: singleSelectedOrder,
    enabled: outletContext?.taskBusiness?.task?.task_group === 'handoff_purchase_price' &&
      singleSelectedOrder?.id === outletContext.taskBusiness.task.source_id &&
      canUpdate && hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ),
    open: setTermsOrder,
  })
  useTaskBusinessEditor({ record: singleSelectedOrder, enabled: selectedOrderCanEdit && referenceDataState === 'ready' && outletContext?.taskBusiness?.contract?.actionKeys.includes('purchase-edit'), open: openEditModal })
  const canGenerateInboundDraft = canCreateInboundDraftFromPurchaseOrder({
    canCreatePurchaseReceipt,
    order: singleSelectedOrder,
  })
  const taskArrivalOpened = useRef(null)
  const taskBusiness = outletContext?.taskBusiness
  const arrivalTask = taskBusiness?.task
  useEffect(() => {
    if (arrivalTask?.task_group !== 'handoff_purchase_arrival' || outletContext?.taskBusiness?.readOnly ||
        arrivalTask.source_id !== singleSelectedOrder?.id || taskArrivalOpened.current === arrivalTask.id ||
        !canGenerateInboundDraft || !inboundReferenceDataReady || !hasInboundWarehouse) return
    taskArrivalOpened.current = arrivalTask.id
    openInboundDraftModal(singleSelectedOrder)
  }, [arrivalTask, outletContext?.taskBusiness?.readOnly, singleSelectedOrder, canGenerateInboundDraft, inboundReferenceDataReady, hasInboundWarehouse, openInboundDraftModal])
  const relatedMenuItems = useMemo(
    () =>
      [
        { key: 'order-items', label: '采购订单明细' },
        canOpenRelatedPath(BUSINESS_ROUTE_PATHS.purchaseReceipts)
          ? { key: 'purchase-receipts', label: '采购入库' }
          : null,
        canOpenRelatedPath(BUSINESS_ROUTE_PATHS.qualityInspections)
          ? { key: 'quality-inspections', label: '来料质检' }
          : null,
      ].filter(Boolean),
    [canOpenRelatedPath]
  )
  const openRelatedTable = ({ key }) => {
    if (!singleSelectedOrder) {
      return
    }
    if (key === 'order-items') {
      openPurchaseOrderDetails(singleSelectedOrder)
      return
    }
    if (key === 'purchase-receipts') {
      navigate(
        relatedDocumentRoute(
          BUSINESS_ROUTE_PATHS.purchaseReceipts,
          { purchase_order_id: singleSelectedOrder.id },
          {
            keyword: singleSelectedOrder.purchase_order_no,
            source: 'purchase-order',
            fields: ['purchase_order_no'],
          }
        )
      )
      return
    }
    if (key === 'quality-inspections') {
      navigate(
        relatedDocumentRoute(
          BUSINESS_ROUTE_PATHS.qualityInspections,
          { purchase_order_id: singleSelectedOrder.id },
          {
            keyword: singleSelectedOrder.purchase_order_no,
            source: 'purchase-order',
            fields: ['source_no'],
          }
        )
      )
    }
  }
  const lifecycleActions = useMemo(
    () =>
      resolveBusinessLifecycleActions({
        actions: PURCHASE_ORDER_LIFECYCLE_ACTIONS,
        selected: Boolean(singleSelectedOrder),
        busy: recordActionBusy,
        hasPermission: (action) =>
          hasActionPermission(adminProfile, action.permission),
        canRun: (action) =>
          canRunPurchaseOrderLifecycleAction(
            singleSelectedOrder?.lifecycle_status,
            action.nextStatus
          ),
        selectionReason: '请先选择一条采购订单',
        busyReason: '当前订单操作完成后可继续办理',
        getUnavailableReason: (action) => `当前采购订单状态不能${action.label}`,
      }),
    [adminProfile, recordActionBusy, singleSelectedOrder]
  )
  const {
    showPrimarySlot: showLifecyclePrimary,
    primaryAction: primaryLifecycleAction,
    secondaryActions: secondaryLifecycleActions,
    actionStates: lifecycleActionStates,
  } = lifecycleActions

  // View changes reuse the table props; record actions read the latest committed state.
  const purchaseTable = useMemo(
    () => (
      <BusinessDataTable
        interactionBlocked={blocked}
        loading={loading}
        rowKey="id"
        columns={columns}
        taskDetailColumns={taskDetailColumns}
        dataSource={orders}
        rowSelection={{
          type: 'checkbox',
          selectedRowKeys,
          getCheckboxProps: () => ({ disabled: recordActionBusy }),
          onChange: (nextKeys, nextRows) => {
            if (recordActionBusy) return
            applySelectedRowKeys(nextKeys)
            const nextSingle = nextKeys.length === 1 ? nextRows[0] : null
            if (nextSingle?.id) {
              setSelectedOrder(nextSingle)
            } else {
              setSelectedOrder(null)
            }
          },
        }}
        rowClassName={(record) =>
          selectedRowKeys.includes(record?.id)
            ? 'ant-table-row-selected'
            : ''
        }
        onRow={recordActionBusy ? undefined : (record) => ({
          onClick: (event) => {
            if (
              event.target?.closest?.(
                '.ant-checkbox-wrapper, .ant-checkbox, .ant-radio-wrapper, .ant-radio, .ant-table-selection-column'
              )
            ) {
              return
            }
            applySelectedRowKeys([record.id])
            setSelectedOrder(record)
          },
        })}
        onOpenRecord={
          recordActionBusy ? undefined : (record) => openPurchaseOrderRecordRef.current(record)
        }
        pagination={!queryFailure && createBusinessTablePagination({
          pagination,
          total,
          onChange: (current, pageSize) =>
            setPagination({ current, pageSize }),
        })}
        emptyDescription={queryFailure ? '未能读取采购订单，请重新查询' : '暂无采购订单'}
      />
    ),
    [applySelectedRowKeys, blocked, columns, taskDetailColumns, loading, orders, pagination, queryFailure, recordActionBusy, selectedRowKeys, setPagination, setSelectedOrder, total]
  )

  const showOrders = () => {
    if (followupRoute) setSearchParams({})
    setContentView('list')
  }
  const clearFollowup = () => {
    const view = { pageSize: followupViewState.pageSize }
    if (scopedFollowup) {
      updateScopedFilters({ view, supplier: '', keyword: '' })
    } else {
      setSavedFollowup(view)
      setSupplierFilter('')
      setKeyword('')
      clearRouteContext()
    }
  }
  const purchaseViewSwitch = (
    <BusinessViewSwitch
      value={purchaseViewTransition.selected}
      onReselect={(view) => {
        if (purchaseViewTransition.pending) purchaseViewTransition.request(view, () => setContentView(view), { before: () => !recordActionBusy })
        else purchaseViewTransition.cancel()
      }}
      options={[
        { value: 'list', label: '订单列表' },
        ...(canReadFollowups ? [
          { value: 'followup', label: '采购明细' },
        ] : []),
      ]}
      onChange={(view) => {
        purchaseViewTransition.request(view, () => {
          if (followupRoute && view === 'list') setSearchParams({})
          if (routePurchaseOrderID && view === 'followup') clearRouteContext()
          setContentView(view)
        }, { before: () => !recordActionBusy })
      }}
    />
  )

  useReferenceHydration({
    suppliers: { ids: [...orders.map((row) => row.supplier_id), editingOrder?.supplier_id, supplierFilter], records: suppliers, onRecords: mergeSuppliers, enabled: canReadReference(adminProfile, 'suppliers') },
  }, adminProfile, orders)

  return (
    <ReferenceRecordsProvider component={BusinessPageLayout} adminProfile={adminProfile} handlers={{ suppliers: mergeSuppliers, materials: mergeMaterials }} className="erp-purchase-orders-page">
      <PageHeaderCard
        title={ORDER_TITLES.purchase_order}
        compact
      />

      <SourceActionAccessNotice access={receiptSourceAccess} />
      {arrivalNotice}
      {scopedFollowup && <span>采购明细 · 当前销售订单</span>}
      <BusinessToolbarWorkspace
        contentSwitch={purchaseViewSwitch}
        switching={purchaseViewTransition.pending}
        label={contentView === 'followup' ? '采购明细' : undefined}
        separated={contentView === 'followup'}
      >
        {contentView === 'list' && <PurchaseOrderOperationPanel
          showListTools={contentView === 'list'}
          adminProfile={adminProfile}
          statusCounts={statusCounts}
          statusLoading={loading}
          queryFailure={queryFailure}
          exactStatusContext={Boolean(routePurchaseOrderID)}
          applySelectedRowKeys={applySelectedRowKeys}
          canCreate={canCreate}
          canCreateInboundDraftAction={canCreatePurchaseReceipt}
          canUpdate={canUpdate}
          canCompleteTerms={canUpdate && hasActionPermission(adminProfile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)}
          openTermsModal={setTermsOrder}
          openDeliveryModal={setDeliveryOrder}
          referenceDataReady={referenceDataState === 'ready'}
          canGenerateInboundDraft={canGenerateInboundDraft}
          hasInboundWarehouse={hasInboundWarehouse}
          inboundReferenceDataState={inboundReferenceDataState}
          clearFilters={clearFilters}
          dateFilterEnd={dateFilterEnd}
          dateFilterField={dateFilterField}
          dateFilterStart={dateFilterStart}
          exportDisabled={blocked || exporting || total === 0}
          exporting={exporting}
          exportOrders={exportOrders}
          exportItems={canRead && !outletContext?.taskBusiness ? purchaseExports({
            source: loadExportOrders,
            receipts: canReadReceiptProgress && canOpenRelatedPath(BUSINESS_ROUTE_PATHS.purchaseReceipts),
            quality: hasActionPermission(adminProfile, PermissionCode.QUALITY_INSPECTION_READ) && canOpenRelatedPath(BUSINESS_ROUTE_PATHS.qualityInspections),
            loadOrderItems,
          }) : []}
          generatingInboundDraft={generatingInboundDraft}
          itemsLoading={itemsLoading}
          keyword={resolvedRouteKeyword || linkedKeyword || keyword}
          lifecycleScope={lifecycleScope}
          onLifecycleScopeChange={(nextScope) => {
            setLifecycleScope(nextScope)
            if (
              !lifecycleScopeIncludesStatus(nextScope, status, [
                'closed',
                'canceled',
              ])
            ) {
              setStatus('')
            }
            const nextParams = clearLinkedDocumentParams(searchParams)
            nextParams.delete('purchase_order_id')
            setSearchParams(
              withLifecycleScopeSearchParam(nextParams, nextScope),
              { replace: true }
            )
            setPagination((current) => ({ ...current, current: 1 }))
          }}
          showLifecyclePrimary={showLifecyclePrimary}
          openCreateModal={() => openCreateModal()}
          importAction={canRead && canCreate && !outletContext?.taskBusiness && (
            <SupplierDraftImport
              profile={adminProfile}
              disabled={referenceDataState !== 'ready' || saving || modalOpen}
              apply={(draft) => {
                mergeSuppliers([draft.partner])
                mergeMaterials(draft.materials)
                openCreateModal(draft)
              }}
            />
          )}
          openEditModal={openEditModal}
          openDetails={openPurchaseOrderDetails}
          openReceiptProgress={canReadReceiptProgress ? setReceiptProgressOrder : undefined}
          openInboundDraftModal={openInboundDraftModal}
          openRelatedTable={openRelatedTable}
          relatedMenuItems={relatedMenuItems}
          orders={orders}
          primaryLifecycleAction={primaryLifecycleAction}
          lifecycleActionStates={lifecycleActionStates}
          printPurchaseContract={printPurchaseContract}
          printPurchaseContracts={printPurchaseContracts}
          printingContract={printingContract}
          requestLifecycleAction={requestLifecycleAction}
          saving={saving}
          secondaryLifecycleActions={secondaryLifecycleActions}
          selectedItems={selectedItems}
          selectedOrders={selectedOrders}
          selectedOrderCanEdit={selectedOrderCanEdit}
          selectedOrderDisplayText={selectedOrderDisplayText}
          selectedRowKeys={selectedRowKeys}
          setColumnOrderOpen={openColumnOrder}
          setDateFilterEnd={setDateFilterEnd}
          setDateFilterField={setDateFilterField}
          setDateFilterStart={setDateFilterStart}
          setKeyword={(nextKeyword) => {
            if (linkedKeyword || routePurchaseOrderID) {
              clearRouteContext()
            }
            setKeyword(nextKeyword)
          }}
          setPagination={setPagination}
          setSelectedOrder={setSelectedOrder}
          setSortValue={setSortValue}
          setStatus={setStatus}
          setSupplierFilter={setSupplierFilter}
          singleSelectedOrder={singleSelectedOrder}
          sortValue={sortValue}
          status={status}
          purposeFilter={purposeFilter}
          setPurposeFilter={setPurposeFilter}
          supplierFilter={supplierFilter}
          supplierOptions={supplierOptions}
        />}

        {contentView === 'list' && !reportSourceReadError && <OrderQueryFeedback failure={queryFailure} loading={loading} onRetry={loadOrders} onRestore={restoreQuery} />}
        <BusinessViewSurface
          activeView={contentView}
          preserveViews={outletContext?.taskBusiness ? undefined : ['list', 'followup']}
          loading={contentView === 'list' ? loading : followupData.loading}
        >
          {scopedFollowup && !canReadScopedFollowup ? <Alert type="error" showIcon message="无法查看本单采购明细，请核对销售单和采购查看权限。" /> : contentView !== 'list' ? (
            <PurchaseFollowupPanel
              queryParams={followupParams}
              canUpdate={canUpdate}
              busy={recordActionBusy}
              onDetails={setDetailOrder}
              onDelivery={setDeliveryOrder}
              onTerms={setTermsOrder}
              onShowOrders={showOrders}
              onClear={clearFollowup}
              viewState={followupViewState}
              onViewStateChange={setFollowupViewState}
              board={followupData.board}
              loading={followupData.loading}
              error={followupData.error}
              onRetry={followupData.reload}
              keyword={followupKeyword}
              onKeywordChange={(value) => { if (scopedFollowup) updateScopedFilters({ keyword: value }); else { clearRouteContext(); setKeyword(value) } }}
              supplierFilter={followupSupplier}
              supplierOptions={supplierOptions}
              onSupplierChange={scopedFollowup ? (supplier) => updateScopedFilters({ supplier }) : setSupplierFilter}
            />
          ) : (
            purchaseTable
          )}
        </BusinessViewSurface>
      </BusinessToolbarWorkspace>

      <BusinessDetailsModal
        documentType="purchase_order"
        documentNumber={detailOrder?.purchase_order_no}
        descriptionInHelp
        columns={dataColumns}
        description="查看采购订单摘要和完整明细；草稿且具备编辑权限时，双击会直接进入编辑。"
        lineItems={
          canRead
            ? {
                emptyDescription: '当前采购订单暂无明细',
                getItemFields: getPurchaseOrderItemFields,
                getItemGroup: (item) => ({
                  key: purchaseMaterialLineGroupKey(item),
                  label: [item?.material_name_snapshot, item?.material_code_snapshot].filter(Boolean).join(' · '),
                }),
                getItemLabel: (item, { index }) =>
                  `明细 ${item?.line_no || index + 1}`,
                load: loadPurchaseOrderDetailsItems,
                title: '采购订单明细',
              }
            : null
        }
        open={Boolean(detailOrder)}
        record={detailOrder}
        title={`${getBusinessDocumentTitle('purchase_order')}详情`}
        onClose={() => setDetailOrder(null)}
      />

      {columnOrderModal}

      <PurchaseOrderReceiptProgressModal
        order={receiptProgressVisible ? receiptProgressOrder : null}
        onClose={() => setReceiptProgressOrder(null)}
      />

      <PurchaseOrderTermsModal key="delivery" deliveryOnly order={deliveryOrder} customerKey={activeCustomerKey} unitOptions={unitOptions} onClose={() => setDeliveryOrder(null)} onChanged={refreshPageData} />
      <PurchaseOrderTermsModal
        key="terms"
        order={termsOrder}
        customerKey={activeCustomerKey}
        unitOptions={unitOptions}
        onClose={() => setTermsOrder(null)}
        onChanged={async (updated) => {
          await reportBusinessResult('采购价格与交期已保存', updated)
          await refreshPageData()
        }}
      />
      <PurchaseOrderEditor
        baselineKey={editorRevision}
        importUndo={materialImportUndo}
        onImportUndoChange={setMaterialImportUndo}
        open={modalOpen}
        form={form}
        editingOrder={editingOrder}
        saving={saving}
        itemsLoading={itemsLoading}
        referenceDataReady={referenceDataState === 'ready'}
        orderAttachmentRef={orderAttachmentRef}
        suppliers={suppliers}
        materials={materials}
        unitOptions={unitOptions}
        canCreate={canCreate}
        canUpdate={canUpdate}
        onOk={handleSave}
        onCancel={() => {
          sourceDocumentOpenEditController.invalidate()
          orderAttachmentRef.current?.clearPendingAttachments()
          setMaterialImportUndo(null)
          setModalOpen(false)
        }}
        onSupplierChange={handleSupplierChange}
        onMaterialChange={handleMaterialChange}
      />
      <PurchaseOrderInboundDraftModal
        open={inboundDraftModalOpen}
        form={inboundDraftForm}
        order={singleSelectedOrder}
        rows={inboundDraftPreviewRows}
        loading={inboundDraftPreviewLoading}
        loadError={inboundDraftPreviewError}
        submitting={generatingInboundDraft}
        mobileTask={taskBusiness?.device === 'mobile' && arrivalTask?.task_group === 'handoff_purchase_arrival' && arrivalTask.source_id === singleSelectedOrder?.id}
        referenceDataReady={inboundReferenceDataReady}
        hasRemaining={hasInboundDraftRemaining}
        resolveSupplierName={resolveSupplierName}
        onOk={createInboundDraftWithReadySource}
        onCancel={closeInboundDraftModal}
        onRetry={() =>
          openInboundDraftModalWithReadySource(singleSelectedOrder)
        }
      />
    </ReferenceRecordsProvider>
  )
}
