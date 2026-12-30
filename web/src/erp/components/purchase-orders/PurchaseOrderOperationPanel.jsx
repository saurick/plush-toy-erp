import React from 'react'
import {
  DownOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { Button, Dropdown, Space } from 'antd'
import { purchaseTermAvailability } from '../../utils/purchaseFollowup.mjs'
import { purchasePurposes } from './purchasePurpose.mjs'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import { BusinessListToolbarActions } from '../business-list/BusinessListToolbarActions.jsx'
import BusinessTaskActions from '../workflow/BusinessTaskActions.jsx'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import { BUSINESS_SEARCH_SCOPES } from '../../utils/businessSearchScopes.mjs'

import {
  BusinessActionTooltip,
  BusinessLifecycleSecondaryAction,
  BusinessLifecyclePrimaryAction,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
  SelectionActionBar,
  SelectionClearAction,
  ToolbarButton,
} from '../business-list/BusinessListLayout.jsx'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import LifecycleScopeFilter from '../business-list/LifecycleScopeFilter.jsx'
import {
  PURCHASE_ORDER_DATE_FILTER_OPTIONS,
  PURCHASE_ORDER_RELATED_MENU_ITEMS,
  PURCHASE_ORDER_SORT_OPTIONS,
  PURCHASE_ORDER_STATUS_OPTIONS,
} from './purchaseOrderPageConfig.mjs'
import { filterLifecycleStatusOptions } from '../../utils/lifecycleScope.mjs'
import { resolveRelatedRecordActionAvailability } from '../../utils/operationalActionAvailability.mjs'

export default function PurchaseOrderOperationPanel({
  adminProfile,
  applySelectedRowKeys,
  canCreate = false,
  canCreateInboundDraftAction = false,
  canUpdate = false,
  referenceDataReady = false,
  canGenerateInboundDraft = false,
  hasInboundWarehouse = false,
  inboundReferenceDataState = 'loading',
  clearFilters,
  dateFilterEnd = '',
  dateFilterField = 'purchase_date',
  dateFilterStart = '',
  exportDisabled = false,
  exporting = false,
  exportOrders,
  exportItems,
  importAction,
  showListTools = true,
  generatingInboundDraft = false,
  itemsLoading = false,
  keyword = '',
  lifecycleScope = 'current',
  lifecycleActionStates = {},
  onLifecycleScopeChange,
  showLifecyclePrimary = false,
  openCreateModal,
  openEditModal,
  openTermsModal,
  canCompleteTerms = false,
  openDeliveryModal,
  openDetails,
  openReceiptProgress,
  openInboundDraftModal,
  openRelatedTable,
  relatedMenuItems = PURCHASE_ORDER_RELATED_MENU_ITEMS,
  orders = [],
  primaryLifecycleAction,
  printPurchaseContract,
  printPurchaseContracts,
  printingContract = false,
  requestLifecycleAction,
  saving = false,
  secondaryLifecycleActions = [],
  selectedItems = [],
  selectedOrders = [],
  selectedOrderCanEdit = false,
  selectedOrderDisplayText = '请先选择采购订单',
  selectedRowKeys = [],
  setColumnOrderOpen,
  setDateFilterEnd,
  setDateFilterField,
  setDateFilterStart,
  setKeyword,
  setPagination,
  setSelectedOrder,
  setSortValue,
  setStatus,
  setSupplierFilter,
  singleSelectedOrder,
  sortValue = 'updated_at:desc',
  status = '',
  statusCounts = null,
  statusLoading = false,
  queryFailure,
  exactStatusContext = false,
  purposeFilter = '',
  setPurposeFilter,
  supplierFilter = '',
  supplierOptions = [],
}) {
  const resetPagination = () =>
    setPagination((current) => ({ ...current, current: 1 }))
  const hasSingleSelection =
    selectedRowKeys.length === 1 && Boolean(singleSelectedOrder)
  const selectedPrintOrders = Array.isArray(selectedOrders)
    ? selectedOrders
    : []
  const printSelectionCount = selectedPrintOrders.length
  const printSelectionReady =
    printSelectionCount > 0 && printSelectionCount === selectedRowKeys.length
  const selectedLifecycleStatus = String(
    singleSelectedOrder?.lifecycle_status || ''
  ).toLowerCase()
  const recordActionBusy =
    saving ||
    generatingInboundDraft ||
    printingContract ||
    itemsLoading
  const relatedActionAvailability = resolveRelatedRecordActionAvailability({
    authorized: relatedMenuItems.length > 0,
    record: singleSelectedOrder,
    itemCount: relatedMenuItems.length,
    busy: recordActionBusy,
    busyReason: '当前订单操作完成后可查看相关单据',
  })
  const primaryLifecycleState = lifecycleActionStates[
    primaryLifecycleAction?.key
  ] || {
    disabled: true,
    disabledReason: '请先选择一条采购订单',
  }

  const available = purchaseTermAvailability(singleSelectedOrder, selectedItems.some((item) => item.unit_price == null))
  const deliveryDisabled = !hasSingleSelection || recordActionBusy || !available.delivery
  const termsDisabled = !hasSingleSelection || recordActionBusy || !available.terms
  return (
    <BusinessOperationPanel
      lineage={{ pageKey: 'accessories-purchase', viewKey: 'list' }}
      inWorkspace
      compact
      onClearFilters={clearFilters}
      activeFilterCount={[
        lifecycleScope !== 'current',
        !exactStatusContext && purposeFilter,
        supplierFilter,
        dateFilterStart || dateFilterEnd,
        sortValue !== 'updated_at:desc',
      ].filter(Boolean).length}
      filters={
        <>
          <BusinessSearchInput
            value={keyword}
            {...BUSINESS_SEARCH_SCOPES.purchase}
            onSearch={(value) => {
              resetPagination()
              setKeyword(value)
            }}
          />
          <LifecycleScopeFilter
            value={lifecycleScope}
            onChange={onLifecycleScopeChange}
          />
          <BusinessStatusFilter
            inline
            counts={statusCounts}
            loading={statusLoading}
            exact={exactStatusContext}
            aria-label="采购订单状态"
            value={status}
            options={filterLifecycleStatusOptions(
              PURCHASE_ORDER_STATUS_OPTIONS,
              lifecycleScope,
              ['closed', 'canceled']
            )}
            onChange={(value) => {
              resetPagination()
              setStatus(value)
            }}
          />
          {!exactStatusContext && (
            <SelectFilter
              aria-label="采购用途"
              value={purposeFilter}
              options={[{ value: '', label: '全部用途' }, ...purchasePurposes, { value: 'unclassified', label: '未分类' }]}
              onChange={(value) => {
                resetPagination()
                setPurposeFilter(value || '')
              }}
            />
          )}
          <RemoteReferenceSelect
            referenceType="suppliers"
            component={SelectFilter}
            aria-label="供应商"
            className="erp-business-filter-control--status"
            value={supplierFilter}
            options={[{ label: '全部供应商', value: '' }, ...supplierOptions]}
            placeholder="供应商"
            showSearch
            optionFilterProp="label"
            onChange={(value) => {
              resetPagination()
              setSupplierFilter(value || '')
            }}
          />
          <DateRangeFilter
            options={PURCHASE_ORDER_DATE_FILTER_OPTIONS}
            value={dateFilterField}
            startValue={dateFilterStart}
            endValue={dateFilterEnd}
            onRangeChange={(from, to, field) => {
              setDateFilterField(field)
              setDateFilterStart(from)
              setDateFilterEnd(to)
              resetPagination()
            }}
          />
          <SelectFilter
            emptyValue="updated_at:desc"
            aria-label="排序方式"
            purpose="sort"
            value={sortValue}
            options={PURCHASE_ORDER_SORT_OPTIONS}
            onChange={(value) => {
              resetPagination()
              setSortValue(value)
            }}
          />
        </>
      }
      actions={showListTools ? (
        <Space wrap>
          {importAction}
          <BusinessListToolbarActions
            exportItems={exportItems}
            onExport={exportOrders}
            exportDisabled={exportDisabled || exporting || orders.length === 0}
            exportState={{ exporting, loading: statusLoading, failed: queryFailure }}
            onOpenColumnOrder={() => setColumnOrderOpen(true)}
          />
        </Space>
      ) : null}
      primaryAction={
        canCreate ? (
          <BusinessActionTooltip
            disabled={!referenceDataReady}
            disabledReason="采购基础资料加载完成后可新建"
          >
            <ToolbarButton
              type="primary"
              className="erp-business-list-toolbar__primary-action"
              icon={<PlusOutlined />}
              disabled={!referenceDataReady}
              onClick={openCreateModal}
            >
              新建采购订单
            </ToolbarButton>
          </BusinessActionTooltip>
        ) : null
      }
    >
      <SelectionActionBar
        embedded
        nodeHint={selectedRowKeys.length > 1 ? `批量打印 ${selectedRowKeys.length} 张合同` : undefined}
        selectedCount={selectedRowKeys.length}
        selectedLabel={selectedOrderDisplayText}
        selectedItems={selectedItems}
      >
        <SelectionClearAction
          selectedCount={selectedRowKeys.length}
          selectionLabel="采购订单"
          label="清空"
          disabled={recordActionBusy}
          disabledReason="当前订单操作完成后可更换选择"
          onClear={() => {
            if (recordActionBusy) return
            applySelectedRowKeys([])
            setSelectedOrder(null)
          }}
        />
        <BusinessActionTooltip
          disabled={!hasSingleSelection || recordActionBusy}
          disabledReason={
            recordActionBusy
              ? '当前订单操作完成后可查看'
              : '请只选择一条采购订单'
          }
        >
          <Button
            data-business-action-key="purchase-details"
            data-business-action-role="view"
            size="small"
            icon={recordActionIcons.view}
            disabled={!hasSingleSelection || recordActionBusy}
            onClick={() => openDetails(singleSelectedOrder)}
          >
            查看详情
          </Button>
        </BusinessActionTooltip>
        {openReceiptProgress && (
          <Button
            size="small"
            data-business-action-key="receipt-progress"
            data-business-action-role="view"
            disabled={!hasSingleSelection || recordActionBusy || !singleSelectedOrder?.receipt_progress}
            title="请选择有收货进度的采购单"
            onClick={() => openReceiptProgress(singleSelectedOrder)}
          >
            查看收货进度
          </Button>
        )}
        {canUpdate ? (
          <BusinessActionTooltip
            disabled={deliveryDisabled}
            disabledReason={!hasSingleSelection ? '请选择一张采购订单' : recordActionBusy ? '请等待当前订单操作完成' : '仅已审批的采购订单可维护交期'}
          >
            <Button icon={recordActionIcons.delivery} size="small" data-business-action-key="purchase-update-delivery" disabled={deliveryDisabled} onClick={() => openDeliveryModal(singleSelectedOrder)}>
              维护交期
            </Button>
          </BusinessActionTooltip>
        ) : null}
        {canCompleteTerms ? (
          <BusinessActionTooltip
            disabled={termsDisabled}
            disabledReason={!hasSingleSelection ? '请选择一张采购订单' : recordActionBusy ? '请等待当前订单操作完成' : '仅已审批或已关闭且缺价的采购订单可补齐条款'}
          >
            <Button icon={recordActionIcons.terms} size="small" data-business-action-key="purchase-complete-terms" disabled={termsDisabled} onClick={() => openTermsModal(singleSelectedOrder)}>
              补齐价格与交期
            </Button>
          </BusinessActionTooltip>
        ) : null}
        {canUpdate ? (
          <BusinessActionTooltip
            disabled={
              !selectedOrderCanEdit || !referenceDataReady || recordActionBusy
            }
            disabledReason={
              !singleSelectedOrder
                ? '请先选择一条采购订单'
                : selectedLifecycleStatus !== 'draft'
                  ? '只有草稿采购订单可以编辑'
                  : !referenceDataReady
                    ? '采购基础资料加载完成后可编辑'
                    : recordActionBusy
                      ? '当前订单操作完成后可编辑'
                      : ''
            }
          >
            <Button
              data-business-action-key="purchase-edit"
              data-business-action-role="edit"
              size="small"
              icon={recordActionIcons.edit}
              loading={itemsLoading}
              disabled={
                !selectedOrderCanEdit || !referenceDataReady || recordActionBusy
              }
              onClick={() => openEditModal(singleSelectedOrder)}
            >
              编辑
            </Button>
          </BusinessActionTooltip>
        ) : null}
        {relatedActionAvailability.visible ? (
          <BusinessActionTooltip
            disabled={relatedActionAvailability.disabled}
            disabledReason={relatedActionAvailability.disabledReason}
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
                data-business-action-key="related-records"
                data-business-action-role="related"
                size="small"
                icon={recordActionIcons.related}
                disabled={relatedActionAvailability.disabled}
              >
                相关单据 <DownOutlined aria-hidden="true" />
              </Button>
            </Dropdown>
          </BusinessActionTooltip>
        ) : null}
        {showLifecyclePrimary ? (
          <BusinessLifecyclePrimaryAction
            action={primaryLifecycleAction}
            disabled={primaryLifecycleState.disabled}
            disabledReason={primaryLifecycleState.disabledReason}
            loading={saving && Boolean(primaryLifecycleAction)}
            onAction={(action) =>
              requestLifecycleAction(action, singleSelectedOrder)
            }
          />
        ) : null}
        {canCreateInboundDraftAction ? (
          <BusinessActionTooltip
            disabled={
              !canGenerateInboundDraft ||
              inboundReferenceDataState !== 'ready' ||
              !hasInboundWarehouse ||
              !hasSingleSelection ||
              recordActionBusy
            }
            disabledReason={
              !singleSelectedOrder
                ? '请先选择一条采购订单'
                : selectedLifecycleStatus !== 'approved'
                  ? '只有已批准的采购订单可登记到货'
                  : inboundReferenceDataState !== 'ready'
                    ? inboundReferenceDataState === 'loading'
                      ? '入库仓库资料加载完成后可生成'
                      : '入库仓库资料加载失败，请刷新当前页后重试'
                    : !hasInboundWarehouse
                      ? '请先维护至少一个启用的入库仓库'
                      : recordActionBusy
                        ? '入库草稿生成完成后可继续'
                        : ''
            }
          >
            <Button
              data-business-action-key="generate-inbound"
              data-business-action-role="primary"
              size="small"
              type="primary"
              icon={recordActionIcons.receive}
              disabled={
                !canGenerateInboundDraft ||
                inboundReferenceDataState !== 'ready' ||
                !hasInboundWarehouse ||
                !hasSingleSelection ||
                recordActionBusy
              }
              loading={generatingInboundDraft}
              onClick={() => openInboundDraftModal(singleSelectedOrder)}
            >
              登记到货
            </Button>
          </BusinessActionTooltip>
        ) : null}
        <BusinessActionTooltip
          selectionActionPriority={40}
          disabled={!printSelectionReady || recordActionBusy}
          disabledReason={
            recordActionBusy
              ? '当前订单操作完成后可打印'
              : selectedRowKeys.length > 0 && !printSelectionReady
                ? '当前选择已变化，请刷新列表后重新选择'
                : '请先选择采购订单'
          }
        >
          <Button
            data-business-action-key="print-contract"
            data-business-action-role="output"
            size="small"
            icon={recordActionIcons.print}
            disabled={!printSelectionReady || recordActionBusy}
            loading={printingContract}
            onClick={() => {
              if (printSelectionCount === 1) {
                printPurchaseContract(selectedPrintOrders[0])
                return
              }
              printPurchaseContracts(selectedPrintOrders)
            }}
          >
            打印合同
          </Button>
        </BusinessActionTooltip>
        {secondaryLifecycleActions.map((action) => (
          <BusinessLifecycleSecondaryAction
            key={action.key}
            action={action}
            disabled={lifecycleActionStates[action.key]?.disabled}
            disabledReason={lifecycleActionStates[action.key]?.disabledReason}
            onAction={(requestedAction) =>
              requestLifecycleAction(requestedAction, singleSelectedOrder)
            }
          />
        ))}
        <BusinessTaskActions sourceType="purchase_order" record={singleSelectedOrder} adminProfile={adminProfile} disabled={recordActionBusy} />
      </SelectionActionBar>
    </BusinessOperationPanel>
  )
}
