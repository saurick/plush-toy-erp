import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DownOutlined,
} from '@ant-design/icons'
import { Alert, Button, Dropdown, Popconfirm, Tag } from 'antd'
import PurchaseFollowupPanel from '../components/business-visualizations/PurchaseFollowupPanel.jsx'
import usePurchaseFollowups from '../hooks/usePurchaseFollowups.js'
import { purchaseFollowupParams } from '../utils/purchaseFollowup.mjs'
import { BusinessLineageEmptyState } from '@/erp/components/help/BusinessLineage.jsx'
import PurchaseInvoiceCheckEditor from '../components/purchase-receipts/PurchaseInvoiceCheckEditor.jsx'
import { purchaseInvoiceAccess } from '../utils/purchaseInvoiceAccess.mjs'
import { receiptExport } from '../components/business-list/recordWorkbookActions.mjs'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { BusinessStatusTag } from '../components/business-list/BusinessEventMark.jsx'
import { statusTagColors } from '../utils/businessStatusTone.mjs'
import { getBusinessDocumentTitle } from '../config/businessModules.mjs'
import BusinessSourceDocument from '../components/business-list/BusinessSourceDocument.jsx'
import useRelatedDocumentAccess from '../hooks/useRelatedDocumentAccess.js'
import useTaskBusinessEditor from '../hooks/useTaskBusinessEditor.js'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import RemoteReferenceSelect, { ReferenceRecordsProvider } from '../components/RemoteReferenceSelect.jsx'
import { useReferenceRecords, useReferenceHydration } from '../hooks/useReferenceRecords.js'
import { canReadReference } from '../utils/remoteReferences.mjs'
import useWorkflowTaskBusinessBusy from '../hooks/useWorkflowTaskBusinessBusy.js'

import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import BusinessCellStack from '../components/business-list/BusinessCellStack.jsx'
import { resolveBusinessStatusCounts } from '../utils/businessStatusCounts.mjs'
import useBusinessSearchParams from '../hooks/useBusinessSearchParams.js'
import useWorkflowTaskBusinessResult from '../hooks/useWorkflowTaskBusinessResult.js'
import { purchaseFactActionPresentation } from '../utils/businessFactActionPresentation.mjs'
import { PurchaseReceiptAdjustmentStatus, PurchaseReceiptStatus, PurchaseReturnStatus } from '../../common/consts/statuses.generated.mjs'
import { refreshPageReads } from '../components/PageLoadFeedback.jsx'
import BusinessTaskActions from '../components/workflow/BusinessTaskActions.jsx'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { formatUnitQuantitySummary } from '../utils/sourceOrderAmounts.mjs'
import {
  isPartiallyPostedPurchaseReceipt,
  purchaseReceiptLineInboundLabel,
  purchaseReceiptQuantitySummary,
} from '../utils/purchaseReceiptPresentation.mjs'
import useBusinessPageState from '../hooks/useBusinessPageState'
import { arrivalDifference } from '../utils/incomingAcceptance.mjs'
import { BUSINESS_SEARCH_SCOPES } from '../utils/businessSearchScopes.mjs'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import {
  cancelPurchaseReceipt,
  cancelPurchaseReceiptDraft,
  createPurchaseReceiptAdjustmentFromReceipt,
  createPurchaseReturnFromReceipt,
  getPurchaseReceipt,
  listAllPurchaseReceipts,
  listPurchaseReceipts,
  postPurchaseReceipt,
} from '../api/purchaseApi.mjs'
import { createPayableFromPurchaseReceipt } from '../api/operationalFactApi.mjs'
import {
  listAllUnits,
  listAllWarehouses,
} from '../api/masterDataOrderApi.mjs'
import {
  BusinessActionTooltip,
  BusinessOperationPanel,
  BusinessDataTable,
  BusinessPageLayout,
  PageHeaderCard,
  BusinessSearchInput,
  SelectFilter,
  SelectionActionBar,
  SelectionClearAction,
} from '../components/business-list/BusinessListLayout.jsx'
import { DateRangeFilter } from '../components/business-list/BusinessDateInputs.jsx'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../components/business-list/BusinessListToolbarActions.jsx'
import BusinessAttachmentModalButton from '../components/business-list/BusinessAttachmentModalButton.jsx'
import BusinessDetailsModal from '../components/business-list/BusinessDetailsModal.jsx'
import { purchaseMaterialLineGroupKey } from '../utils/sourceDocumentLineGroupKeys.mjs'
import PurchaseReceiptExceptionModal from '../components/purchase-receipts/PurchaseReceiptExceptionModal.jsx'
import PurchaseReceiptExceptionRecordsModal from '../components/purchase-receipts/PurchaseReceiptExceptionRecordsModal.jsx'
import FinanceBusinessSourceModal from '../components/finance/FinanceBusinessSourceModal.jsx'
import {
  formatUnixDate,
  formatUnixDateTime,
  hasActionPermission,
  BUSINESS_ROUTE_PATHS,
} from '../utils/masterDataOrderView.mjs'
import { compactParams, trimOptional } from '../utils/sourceDocumentValues.mjs'
import { currentBusinessDate } from '../utils/businessDate.mjs'
import { formatQuantity } from '../utils/businessLineItems.mjs'
import {
  comparePurchaseReceiptQuantityTotals,
  sumPurchaseReceiptQuantities,
} from '../utils/purchaseReceiptDecimal.mjs'
import {
  buildPurchaseReceiptAdjustmentPayload,
  buildPurchaseReturnFromReceiptPayload,
} from '../utils/purchaseReceiptExceptionAction.mjs'
import {
  requireSourceActionRecord,
  createSourceBusinessActionAttemptStore,
  isSourceBusinessActionResultUnknown,
  sourceBusinessActionNo,
} from '../utils/sourceBusinessAction.mjs'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'
import { sourceActionAccess, isSourceActionPermissionDenied, SOURCE_ACCESS_REVOKED_MESSAGE } from '../utils/sourceActionAccess.mjs'
import SourceActionAccessNotice from '../components/SourceActionAccessNotice.jsx'
import {
  FINANCE_BUSINESS_SOURCE_ACTIONS,
  buildPurchaseReceiptPayablePayload,
  financeBusinessSourceFormValuesFromRequest,
} from '../utils/financeBusinessSourceAction.mjs'
import {
  DEFAULT_BUSINESS_PAGE_SIZE,
  createBusinessTablePagination,
  getBusinessPaginationParams,
  resetBusinessPaginationCurrent,
  resolveExactRecordPage,
} from '../utils/businessPagination.mjs'
import { applyBusinessColumnSorters } from '../utils/moduleTableColumns.mjs'
import { resolveBusinessActionAvailability } from '../utils/businessActionAvailability.mjs'
import { resolveRelatedRecordActionAvailability } from '../utils/operationalActionAvailability.mjs'
import {
  inventoryLotOption,
  materialOption,
  referenceLabel,
  uniqueReferenceOptions,
  unitOption,
  warehouseOptionFromRecord,
} from '../utils/referenceSelectOptions.mjs'
import {
  searchParamPositiveInt,
  searchParamText,
} from '../utils/routeQuery.mjs'
import {
  clearLinkedDocumentParams,
  linkedDocumentContext,
  linkedDocumentRequestKeyword,
  relatedDocumentRoute,
} from '../utils/relatedDocumentNavigation.mjs'
import useBusinessListExport from '../hooks/useBusinessListExport.js'

const STATUS_OPTIONS = [
  { label: '全部状态', value: '' },
  { label: '草稿', value: PurchaseReceiptStatus.DRAFT },
  { label: '已过账', value: PurchaseReceiptStatus.POSTED },
  { label: '已取消', value: PurchaseReceiptStatus.CANCELLED },
]

const STATUS_LABELS = Object.freeze({
  [PurchaseReceiptStatus.DRAFT]: '草稿',
  [PurchaseReceiptStatus.POSTED]: '已过账',
  [PurchaseReceiptStatus.CANCELLED]: '已取消',
})

const STATUS_COLORS = statusTagColors('purchase_receipt')
const DATE_FILTER_OPTIONS = [{ label: '入库日期', value: 'received_at' }]

function receiptStatusLabel(status, record, { emptyText = '-' } = {}) {
  const key = String(status || '').trim()
  if (key === PurchaseReceiptStatus.POSTED && isPartiallyPostedPurchaseReceipt(record)) {
    return '部分入库'
  }
  return STATUS_LABELS[key] || (key ? '入库状态' : emptyText)
}

function statusTag(status, record) {
  const key = String(status || '').trim()
  return (
    <BusinessStatusTag color={STATUS_COLORS[key] || 'default'}>
      {receiptStatusLabel(status, record)}
    </BusinessStatusTag>
  )
}

function optionalText(value) {
  const text = String(value ?? '').trim()
  return text || '-'
}

function receiptItemCount(receipt = {}) {
  return Array.isArray(receipt.items) ? receipt.items.length : 0
}

function receiptQuantityTotal(receipt = {}) {
  return sumPurchaseReceiptQuantities(receipt.items)
}

export function ReceiptReview() {
  const context = useBusinessPageContext()
  const [params, setParams] = useBusinessSearchParams()
  const [state, setState] = useBusinessPageState('receiptReview', {})
  const [keyword, setKeyword] = useBusinessPageState('reviewKeyword', '')
  const [supplier, setSupplier] = useBusinessPageState('reviewSupplier', '')
  const profile = context?.adminProfile
  const finance = hasActionPermission(profile, PermissionCode.FINANCE_PAYABLE_READ) &&
    hasActionPermission(profile, PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ)
  const view = state.filter && (state.filter !== 'unsettled' || finance) ? state : { filter: 'pr_stage', pageSize: state.pageSize }
  const orderID = searchParamPositiveInt(params, 'purchase_order_id')
  const salesOrderID = searchParamPositiveInt(params, 'sales_order_id')
  const invalid = (params.has('purchase_order_id') && !orderID) || (params.has('sales_order_id') && !salesOrderID)
  const query = purchaseFollowupParams(view, { keyword, supplierID: supplier, orderID, salesOrderID })
  const result = usePurchaseFollowups({ enabled: !invalid, params: query, profile })
  const registerPageRefresh = context?.registerPageRefresh
  useEffect(() => registerPageRefresh?.(result.reload), [registerPageRefresh, result.reload])
  const clear = () => {
    setState({ filter: 'pr_stage', pageSize: view.pageSize })
    setKeyword('')
    setSupplier('')
    setParams({ warehouse_view: 'receipt-review' })
  }
  if (invalid) return <Alert type="error" message="关联单据定位无效" action={<Button onClick={clear}>清除定位</Button>} />
  return <PurchaseFollowupPanel
    receipt
    board={result.board}
    error={result.error}
    loading={result.loading}
    onRetry={result.reload}
    queryParams={query}
    viewState={view}
    onViewStateChange={setState}
    keyword={keyword}
    onKeywordChange={setKeyword}
    supplierFilter={supplier}
    onSupplierChange={setSupplier}
    onClear={clear}
    onShowOrders={() => setParams({ warehouse_view: 'purchase' })}
  />
}

export default function PurchaseReceiptsPage() {
  const reportBusinessResult = useWorkflowTaskBusinessResult()
  const outletContext = useBusinessPageContext()
  const navigate = useBusinessNavigate()
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const adminProfile = useMemo(
    () => outletContext?.adminProfile || {},
    [outletContext?.adminProfile]
  )
  const activeCustomerKey = adminProfile?.effective_session?.customer?.key || ''
  const [rows, setRows] = useState([])
  const [readErrors, setReadErrors] = useState({})
  const [total, setTotal] = useState(0)
  const [keyword, setKeyword] = useBusinessPageState('keyword', '')
  const [statusCounts, setStatusCounts] = useState(null)
  const [statusFilter, setStatusFilter] = useBusinessPageState(
    'statusFilter',
    ''
  )
  const [dateFilterField, setDateFilterField] = useBusinessPageState(
    'dateFilterField',
    'received_at'
  )
  const [dateFilterStart, setDateFilterStart] = useBusinessPageState(
    'dateFilterStart',
    ''
  )
  const [dateFilterEnd, setDateFilterEnd] = useBusinessPageState(
    'dateFilterEnd',
    ''
  )
  const [supplierFilter, setSupplierFilter] = useBusinessPageState(
    'supplierFilter',
    ''
  )
  const [materialFilter, setMaterialFilter] = useBusinessPageState(
    'materialFilter',
    ''
  )
  const [warehouseFilter, setWarehouseFilter] = useBusinessPageState(
    'warehouseFilter',
    ''
  )
  const [lotFilter, setLotFilter] = useBusinessPageState('lotFilter', '')
  const [pagination, setPagination] = useBusinessPageState('pagination', {
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  useWorkflowTaskBusinessBusy(saving)
  const [invoiceReceipt, setInvoiceReceipt] = useState(null)
  const [selectedRow, setSelectedRow] = useState(null)
  const [detailReceipt, setDetailReceipt] = useState(null)
  const [receiptExceptionMode, setReceiptExceptionMode] = useState(null)
  const [receiptExceptionSource, setReceiptExceptionSource] = useState(null)
  const beginExceptionRequest = useLatestRequestCoordinator()
  const exceptionInFlightRef = useRef(false)
  const exceptionAccessRef = useRef(null)
  const [receiptExceptionRecordsOpen, setReceiptExceptionRecordsOpen] =
    useState(false)
  const [financeSourceReceipt, setFinanceSourceReceipt] = useState(null)
  const [financeSourceLoading, setFinanceSourceLoading] = useState(false)
  const [materials, , mergeMaterials] = useReferenceRecords(adminProfile)
  const [suppliers, , mergeSuppliers] = useReferenceRecords(adminProfile)
  const [units, setUnits] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [inventoryLots, , mergeInventoryLots] = useReferenceRecords(adminProfile)
  const exceptionAttemptsRef = useRef(createSourceBusinessActionAttemptStore())
  const financeSourceAttemptsRef = useRef(
    createSourceBusinessActionAttemptStore()
  )
  const financeSourceInFlightRef = useRef(false)
  const routePurchaseOrderID = searchParamPositiveInt(
    searchParams,
    'purchase_order_id'
  )
  const routeReceiptID =
    searchParamPositiveInt(searchParams, 'receipt_id') ||
    (searchParamText(searchParams, 'source_type').toUpperCase() ===
    'PURCHASE_RECEIPT'
      ? searchParamPositiveInt(searchParams, 'source_id')
      : '')
  const linkedKeyword = linkedDocumentContext(searchParams).keyword
  const resolvedRouteKeyword =
    routeReceiptID && Number(selectedRow?.id || 0) === Number(routeReceiptID)
      ? String(selectedRow?.receipt_no || '').trim()
      : ''
  const canOpenRelatedPath = useRelatedDocumentAccess(adminProfile, outletContext?.allowedMenuPaths)

  const beginLatestRequest = useLatestRequestCoordinator()

  const canCreate = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RECEIPT_CREATE
  )
  const canPost = hasActionPermission(
    adminProfile,
    PermissionCode.WAREHOUSE_INBOUND_CONFIRM
  )
  const canCancelDraft = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RECEIPT_CANCEL_DRAFT
  )
  const returnSourceAccess = sourceActionAccess(adminProfile, PurchaseSourceActions.receiptReturn)
  const adjustmentSourceAccess = sourceActionAccess(adminProfile, PurchaseSourceActions.receiptAdjustment)
  const canCreateReturn = returnSourceAccess.allowed
  const canPostReturn = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RETURN_POST
  )
  const canCancelReturn = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RETURN_CANCEL
  )
  const canReadReturn = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RETURN_READ
  )
  const canReadAdjustment = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_READ
  )
  const canCreateAdjustment = adjustmentSourceAccess.allowed
  exceptionAccessRef.current = { return: returnSourceAccess, adjustment: adjustmentSourceAccess }
  const canPostAdjustment = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_POST
  )
  const canCancelAdjustment = hasActionPermission(
    adminProfile,
    PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_CANCEL
  )
  const receiptSourceAccess = sourceActionAccess(adminProfile, PurchaseSourceActions.receipt)
  const payableSourceAccess = sourceActionAccess(adminProfile, PurchaseSourceActions.payable)
  const { read: invoiceRead, save: canSaveInvoiceCheck } = purchaseInvoiceAccess(adminProfile)
  const canReadInvoiceCheck = invoiceRead && !outletContext?.taskBusiness
  const canCreatePayable = payableSourceAccess.allowed
  const canViewPayable =
    (canCreatePayable ||
      hasActionPermission(adminProfile, PermissionCode.FINANCE_PAYABLE_READ)) &&
    canOpenRelatedPath(BUSINESS_ROUTE_PATHS.payables)
  const canOpenPurchaseOrders = canOpenRelatedPath(
    BUSINESS_ROUTE_PATHS.purchaseOrders
  )
  const canOpenQualityInspections = hasActionPermission(adminProfile, PermissionCode.QUALITY_INSPECTION_READ) && canOpenRelatedPath(
    BUSINESS_ROUTE_PATHS.qualityInspections
  )
  const canReadInventory = hasActionPermission(adminProfile, PermissionCode.WAREHOUSE_INVENTORY_READ)
  const canOpenInventory = canReadInventory && canOpenRelatedPath(BUSINESS_ROUTE_PATHS.inventory)
  const relatedMenuItems = useMemo(() => {
    const items = []
    if (canOpenQualityInspections) {
      items.push({ key: 'quality-inspections', label: '来料质检' })
    }
    if (canOpenInventory) {
      items.push({ key: 'inventory', label: '库存台账' })
    }
    if (canReadReturn || canReadAdjustment) {
      items.push({
        key: 'exception-records',
        label: <span title={saving ? '当前操作完成后可查看记录' : undefined}>退货与调整记录</span>,
        disabled: saving,
      })
    }
    return items
  }, [
    canOpenInventory,
    canOpenQualityInspections,
    canReadReturn,
    canReadAdjustment,
    saving,
  ])
  const relatedActionAvailability = resolveRelatedRecordActionAvailability({
    authorized: relatedMenuItems.length > 0,
    record: selectedRow,
    itemCount: relatedMenuItems.length,
  })
  const receiptCanPost = selectedRow?.can_post === true && (
    selectedRow.status === PurchaseReceiptStatus.DRAFT ||
    (selectedRow.status === PurchaseReceiptStatus.POSTED && Number(selectedRow.pending_inbound_lines) > 0)
  )
  const postBlocked = !selectedRow ? '请先选择一条入库记录'
    : selectedRow.status === PurchaseReceiptStatus.CANCELLED ? '入库单已取消'
      : selectedRow.status === PurchaseReceiptStatus.POSTED && Number(selectedRow.pending_inbound_lines) === 0 ? '所有明细均已处理'
        : !receiptCanPost ? '当前没有可入库的合格行，请先完成检验或拒收处置'
          : saving ? '当前操作完成后可确认材料入库' : ''
  const payableViewAvailability = resolveBusinessActionAvailability({
    authorized: canViewPayable,
    selected: Boolean(selectedRow),
    relevant: selectedRow?.status === PurchaseReceiptStatus.POSTED,
    busy: saving || financeSourceLoading,
    unavailableReason: selectedRow?.status === PurchaseReceiptStatus.CANCELLED ? '入库单已取消' : '材料入库后可查看应付',
    busyReason: '当前操作完成后可查看应付',
  })
  const materialOptions = useMemo(
    () => uniqueReferenceOptions(materials, materialOption),
    [materials]
  )
  const supplierOptions = useMemo(() => {
    const seen = new Set()
    return suppliers
      .map((supplier) => {
        const value = String(supplier?.name || '').trim()
        if (!value || seen.has(value)) return null
        seen.add(value)
        return {
          label: [supplier.code, value].filter(Boolean).join(' '),
          identity: { name: value, code: supplier.code || '' },
          value,
        }
      })
      .filter(Boolean)
  }, [suppliers])
  const unitOptions = useMemo(
    () => uniqueReferenceOptions(units, unitOption),
    [units]
  )
  const inventoryLotOptions = useMemo(
    () => uniqueReferenceOptions(inventoryLots, inventoryLotOption),
    [inventoryLots]
  )
  const warehouseOptions = useMemo(
    () => uniqueReferenceOptions(warehouses, warehouseOptionFromRecord),
    [warehouses]
  )
  const getPurchaseReceiptItemFields = useCallback(
    (item) => [
      {
        key: 'material',
        label: '材料',
        value: referenceLabel(materialOptions, item?.material_id, '材料'),
        wide: true,
        strong: true,
      },
      {
        key: 'warehouse',
        label: '仓库',
        value: referenceLabel(warehouseOptions, item?.warehouse_id, '仓库'),
      },
      {
        key: 'lot',
        label: '批次',
        value: referenceLabel(inventoryLotOptions, item?.lot_id, '批次'),
        wide: true,
      },
      { key: 'lot_no', label: '批次号', value: optionalText(item?.lot_no) },
      {
        key: 'quantity',
        label: '本次实点数量',
        value: formatQuantity(item?.quantity),
        rowStart: true,
      },
      {
        key: 'declared_quantity',
        label: '送货标示数量',
        value:
          item?.declared_quantity == null
            ? '未提供'
            : formatQuantity(item.declared_quantity),
      },
      {
        key: 'arrival_difference',
        label: '实点与标示差异',
        value: arrivalDifference(item?.quantity, item?.declared_quantity),
      },
      {
        key: 'unit',
        label: '单位',
        value: referenceLabel(unitOptions, item?.unit_id, '单位'),
      },
      {
        key: 'unit_price',
        label: '单价',
        value: optionalText(item?.unit_price),
      },
      { key: 'amount', label: '金额', value: optionalText(item?.amount) },
      { key: 'inbound_result', label: '入库结果', value: purchaseReceiptLineInboundLabel(item) },
      ...(item?.price_confirmed_later ? [{ key: 'price_source', label: '价格来源', value: '采购单补价确认' }] : []),
      {
        key: 'purchase_order_item',
        label: '采购订单行',
        value: item?.purchase_order_item_id
          ? item?.source_line_no
            ? `来源第 ${item.source_line_no} 行`
            : '已关联采购订单行'
          : '-',
      },
      {
        key: 'source_line_no',
        label: '来源行号',
        value: optionalText(item?.source_line_no),
      },
      {
        key: 'note',
        label: '备注',
        value: optionalText(item?.note),
        fullWidth: true,
      },
    ],
    [inventoryLotOptions, materialOptions, unitOptions, warehouseOptions]
  )
  const openRelatedTable = ({ key }) => {
    if (!selectedRow?.id || !relatedMenuItems.some((item) => item.key === key)) return
    if (key === 'exception-records') {
      if ((canReadReturn || canReadAdjustment) && !saving) {
        setReceiptExceptionRecordsOpen(true)
      }
      return
    }
    const pathByKey = {
      'quality-inspections': relatedDocumentRoute(
        BUSINESS_ROUTE_PATHS.qualityInspections,
        { purchase_receipt_id: selectedRow.id },
        {
          keyword: selectedRow.receipt_no,
          source: 'purchase-receipt',
          fields: ['source_no'],
        }
      ),
      inventory: relatedDocumentRoute(
        BUSINESS_ROUTE_PATHS.inventory,
        {
          source_type: 'PURCHASE_RECEIPT',
          source_id: selectedRow.id,
          view: 'txns',
        },
        {
          keyword: selectedRow.receipt_no,
          source: 'purchase-receipt',
          fields: ['source_no'],
        }
      ),
    }
    const targetPath = pathByKey[key]
    if (targetPath) {
      navigate(targetPath)
    }
  }

  const receiptListParams = useMemo(
    () =>
      compactParams({
        status: statusFilter,
        keyword: trimOptional(
          linkedDocumentRequestKeyword({
            localKeyword: keyword,
            linkedKeyword,
            hasExactContext: Boolean(routeReceiptID || routePurchaseOrderID),
          })
        ),
        supplier_name: supplierFilter || undefined,
        date_field: dateFilterField,
        date_from: dateFilterStart || undefined,
        date_to: dateFilterEnd || undefined,
        material_id: materialFilter || undefined,
        warehouse_id: (canReadInventory && warehouseFilter) || undefined,
        lot_id: lotFilter || undefined,
        purchase_order_id: routePurchaseOrderID || undefined,
      }),
    [
      dateFilterEnd,
      dateFilterField,
      dateFilterStart,
      keyword,
      linkedKeyword,
      lotFilter,
      materialFilter,
      routePurchaseOrderID,
      routeReceiptID,
      statusFilter,
      supplierFilter,
      canReadInventory,
      warehouseFilter,
    ]
  )

  const loadRows = useCallback(async () => {
    const request = beginLatestRequest('rows')
    setStatusCounts(null)
    setLoading(true)
    try {
      const routeSelectedID = Number(routeReceiptID || 0)
      const [data, routeReceipt] = await Promise.all([
        listPurchaseReceipts(
          {
            ...receiptListParams,
            include_status_counts: true,
            ...getBusinessPaginationParams(pagination),
          },
          { signal: request.signal }
        ),
        routeSelectedID > 0
          ? getPurchaseReceipt(
              { id: routeSelectedID },
              { signal: request.signal }
            )
          : Promise.resolve(null),
      ])
      if (!request.isCurrent()) {
        return null
      }
      const listedRows = Array.isArray(data?.purchase_receipts)
        ? data.purchase_receipts
        : []
      const exactPage = resolveExactRecordPage({
        records: listedRows,
        exactRecord: routeReceipt,
        hasExactContext: routeSelectedID > 0,
        total: Number(data?.total || 0),
      })
      setStatusCounts(resolveBusinessStatusCounts(data, {
        hasExactContext: routeSelectedID > 0, exactRecord: routeReceipt,
      }))
      const nextRows = exactPage.records
      setReadErrors((current) => ({ ...current, rows: null }))
      setRows(nextRows)
      setSelectedRow((current) => {
        if (routeSelectedID > 0) {
          return routeReceipt
        }
        return current?.id
          ? nextRows.find((item) => item.id === current.id) || null
          : null
      })
      setTotal(exactPage.total)
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) {
        return null
      }
      setRows([])
      setSelectedRow(null)
      setTotal(0)
      setReadErrors((current) => ({ ...current, rows: getActionErrorMessage(error, '加载采购入库单') }))
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [beginLatestRequest, pagination, receiptListParams, routeReceiptID])

  const clearRouteContext = useCallback(
    (keys) => {
      const nextParams = clearLinkedDocumentParams(searchParams)
      const keysToDelete =
        Array.isArray(keys) && keys.length > 0
          ? keys
          : ['purchase_order_id', 'receipt_id', 'source_type', 'source_id']
      keysToDelete.forEach((key) => nextParams.delete(key))
      setSearchParams(nextParams, { replace: true })
      resetBusinessPaginationCurrent(setPagination)
    },
    [searchParams, setPagination, setSearchParams]
  )

  useEffect(() => {
    loadRows()
  }, [loadRows])

  const loadReferenceOptions = useCallback(async () => {
    const request = beginLatestRequest('receipt-references')
    try {
      const [unitResult, warehouseResult] = await Promise.all([
        listAllUnits({}, { signal: request.signal }),
        canReadInventory ? listAllWarehouses({ active_only: true }, { signal: request.signal }) : {},
      ])
      if (!request.isCurrent()) return null
      setReadErrors((current) => ({ ...current, references: null }))
      setUnits(unitResult.units || [])
      setWarehouses(warehouseResult.warehouses || [])
      return true
    } catch (error) {
      if (isRpcAbortError(error) || !request.isCurrent()) return null
      setReadErrors((current) => ({ ...current, references: getActionErrorMessage(error, '加载收货单位和仓库') }))
      return false
    } finally { request.finish() }
  }, [beginLatestRequest, canReadInventory])

  useEffect(() => {
    loadReferenceOptions()
  }, [loadReferenceOptions])

  useEffect(() => {
    return outletContext?.registerPageRefresh?.(() => refreshPageReads(loadRows(), loadReferenceOptions()))
  }, [loadRows, loadReferenceOptions, outletContext])

  const runReceiptAction = useCallback(
    async (receipt, action) => {
      if (!receipt?.id) return
      const actionKey = action === postPurchaseReceipt ? 'post' : 'cancel'
      const presentation = purchaseFactActionPresentation('receipt', receipt, actionKey)
      setSaving(true)
      try {
        const nextReceipt = requireSourceActionRecord(await action({ id: receipt.id }), receipt.id)
        setSelectedRow(nextReceipt)
        const successText = actionKey === 'post'
          ? purchaseFactActionPresentation('receipt', nextReceipt).success
          : presentation.success
        reportBusinessResult(successText, nextReceipt)
        message.success(successText)
        await loadRows()
      } catch (error) {
        message.error(getActionErrorMessage(error, presentation.label))
      } finally {
        setSaving(false)
      }
    },
    [loadRows, reportBusinessResult]
  )

  const closeReceiptException = useCallback(() => {
    beginExceptionRequest('exception').finish()
    setReceiptExceptionMode(null)
    setReceiptExceptionSource(null)
    setSaving(false)
  }, [beginExceptionRequest])

  const openReceiptException = useCallback((mode) => {
    const access = exceptionAccessRef.current[mode]
    if (!access?.allowed) {
      message.warning(access?.reason)
      return
    }
    if (!selectedRow || selectedRow.status !== PurchaseReceiptStatus.POSTED) return
    setReceiptExceptionSource(selectedRow)
    setReceiptExceptionMode(mode)
  }, [selectedRow])

  useEffect(() => {
    if (receiptExceptionMode && !exceptionAccessRef.current[receiptExceptionMode].allowed) {
      closeReceiptException()
      message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
    }
  }, [canCreateReturn, canCreateAdjustment, receiptExceptionMode, closeReceiptException])

  const submitReceiptException = useCallback(
    async (values) => {
      const receipt = receiptExceptionSource
      const mode = receiptExceptionMode
      if (!receipt?.id || !['return', 'adjustment'].includes(mode) || exceptionInFlightRef.current) return
      if (!exceptionAccessRef.current[mode].allowed) {
        closeReceiptException()
        message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
        return
      }
      const request = beginExceptionRequest('exception')
      exceptionInFlightRef.current = true
      const scope = `${mode}:${receipt.id}`
      let attempt
      setSaving(true)
      try {
        const sourcePayload =
          mode === 'return'
            ? buildPurchaseReturnFromReceiptPayload(values, receipt)
            : buildPurchaseReceiptAdjustmentPayload(values, receipt)
        const payload = {
          ...sourcePayload,
          customer_key: activeCustomerKey || undefined,
        }
        attempt = exceptionAttemptsRef.current.prepare(scope, payload)
        const businessNo = sourceBusinessActionNo(
          mode === 'return' ? 'PRT' : 'PRA',
          receipt.receipt_no,
          attempt.params.idempotency_key
        )
        let createdRecord
        if (mode === 'return') {
          createdRecord = await createPurchaseReturnFromReceipt({
            ...attempt.params,
            return_no: businessNo,
          })
        } else {
          createdRecord = await createPurchaseReceiptAdjustmentFromReceipt({
            ...attempt.params,
            adjustment_no: businessNo,
          })
        }
        if (
          Number(createdRecord?.id || 0) <= 0 ||
          Number(createdRecord?.purchase_receipt_id || 0) !==
            Number(receipt.id) ||
          String(createdRecord?.status || '').toUpperCase() !==
            (mode === 'return' ? PurchaseReturnStatus.DRAFT : PurchaseReceiptAdjustmentStatus.DRAFT)
        ) {
          const error = new Error('采购异常记录返回结果无法确认')
          error.isInvalidResponse = true
          throw error
        }
        exceptionAttemptsRef.current.settle(scope, attempt)
        if (!request.isCurrent() || !exceptionAccessRef.current[mode].allowed) return
        reportBusinessResult(mode === 'return' ? '采购退货草稿已生成' : '入库调整草稿已生成', createdRecord)
        message.success(
          mode === 'return' ? '采购退货草稿已生成' : '入库调整草稿已生成'
        )
        closeReceiptException()
        if (
          (mode === 'return' && canReadReturn) ||
          (mode === 'adjustment' && canReadAdjustment)
        ) {
          setReceiptExceptionRecordsOpen(true)
        }
        await loadRows()
      } catch (error) {
        const retained = attempt
          ? exceptionAttemptsRef.current.settle(scope, attempt, error)
          : isSourceBusinessActionResultUnknown(error)
        if (!request.isCurrent()) return
        if (isSourceActionPermissionDenied(error)) {
          closeReceiptException()
          message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
          return
        }
        if (retained) {
          message.warning(
            '暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录'
          )
        } else {
          message.error(
            getActionErrorMessage(
              error,
              mode === 'return' ? '生成采购退货' : '生成入库调整'
            )
          )
        }
      } finally {
        exceptionInFlightRef.current = false
        if (request.isCurrent()) {
          setSaving(false)
          request.finish()
        }
      }
    },
    [
      activeCustomerKey,
      canReadAdjustment,
      canReadReturn,
      loadRows,
      receiptExceptionMode,
      receiptExceptionSource,
      beginExceptionRequest,
      closeReceiptException,
      reportBusinessResult,
    ]
  )

  const purchasePayableScope = financeSourceReceipt?.id
    ? `purchase-receipt-payable:${financeSourceReceipt.id}`
    : ''
  useEffect(() => {
    if (financeSourceReceipt && !canCreatePayable) {
      setFinanceSourceReceipt(null)
      message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
    }
  }, [canCreatePayable, financeSourceReceipt])
  const financeSourceInitialValues = useMemo(() => {
    if (!purchasePayableScope) return undefined
    const retained = financeSourceAttemptsRef.current.peek(purchasePayableScope)
    return retained
      ? financeBusinessSourceFormValuesFromRequest(retained.params)
      : undefined
  }, [purchasePayableScope])

  const openPurchaseReceiptPayable = useCallback(
    (receipt) => {
      if (!canCreatePayable) {
        message.warning(payableSourceAccess.reason)
        return
      }
      if (
        !receipt?.id ||
        (String(receipt.status || '').toUpperCase() !== PurchaseReceiptStatus.POSTED || Number(receipt.pending_inbound_lines) > 0)
      ) {
        message.warning('请先完成本收货单的入库或拒收处置，再生成应付')
        return
      }
      setFinanceSourceReceipt(receipt)
    },
    [canCreatePayable, payableSourceAccess.reason]
  )

  useTaskBusinessEditor({
    record: selectedRow,
    enabled: outletContext?.taskBusiness?.task?.task_group === 'handoff_receipt_payable' &&
      selectedRow?.id === outletContext.taskBusiness.task.source_id && canCreatePayable &&
      selectedRow.status === PurchaseReceiptStatus.POSTED && Number(selectedRow.pending_inbound_lines) === 0,
    open: openPurchaseReceiptPayable,
  })

  const closePurchaseReceiptPayable = useCallback(() => {
    if (financeSourceInFlightRef.current) return
    setFinanceSourceReceipt(null)
  }, [])

  const submitPurchaseReceiptPayable = useCallback(
    async (values) => {
      const receipt = financeSourceReceipt
      if (
        financeSourceInFlightRef.current ||
        !canCreatePayable ||
        !receipt?.id
      ) {
        return
      }
      const scope = `purchase-receipt-payable:${receipt.id}`
      let attempt
      try {
        const payload = {
          ...buildPurchaseReceiptPayablePayload(values, receipt),
          customer_key: activeCustomerKey || undefined,
        }
        attempt = financeSourceAttemptsRef.current.prepare(scope, payload)
      } catch (error) {
        message.error(getActionErrorMessage(error, '准备应付草稿'))
        return
      }

      financeSourceInFlightRef.current = true
      setFinanceSourceLoading(true)
      try {
        const payable = await createPayableFromPurchaseReceipt(attempt.params)
        financeSourceAttemptsRef.current.settle(scope, attempt, null)
        setFinanceSourceReceipt(null)
        await reportBusinessResult('应付草稿已生成，待核对并过账', payable)
        message.success('应付草稿已生成，待核对并过账')
        await loadRows()
      } catch (error) {
        const retained = financeSourceAttemptsRef.current.settle(
          scope,
          attempt,
          error
        )
        if (isSourceActionPermissionDenied(error)) {
          setFinanceSourceReceipt(null)
          message.warning(SOURCE_ACCESS_REVOKED_MESSAGE)
        } else if (retained) {
          message.warning(
            '暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录'
          )
        } else {
          message.error(getActionErrorMessage(error, '生成应付'))
        }
      } finally {
        financeSourceInFlightRef.current = false
        setFinanceSourceLoading(false)
      }
    },
    [activeCustomerKey, canCreatePayable, financeSourceReceipt, loadRows, reportBusinessResult]
  )

  const viewPurchaseReceiptPayable = useCallback(
    (receipt) => {
      if (!receipt?.id) return
      navigate(
        relatedDocumentRoute(
          BUSINESS_ROUTE_PATHS.payables,
          { source_type: 'PURCHASE_RECEIPT', source_id: receipt.id },
          {
            keyword: receipt.receipt_no,
            source: 'purchase-receipt',
            fields: ['source_no'],
          }
        )
      )
    },
    [navigate]
  )

  const selectedRowLabel = selectedRow
    ? `${selectedRow.receipt_no || '采购入库单已关联'} / ${
        selectedRow.supplier_name || '未填写供应商'
      }`
    : '请先选择一张采购入库单'

  const openPurchaseReceiptDetails = useCallback((receipt) => {
    if (!receipt?.id) return
    setSelectedRow(receipt)
    setDetailReceipt(receipt)
  }, [])

  const columns = useMemo(
    () =>
      applyBusinessColumnSorters([
        {
          defaultPriority: 10,
          title: '入库单号',
          exportTitle: '入库单号',
          dataIndex: 'receipt_no',
          copyable: true,
          detailCopyable: true,
          width: 160,
          sortType: 'text',
        },
        {
          defaultPriority: 20,
          align: 'center',
          title: '状态',
          exportTitle: '状态',
          dataIndex: 'status',
          width: 110,
          sortType: 'text',
          render: statusTag,
          exportValue: (record) => receiptStatusLabel(record?.status, record, { emptyText: '' }),
        },
        {
          align: 'left',
          defaultPriority: 30,
          title: '供应商',
          exportTitle: '供应商',
          dataIndex: 'supplier_name',
          copyable: true,
          width: 180,
          sortType: 'text',
        },
        {
          defaultPriority: 40,
          align: 'center',
          title: '收货日期',
          exportTitle: '收货日期',
          dataIndex: 'received_at',
          width: 130,
          sortType: 'date',
          render: formatUnixDate,
          exportValue: (record) => formatUnixDate(record?.received_at, { emptyText: '' }),
        },
        {
          defaultPriority: 45,
          title: '采购订单',
          exportTitle: '采购订单',
          dataIndex: 'purchase_order_no',
          copyable: true,
          detailCopyable: true,
          width: 180,
          sortType: 'text',
          render: (_, record) => (
            <BusinessSourceDocument
              type="PURCHASE_ORDER"
              id={record.purchase_order_id}
              number={record.purchase_order_no}
              showType={false}
              fallback="—"
            />
          ),
          exportValue: (record) => record.purchase_order_no || '',
        },
        {
          defaultPriority: 70,
          align: 'center',
          title: '过账时间',
          exportTitle: '过账时间',
          dataIndex: 'posted_at',
          width: 170,
          sortType: 'date',
          render: formatUnixDateTime,
          exportValue: (record) => formatUnixDateTime(record?.posted_at, { emptyText: '' }),
        },
        {
          align: 'right',
          defaultPriority: 60,
          title: '明细行数',
          exportTitle: '明细行数',
          key: 'item_count',
          hidden: true,
          width: 100,
          sortValue: receiptItemCount,
          render: (_, record) => receiptItemCount(record),
          exportValue: receiptItemCount,
        },
        {
          align: 'left',
          defaultPriority: 50,
          title: '收货数量',
          exportTitle: '收货数量',
          key: 'quantity_total',
          width: 200,
          sortValue: receiptQuantityTotal,
          showSorterTooltip: { title: '当前页先按单位分组，同单位按数量排序', target: 'sorter-icon' },
          sorter: (left, right, order) =>
            comparePurchaseReceiptQuantityTotals(left?.items, right?.items, order, left.id, right.id),
          render: (_, record) => {
            const quantity = purchaseReceiptQuantitySummary(record.items, unitOptions)
            const inboundLabel = record.status === PurchaseReceiptStatus.CANCELLED ? '原入库' : '已入库'
            const result = [`${inboundLabel} ${quantity.posted}`]
            if (quantity.disposed) result.push(`拒收已处置 ${quantity.disposed}`)
            return <BusinessCellStack primary={`收货 ${quantity.received}`} secondary={result.join(' · ')} />
          },
          exportValue: (record) =>
            formatUnitQuantitySummary(record.items, 'quantity', unitOptions, { emptyText: '' }),
        },
        {
          align: 'left',
          title: '备注',
          exportTitle: '备注',
          dataIndex: 'note',
          width: 300,
          sortable: false,
        },
      ]),
    [unitOptions]
  )
  const {
    tableColumns,
    exportColumns,
    visibleColumns,
    openColumnOrder,
    columnOrderModal,
  } = useBusinessColumnOrder({
    adminProfile,
    moduleKey: 'inbound',
    moduleTitle: '采购入库',
    columns,
  })
  const loadExportRows = useCallback(
    async ({ signal }) => {
      const routeSelectedID = Number(routeReceiptID || 0)
      if (routeSelectedID > 0) {
        const receipt = await getPurchaseReceipt(
          { id: routeSelectedID },
          { signal }
        )
        return receipt ? [receipt] : []
      }
      const result = await listAllPurchaseReceipts(receiptListParams, {
        signal,
      })
      return result?.purchase_receipts
    },
    [receiptListParams, routeReceiptID]
  )
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: 'purchase-receipts-export',
    loadRows: loadExportRows,
    filename: `采购入库-${currentBusinessDate()}`,
    columns: exportColumns,
    recordLabel: '采购入库单',
  })
  const activeFilterCount = [
    supplierFilter,
    materialFilter,
    warehouseFilter,
    lotFilter,
    dateFilterStart || dateFilterEnd,
    routePurchaseOrderID,
    routeReceiptID,
  ].filter(Boolean).length
  const clearFilters = useCallback(() => {
    setSupplierFilter('')
    setMaterialFilter('')
    setWarehouseFilter('')
    setLotFilter('')
    setDateFilterField('received_at')
    setDateFilterStart('')
    setDateFilterEnd('')
    setKeyword(resolvedRouteKeyword || linkedKeyword || keyword)
    clearRouteContext()
  }, [
    clearRouteContext,
    setKeyword,
    keyword,
    linkedKeyword,
    resolvedRouteKeyword,
    setDateFilterEnd,
    setDateFilterField,
    setDateFilterStart,
    setLotFilter,
    setMaterialFilter,
    setSupplierFilter,
    setWarehouseFilter,
  ])

  const referenceReceipts = [...rows, selectedRow, detailReceipt, receiptExceptionSource, financeSourceReceipt].filter(Boolean)
  const referenceItems = referenceReceipts.flatMap((row) => row.items || [])
  useReferenceHydration({
    suppliers: { ids: [...referenceReceipts.map((row) => row.supplier_id), supplierFilter], records: suppliers, onRecords: mergeSuppliers, enabled: canReadReference(adminProfile, 'suppliers') },
    materials: { ids: [...referenceItems.map((row) => row.material_id), materialFilter], records: materials, onRecords: mergeMaterials, enabled: canReadReference(adminProfile, 'materials') },
    inventory_lots: { ids: [...referenceItems.map((row) => row.lot_id), lotFilter], records: inventoryLots, onRecords: mergeInventoryLots, enabled: canReadReference(adminProfile, 'inventory_lots') },
  }, adminProfile, rows)

  return (
    <ReferenceRecordsProvider component={BusinessPageLayout} adminProfile={adminProfile} handlers={{ suppliers: mergeSuppliers, materials: mergeMaterials, inventory_lots: mergeInventoryLots }} inWorkspace className="erp-purchase-receipts-page">
      <PageHeaderCard compact title={getBusinessDocumentTitle('purchase_receipt')} />
      {(readErrors.rows || readErrors.references) && (
        <Alert
          type="error"
          showIcon
          message={readErrors.rows || readErrors.references}
          action={(
            <Button
              disabled={loading}
              onClick={() => {
                if (readErrors.rows) loadRows()
                if (readErrors.references) loadReferenceOptions()
              }}
            >
              重新读取
            </Button>
          )}
        />
      )}
      <SourceActionAccessNotice access={receiptSourceAccess} />
      <SourceActionAccessNotice access={payableSourceAccess} />
      <SourceActionAccessNotice access={returnSourceAccess} />
      <SourceActionAccessNotice access={adjustmentSourceAccess} />

      <BusinessOperationPanel
        lineage={{ pageKey: 'inbound', viewKey: 'purchase' }}
        inWorkspace
        compact
        onClearFilters={clearFilters}
        activeFilterCount={activeFilterCount}
        filters={
          <>
            <BusinessSearchInput
              value={resolvedRouteKeyword || linkedKeyword || keyword}
              {...BUSINESS_SEARCH_SCOPES.receipt}
              onSearch={(value) => {
                if (
                  resolvedRouteKeyword ||
                  linkedKeyword ||
                  routeReceiptID ||
                  routePurchaseOrderID
                ) {
                  clearRouteContext()
                }
                setKeyword(value)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <BusinessStatusFilter
              inline
              counts={statusCounts}
              loading={loading}
              exact={Boolean(routeReceiptID)}
              aria-label="单据状态"
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={(nextStatus) => {
                setStatusFilter(nextStatus)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <RemoteReferenceSelect
              component={SelectFilter}
              referenceType="suppliers"
              aria-label="供应商"
              className="erp-business-filter-control--status"
              value={supplierFilter}
              options={[{ label: '全部供应商', value: '' }, ...supplierOptions]}
              placeholder="供应商"
              showSearch
              optionFilterProp="label"
              onChange={(nextSupplier) => {
                setSupplierFilter(nextSupplier || '')
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <RemoteReferenceSelect
              component={SelectFilter}
              referenceType="materials"
              aria-label="材料"
              className="erp-business-filter-control--status"
              value={materialFilter}
              options={[{ label: '全部材料', value: '' }, ...materialOptions]}
              placeholder="材料"
              showSearch
              optionFilterProp="label"
              onChange={(nextMaterial) => {
                setMaterialFilter(nextMaterial || '')
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            {canReadInventory && (
              <SelectFilter
                aria-label="仓库"
                className="erp-business-filter-control--status"
                value={warehouseFilter}
                options={[{ label: '全部仓库', value: '' }, ...warehouseOptions]}
                placeholder="仓库"
                showSearch
                optionFilterProp="label"
                onChange={(nextWarehouse) => {
                  setWarehouseFilter(nextWarehouse || '')
                  resetBusinessPaginationCurrent(setPagination)
                }}
              />
            )}
            <RemoteReferenceSelect
              component={SelectFilter}
              referenceType="inventory_lots"
              aria-label="批次"
              className="erp-business-filter-control--status"
              value={lotFilter}
              options={[
                { label: '全部批次', value: '' },
                ...inventoryLotOptions,
              ]}
              placeholder="批次"
              showSearch
              optionFilterProp="label"
              onChange={(nextLot) => {
                setLotFilter(nextLot || '')
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            <DateRangeFilter
              options={DATE_FILTER_OPTIONS}
              value={dateFilterField}
              startValue={dateFilterStart}
              endValue={dateFilterEnd}
              onRangeChange={(from, to, field) => {
                setDateFilterField(field)
                setDateFilterStart(from)
                setDateFilterEnd(to)
                resetBusinessPaginationCurrent(setPagination)
              }}
            />
            {routePurchaseOrderID ? (
              <Tag
                closable
                color="blue"
                onClose={() => clearRouteContext(['purchase_order_id'])}
              >
                已按采购订单筛选
              </Tag>
            ) : null}
            {routeReceiptID ? (
              <Tag
                closable
                color="blue"
                onClose={() =>
                  clearRouteContext(['receipt_id', 'source_type', 'source_id'])
                }
              >
                已按采购入库筛选
              </Tag>
            ) : null}
          </>
        }
        actions={
          <BusinessListToolbarActions
            moduleTitle="采购入库"
            exportItems={!outletContext?.taskBusiness ? [receiptExport(
              loadExportRows, canReadReference(adminProfile, 'materials'), canOpenPurchaseOrders && hasActionPermission(adminProfile, PermissionCode.PURCHASE_ORDER_READ)
            )] : []}
            onExport={exportRows}
            exportDisabled={loading || exporting || total === 0}
            exportState={{ exporting, loading, failed: readErrors.rows }}
            onOpenColumnOrder={openColumnOrder}
          />
        }
      >
        <SelectionActionBar
          embedded
          selectedCount={selectedRow ? 1 : 0}
          nodeHint={selectedRow && receiptStatusLabel(selectedRow.status, selectedRow)}
          selectedLabel={selectedRowLabel}
          boundaryText="草稿作废不更新库存；已过账入库取消由系统按采购入库规则恢复库存。页面不会绕过这些规则直接修改库存。"
        >
          <SelectionClearAction
            selectedCount={selectedRow ? 1 : 0}
            selectionLabel="入库记录"
            onClear={() => setSelectedRow(null)}
          />
          <BusinessTaskActions
            sourceType="purchase_receipt"
            record={selectedRow}
            adminProfile={adminProfile}
          />
          {relatedActionAvailability.visible ? (
            <BusinessActionTooltip
              disabled={relatedActionAvailability.disabled}
              disabledReason={
                !selectedRow
                  ? '请先选择一条入库记录'
                  : relatedActionAvailability.disabledReason
              }
            >
              <Dropdown
                trigger={['click']}
                destroyOnHidden
                disabled={relatedActionAvailability.disabled}
                menu={{
                  items: relatedMenuItems,
                  onClick: openRelatedTable,
                }}
              >
                <Button
                  size="small"
                  icon={recordActionIcons.related}
                  data-business-action-key="related-records"
                  data-business-action-role="related"
                  disabled={relatedActionAvailability.disabled}
                >
                  相关单据 <DownOutlined aria-hidden="true" />
                </Button>
              </Dropdown>
            </BusinessActionTooltip>
          ) : null}
          <BusinessActionTooltip
            disabled={!selectedRow}
            disabledReason="请先选择一条入库记录"
          >
            <Button
              data-business-action-key="view-details"
              data-business-action-role="view"
              size="small"
              icon={recordActionIcons.view}
              disabled={!selectedRow}
              onClick={() => openPurchaseReceiptDetails(selectedRow)}
            >
              查看详情
            </Button>
          </BusinessActionTooltip>
          <BusinessAttachmentModalButton
            ownerType="purchase_receipt"
            ownerId={selectedRow?.id}
            modalTitle="入库附件"
            panelTitle="入库附件"
            description="上传送货单、物流单、仓库收货照片或异常说明；附件不能代替入库确认。"
            canUpload={canCreate || canPost}
            canWithdraw={canPost}
            disabled={!selectedRow}
            disabledReason="请先选择一条入库记录"
            buttonProps={{ 'data-business-action-key': 'attachments' }}
          />
          {canCreateReturn ? (
            <BusinessActionTooltip
              disabled={
                !selectedRow || selectedRow.status !== PurchaseReceiptStatus.POSTED || saving
              }
              disabledReason={
                !selectedRow
                  ? '请先选择一条入库记录'
                  : selectedRow.status !== PurchaseReceiptStatus.POSTED
                    ? selectedRow.status === PurchaseReceiptStatus.CANCELLED ? '入库单已取消' : '入库记录过账后可生成采购退货'
                    : saving
                      ? '当前操作完成后可生成采购退货'
                      : ''
              }
            >
              <Button
                icon={recordActionIcons.withdraw}
                data-business-action-key="create-return"
                data-business-action-placement="more"
                data-business-action-role="secondary"
                data-business-action-group="business"
                size="small"
                disabled={
                  !selectedRow || selectedRow.status !== PurchaseReceiptStatus.POSTED || saving
                }
                onClick={() => openReceiptException('return')}
              >
                生成采购退货
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canCreateAdjustment ? (
            <BusinessActionTooltip
              disabled={
                !selectedRow || selectedRow.status !== PurchaseReceiptStatus.POSTED || saving
              }
              disabledReason={
                !selectedRow
                  ? '请先选择一条入库记录'
                  : selectedRow.status !== PurchaseReceiptStatus.POSTED
                    ? selectedRow.status === PurchaseReceiptStatus.CANCELLED ? '入库单已取消' : '入库记录过账后可登记入库调整'
                    : saving
                      ? '当前操作完成后可登记入库调整'
                      : ''
              }
            >
              <Button
                icon={recordActionIcons.adjust}
                data-business-action-key="create-adjustment"
                data-business-action-role="secondary"
                data-business-action-group="business"
                size="small"
                disabled={
                  !selectedRow || selectedRow.status !== PurchaseReceiptStatus.POSTED || saving
                }
                onClick={() => openReceiptException('adjustment')}
              >
                登记入库调整
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {payableViewAvailability.visible ? (
            <BusinessActionTooltip
              disabled={payableViewAvailability.disabled}
              disabledReason={payableViewAvailability.disabledReason}
            >
              <Button
                icon={recordActionIcons.payable}
                data-business-action-key="view-payable"
                data-business-action-role="related"
                size="small"
                disabled={payableViewAvailability.disabled}
                onClick={() => viewPurchaseReceiptPayable(selectedRow)}
              >
                查看应付
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canReadInvoiceCheck && (
            <BusinessActionTooltip
              disabled={selectedRow?.status !== PurchaseReceiptStatus.POSTED}
              disabledReason={selectedRow ? '确认采购入库后可核对供应商发票' : '请先选择一张采购入库单'}
            >
              <Button
                data-business-action-key="invoice-check"
                data-business-action-role="secondary"
                size="small"
                disabled={selectedRow?.status !== PurchaseReceiptStatus.POSTED}
                onClick={() => setInvoiceReceipt(selectedRow)}
              >
                三单核对
              </Button>
            </BusinessActionTooltip>
          )}
          {canCreatePayable ? (
            <BusinessActionTooltip
              disabled={
                !selectedRow ||
                selectedRow.status !== PurchaseReceiptStatus.POSTED || Number(selectedRow.pending_inbound_lines) > 0 ||
                saving ||
                financeSourceLoading
              }
              disabledReason={
                !selectedRow
                  ? '请先选择一条入库记录'
                  : selectedRow.status !== PurchaseReceiptStatus.POSTED
                    ? selectedRow.status === PurchaseReceiptStatus.CANCELLED ? '入库单已取消' : '入库记录过账后可生成应付'
                    : Number(selectedRow.pending_inbound_lines) > 0 ? '仍有未入库或未处置的明细' : '当前操作完成后可生成应付'
              }
            >
              <Button
                icon={recordActionIcons.createBill}
                data-business-action-key="create-payable"
                data-business-action-role="action"
                size="small"
                disabled={
                  !selectedRow ||
                  selectedRow.status !== PurchaseReceiptStatus.POSTED || Number(selectedRow.pending_inbound_lines) > 0 ||
                  saving ||
                  financeSourceLoading
                }
                onClick={() => openPurchaseReceiptPayable(selectedRow)}
              >
                生成应付
              </Button>
            </BusinessActionTooltip>
          ) : null}
          {canPost ? (
            <BusinessActionTooltip
              disabled={Boolean(postBlocked)}
              disabledReason={postBlocked}
            >
              <Popconfirm
                title={purchaseFactActionPresentation('receipt', selectedRow).title}
                onConfirm={() =>
                  runReceiptAction(
                    selectedRow,
                    postPurchaseReceipt
                  )
                }
                okText={purchaseFactActionPresentation('receipt', selectedRow).label}
                cancelText="返回"
              >
                <Button
                  data-business-action-key="post"
                  data-business-action-role="primary"
                  size="small"
                  type="primary"
                  className="erp-business-module-status-action"
                  icon={recordActionIcons.confirm}
                  disabled={Boolean(postBlocked)}
                >
                  {purchaseFactActionPresentation('receipt', selectedRow).label}
                </Button>
              </Popconfirm>
            </BusinessActionTooltip>
          ) : null}
          {canPost || canCancelDraft ? (
            <BusinessActionTooltip
              disabled={
                !selectedRow ||
                !(canPost ? [PurchaseReceiptStatus.DRAFT, PurchaseReceiptStatus.POSTED] : [PurchaseReceiptStatus.DRAFT]).includes(
                  selectedRow.status
                ) ||
                saving
              }
              disabledReason={
                !selectedRow
                  ? '请先选择一条入库记录'
                  : !(canPost ? [PurchaseReceiptStatus.DRAFT, PurchaseReceiptStatus.POSTED] : [PurchaseReceiptStatus.DRAFT]).includes(
                        selectedRow.status
                      )
                    ? selectedRow.status === PurchaseReceiptStatus.POSTED
                      ? '当前岗位只能作废未入库的草稿，不能冲正已入库记录'
                      : '已取消入库记录不能再次取消'
                    : saving
                      ? '当前操作完成后可继续'
                      : ''
              }
            >
              <Popconfirm
                title={purchaseFactActionPresentation('receipt', selectedRow, 'cancel').title}
                description={purchaseFactActionPresentation('receipt', selectedRow, 'cancel').description}
                onConfirm={() =>
                  runReceiptAction(
                    selectedRow,
                    selectedRow?.status === PurchaseReceiptStatus.DRAFT && canCancelDraft
                      ? cancelPurchaseReceiptDraft
                      : cancelPurchaseReceipt
                  )
                }
                okText={purchaseFactActionPresentation('receipt', selectedRow, 'cancel').label}
                cancelText="返回"
              >
                <Button
                  data-business-action-key="cancel"
                  data-business-action-role="danger"
                  size="small"
                  danger
                  className="erp-business-module-status-action"
                  icon={recordActionIcons.cancel}
                  disabled={
                    !selectedRow ||
                    !(canPost ? [PurchaseReceiptStatus.DRAFT, PurchaseReceiptStatus.POSTED] : [PurchaseReceiptStatus.DRAFT]).includes(
                      selectedRow.status
                    ) ||
                    saving
                  }
                >
                  取消入库
                </Button>
              </Popconfirm>
            </BusinessActionTooltip>
          ) : null}
        </SelectionActionBar>
      </BusinessOperationPanel>

      {canReadInvoiceCheck && (
        <PurchaseInvoiceCheckEditor
          receiptID={invoiceReceipt?.id}
          canSave={canSaveInvoiceCheck}
          onClose={() => setInvoiceReceipt(null)}
        />
      )}
      <BusinessDataTable
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={tableColumns}
        taskDetailColumns={visibleColumns}
        pagination={createBusinessTablePagination({
          pagination,
          total,
          onChange: (current, pageSize) => setPagination({ current, pageSize }),
        })}
        scroll={{ x: 1320 }}
        rowSelection={{
          type: 'radio',
          selectedRowKeys: selectedRow ? [selectedRow.id] : [],
          onChange: (_keys, selectedRows) =>
            setSelectedRow(selectedRows[0] || null),
        }}
        rowClassName={(record) =>
          record.id === selectedRow?.id ? 'ant-table-row-selected' : ''
        }
        onRow={(record) => ({
          onClick: () => setSelectedRow(record),
        })}
        onOpenRecord={openPurchaseReceiptDetails}
        emptyDescription={readErrors.rows || (
          <BusinessLineageEmptyState
            pageKey="inbound"
            viewKey="purchase"
            filtered={Boolean(activeFilterCount || statusFilter || linkedKeyword || keyword)}
            onClear={() => { clearFilters(); setKeyword(''); setStatusFilter('') }}
          >暂无采购入库单
          </BusinessLineageEmptyState>
        )}
      />
      <BusinessDetailsModal
        documentType="purchase_receipt"
        documentNumber={detailReceipt?.receipt_no}
        descriptionInHelp
        columns={visibleColumns}
        description="查看采购入库单头、状态、数量汇总和完整材料明细。"
        lineItems={{
          emptyDescription: '当前采购入库单暂无明细',
          getItemFields: getPurchaseReceiptItemFields,
          getItemGroup: (item) => ({
            key: purchaseMaterialLineGroupKey(item),
            label: referenceLabel(materialOptions, item?.material_id, '材料'),
          }),
          getItemKey: (item) => item?.id,
          getItemLabel: (_item, { index }) => `明细 ${index + 1}`,
          items: detailReceipt?.items,
          title: '采购入库明细',
        }}
        open={Boolean(detailReceipt)}
        record={detailReceipt}
        title={`${getBusinessDocumentTitle('purchase_receipt')}详情`}
        onClose={() => setDetailReceipt(null)}
      />

      {receiptExceptionMode && <PurchaseReceiptExceptionModal
        open={Boolean(receiptExceptionMode)}
        mode={receiptExceptionMode}
        receipt={receiptExceptionSource}
        materialOptions={materialOptions}
        warehouseOptions={warehouseOptions}
        lotOptions={inventoryLotOptions}
        loading={saving}
        onCancel={() => {
          if (!saving) closeReceiptException()
        }}
        onSubmit={submitReceiptException}
      />}
      <FinanceBusinessSourceModal
        action={FINANCE_BUSINESS_SOURCE_ACTIONS.PURCHASE_RECEIPT_PAYABLE}
        open={Boolean(financeSourceReceipt)}
        source={financeSourceReceipt}
        initialValues={financeSourceInitialValues}
        loading={financeSourceLoading}
        onCancel={closePurchaseReceiptPayable}
        onSubmit={submitPurchaseReceiptPayable}
      />
      <PurchaseReceiptExceptionRecordsModal
        open={receiptExceptionRecordsOpen}
        receipt={selectedRow}
        customerKey={activeCustomerKey}
        canReadReturns={canReadReturn}
        canReadAdjustments={canReadAdjustment}
        canPostReturns={canPostReturn}
        canCancelReturns={canCancelReturn}
        canPostAdjustments={canPostAdjustment}
        canCancelAdjustments={canCancelAdjustment}
        onCancel={() => setReceiptExceptionRecordsOpen(false)}
        onChanged={loadRows}
      />
      {columnOrderModal}
    </ReferenceRecordsProvider>
  )
}
