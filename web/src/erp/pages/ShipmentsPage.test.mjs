import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  new URL('./ShipmentsPage.jsx', import.meta.url),
  'utf8'
)
const sourceImportHook = readFileSync(
  new URL(
    '../components/shipments/useShipmentSourceImport.mjs',
    import.meta.url
  ),
  'utf8'
)
const draftSubmit = readFileSync(new URL('../components/shipments/submitShipmentDraft.mjs', import.meta.url), 'utf8')
const qualityModal = readFileSync(
  new URL(
    '../components/quality-inspections/ShipmentQualityInspectionModal.jsx',
    import.meta.url
  ),
  'utf8'
)

test('shipped shipment finance actions require their exact confirm projections', () => {
  assert.match(
    source,
    /canConfirmFinanceFact\(\s*adminProfile,\s*'RECEIVABLE'\s*\)/u
  )
  assert.match(source, /canConfirmFinanceFact\(adminProfile, 'INVOICE'\)/u)
  assert.match(
    source,
    /action: 'receivable',[\s\S]{0,120}authorized: canCreateReceivable,[\s\S]{0,120}busy: saving \|\| financeSourceLoading/u
  )
  assert.match(
    source,
    /action: 'invoice',[\s\S]{0,120}authorized: canCreateInvoice,[\s\S]{0,120}busy: saving \|\| financeSourceLoading/u
  )
  assert.match(source, /action === 'receivable' \? canCreateReceivable/u)
  assert.match(source, />\s*生成应收\s*</u)
  assert.match(source, />\s*生成开票记录\s*</u)
  assert.match(
    source,
    /\{shipmentActionAvailability\.receivable\.visible \? \([\s\S]{0,240}disabled=\{shipmentActionAvailability\.receivable\.disabled\}/u
  )
})

test('shipment finance submit uses source-owned APIs without frontend money fields', () => {
  assert.match(
    source,
    /buildShipmentFinanceSourcePayload\(values, selectedRow, config\.key\)/u
  )
  assert.match(source, /createReceivableFromShipment/u)
  assert.match(source, /createInvoiceFromShipment/u)
  assert.match(source, /customer_key: activeCustomerKey \|\| undefined/u)
  assert.match(source, /sourceBusinessActionNo/u)
  assert.match(source, /result\.status !== 'DRAFT'/u)
  assert.match(source, /result\.fact_type !== config\.factType/u)
  assert.doesNotMatch(source, /postFinanceFact|settleFinanceFact/u)
})

test('shipment finance unknown results retain the request and success refreshes', () => {
  assert.match(source, /createSourceBusinessActionAttemptStore/u)
  assert.match(source, /financeSourceAttemptsRef\.current\.settle/u)
  assert.match(
    source,
    /暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录/u
  )
  assert.match(source, /setFinanceSourceAction\(null\)[\s\S]*message\.success/u)
  assert.match(
    source,
    /message\.success\(config\.successMessage\)[\s\S]*await loadRows\(\)/u
  )
})

test('shipment page mounts one reusable source finance modal', () => {
  assert.match(source, /<ShipmentFinanceSourceModal/u)
  assert.match(source, /action=\{financeSourceAction\}/u)
  assert.match(source, /shipment=\{selectedRow\}/u)
  assert.match(source, /onSubmit=\{submitShipmentFinanceSource\}/u)
})

test('shipment page exposes exact upstream and downstream record routes', () => {
  assert.match(source, />\s*相关单据\s*<DownOutlined aria-hidden="true" \/>/u)
  assert.match(
    source,
    /businessSourceInventoryRouteFor\(\s*'shipments',\s*selectedRow\.id,/u
  )
  const columns = readFileSync(new URL('../components/shipments/shipmentColumns.jsx', import.meta.url), 'utf8')
  assert.match(columns, /<BusinessSourceDocument\s+type="SALES_ORDER"\s+id=\{value\}\s+number=\{sourceNumber\(value\)\}\s+showType=\{false\}/u)
  assert.doesNotMatch(source, /key: 'sales-order'|来源销售订单/u)
  for (const key of ['inventory', 'receivables', 'invoices', 'quality-inspections']) {
    assert.ok(source.includes(`key: '${key}'`))
  }
  assert.match(source, /source_type:\s*'SHIPMENT'/u)
  assert.match(source, /source_id:\s*selectedRow\.id/u)
  assert.match(source, /BUSINESS_ROUTE_PATHS\.receivables/u)
  assert.match(source, /BUSINESS_ROUTE_PATHS\.invoices/u)
})

test('shipment related records are permission-filtered and fail closed without a selection', () => {
  for (const permission of [
    'sales_order.read',
    'warehouse.inventory.read',
    'finance.receivable.read',
    'finance.invoice.read',
  ]) {
    assert.equal(source.includes(`'${permission}'`), true, permission)
  }
  assert.match(source, /if \(!selectedRow\?\.id\) return \[\]/u)
  assert.match(source, /if \(!selectedRow\?\.id \|\| !relatedMenuItems\.some\(\(item\) => item\.key === key\)\) return/u)
  assert.match(
    source,
    /resolveRelatedRecordActionAvailability\(\{[\s\S]{0,160}authorized: hasRelatedCapability,[\s\S]{0,160}record: selectedRow,[\s\S]{0,160}itemCount: relatedMenuItems\.length/u
  )
  assert.match(
    source,
    /\{relatedActionAvailability\.visible \? \([\s\S]{0,220}disabled=\{relatedActionAvailability\.disabled\}/u
  )
})

test('shipment related route uses exact read and keeps the readable number presentation-only', () => {
  assert.match(source, /getShipment\(\{ id: routeSelectedID \}/u)
  assert.match(source, /const \[data, routeShipment\] = await Promise\.all/u)
  assert.match(
    source,
    /linkedDocumentRequestKeyword\(\{[\s\S]*?hasExactContext: Boolean\(routeShipmentID \|\| routeSalesOrderID\)/u
  )
  assert.doesNotMatch(
    source,
    /linkedDocumentRequestKeyword\([\s\S]*?\)\s*\|\|\s*routeShipmentID/u
  )
  assert.match(
    source,
    /const exactPage = resolveExactRecordPage\(\{[\s\S]*?records: listedRows,[\s\S]*?exactRecord: routeShipment,[\s\S]*?hasExactContext: routeSelectedID > 0/u
  )
  assert.match(source, /const nextRows = exactPage\.records/u)
  assert.match(source, /return routeShipment/u)
  assert.match(
    source,
    /value=\{resolvedRouteKeyword \|\| linkedKeyword \|\| keyword\}/u
  )
  assert.match(
    source,
    /if \(linkedKeyword \|\| routeSalesOrderID \|\| routeShipmentID\) \{\s*clearRouteContext\(\)/u
  )
})

test('shipment source import uses server candidates with remote search and pagination', () => {
  assert.match(source, /useShipmentSourceImport/u)
  assert.match(sourceImportHook, /listShipmentSourceCandidates/u)
  assert.match(sourceImportHook, /shipmentSourceCandidateListParams/u)
  assert.match(
    sourceImportHook,
    /salesOrderID:\s*shipmentForm\.getFieldValue\('sales_order_id'\)/u
  )
  assert.match(sourceImportHook, /normalizeShipmentSourceCandidate/u)
  assert.match(sourceImportHook, /setSalesOrderItems\(\(currentItems\) =>/u)
  assert.match(source, /onSalesOrderSourcePageChange/u)
  assert.match(source, /onSalesOrderSourceSearchChange/u)
  assert.match(source, /onSalesOrderSourceReload/u)
  assert.match(source, /salesOrderSourceLoadFailed/u)
  assert.doesNotMatch(source + sourceImportHook, /listSalesOrderItems\(\{\s*limit:\s*500/u)
  assert.doesNotMatch(source + sourceImportHook, /listAllSalesOrderItems/u)
  assert.doesNotMatch(source + sourceImportHook, /listShipments\(\{\s*limit:\s*500/u)
  assert.match(sourceImportHook, /currentSourceOrderID !== sourceOrderID/u)
  assert.match(sourceImportHook, /item\.selectable === true/u)
  assert.match(
    source,
    /isPositiveNumeric20Scale6Units\(numeric20Scale6Units\(value\)\)/u
  )
  assert.doesNotMatch(source, /remainingQuantity[\s\S]{0,160}value > 0/u)
  assert.match(sourceImportHook, /currentSourceItemIDs/u)
  assert.match(sourceImportHook, /newSourceItems/u)
  assert.doesNotMatch(source, /const loadSalesOrderSources = useCallback/u)
  assert.match(
    source,
    /<ProductIdentity[\s\S]*?productId=\{item\.product_id\}/u
  )
})

test('shipment freight currency is derived from the selected sales order', () => {
  assert.match(source, /sourceCurrency = ''/u)
  assert.match(
    source,
    /freight_currency:\s*freightAmount\s*\?\s*trimOptional\(sourceCurrency\)\?\.toUpperCase\(\)\s*:\s*undefined/u
  )
  assert.match(draftSubmit, /sourceCurrency:\s*selectedSalesOrder\?\.currency/u)
  assert.doesNotMatch(source, /trimOptional\(values\.freight_currency\)/u)
})

test('new shipment drafts clear prior source selection and cached candidate state', () => {
  const resetState = sourceImportHook.match(
    /const resetShipmentSourceSelectionState = useCallback\(\(\) => \{([\s\S]*?)\n {2}\}/u
  )?.[1]
  assert.ok(resetState, '应集中清空出货来源选择状态')
  for (const statement of [
    'setSalesOrderItems([])',
    'setSalesOrderSources([])',
    'setSalesOrderSourceItems([])',
    'setShipmentSourceRows([])',
    'setSalesOrderSourceTotal(0)',
    'setSalesOrderSourceCurrent(1)',
    'setSalesOrderSourceLoadFailed(false)',
    'setSalesOrderImportOpen(false)',
    "salesOrderSourceQueryRef.current = { keyword: '', page: 1 }",
  ]) {
    assert.equal(resetState.includes(statement), true, statement)
  }
  assert.match(
    source,
    /const openCreate = \(\) => \{[\s\S]*?resetShipmentSourceSelectionState\(\)[\s\S]*?sales_order_id: undefined,[\s\S]*?customer_id: undefined,[\s\S]*?customer_snapshot: '',/u
  )
  assert.match(
    source,
    /const closeShipmentModal = \(\) => \{[\s\S]*?resetShipmentSourceSelectionState\(\)[\s\S]*?shipmentForm\.resetFields\(\)/u
  )
})

test('shipment source import requires a writable mode and both source read permissions', () => {
  assert.match(
    source,
    /hasActionPermission\(\s*adminProfile,\s*'sales_order\.read'\s*\)/u
  )
  assert.match(
    source,
    /hasActionPermission\(\s*adminProfile,\s*'sales_order_item\.read'\s*\)/u
  )
  assert.match(
    source,
    /canImportSalesOrderSource\s*=\s*\(canCreate \|\| canUpdate\)\s*&&\s*canViewSalesOrders\s*&&\s*canViewSalesOrderItems/u
  )
  assert.match(
    source,
    /canImportSalesOrderSource=\{canImportSalesOrderSource\}/u
  )
})

test('sales delivery drafts use fail-closed load-before-edit and optimistic save', () => {
  assert.match(
    source,
    /hasActionPermission\(\s*adminProfile,\s*'shipment\.update'\s*\)/u
  )
  assert.match(source, /const openEdit = useCallback\(async \(shipment\) =>/u)
  assert.match(
    source,
    /const detail = await getShipment\(\{ id: shipment\.id \}, \{ signal: request\.signal \}\)\s+if \(!request\.isCurrent\(\)\) return/u
  )
  assert.match(
    source,
    /!Array\.isArray\(detail\.items\) \|\|[\s\S]*detail\.items\.length === 0/u
  )
  assert.match(
    source,
    /setShipmentModal\(\{ mode: 'edit', shipment: detail \}\)/u
  )
  assert.match(draftSubmit, /const draftParams = \{ \.\.\.params \}/u)
  assert.match(draftSubmit, /delete draftParams\.idempotency_key/u)
  assert.match(
    draftSubmit,
    /saveShipmentDraft\(\{[\s\S]*expected_version: editingShipment\.version/u
  )
  assert.match(source, /data-business-action-key="shipment-edit"/u)
  assert.match(source, /onOpenRecord=\{openShipmentRecord\}/u)
  assert.match(source, /canUpdate=\{canUpdate\}/u)
  assert.match(source, /isEditModal=\{isEditModal\}/u)
})

test('draft shipment can generate a source-bound finished-goods inspection', () => {
  assert.match(source, /createFinishedGoodsQualityInspectionDraft/u)
  assert.match(source, /listAllFinishedGoodsQualityInspections/u)
  assert.match(source, /buildShipmentQualityInspectionSources/u)
  assert.match(source, /buildShipmentQualityInspectionPayload/u)
  assert.match(source, /requireMatchingShipmentQualityInspectionDraft/u)
  assert.match(source, /selectedRow\.status !== 'DRAFT'/u)
  assert.match(source, /shipmentActionAvailability\.quality\.disabled/u)
  assert.match(source, /canCreateFinishedGoodsQualityInspection/u)
  assert.match(source, />\s*发起客户出货验货\s*</u)
  assert.match(source, /<ShipmentQualityInspectionModal/u)
  assert.match(source, /quality_inspection_id: result\.id/u)
  assert.match(qualityModal, /<ProductIdentity/u)
  assert.match(
    qualityModal,
    /optionRender=\{renderShipmentQualityProductOption\}/u
  )
  assert.match(qualityModal, /productId=\{selectedSource\.productID\}/u)
})

test('draft shipment starts the versioned finance approval process', () => {
  assert.match(source, /submitShipmentFinanceApprovalProcess\(\{/u)
  assert.match(source, /const canSubmitShipmentRelease = canRead && canCreate/u)
  assert.match(source, />\s*提交出货审批\s*</u)
  assert.match(
    source,
    /action: 'release',[\s\S]{0,120}authorized: canSubmitShipmentRelease/u
  )
  assert.match(source, /action: 'ship',[\s\S]{0,120}authorized: canShip/u)
  assert.match(source, /showProcessSubmissionReceipt\(\{\s*result,\s*title: '财务审批已提交/u)
  assert.match(source, /财务审批已提交，放行后请确认实际发货/u)
  assert.match(source, /审批通过也不等于已出货/u)
})

test('shipment cancellation distinguishes draft exit from shipped reversal', () => {
  assert.match(
    source,
    /action: 'cancel',[\s\S]{0,120}authorized: canCancel,[\s\S]{0,120}shipment: selectedRow/u
  )
  assert.match(source, /草稿作废不会扣减或恢复库存/u)
  assert.match(source, /如已提交放行，需先完成或退回放行待办/u)
  assert.match(source, /\? '作废出货草稿'\s*: '撤销已出货'/u)
  assert.match(source, /\? '作废草稿'\s*: '撤销已出货'/u)
  assert.match(
    source,
    /hasActionPermission\(\s*adminProfile,\s*'shipment\.cancel'\s*\)/u
  )
})

test('shipment finished-goods inspection keeps exact lineage and unknown-result replay', () => {
  for (const permission of [
    'shipment.read',
    'quality.inspection.read',
    'quality.inspection.create',
  ]) {
    assert.equal(source.includes(`'${permission}'`), true, permission)
  }
  assert.match(source, /shipment_id: shipment\.id/u)
  assert.match(source, /source_type: 'SHIPMENT'/u)
  assert.match(source, /source_id: selectedRow\.id/u)
  assert.match(source, /BUSINESS_ROUTE_PATHS\.qualityInspections/u)
  assert.match(source, /isSourceBusinessActionResultUnknown/u)
  assert.match(source, /error\.isInvalidResponse = true/u)
  assert.match(source, /当前检验单号和送检批次已保留，请原样重试/u)
  assert.doesNotMatch(source, /start_finished_goods_delivery_process/u)
  assert.doesNotMatch(source, /execute_finished_goods_delivery_quality_decide/u)
})
