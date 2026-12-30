import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  PlusOutlined,
} from '@ant-design/icons'
import { Button, Space } from 'antd'
import OrderQueryFeedback from '../components/business-list/OrderQueryFeedback.jsx'
import RemoteReferenceSelect, { ReferenceRecordsProvider } from '../components/RemoteReferenceSelect.jsx'
import { manufacturingExports } from '../components/business-list/orderWorkbookActions.mjs'
import SupplierDraftImport from '../components/business-list/SupplierDraftImport.jsx'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { filterColumnsByEffectiveFieldPolicy, resolveDefaultFieldPolicySurface } from '../utils/adminProfileSync.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { getBusinessDocumentTitle, getBusinessModule } from '../config/businessModules.mjs'
import useRelatedDocumentAccess from '../hooks/useRelatedDocumentAccess.js'
import useBusinessPageContext from '../hooks/useBusinessPageContext.js'
import useTaskBusinessEditor from '../hooks/useTaskBusinessEditor.js'
import useWorkflowTaskBusinessBusy from '../hooks/useWorkflowTaskBusinessBusy.js'

import { OutsourcingOrderStatus } from '../../common/consts/statuses.generated.mjs'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import BusinessTaskActions from '../components/workflow/BusinessTaskActions.jsx'
import BusinessStatusFilter from '../components/business-list/BusinessStatusFilter.jsx'
import { BusinessViewPanels, BusinessViewSwitch } from '../components/business-visualizations/BusinessVisualizationFrame.jsx'
import { readOutsourcingSummaryFilters, updateOutsourcingSummarySearch } from '../utils/outsourcingOrderSummary.mjs'
import { BUSINESS_SEARCH_SCOPES } from '../utils/businessSearchScopes.mjs'
import { useOutsourcingOrderLifecycle } from '../components/outsourcing-orders/useOutsourcingOrderLifecycle.jsx'
import { useOutsourcingOrderEditor } from '../components/outsourcing-orders/useOutsourcingOrderEditor.mjs'
import { useOutsourcingOrderQuery } from '../components/outsourcing-orders/useOutsourcingOrderQuery.mjs'
import { useOutsourcingSourceFacts } from '../components/outsourcing-orders/useOutsourcingSourceFacts.jsx'
import MobileOutsourcingTaskActions from '../mobile/components/MobileOutsourcingTaskActions.jsx'
import { message, useModal } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'

import { currentBusinessDate } from '../utils/businessDate.mjs'

import {
  BusinessActionTooltip,
  BusinessDataTable,
  BusinessLifecycleSecondaryAction,
  BusinessLifecyclePrimaryAction,
  BusinessOperationPanel,
  BusinessPageLayout,
  BusinessToolbarWorkspace,
  PageHeaderCard,
  BusinessSearchInput,
  SelectFilter,
  SelectionActionBar,
  SelectionClearAction,
  ToolbarButton,
} from '../components/business-list/BusinessListLayout.jsx'
import { DateRangeFilter } from '../components/business-list/BusinessDateInputs.jsx'
import { BusinessListToolbarActions, useBusinessColumnOrder } from '../components/business-list/BusinessListToolbarActions.jsx'
import { createBusinessTablePagination } from '../utils/businessPagination.mjs'

import BusinessFormPage from '../components/business-list/BusinessFormPage.jsx'
import { BusinessEditorPaneContext } from '../components/business-list/BusinessFormPageContext.js'
import BusinessFormSection from '../components/business-list/BusinessFormSection.jsx'
import BusinessRecordDetails from '../components/business-list/BusinessRecordDetails.jsx'
import BusinessDetailsModal from '../components/business-list/BusinessDetailsModal.jsx'
import { outsourcingOrderLineGroupKey } from '../utils/sourceDocumentLineGroupKeys.mjs'

import BusinessAttachmentPanel from '../components/business-list/BusinessAttachmentPanel.jsx'
import LifecycleScopeFilter from '../components/business-list/LifecycleScopeFilter.jsx'
import OutsourcingOrderForm, {
} from '../components/outsourcing-orders/OutsourcingOrderForm.jsx'
import OutsourcingOrderSourceFactModal from '../components/outsourcing-orders/OutsourcingOrderSourceFactModal.jsx'
import OutsourcingOrderSummaryPanel from '../components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx'
import OutsourcingOrderHandlingItems from '../components/outsourcing-orders/OutsourcingOrderHandlingItems.jsx'
import OutsourcingReturnRecordsModal from '../components/outsourcing-orders/OutsourcingReturnRecordsModal.jsx'
import OutsourcingReturnProgress from '../components/outsourcing-orders/OutsourcingReturnProgress.jsx'
import OutsourcingReturnQualityInspectionModal from '../components/quality-inspections/OutsourcingReturnQualityInspectionModal.jsx'
import OutsourcingReturnDispositionModal from '../components/quality-inspections/OutsourcingReturnDispositionModal.jsx'
import FinanceBusinessSourceModal from '../components/finance/FinanceBusinessSourceModal.jsx'
import { buildOutsourcingOrderColumns } from '../components/outsourcing-orders/outsourcingOrderColumns.jsx'
import { documentProductGalleryColumn } from '../components/business-list/BusinessDocumentProductGallery.jsx'
import { DOCUMENT_PRODUCT_SOURCES } from '../utils/businessProductGallery.mjs'

import {
  downloadBusinessAttachment,
  listBusinessAttachments,
} from '../api/attachmentApi.mjs'

import useBusinessListExport from '../hooks/useBusinessListExport.js'

import {
  OUTSOURCING_ORDER_STATUS_LABELS,
  canRunOutsourcingOrderLifecycleAction,
  hasActionPermission,
  BUSINESS_ROUTE_PATHS,
  statusText,
} from '../utils/masterDataOrderView.mjs'

import { OUTSOURCING_ORDER_SUBJECT_TYPES } from '../utils/sourceOrderLineValues.mjs'

import {
  resolveBusinessLifecycleActions,
  resolveBusinessActionAvailability,
} from '../utils/businessActionAvailability.mjs'

import {
  PRINT_WORKSPACE_ENTRY_SOURCE,
  PROCESSING_CONTRACT_TEMPLATE_KEY,
  openPrintWorkspaceWindow,
  resolveRuntimeCustomerPrintCompanyName,
} from '../utils/printWorkspace.js'
import {
  loadProductPrintImageSnapshots,
  resolveSharedProductIDForPrintImages,
} from '../utils/productPrintImages.mjs'

import { buildProcessingContractDraftFromOutsourcingOrder } from '../data/processingContractTemplate.mjs'
import {
  WORK_INSTRUCTION_TEMPLATE_KEY,
  buildWorkInstructionDraftFromOutsourcingOrder,
} from '../data/engineeringPrintTemplates.mjs'
import { completeProcessingContractDraft } from '../utils/contractPrintDraftCompleteness.mjs'
import { loadBusinessAttachmentPrintAppendixSnapshots } from '../utils/businessAttachmentPrintAppendix.mjs'
import {
  DEFAULT_OUTSOURCING_ORDER_PAGINATION,
  OUTSOURCING_ORDER_DATE_FILTER_OPTIONS,
  OUTSOURCING_ORDER_LIFECYCLE_ACTIONS,
  OUTSOURCING_ORDER_SORT_OPTIONS,
  OUTSOURCING_ORDERS_MODULE_KEY,
  canEditOutsourcingOrder,
  getOutsourcingOrderDisplayNo,
} from '../components/outsourcing-orders/outsourcingOrderPageConfig.mjs'

import {
  clearLinkedDocumentParams,
} from '../utils/relatedDocumentNavigation.mjs'

import { inspectOutsourcingContractReadiness } from '../utils/outsourcingContractReadiness.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import {
  lifecycleScopeIncludesStatus,
  withLifecycleScopeSearchParam,
} from '../utils/lifecycleScope.mjs'

const CONTRACT_ATTACHMENTS_TITLE = '加工合同附件'

export default function OutsourcingOrdersPage() {
  const modal = useModal()
  const outletContext = useBusinessPageContext()
  const navigate = useBusinessNavigate()

  const adminProfile = useMemo(
    () => outletContext?.adminProfile || {},
    [outletContext?.adminProfile]
  )
  const {
    searchParams,
    setSearchParams,
    rows,
    total,
    statusCounts,
    loading,
    blocked,
    queryFailure,
    keyword,
    setKeyword,
    lifecycleScope,
    setLifecycleScope,
    statusFilter,
    setStatusFilter,
    contractKind,
    setContractKind,
    supplierFilter,
    setSupplierFilter,
    dateField,
    setDateField,
    dateRange,
    setDateRange,
    sortValue,
    setSortValue,
    pagination,
    setPagination,
    selectedRow,
    setSelectedRow,
    lifecycleStatusOptions,
    routeOutsourcingOrderID,
    routeOutsourcingFactID,
    linkedKeyword,
    setResolvedLinkedContext,
    resolvedLinkedKeyword,
    canReadOutsourcingFacts,
    beginLatestRequest,
    loadOrders,
    loadExportOrders,
    activeFilterCount,
    clearRouteContext,
    clearFilters,
  } = useOutsourcingOrderQuery({ adminProfile })
  const activeCustomerKey = useMemo(
    () => adminProfile?.effective_session?.customer?.key || '',
    [adminProfile]
  )

  const [saving, setSaving] = useState(false)
  useWorkflowTaskBusinessBusy(saving)
  const {
    form,
    itemsLoading,
    editorRevision,
    modalOpen,
    editingRow,
    detailOrder,
    setDetailOrder,
    orderAttachmentRef,
    suppliers,
    supplierContacts,
    supplierContactsLoading,
    productSKUs,
    warehouses,
    setWarehouses,
    supplierOptions,
    productOptions,
    materialOptions,
    processOptions,
    unitOptions,
    loadOrderItems,
    canUpdate,
    processingPrintTemplateDefaults,
    openCreate,
    importReferences,
    referenceHandlers,
    openEdit,
    openOutsourcingOrderDetails,
    openOutsourcingOrderRecord,
    closeModal,
    handleSubjectTypeChange,
    handleProductChange,
    handleProductSKUChange,
    handleMaterialChange,
    handleProcessChange,
    handleUnitChange,
    handleSupplierChange,
    handleSupplierContactNameChange,
    handleSupplierContactSelect,
    submitForm,
  } = useOutsourcingOrderEditor({
    blocked,
    beginLatestRequest,
    adminProfile,
    rows,
    setSelectedRow,
    setSaving,
    setPagination,
    loadOrders,
  })

  useTaskBusinessEditor({ record: selectedRow, enabled: canUpdate && canEditOutsourcingOrder(selectedRow) && outletContext?.taskBusiness?.contract?.actionKeys.includes('outsourcing-edit'), open: openEdit })

  const [printingAction, setPrintingAction] = useState('')
  const [handlingOpen, setHandlingOpen] = useState(false)
  const summaryRef = useRef(null)

  const canPostOutsourcingFact = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_FACT_POST
  )
  const canCancelOutsourcingFact = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_FACT_CANCEL
  )
  const canOpenRelatedPath = useRelatedDocumentAccess(adminProfile, outletContext?.allowedMenuPaths)

  const canCreate = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_ORDER_CREATE
  )
  const canRead = hasActionPermission(adminProfile, PermissionCode.OUTSOURCING_ORDER_READ)
  const summaryVisible = searchParams.get('view') === 'items' && canRead && !outletContext?.taskBusiness
  const activeView = summaryVisible ? 'items' : 'contracts'
  const summaryFilters = useMemo(() => readOutsourcingSummaryFilters(searchParams), [searchParams])
  const updateSummary = (values) =>
    setSearchParams(updateOutsourcingSummarySearch(searchParams, values), { replace: true })

  const canCreateMaterialIssue = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_MATERIAL_ISSUE_CREATE
  )
  const canCreateReturnReceipt = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_RETURN_RECEIPT_CREATE
  )
  const canCreateQualityInspection = hasActionPermission(
    adminProfile,
    PermissionCode.QUALITY_INSPECTION_CREATE
  )
  const canReadQualityInspection = hasActionPermission(
    adminProfile,
    PermissionCode.QUALITY_INSPECTION_READ
  )
  const canOpenQualityInspection =
    canReadQualityInspection &&
    canOpenRelatedPath(BUSINESS_ROUTE_PATHS.qualityInspections)
  const canCreatePayable = hasActionPermission(
    adminProfile,
    PermissionCode.FINANCE_PAYABLE_CONFIRM
  )
  const canReadWIP = hasActionPermission(adminProfile, PermissionCode.PRODUCTION_WIP_READ) && canOpenRelatedPath(BUSINESS_ROUTE_PATHS.productionOrders)
  const canCreateStagePayable = canCreatePayable && canRead
  const canViewPayable =
    (canCreatePayable ||
      hasActionPermission(adminProfile, PermissionCode.FINANCE_PAYABLE_READ)) &&
    canOpenRelatedPath(BUSINESS_ROUTE_PATHS.payables)

  const {
    sourceFactOpen,
    sourceFactLoading,
    sourceFactContext,
    returnRecordsOpen,
    returnRecordsLoading,
    returnRecordsOrder,
    relatedReturnFacts,
    returnRecordActionLoading,
    qualityInspectionByFactID,
    qualitySourceFact,
    qualitySourceLoading,
    dispositionSourceFact,
    financeSourceAction,
    financeSourceFact,
    financeSourceLoading,
    financeSourceInitialValues,
    openRelatedReturnRecords,
    closeRelatedReturnRecords,
    postSelectedOutsourcingFact,
    cancelSelectedOutsourcingFact,
    openOutsourcingReturnQualityInspection,
    closeOutsourcingReturnQualityInspection,
    submitOutsourcingReturnQualityInspection,
    viewOutsourcingReturnQualityInspection,
    openOutsourcingReturnDisposition,
    closeOutsourcingReturnDisposition,
    openOutsourcingReturnPayable,
    closeOutsourcingReturnPayable,
    submitOutsourcingReturnPayable,
    viewOutsourcingReturnPayable,
    openOutsourcingFactDraftEditor,
    closeOutsourcingSourceFact,
    getOutsourcingOrderItemFields,
    getOutsourcingHandlingItemFields,
    loadOutsourcingOrderDetailsItems,
    loadRelatedOutsourcingQualityInspections,
    submitOutsourcingSourceFact,
  } = useOutsourcingSourceFacts({
    canReadInventory: hasActionPermission(adminProfile, PermissionCode.WAREHOUSE_INVENTORY_READ),
    canCreateStagePayable,
    canReadWIP,
    taskBusiness: outletContext?.taskBusiness,
    canReadOutsourcingFacts,
    canReadQualityInspection,
    activeCustomerKey,
    canPostOutsourcingFact,
    canCancelOutsourcingFact,
    canCreateQualityInspection,
    canOpenQualityInspection,
    navigate,
    canCreatePayable,
    canViewPayable,
    setWarehouses,
    canCreateMaterialIssue,
    canCreateReturnReceipt,
    unitOptions,
  })
  const openedTaskRecords = useRef(null)
  const businessTask = outletContext?.taskBusiness?.task
  useEffect(() => {
    if (!businessTask || openedTaskRecords.current === businessTask.id || !selectedRow?.id ||
        selectedRow.id !== routeOutsourcingOrderID || !['handoff_outsourcing_quality_request', 'handoff_outsourcing_inbound'].includes(businessTask.task_group)) return
    openedTaskRecords.current = businessTask.id
    openRelatedReturnRecords(selectedRow)
  }, [businessTask, selectedRow, routeOutsourcingOrderID, openRelatedReturnRecords])

  const refreshPageData = useCallback(async () => {
    if (summaryVisible) {
      return summaryRef.current?.refresh() ?? false
    }
    await loadOrders()
  }, [loadOrders, summaryVisible])

  useEffect(() => {
    return outletContext?.registerPageRefresh?.(refreshPageData)
  }, [outletContext, refreshPageData])

  const { runLifecycleAction } = useOutsourcingOrderLifecycle({
    selectedRow,
    saving,
    setSaving,
    activeCustomerKey,
    setSelectedRow,
    loadOrders,
    loadOrderItems,
    openEdit,
    onChanged: closeModal,
  })

  const openProcessingContractPrint = async () => {
    if (!selectedRow) return
    setPrintingAction(PROCESSING_CONTRACT_TEMPLATE_KEY)
    try {
      const [items, appendixImages] = await Promise.all([
        loadOrderItems(selectedRow),
        loadBusinessAttachmentPrintAppendixSnapshots(selectedRow.id, {
          listAttachments: listBusinessAttachments,
          downloadAttachment: downloadBusinessAttachment,
        }),
      ])
      const readiness = inspectOutsourcingContractReadiness(selectedRow, items)
      if (!readiness.complete) {
        modal.warning({
          maskClosable: true,
          title: '加工合同信息尚未齐全',
          content: `请先补齐：${readiness.missing.join('、')}`,
          okText: '我知道了',
        })
        return
      }
      const initialDraft = completeProcessingContractDraft({
        ...buildProcessingContractDraftFromOutsourcingOrder(
          selectedRow,
          items,
          {
            printTemplateDefaults: processingPrintTemplateDefaults,
          }
        ),
        appendixImages,
      })
      if (initialDraft.lines.length === 0) {
        message.warning('当前委外订单没有可打印的明细')
        return
      }
      openPrintWorkspaceWindow(PROCESSING_CONTRACT_TEMPLATE_KEY, {
        entrySource: PRINT_WORKSPACE_ENTRY_SOURCE.BUSINESS,
        initialDraft,
        customerKey: activeCustomerKey,
        accountKey: adminProfile?.id,
        configRevision: adminProfile?.effective_session?.config_revision || '',
      })
      message.success('已打开加工合同打印模板')
    } catch (error) {
      message.error(getActionErrorMessage(error, '打开加工合同打印失败'))
    } finally {
      setPrintingAction('')
    }
  }

  const openWorkInstructionPrint = async () => {
    if (!selectedRow) return
    setPrintingAction(WORK_INSTRUCTION_TEMPLATE_KEY)
    try {
      const items = await loadOrderItems(selectedRow)
      const activeItems = (Array.isArray(items) ? items : []).filter((item) => {
        const status = String(item?.line_status || '')
          .trim()
          .toLowerCase()
        return (
          status !== 'canceled' &&
          status !== 'cancelled' &&
          String(item?.subject_type || '')
            .trim()
            .toUpperCase() === OUTSOURCING_ORDER_SUBJECT_TYPES.PRODUCT
        )
      })
      if (activeItems.length === 0) {
        message.warning('当前加工合同没有可带入作业指导书的产品 / 半成品明细')
        return
      }
      const productImageSource =
        resolveSharedProductIDForPrintImages(activeItems)
      const productImages =
        productImageSource.reason === 'single'
          ? await loadProductPrintImageSnapshots(productImageSource.productID, {
              listAttachments: listBusinessAttachments,
              downloadAttachment: downloadBusinessAttachment,
            })
          : {}
      const initialDraft = buildWorkInstructionDraftFromOutsourcingOrder(
        selectedRow,
        activeItems,
        {
          companyName: resolveRuntimeCustomerPrintCompanyName(),
          productImages,
        }
      )
      openPrintWorkspaceWindow(WORK_INSTRUCTION_TEMPLATE_KEY, {
        entrySource: PRINT_WORKSPACE_ENTRY_SOURCE.BUSINESS,
        initialDraft,
        customerKey: activeCustomerKey,
        accountKey: adminProfile?.id,
        configRevision: adminProfile?.effective_session?.config_revision || '',
      })
      if (productImageSource.reason === 'multiple') {
        message.warning(
          '已打开作业指导书；当前加工合同包含多个产品，未自动带入产品图，请在打印窗口核对后补充。'
        )
      } else if (productImageSource.reason === 'missing') {
        message.warning(
          '已打开作业指导书；部分产品明细未关联明确产品，未自动带入产品图，请在打印窗口核对后补充。'
        )
      } else {
        message.success('已打开作业指导书打印模板')
      }
    } catch (error) {
      message.error(getActionErrorMessage(error, '打开作业指导书打印失败'))
    } finally {
      setPrintingAction('')
    }
  }

  const resolveSupplierName = useCallback(
    (record = {}) =>
      record?.supplier_snapshot?.short_name ||
      record?.supplier_snapshot?.name ||
      suppliers.find((item) => item.id === record.supplier_id)?.short_name ||
      suppliers.find((item) => item.id === record.supplier_id)?.name ||
      '未指定加工厂',
    [suppliers]
  )

  const selectedLabel = selectedRow
    ? `${getOutsourcingOrderDisplayNo(selectedRow)} / ${resolveSupplierName(
        selectedRow
      )}`
    : '请先选择一份加工合同'

  const dataColumns = useMemo(
    () => buildOutsourcingOrderColumns({ resolveSupplierName }),
    [resolveSupplierName]
  )

  const galleryColumns = useMemo(() => documentProductGalleryColumn(DOCUMENT_PRODUCT_SOURCES.OUTSOURCING_ORDER, adminProfile), [adminProfile])
  const listColumns = useMemo(
    () => [...galleryColumns, ...dataColumns],
    [galleryColumns, dataColumns]
  )

  const detailColumns = useMemo(
    () => filterColumnsByEffectiveFieldPolicy([
      ...dataColumns,
      {
        align: 'left',
        key: 'buyer-company',
        title: '委托单位（甲方）',
        dataIndex: ['contract_party_snapshot', 'buyerCompany'],
      },
      {
        key: 'buyer-contact',
        title: '委托人',
        dataIndex: ['contract_party_snapshot', 'buyerContact'],
      },
      {
        key: 'buyer-phone',
        title: '委托方电话',
        dataIndex: ['contract_party_snapshot', 'buyerPhone'],
      },
      {
        align: 'left',
        key: 'buyer-address',
        title: '委托方地址',
        dataIndex: ['contract_party_snapshot', 'buyerAddress'],
      },
      {
        align: 'left',
        key: 'supplier-company',
        title: '乙方单位',
        dataIndex: ['supplier_snapshot', 'name'],
        render: (value, record) =>
          value || record?.supplier_snapshot?.short_name || '-',
      },
      {
        key: 'supplier-contact',
        title: '乙方联系人',
        dataIndex: ['supplier_snapshot', 'contact_name'],
      },
      {
        key: 'supplier-phone',
        title: '乙方联系电话',
        dataIndex: ['supplier_snapshot', 'contact_phone'],
        render: (value, record) =>
          value || record?.supplier_snapshot?.contact_mobile || '-',
      },
      {
        align: 'left',
        key: 'supplier-address',
        title: '乙方地址',
        dataIndex: ['supplier_snapshot', 'address'],
      },
      {
        key: 'supplier-signer',
        title: '乙方签约人',
        dataIndex: ['supplier_snapshot', 'signer_name'],
      },
    ], adminProfile, resolveDefaultFieldPolicySurface(OUTSOURCING_ORDERS_MODULE_KEY)),
    [dataColumns, adminProfile]
  )
  const taskDetailColumns = useMemo(() => [...galleryColumns, ...detailColumns], [galleryColumns, detailColumns])

  const {
    tableColumns: columns,
    exportColumns: visibleDataColumns,
    openColumnOrder,
    columnOrderModal,
  } = useBusinessColumnOrder({
    adminProfile,
    moduleKey: OUTSOURCING_ORDERS_MODULE_KEY,
    moduleTitle: '加工合同列表',
    columns: listColumns,
  })

  const { exporting, exportRows: exportOrders } = useBusinessListExport({
    requestKey: 'outsourcing-orders-export',
    loadRows: loadExportOrders,
    filename: `委外订单-${currentBusinessDate()}`,
    columns: visibleDataColumns,
    recordLabel: '加工合同',
  })

  const selectedItems = selectedRow
    ? [
        {
          key: selectedRow.id,
          label: getOutsourcingOrderDisplayNo(selectedRow),
          title: `${resolveSupplierName(selectedRow)} / ${statusText(
            selectedRow.lifecycle_status,
            OUTSOURCING_ORDER_STATUS_LABELS,
            '委外订单状态'
          )}`,
        },
      ]
    : []
  const lifecycleActions = resolveBusinessLifecycleActions({
    actions: OUTSOURCING_ORDER_LIFECYCLE_ACTIONS,
    selected: Boolean(selectedRow),
    busy: saving,
    hasPermission: (action) =>
      hasActionPermission(adminProfile, action.permission),
    canRun: (action) =>
      canRunOutsourcingOrderLifecycleAction(
        selectedRow?.lifecycle_status,
        action.nextStatus
      ),
    selectionReason: '请先选择一条加工合同',
    busyReason: '当前合同操作完成后可继续办理',
    getUnavailableReason: (action) => `当前加工合同状态不能${action.label}`,
  })
  const {
    showPrimarySlot: showLifecyclePrimary,
    primaryAction: primaryLifecycleAction,
    secondaryActions: secondaryLifecycleActions,
    actionStates: lifecycleActionStates,
  } = lifecycleActions
  const primaryLifecycleState = lifecycleActionStates[
    primaryLifecycleAction?.key
  ] || {
    disabled: true,
    disabledReason: '请先选择一条加工合同',
  }
  const renderPrimaryLifecycleAction = ({ disabled = false, disabledReason = '' } = {}) => showLifecyclePrimary ? (
    <BusinessLifecyclePrimaryAction
      action={primaryLifecycleAction}
      disabled={disabled || primaryLifecycleState.disabled}
      disabledReason={disabled ? disabledReason : primaryLifecycleState.disabledReason}
      loading={saving && Boolean(primaryLifecycleAction)}
      onAction={runLifecycleAction}
    />
  ) : null
  const canHandleOutsourcingRecords = canPostOutsourcingFact ||
    canCancelOutsourcingFact || canCreateMaterialIssue || canCreateReturnReceipt ||
    canCreateQualityInspection || canCreatePayable
  const canHandleOutsourcingLines = canRead && (canCreateMaterialIssue ||
    canCreateReturnReceipt || canReadWIP || canCreateStagePayable || canViewPayable)
  const handlingPanePresentation = useMemo(() => ({ active: !sourceFactOpen, autoFocus: true }), [sourceFactOpen])
  const relatedOutsourcingFactsAvailability =
    resolveBusinessActionAvailability({
      authorized: canReadOutsourcingFacts,
      selected: Boolean(selectedRow),
      busy: returnRecordsLoading,
      busyReason: `${getBusinessDocumentTitle('outsourcing_fact')}加载完成后可继续`,
    })

  // 切换视图复用表格属性，双击仍由最近一次提交的权限和编辑状态处理。
  const openOutsourcingOrderRecordRef = useRef(openOutsourcingOrderRecord)
  useLayoutEffect(() => {
    openOutsourcingOrderRecordRef.current = openOutsourcingOrderRecord
  })
  const orderTable = useMemo(
    () => (
      <BusinessDataTable
        interactionBlocked={blocked}
        rowKey="id"
        columns={columns}
        taskDetailColumns={taskDetailColumns}
        dataSource={rows}
        loading={loading}
        rowSelection={{
          type: 'radio',
          getCheckboxProps: () => ({ disabled: blocked }),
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
        onOpenRecord={blocked ? undefined : (record) => openOutsourcingOrderRecordRef.current(record)}
        emptyDescription="暂无加工合同"
        pagination={createBusinessTablePagination({
          pagination,
          total,
          onChange: (current, pageSize) =>
            setPagination({ current, pageSize }),
        })}
        scroll={{ x: 1220 }}
      />
    ),
    [columns, taskDetailColumns, rows, loading, blocked, selectedRow, setSelectedRow, pagination, total, setPagination]
  )

  const changeOrderView = (view) => {
    const next = new URLSearchParams(searchParams)
    if (view === 'items') next.set('view', 'items')
    else next.delete('view')
    setSearchParams(next, { replace: true })
  }
  const showContracts = () => changeOrderView('contracts')
  const moduleItem = getBusinessModule('processing-contracts')
  const outsourcingViewSwitch = (
    <BusinessViewSwitch
      aria-label="委外订单内容分类"
      value={activeView}
      options={[
        { value: 'contracts', label: moduleItem.title },
        ...(canRead ? [{ value: 'items', label: '加工明细' }] : []),
      ]}
      onChange={changeOrderView}
    />
  )

  return (
    <ReferenceRecordsProvider component={BusinessPageLayout} className="erp-outsourcing-orders-page" adminProfile={adminProfile} handlers={referenceHandlers}>
      <PageHeaderCard
        compact
        title={moduleItem.sectionTitle}
      />
      <BusinessToolbarWorkspace
        contentSwitch={outsourcingViewSwitch}
        search={
          <BusinessSearchInput
            resetKey={activeView}
            {...(summaryVisible ? {
              'aria-label': '搜索加工明细',
              placeholder: '搜合同或加工项目',
              searchHint: '可搜索：合同、产品订单、产品、加工项目',
              maxLength: 100,
              value: summaryFilters.keyword,
              onSearch: (q) => updateSummary({ q }),
            } : {
              ...BUSINESS_SEARCH_SCOPES.outsourcing,
              value: resolvedLinkedKeyword || linkedKeyword || keyword,
              onSearch: (value) => {
                if (linkedKeyword || routeOutsourcingOrderID || routeOutsourcingFactID) clearRouteContext()
                setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                setKeyword(value)
              },
            })}
          />
        }
      >
        <BusinessOperationPanel
          lineage={{ pageKey: 'processing-contracts', viewKey: 'contracts' }}
          hidden={summaryVisible}
          inWorkspace
          compact
          onClearFilters={clearFilters}
          activeFilterCount={activeFilterCount}
          filters={
            <>
              {!routeOutsourcingOrderID && !routeOutsourcingFactID && !outletContext?.taskBusiness && (
                <FilterChipGroup
                  inline
                  aria-label="委外合同分类"
                  value={contractKind}
                  options={[
                    { value: '', label: '全部合同' },
                    { value: 'ordinary', label: '普通委外' },
                    { value: 'stage', label: '工序委外' },
                  ]}
                  onChange={(kind) => {
                    setContractKind(kind)
                    setSelectedRow(null)
                    setPagination((current) => ({ ...current, current: 1 }))
                  }}
                />
              )}
              <LifecycleScopeFilter
                value={lifecycleScope}
                onChange={(nextScope) => {
                  setLifecycleScope(nextScope)
                  if (
                    !lifecycleScopeIncludesStatus(nextScope, statusFilter, [
                      'closed',
                      'canceled',
                    ])
                  ) {
                    setStatusFilter('')
                  }
                  const nextParams = clearLinkedDocumentParams(searchParams)
                  nextParams.delete('outsourcing_order_id')
                  nextParams.delete('outsourcing_fact_id')
                  setSearchParams(
                    withLifecycleScopeSearchParam(nextParams, nextScope),
                    { replace: true }
                  )
                  setResolvedLinkedContext({ routeKey: '', keyword: '' })
                  setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                }}
              />
              <BusinessStatusFilter
                inline
                aria-label="委外订单状态"
                counts={statusCounts}
                loading={loading}
                exact={Boolean(
                  routeOutsourcingOrderID || routeOutsourcingFactID
                )}
                value={statusFilter}
                options={lifecycleStatusOptions}
                onChange={(value) => {
                  setStatusFilter(value)
                  setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                }}
              />
              <RemoteReferenceSelect
                component={SelectFilter}
                referenceType="suppliers"
                params={{ supplier_types: ['outsourcing', 'mixed'] }}
                aria-label="加工厂"
                className="erp-business-filter-control--status"
                value={supplierFilter}
                options={[
                  { label: '全部加工厂', value: '' },
                  ...supplierOptions,
                ]}
                placeholder="加工厂"
                showSearch
                optionFilterProp="label"
                onChange={(value) => {
                  setSupplierFilter(value || '')
                  setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                }}
              />
              <DateRangeFilter
                options={OUTSOURCING_ORDER_DATE_FILTER_OPTIONS}
                value={dateField}
                startValue={dateRange?.[0] || ''}
                endValue={dateRange?.[1] || ''}
                onRangeChange={(from, to, field) => {
                  setDateField(field)
                  setDateRange([from, to])
                  setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                }}
              />
              <SelectFilter
                emptyValue="updated_at:desc"
                aria-label="排序方式"
                purpose="sort"
                value={sortValue}
                options={OUTSOURCING_ORDER_SORT_OPTIONS}
                onChange={(value) => {
                  setSortValue(value)
                  setPagination(DEFAULT_OUTSOURCING_ORDER_PAGINATION)
                }}
              />
            </>
          }
          actions={
            <Space wrap>
              {canCreate && canRead && !outletContext?.taskBusiness && (
                <SupplierDraftImport
                  profile={adminProfile}
                  disabled={saving || modalOpen || !importReferences.units.length}
                  outsourcingReferences={importReferences}
                  apply={openCreate}
                />
              )}
              <BusinessListToolbarActions
                onExport={exportOrders}
                exportItems={canRead && !outletContext?.taskBusiness ? manufacturingExports({
                  source: loadExportOrders,
                  loadOrderItems,
                  facts: canReadOutsourcingFacts,
                }) : []}
                exportDisabled={loading || exporting || total === 0}
                exportState={{ exporting, loading, blocked, failed: queryFailure }}
                onOpenColumnOrder={openColumnOrder}
              />
            </Space>
          }
          primaryAction={
            canCreate ? (
              <ToolbarButton
                type="primary"
                className="erp-business-list-toolbar__primary-action"
                icon={<PlusOutlined />}
                onClick={() => openCreate()}
              >
                新建加工合同
              </ToolbarButton>
            ) : null
          }
        >
          <SelectionActionBar
            embedded
            selectedCount={selectedRow ? 1 : 0}
            selectedLabel={selectedLabel}
            selectedItems={selectedItems}
            summaryItems={
              selectedRow
                ? [
                    {
                      key: 'status',
                      label: '状态',
                      value: statusText(
                        selectedRow.lifecycle_status,
                        OUTSOURCING_ORDER_STATUS_LABELS,
                        '委外订单状态'
                      ),
                    },
                  ]
                : []
            }
            boundaryText="确认下单只确认加工合同，不会同时完成发料、回货、质检或应付；这些事项请到对应页面继续办理。"
          >
            <SelectionClearAction
              selectedCount={selectedRow ? 1 : 0}
              selectionLabel="加工合同"
              label="清空"
              onClear={() => setSelectedRow(null)}
            />
            {canUpdate ? (
              <BusinessActionTooltip
                disabled={
                  !selectedRow ||
                  !canEditOutsourcingOrder(selectedRow) ||
                  itemsLoading
                }
                disabledReason={
                  !selectedRow
                    ? '请先选择一条加工合同'
                    : !canEditOutsourcingOrder(selectedRow)
                      ? '只有草稿加工合同可以编辑'
                      : itemsLoading
                        ? '合同明细加载完成后可编辑'
                        : ''
                }
              >
                <Button
                  data-business-action-key="outsourcing-edit"
                  data-business-action-role="edit"
                  size="small"
                  icon={recordActionIcons.edit}
                  loading={itemsLoading}
                  disabled={
                    !selectedRow ||
                    !canEditOutsourcingOrder(selectedRow) ||
                    itemsLoading
                  }
                  onClick={() => openEdit(selectedRow)}
                >
                  编辑
                </Button>
              </BusinessActionTooltip>
            ) : null}
            <BusinessActionTooltip
              disabled={!selectedRow || itemsLoading}
              disabledReason={
                itemsLoading
                  ? '合同资料加载完成后可查看'
                  : '请先选择一条加工合同'
              }
            >
              <Button
                data-business-action-key="outsourcing-details"
                data-business-action-role="view"
                size="small"
                icon={recordActionIcons.view}
                disabled={!selectedRow || itemsLoading}
                onClick={() => openOutsourcingOrderDetails(selectedRow)}
              >
                查看详情
              </Button>
            </BusinessActionTooltip>
            {canHandleOutsourcingLines && !outletContext?.taskBusiness ? (
              <BusinessActionTooltip
                disabled={!selectedRow || saving || itemsLoading}
                disabledReason={!selectedRow ? '请先选择一条加工合同' : '合同资料处理完成后可办理'}
              >
                <Button
                  icon={recordActionIcons.handle}
                  data-business-action-key="outsourcing-handle-items"
                  data-business-action-role="action"
                  size="small"
                  disabled={!selectedRow || saving || itemsLoading}
                  onClick={(event) => {
                    // 鼠标点击不自动聚焦的浏览器也须保留返回入口。
                    event.currentTarget.focus({ preventScroll: true })
                    setHandlingOpen(true)
                  }}
                >
                  办理明细
                </Button>
              </BusinessActionTooltip>
            ) : null}
            {relatedOutsourcingFactsAvailability.visible ? (
              <BusinessActionTooltip
                disabled={relatedOutsourcingFactsAvailability.disabled}
                disabledReason={
                  relatedOutsourcingFactsAvailability.disabledReason
                }
              >
                <Button
                  icon={recordActionIcons.related}
                  data-business-action-key="related-outsourcing-facts"
                  data-business-action-role={canHandleOutsourcingRecords ? 'action' : 'related'}
                  size="small"
                  disabled={relatedOutsourcingFactsAvailability.disabled}
                  loading={returnRecordsLoading}
                  onClick={() => openRelatedReturnRecords(selectedRow)}
                >
                  {getBusinessDocumentTitle('outsourcing_fact')}
                </Button>
              </BusinessActionTooltip>
            ) : null}
            {renderPrimaryLifecycleAction()}
            <BusinessActionTooltip
              disabled={!selectedRow || printingAction !== ''}
              disabledReason={
                !selectedRow
                  ? '请先选择一条加工合同'
                  : '当前打印任务完成后可继续'
              }
            >
              <Button
                data-business-action-key="processing-contract-print"
                data-business-action-role="output"
                size="small"
                icon={recordActionIcons.print}
                disabled={!selectedRow || printingAction !== ''}
                loading={printingAction === PROCESSING_CONTRACT_TEMPLATE_KEY}
                onClick={openProcessingContractPrint}
              >
                加工合同打印
              </Button>
            </BusinessActionTooltip>
            <BusinessActionTooltip
              disabled={!selectedRow || printingAction !== ''}
              disabledReason={
                !selectedRow
                  ? '请先选择一条加工合同'
                  : '当前打印任务完成后可继续'
              }
            >
              <Button
                data-business-action-key="work-instruction-print"
                data-business-action-role="output"
                size="small"
                icon={recordActionIcons.print}
                disabled={!selectedRow || printingAction !== ''}
                loading={printingAction === WORK_INSTRUCTION_TEMPLATE_KEY}
                onClick={openWorkInstructionPrint}
              >
                作业指导书打印
              </Button>
            </BusinessActionTooltip>
            {secondaryLifecycleActions.map((action) => (
              <BusinessLifecycleSecondaryAction
                key={action.key}
                action={action}
                disabled={lifecycleActionStates[action.key]?.disabled}
                disabledReason={
                  lifecycleActionStates[action.key]?.disabledReason
                }
                onAction={runLifecycleAction}
              />
            ))}
            <BusinessTaskActions sourceType="outsourcing_order" record={selectedRow} adminProfile={adminProfile} disabled={saving} />
          </SelectionActionBar>
        </BusinessOperationPanel>
        {!summaryVisible && !outletContext?.taskBusiness && <OrderQueryFeedback failure={queryFailure} loading={loading} onRetry={loadOrders} />}
        <BusinessViewPanels
          key={adminAccessRequestIdentity(adminProfile)}
          activeView={activeView}
          views={canRead && !outletContext?.taskBusiness ? ['contracts', 'items'] : []}
        >
          {summaryVisible ? (
            <OutsourcingOrderSummaryPanel
              ref={summaryRef}
              filters={summaryFilters}
              onShowContracts={showContracts}
              update={updateSummary}
              adminProfile={adminProfile}
              supplierOptions={supplierOptions}
              processOptions={processOptions}
              onOpenContract={(row) => {
                const next = clearLinkedDocumentParams(searchParams)
                next.delete('view')
                next.delete('outsourcing_fact_id')
                next.set('outsourcing_order_id', String(row.outsourcing_order_id))
                setLifecycleScope('all')
                setStatusFilter('')
                setSearchParams(withLifecycleScopeSearchParam(next, 'all'))
              }}
            />
          ) : (
            orderTable
          )}
        </BusinessViewPanels>
      </BusinessToolbarWorkspace>
      {outletContext?.taskBusiness ? (
        <MobileOutsourcingTaskActions record={selectedRow} load={loadOutsourcingOrderDetailsItems} getItemFields={getOutsourcingHandlingItemFields} refreshKey={outletContext.workflowTaskNavigation?.businessReceipt} />
      ) : null}
      <BusinessEditorPaneContext.Provider value={handlingPanePresentation}>
        <BusinessFormPage
          open={handlingOpen && Boolean(selectedRow) && canHandleOutsourcingLines}
          title={`办理明细 · ${getOutsourcingOrderDisplayNo(selectedRow)}`}
          className="erp-outsourcing-handling-page"
          processing={(!sourceFactOpen && sourceFactLoading) || financeSourceLoading}
          onCancel={() => setHandlingOpen(false)}
          footer={(
            <div className="erp-business-form-page__actions">
              <Button disabled={sourceFactLoading || financeSourceLoading} onClick={() => setHandlingOpen(false)}>返回列表</Button>
            </div>
        )}
        >
          {handlingOpen && selectedRow && canHandleOutsourcingLines ? (
            <>
              <BusinessFormSection title="合同信息" layout="content">
                <BusinessRecordDetails columns={detailColumns} record={selectedRow} />
              </BusinessFormSection>
              <BusinessFormSection title="办理明细" layout="content">
                <OutsourcingOrderHandlingItems
                  record={selectedRow}
                  load={loadOutsourcingOrderDetailsItems}
                  getItemFields={getOutsourcingHandlingItemFields}
                />
              </BusinessFormSection>
            </>
        ) : null}
        </BusinessFormPage>
      </BusinessEditorPaneContext.Provider>
      <BusinessDetailsModal
        documentType="outsourcing_order"
        documentNumber={detailOrder?.outsourcing_order_no}
        descriptionInHelp
        columns={detailColumns}
        description="查看加工合同摘要和完整明细；草稿且具备编辑权限时，双击会直接进入编辑。"
        lineItems={
          canRead
            ? {
                emptyDescription: '当前加工合同暂无明细',
                getItemFields: getOutsourcingOrderItemFields,
                getItemGroup: (item) => ({
                  key: outsourcingOrderLineGroupKey(item),
                  label: [item?.subject_type === OUTSOURCING_ORDER_SUBJECT_TYPES.MATERIAL ? item?.material_name_snapshot : item?.product_name_snapshot, item?.process_name_snapshot].filter(Boolean).join(' · '),
                }),
                getItemLabel: (item, { index }) =>
                  `明细 ${item?.line_no || index + 1}`,
                load: loadOutsourcingOrderDetailsItems,
                title: '加工合同明细',
              }
            : null
        }
        open={Boolean(detailOrder)}
        record={detailOrder}
        renderAfterSummary={detailOrder?.id && canRead && canReadOutsourcingFacts
          ? (lineItemsState) => (
            <OutsourcingReturnProgress
              key={`${detailOrder.id}:${detailOrder.version}:${adminAccessRequestIdentity(adminProfile)}`}
              order={detailOrder}
              lineItemsState={lineItemsState}
              unitOptions={unitOptions}
              canReadQuality={canReadQualityInspection}
              loadQuality={loadRelatedOutsourcingQualityInspections}
              canReadWIP={canReadWIP}
            />
            )
          : undefined}
        title="加工合同详情"
        onClose={() => setDetailOrder(null)}
      >
        {detailOrder?.id ? (
          <BusinessAttachmentPanel
            ownerType="outsourcing_order"
            ownerId={detailOrder.id}
            title={CONTRACT_ATTACHMENTS_TITLE}
            description="查看本合同归档附件；“合同附图”会在打开打印窗口时带入末尾。"
            canUpload={false}
            canWithdraw={false}
          />
        ) : null}
      </BusinessDetailsModal>

      <OutsourcingOrderSourceFactModal
        open={sourceFactOpen}
        mode={sourceFactContext.mode}
        initialValues={sourceFactContext.initialValues}
        record={sourceFactContext.record}
        actionType={sourceFactContext.actionType}
        order={sourceFactContext.order}
        item={sourceFactContext.item}
        warehouses={warehouses}
        lots={sourceFactContext.lots}
        facts={sourceFactContext.facts}
        loading={sourceFactLoading}
        onCancel={closeOutsourcingSourceFact}
        onSubmit={submitOutsourcingSourceFact}
      />

      <OutsourcingReturnRecordsModal
        unitOptions={unitOptions}
        open={returnRecordsOpen}
        order={returnRecordsOrder}
        facts={relatedReturnFacts}
        loading={returnRecordsLoading}
        actionLoading={returnRecordActionLoading}
        canPostFact={canPostOutsourcingFact}
        canCancelFact={canCancelOutsourcingFact}
        canEditMaterialIssue={canCreateMaterialIssue}
        canEditReturnReceipt={canCreateReturnReceipt}
        canCreateQualityInspection={canCreateQualityInspection}
        canViewQualityInspection={canOpenQualityInspection}
        canViewDisposition={canReadOutsourcingFacts}
        qualityInspectionByFactID={qualityInspectionByFactID}
        canCreatePayable={canCreatePayable}
        canViewPayable={canViewPayable}
        onCancel={closeRelatedReturnRecords}
        onPostFact={postSelectedOutsourcingFact}
        onCancelFact={cancelSelectedOutsourcingFact}
        onEditFact={openOutsourcingFactDraftEditor}
        onCreateQualityInspection={openOutsourcingReturnQualityInspection}
        onViewQualityInspection={viewOutsourcingReturnQualityInspection}
        onViewDisposition={openOutsourcingReturnDisposition}
        onGeneratePayable={openOutsourcingReturnPayable}
        onViewPayable={viewOutsourcingReturnPayable}
      />

      <OutsourcingReturnQualityInspectionModal
        open={Boolean(qualitySourceFact)}
        order={returnRecordsOrder}
        fact={qualitySourceFact}
        loading={qualitySourceLoading}
        onCancel={closeOutsourcingReturnQualityInspection}
        onSubmit={submitOutsourcingReturnQualityInspection}
      />

      <OutsourcingReturnDispositionModal
        open={Boolean(dispositionSourceFact)}
        fact={dispositionSourceFact}
        canCreate={false}
        canPost={canPostOutsourcingFact}
        canCancel={canCancelOutsourcingFact}
        onClose={closeOutsourcingReturnDisposition}
      />

      <FinanceBusinessSourceModal
        action={financeSourceAction}
        open={Boolean(financeSourceFact)}
        source={financeSourceFact}
        initialValues={financeSourceInitialValues}
        loading={financeSourceLoading}
        onCancel={closeOutsourcingReturnPayable}
        onSubmit={submitOutsourcingReturnPayable}
      />

      {columnOrderModal}

      <BusinessFormPage
        form={form}
        baselineKey={editorRevision}
        title={editingRow ? '编辑加工合同' : '新建加工合同'}
        okText={!editingRow || editingRow.lifecycle_status === OutsourcingOrderStatus.DRAFT ? '保存草稿' : '保存'}
        open={modalOpen}
        onCancel={closeModal}
        onOk={submitForm}
        confirmLoading={saving}
        savedRecordActions={
          outletContext?.taskBusiness && !outletContext.taskBusiness.readOnly &&
          selectedRow?.id === editingRow?.id && primaryLifecycleAction &&
          outletContext.taskBusiness.contract?.actionKeys.includes(`lifecycle-${primaryLifecycleAction.key}`)
            ? renderPrimaryLifecycleAction
            : undefined
        }
      >
        <OutsourcingOrderForm
          form={form}
          supplierOptions={supplierOptions}
          onSupplierChange={handleSupplierChange}
          supplierContacts={supplierContacts}
          supplierContactsLoading={supplierContactsLoading}
          onSupplierContactNameChange={handleSupplierContactNameChange}
          onSupplierContactSelect={handleSupplierContactSelect}
          productOptions={productOptions}
          productSKUs={productSKUs}
          materialOptions={materialOptions}
          processOptions={processOptions}
          unitOptions={unitOptions}
          onSubjectTypeChange={handleSubjectTypeChange}
          onProductChange={handleProductChange}
          onProductSKUChange={handleProductSKUChange}
          onMaterialChange={handleMaterialChange}
          onProcessChange={handleProcessChange}
          onUnitChange={handleUnitChange}
          attachmentPanel={
            <BusinessAttachmentPanel
              compact
              ref={orderAttachmentRef}
              ownerType="outsourcing_order"
              ownerId={editingRow?.id}
              title={CONTRACT_ATTACHMENTS_TITLE}
              description="普通附件用于归档纸样、图纸、签回合同或报价依据；标记为合同附图的图片会在打开加工合同打印时冻结带入末尾。"
              enablePrintAppendixUpload
              canUpload={canUpdate || canCreate}
              canWithdraw={canUpdate}
              variant="inline"
            />
          }
        />
      </BusinessFormPage>
    </ReferenceRecordsProvider>
  )
}
