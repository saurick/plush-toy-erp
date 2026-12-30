import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { formatUnixDate } from './masterDataOrderView.mjs'
import { buildSalesOrderParams } from './sourceOrderParams.mjs'
import { buildMasterDataParams } from './masterDataParams.mjs'

function readERPSource(relativePath) {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8'
  )
}

test('FL_shipment_ship_date__retains_planned_and_actual_ship_dates masterDataOrderView: shipment date fields stay on shipment fact source paths', () => {
  const shipmentsPageSource = readERPSource('../pages/ShipmentsPage.jsx')
  const shipmentColumnsSource = readERPSource(
    '../components/shipments/shipmentColumns.jsx'
  )

  assert.match(
    shipmentsPageSource,
    /planned_ship_at:\s*trimOptional\(values\.planned_ship_at\)/u
  )
  assert.match(
    shipmentsPageSource,
    /function buildShipmentWithItemsParams\(values = \{\}, references = \{\}\)[\s\S]*\.\.\.buildShipmentParams\(values, references\)/u
  )
  assert.match(
    shipmentColumnsSource,
    /formatUnixDate\(record\.planned_ship_at, \{ emptyText \}\)/u
  )
  assert.match(
    shipmentColumnsSource,
    /formatUnixDate\(record\.shipped_at, \{ emptyText \}\)/u
  )
  assert.match(shipmentColumnsSource, /exportTitle:\s*'出货日期'/u)
})

test('FL_print_supplier_contact_snapshot__purchase_and_outsourcing_pages_preserve_supplier_contacts masterDataOrderView: purchase save and outsourcing contract editing preserve supplier contact snapshots', () => {
  const purchasePageSource = readERPSource('../pages/PurchaseOrdersPage.jsx')
  const outsourcingPageSource = readERPSource(
    '../components/outsourcing-orders/useOutsourcingOrderEditor.mjs'
  )
  const outsourcingFormSource = readERPSource(
    '../components/outsourcing-orders/OutsourcingOrderForm.jsx'
  )

  for (const source of [purchasePageSource, outsourcingPageSource]) {
    assert.match(source, /\blistAllContactsByOwner\s*\(/u)
    assert.doesNotMatch(source, /\blistContactsByOwner\s*\(/u)
    assert.match(source, /SUPPLIER_CONTACT_OWNER_TYPE/u)
    assert.match(source, /buildSupplierSnapshotWithContacts/u)
    assert.doesNotMatch(
      source,
      /catch\s*\{\s*return baseSnapshot\s*\}/u,
      'contact load failure must not be silently swallowed'
    )
  }

  assert.match(
    purchasePageSource,
    /const supplierSnapshot = await resolveSupplierSnapshot\(supplier,\s*\{\s*notifyOnError:\s*true,\s*\}\)/u
  )
  assert.match(
    purchasePageSource,
    /message\.warning\(\s*`\$\{getActionErrorMessage\(error, '加载供应商联系人'\)\}，将仅保存供应商基本信息`\s*\)/u
  )
  assert.match(outsourcingPageSource, /const loadSupplierContacts =/u)
  assert.match(outsourcingPageSource, /buildOutsourcingSupplierSnapshot/u)
  assert.doesNotMatch(
    outsourcingPageSource,
    /const supplierSnapshot = await resolveSupplierSnapshot/u
  )
  assert.match(
    outsourcingPageSource,
    /message\.warning\(getActionErrorMessage\(error, '加载加工厂联系人'\)\)/u
  )

  assert.match(outsourcingFormSource, /onSupplierChange/u)
  assert.match(outsourcingFormSource, /onChange=\{onSupplierChange\}/u)
})

test('FL_outsourcing_subject_form__wires_product_and_material_sources masterDataOrderView: 加工表单显式选择产品或材料', () => {
  const pageSource = readERPSource('../pages/OutsourcingOrdersPage.jsx')
  const formSource = readERPSource(
    '../components/outsourcing-orders/OutsourcingOrderForm.jsx'
  )

  const editorSource = readERPSource(
    '../components/outsourcing-orders/useOutsourcingOrderEditor.mjs'
  )
  assert.doesNotMatch(editorSource, /\blistAll(?:Materials|Products)\b/u)
  assert.match(formSource, /<RemoteReferenceSelect\s+referenceType="materials"/u)
  assert.match(formSource, /as=\{RemoteReferenceSelect\}\s+referenceType="products"/u)
  for (const sourceText of [
    'buildOutsourcingOrderSubjectSwitchValues',
    'buildOutsourcingOrderItemSourceValuesFromProduct',
    'buildOutsourcingOrderItemSourceValuesFromMaterial',
    'materialOptions={materialOptions}',
    'onSubjectTypeChange={handleSubjectTypeChange}',
    'onMaterialChange={handleMaterialChange}',
  ]) {
    assert.match(
      sourceText.includes('={') ? pageSource : editorSource,
      new RegExp(sourceText.replace(/[{}]/gu, '\\$&'), 'u')
    )
  }
  assert.doesNotMatch(pageSource, /\blistMaterials\s*\(/u)

  for (const visibleText of [
    '加工品类',
    '产品 / 半成品',
    '材料',
    '加工金额',
    '已计价金额',
  ]) {
    assert.match(formSource, new RegExp(visibleText, 'u'))
  }
  for (const fieldName of [
    'subject_type',
    'product_id',
    'material_id',
    'product_no_snapshot',
    'product_name_snapshot',
    'material_code_snapshot',
    'material_name_snapshot',
    'processing_item',
  ]) {
    assert.match(formSource, new RegExp(`'${fieldName}'`, 'u'))
  }
  assert.match(formSource, /key="product-source"/u)
  assert.match(formSource, /key="material-source"/u)
  assert.match(formSource, /<Input\s+readOnly/u)
  assert.doesNotMatch(formSource, /name=\{\[field\.name, 'amount'\]\}/u)
  assert.match(
    readERPSource(
      '../components/outsourcing-orders/useOutsourcingSourceFacts.jsx'
    ),
    /label: '来源产品订单编号',\s*copyable: true,\s*value: item\?\.product_order_no_snapshot,\s*\},\s*\.\.\.\(isMaterial/u
  )
})

test('FL_supplier_processing_profile__wires_address_and_process_capabilities masterDataOrderView: 供应商资料显式维护地址与可加工工序', () => {
  const pageSource = readERPSource('../pages/MasterDataPage.jsx')
  const formSource = readERPSource(
    '../components/master-data/MasterDataForm.jsx'
  )
  const columnsSource = readERPSource(
    '../components/master-data/masterDataColumns.jsx'
  )

  assert.match(pageSource, /processes: \{ enabled: effectiveType === 'suppliers' && canReadProcesses,\s*ids: records\.flatMap\(\(row\) => row\.process_ids/u)
  assert.match(pageSource, /canEditSupplierProcesses=\{canReadProcesses\}/u)
  assert.match(formSource, /<RemoteReferenceSelect\s+referenceType="processes"/u)
  assert.match(pageSource, /supplierProcessOptions/u)
  assert.match(formSource, /label="经营 \/ 加工地址"/u)
  assert.match(formSource, /name="address"/u)
  assert.match(formSource, /label="可加工工序"/u)
  assert.match(formSource, /name="process_ids"/u)
  assert.match(formSource, /具体订单仍需逐行选择工序/u)
  assert.match(columnsSource, /dataIndex: 'address'/u)
  assert.match(columnsSource, /dataIndex: 'process_ids'/u)
})

test('FL_supplier_payment_term__wires_explicit_create_edit_list_and_export masterDataOrderView: 供应商付款周期完整回显并显式保存', () => {
  const pageSource = readERPSource('../pages/MasterDataPage.jsx')
  const formSource = readERPSource(
    '../components/master-data/MasterDataForm.jsx'
  )
  const columnsSource = readERPSource(
    '../components/master-data/masterDataColumns.jsx'
  )

  assert.deepEqual(buildMasterDataParams({ default_payment_term_days: 30 }), {
    default_payment_term_days: 30,
  })
  assert.match(
    pageSource,
    /effectiveType === 'suppliers'[\s\S]*?createDefaults\.default_payment_term_days = 0/u
  )
  assert.match(formSource, /label="默认付款周期（天）"/u)
  assert.match(formSource, /name="default_payment_term_days"/u)
  assert.match(formSource, /required: true/u)
  assert.match(formSource, /不会随供应商档案变化/u)
  assert.match(columnsSource, /dataIndex: 'default_payment_term_days'/u)
  assert.match(columnsSource, /exportValue:[\s\S]*?default_payment_term_days/u)
})

test('FL_sales_order_order_date__retains_signing_date_snapshot masterDataOrderView: sales order placement date stays on form list export and save params', () => {
  const params = buildSalesOrderParams({
    order_no: 'SO-DATE-001',
    customer_id: 3,
    order_date: ' 2026-06-30 ',
    planned_delivery_date: '2026-07-05',
  })
  assert.deepEqual(params, {
    order_no: 'SO-DATE-001',
    currency: 'CNY',
    customer_id: 3,
    customer_snapshot: {},
    contact_snapshot: {},
    order_date: '2026-06-30',
    planned_delivery_date: '2026-07-05',
  })
  assert.match(formatUnixDate(1_782_777_600), /2026.*06.*30/)

  const formSource = readERPSource(
    '../components/sales-orders/SalesOrderForm.jsx'
  )
  const columnsSource = readERPSource(
    '../components/sales-orders/salesOrderColumns.jsx'
  )
  const pageConfigSource = readERPSource(
    '../components/sales-orders/salesOrderPageConfig.mjs'
  )

  assert.match(
    formSource,
    /label="下单日期"[\s\S]*name="order_date"[\s\S]*<DateInput/u
  )
  assert.match(
    columnsSource,
    /title: '下单日期'[\s\S]*exportTitle: '下单日期'[\s\S]*dataIndex: 'order_date'/u
  )
  assert.match(pageConfigSource, /label: '下单日期'[\s\S]*value: 'order_date'/u)
  assert.doesNotMatch(formSource, /label="签约日期"/u)
  assert.doesNotMatch(columnsSource, /title: '签约日期'/u)
})
