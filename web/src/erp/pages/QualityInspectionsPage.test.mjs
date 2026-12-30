import assert from 'node:assert/strict'

import test from 'node:test'
import { PurchaseSourceActions } from '../../common/consts/purchaseSourceActions.mjs'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  new URL('./QualityInspectionsPage.jsx', import.meta.url),
  'utf8'
)
const querySource = readFileSync(new URL('../components/quality-inspections/qualityInspectionQueries.mjs', import.meta.url), 'utf8')
const editorSource = readFileSync(new URL('../components/quality-inspections/useQualityInspectionEditor.js', import.meta.url), 'utf8')
const actionsSource = readFileSync(new URL('../components/quality-inspections/useQualityInspectionActions.js', import.meta.url), 'utf8')
const purchaseReturnSource = readFileSync(
  new URL(
    '../components/quality-inspections/useQualityInspectionPurchaseReturn.mjs',
    import.meta.url
  ),
  'utf8'
)
const pageModelSource = readFileSync(
  new URL(
    '../components/quality-inspections/qualityInspectionPageModel.mjs',
    import.meta.url
  ),
  'utf8'
)

test('quality page uses exact purchase return permission and dedicated source command', () => {
  assert.equal(PurchaseSourceActions.qualityReturn.permission, 'purchase.return.create')
  assert.match(source, /sourceActionAccess\(adminProfile, PurchaseSourceActions.qualityReturn\)/u)
  assert.match(source, /'purchase\.return\.read'/u)
  assert.match(purchaseReturnSource, /createPurchaseReturnFromQualityInspection/u)
  assert.match(purchaseReturnSource, /isRejectedIncomingInspection/u)
  assert.doesNotMatch(
    `${source}\n${purchaseReturnSource}`,
    /warehouse\.adjustment\.create|purchase\.order\.update/u
  )
})

test('quality rejection return retries safely and validates the returned source trace', () => {
  assert.match(
    purchaseReturnSource,
    /listAllPurchaseReturns\(\s*compactParams\(\{[\s\S]*?quality_inspection_id: inspection\.id/u
  )
  assert.doesNotMatch(purchaseReturnSource, /listPurchaseReturns\([\s\S]{0,180}limit:\s*20/u)
  assert.match(purchaseReturnSource, /getPurchaseReceipt\(\{ id: receiptID \}, \{ signal: request\.signal \}\)/u)
  assert.match(purchaseReturnSource, /selectedRowPurchaseReceiptRequestRef/u)
  assert.match(source, /未能确认来源收货已入库，暂不能生成采购退货/u)
  const openAction = purchaseReturnSource.slice(
    purchaseReturnSource.indexOf('const openPurchaseReturn'),
    purchaseReturnSource.indexOf('const closePurchaseReturn =')
  )
  assert.match(
    openAction,
    /canCreatePurchaseReturnFromRejectedInspection\(\s*inspection,\s*selectedRowPurchaseReceipt\s*\)/u
  )
  assert.match(
    openAction,
    /首次到货检验不合格只会阻止入库；只有已入库后追加检验不合格才可退供应商/u
  )
  assert.doesNotMatch(openAction, /findByPositiveID\([\s\S]*purchaseReceipts/u)
  const action = purchaseReturnSource.slice(
    purchaseReturnSource.indexOf('const submitPurchaseReturn'),
    purchaseReturnSource.indexOf('const purchaseReturnSourceSummary')
  )
  assert.match(action, /purchaseReturnInFlightRef\.current/u)
  assert.match(action, /purchaseReturnAttemptsRef\.current\.prepare/u)
  assert.match(action, /purchaseReturnAttemptsRef\.current\.settle/u)
  assert.match(action, /quality_inspection_id/u)
  assert.match(action, /created\?\.status/u)
  assert.match(source, /if \(await submitPurchaseReturnSource\(values\)\) await loadRows\(\)/u)
  assert.match(
    action,
    /暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录/u
  )
})

test('quality source actions require ready references and refresh both source scopes', () => {
  assert.match(source, /useQualityInspectionReferences/u)
  assert.match(
    source,
    /Promise\.all\(\[\s*loadRows\(\),\s*loadReferenceOptions\(\)/u
  )
  assert.match(source, /referenceDataState !== 'ready'/u)
  assert.match(purchaseReturnSource, /质检来源资料加载失败，请先刷新当前页后重试/u)
  assert.match(source, /referenceDataReady=\{referenceDataState === 'ready'\}/u)
})

test('incoming quality create submits only source selectors and customer context', () => {
  assert.match(source, /useQualityInspectionActions\(\{/u)
  const createAction = actionsSource.slice(
    actionsSource.indexOf('const handleCreateInspection'),
    actionsSource.indexOf('const runInspectionAction')
  )
  assert.match(createAction, /customer_key: activeCustomerKey/u)
  assert.match(createAction, /buildInspectionParams\(values\)/u)
  for (const forgedField of [
    'values.inventory_lot_id',
    'values.material_id',
    'values.warehouse_id',
    'values.source_type',
    'values.source_id',
  ]) {
    assert.equal(createAction.includes(forgedField), false)
  }
})

test('quality page mounts the return modal and marks a successful source once', () => {
  assert.match(source, /<QualityInspectionPurchaseReturnModal/u)
  assert.match(purchaseReturnSource, /markInspectionReturned\(inspection\.id\)/u)
  assert.match(source, /returnedInspectionIDs\.has\(selectedRow\.id\)/u)
  assert.match(
    source,
    /selectedDispositionCompleted[\s\S]*returnedInspectionIDs\.has\(selectedRow\.id\)/u
  )
  assert.match(source, /selectedDispositionCompleted \|\|/u)
  assert.match(source, /当前质检的不合格处置已完成/u)
  assert.doesNotMatch(source, />\s*已生成退货\s*</u)
})

test('quality disposition separates mutation permissions from read-only access and routes by source', () => {
  assert.match(
    source,
    /canManageOutsourcingDisposition\s*=\s*canHandleQualityException\s*\|\|\s*canPostOutsourcingDisposition\s*\|\|\s*canCancelOutsourcingDisposition/u
  )
  assert.match(
    source,
    /canReadOutsourcingDisposition\s*&&\s*!canManageOutsourcingDisposition/u
  )
  assert.match(
    source,
    /\{hasAnyDispositionCapability \? \(/u
  )
  assert.match(
    source,
    /!selectedDispositionSourceSupported \|\|\s*!selectedDispositionAuthorized \|\|\s*selectedDispositionCompleted/u
  )
  assert.match(source, />\s*不合格处置\s*</u)
  assert.match(source, />\s*查看委外处置\s*</u)
  assert.doesNotMatch(source, />\s*委外返厂 \/ 返工\s*</u)
  for (const dispositionKind of [
    'incoming-rejection',
    'incoming-return',
    'outsourcing',
    'production',
  ]) {
    assert.match(source, new RegExp(`'${dispositionKind}'`, 'u'))
  }
})

test('quality core actions stay stable while read-only disposition is enabled only for a matching record', () => {
  for (const actionKey of [
    'related-records',
    'view-details',
    'submit',
    'pass',
    'reject',
    'quality-disposition',
    'outsourcing-disposition-view',
    'cancel',
  ]) {
    assert.match(
      source,
      new RegExp(`data-business-action-key="${actionKey}"`, 'u')
    )
  }
  assert.doesNotMatch(
    source,
    /\{canUpdate\s*&&\s*\(!selectedRow|\{canUpdate\s*&&\s*\n\s*\(!selectedRow/u
  )
  assert.match(source, /!selectedDispositionSourceSupported \|\|/u)
  assert.match(source, /!selectedDispositionAuthorized \|\|/u)
  assert.match(source, /outsourcingDispositionViewAvailability\.visible/u)
  assert.match(
    source,
    /selectedIsOutsourcingInspection\s*&&\s*selectedQualityStatus === 'REJECTED'/u
  )
})

test('quality page preserves the source receipt numeric(20,6) quantity string', () => {
  assert.match(
    source,
    /formatQuantity\(\s*selectedPurchaseReceiptItem\.quantity\s*\)/u
  )
  assert.doesNotMatch(
    source,
    /decimalNumber\(selectedPurchaseReceiptItem\.quantity/u
  )
})

test('quality page names and filters the shared read model by business inspection type', () => {
  assert.match(source, /title=\{getBusinessDocumentTitle\('quality_inspection'\)\}/u)
  assert.match(source, /<SlidingTabList[\s\S]*?aria-label="检验分类"/u)
  assert.doesNotMatch(source, /aria-label="检验类型"/u)
  assert.match(source, /aria-label="检验关口"/u)
  assert.match(source, /queryQualityInspections\(\{ \.\.\.qualityQuery, \.\.\.options \}\)/u)
  assert.match(querySource, /inspection_type: inspectionTypeFilter/u)
  assert.match(querySource, /listOutsourcingReturnQualityInspections/u)
  assert.match(querySource, /listFinishedGoodsQualityInspections/u)
  assert.match(querySource, /listProductionStageQualityInspections/u)
  assert.match(querySource, /inspectionTypeFilter === 'OUTSOURCING_RETURN'/u)
  assert.match(querySource, /inspectionTypeFilter === 'FINISHED_GOODS'/u)
  assert.match(querySource, /inspectionTypeFilter === 'PRODUCTION_STAGE'/u)
  assert.match(source, /productOptions/u)
  assert.match(source, /selectedSourceType === 'PURCHASE_RECEIPT'/u)
  assert.match(source, /source_type: selectedRow\.source_type/u)
  assert.doesNotMatch(source, /key: '(purchase-receipts|shipments)'/u)
  assert.match(source, /isProductionStageQualityInspection\(selectedRow\)/u)
  assert.match(source, /quality_inspection_id: selectedRow\.correction_of_inspection_id/u)
  assert.match(source, /quality_inspection_id: selectedRow\.corrected_inspection_id/u)
  assert.match(source, /const hasRelatedCapability = relatedMenuItems\.length > 0/u)
  assert.match(source, /'warehouse\.inventory\.read'/u)
  assert.match(source, /'purchase\.receipt\.read'/u)
  assert.match(source, /hasRelatedCapability/u)
  assert.match(
    source,
    /resolveRelatedRecordActionAvailability\(\{[\s\S]{0,160}authorized: hasRelatedCapability,[\s\S]{0,160}record: selectedRow,[\s\S]{0,160}itemCount: relatedMenuItems\.length/u
  )
  assert.match(source, /\{relatedActionAvailability\.visible \? \(/u)
  assert.doesNotMatch(source, /title="来料质检"/u)
})

test('shared quality help keeps inspection sources and each quality gate separate', () => {
  const help = readFileSync(
    new URL('../config/businessUsabilityCatalog.mjs', import.meta.url),
    'utf8'
  )
  assert.match(
    help,
    /检验必须从采购入库、委外回货、生产在制批次或出货单等明确来源发起/u
  )
  assert.match(help, /每张质检单只代表当前来源和当前关口/u)
  assert.match(help, /不能把一次判定当作其他批次或其他关口也已完成/u)
  assert.match(source, /PRODUCTION_STAGE/u)
  assert.match(source, /PurchaseRejectionDispositionModal/u)
})

test('production-stage filter uses the WIP read model without inventory lot or warehouse filters', () => {
  const productionStageBranch = querySource.slice(
    querySource.indexOf("inspectionTypeFilter === 'PRODUCTION_STAGE'"),
    querySource.indexOf(
      '} else {',
      querySource.indexOf("inspectionTypeFilter === 'PRODUCTION_STAGE'")
    )
  )
  assert.match(
    productionStageBranch,
    /listProductionStageQualityInspections\(baseParams/u
  )
  assert.doesNotMatch(
    productionStageBranch,
    /inventorySourceParams|warehouse_id|inventory_lot_id/u
  )
  assert.match(
    source,
    /hasExactContext:\s*routeSelectedID > 0/u
  )
  assert.match(source, /const listedRouteInspection =/u)
  assert.match(source, /setWarehouseFilter\(''\)/u)
  assert.match(source, /setLotFilter\(''\)/u)
  assert.equal(source.match(/inspectionGroupUsesStock\(activeGroup\) && !routeQualityInspectionID/gu)?.length, 2)
  assert.doesNotMatch(source, /disabled=\{inspectionTypeFilter/u)
})

test('production-stage decision summary displays backend business snapshots and never guesses from IDs', () => {
  const summary = pageModelSource.slice(
    pageModelSource.indexOf('if (isProductionStageQualityInspection(inspection))'),
    pageModelSource.indexOf('const recordedSourceNo')
  )
  for (const businessField of [
    'production_order_no',
    'product_code',
    'product_name',
    'operation_name',
    'wip_batch_no',
    'batch_quantity',
    'gate_code',
  ]) {
    assert.match(summary, new RegExp(`inspection\\?\\.${businessField}`, 'u'))
  }
  assert.doesNotMatch(
    summary,
    /production_order_id|production_order_item_id|production_wip_batch_id|source_id|subject_id|defect_quantity|inspector_name|\bremark\b/u
  )
  assert.match(
    source,
    /if \(canOpenInventory && !productionStage && [\s\S]{0,180}key: 'inventory'/u
  )
  assert.match(
    summary,
    /if \(isProductionStageQualityInspection\(inspection\)\)\s*\{\s*return\s*\{/u
  )
  assert.match(
    source,
    /<SelectionClearAction[\s\S]*?selectionLabel="质检记录"/u
  )
})

test('quality decision requires an estimated source-document defect rate without deriving return quantity', () => {
  assert.match(editorSource, /defect_rate_selection: undefined/u)
  assert.match(editorSource, /defect_rate_custom_percent: undefined/u)
  assert.match(actionsSource, /buildDecisionParams\(inspection\.id, values/u)
  assert.match(source, /来源单据：\$\{decisionSourceSummary\.sourceNo\}/u)
  assert.match(pageModelSource, /inspection\?\.source_no/u)
  assert.match(source, /按来源记录估算不良比例/u)
  assert.match(source, /后续返工、退货或阻断仍由对应来源业务办理/u)
  assert.doesNotMatch(source, /defect_rate_percent\s*\*\s*quantity/u)
  assert.doesNotMatch(actionsSource, /defect_rate_percent\s*\*\s*quantity/u)
})

test('quality worklist help distinguishes handwork from shipment and explains status counts', async () => {
  const { getBusinessHelpItem } = await import('../config/businessUsabilityCatalog.mjs')
  const help = getBusinessHelpItem('quality-inspections', 'quality-worklist')
  assert.match(help.explanation, /来料检验（IQC）.*委外回货检验（OSP）.*Outside Processing.*制程检验（IPQC）.*成品检验（FQC）.*手工.*客户出货验货.*出货单/u)
  assert.match(help.effect, /状态筛选.*当前分类.*各状态数量.*切换分类/u)
})
