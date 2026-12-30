import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const page = readFileSync(
  new URL('./SalesOrdersPage.jsx', import.meta.url),
  'utf8'
)
const modal = readFileSync(
  new URL(
    '../components/sales-orders/SalesOrderReservationModal.jsx',
    import.meta.url
  ),
  'utf8'
)
const columns = readFileSync(
  new URL('../components/sales-orders/salesOrderColumns.jsx', import.meta.url),
  'utf8'
)
const form = readFileSync(
  new URL('../components/sales-orders/SalesOrderForm.jsx', import.meta.url),
  'utf8'
)
const deliveryForm = readFileSync(
  new URL(
    '../components/business-list/DeliveryAddressFields.jsx',
    import.meta.url
  ),
  'utf8'
)
const businessModal = readFileSync(
  new URL('../components/sales-orders/SalesOrderEditor.jsx', import.meta.url),
  'utf8'
)
const reservationFlow = readFileSync(
  new URL(
    '../components/sales-orders/useSalesOrderReservation.mjs',
    import.meta.url
  ),
  'utf8'
)
const editorFlow = readFileSync(
  new URL(
    '../components/sales-orders/useSalesOrderEditor.mjs',
    import.meta.url
  ),
  'utf8'
)

test('sales order commercial fields preserve their contracts with demand before attachments', () => {
  for (const copy of [
    '税费与运费条件',
    '计税方式',
    '税率',
    '报价是否含运费',
    '报价运费',
    '联系与交付',
    '订单数量',
    '单价',
    '金额',
    '货款金额',
    '税额',
    '订单总额',
  ]) {
    assert.match(form, new RegExp(copy.replace('/', '\\/'), 'u'))
  }
  assert.match(form, /<DeliveryAddressFields\s+form=\{form\}/u)
  for (const copy of [
    '国家 / 地区',
    '收货人',
    '收货电话',
    '所在地区',
    '详细地址',
    '完整地址',
  ]) {
    assert.ok(deliveryForm.includes(copy), `shared delivery form keeps ${copy}`)
  }
  assert.match(form, /unitText="%"/u)
  assert.match(form, /name="quoted_freight_amount"/u)
  assert.match(form, /value !== 'EXCLUDED'/u)
  assert.match(
    form,
    /setFieldsValue\(\{ quoted_freight_amount: undefined \}\)/u
  )
  assert.match(form, /unitText=\{currency \|\| '币种'\}/u)
  assert.match(columns, /title: '报价运费'/u)
  assert.match(columns, /dataIndex: 'quoted_freight_amount'/u)
  assert.doesNotMatch(form, /addonAfter=/u)
  const headerIndex = businessModal.indexOf('<SalesOrderFormFields')
  const attachmentsIndex = businessModal.indexOf('<BusinessAttachmentPanel')
  const itemsIndex = businessModal.indexOf('<SalesOrderItemsFormSection')
  assert(headerIndex >= 0)
  assert(attachmentsIndex > headerIndex)
  assert(itemsIndex > headerIndex && itemsIndex < attachmentsIndex)
  assert(form.indexOf('{itemsSection}') < form.indexOf('联系与交付'))
  assert(form.indexOf('备注与附件') < form.indexOf('{attachmentPanel}'))
})

test('planned delivery date header keeps enough width for one line', () => {
  assert.match(
    columns,
    /title: '计划交付日期',[\s\S]*?dataIndex: 'planned_delivery_date',[\s\S]*?effectiveFieldKey: 'expected_ship_date',[\s\S]*?width: 150,/u
  )
})

test('active sales orders expose a permission-bound reservation action', () => {
  assert.match(page, /'stock\.reservation\.create'/u)
  assert.match(page, /useSalesOrderReservation/u)
  assert.match(reservationFlow, /selectedOrder\?\.lifecycle_status/u)
  assert.match(reservationFlow, /\.toLowerCase\(\) !== 'active'/u)
  assert.match(reservationFlow, /getSalesOrder\(/u)
  assert.match(reservationFlow, /selectedOrderIDRef\.current = orderID/u)
  assert.match(reservationFlow, /listAllSalesOrderItems/u)
  assert.match(reservationFlow, /buildSalesOrderReservationItemChoices/u)
})

test('reservation context uses existing facts and matching available stock', () => {
  assert.match(
    reservationFlow,
    /listAllStockReservations\([\s\S]*source_id: orderID,[\s\S]*status: 'ACTIVE'/u
  )
  assert.match(
    reservationFlow,
    /listAllShipments\([\s\S]*source_id: orderID,[\s\S]*status: 'SHIPPED'/u
  )
  assert.match(reservationFlow, /firstReservableItem/u)
  assert.match(reservationFlow, /相关预留或出货记录未完整加载，暂不能新增预留/u)
  assert.match(page, /shipments=\{reservationContext\.shipments\}/u)
  assert.match(reservationFlow, /subject_type: 'PRODUCT'/u)
  assert.match(reservationFlow, /subject_id: Number\(item\.product_id/u)
  assert.match(reservationFlow, /listAllInventoryBalances\(params/u)
  assert.match(
    reservationFlow,
    /listAllInventoryLots\([\s\S]*\.\.\.params,[\s\S]*status: 'ACTIVE'/u
  )
  assert.match(reservationFlow, /enrichBalances/u)
  const loadBalances = reservationFlow.slice(
    reservationFlow.indexOf('const loadBalances'),
    reservationFlow.indexOf('const openForSelectedOrder')
  )
  assert.match(
    loadBalances,
    /const request = beginLatestRequest\('sales-order-reservation-balances'\)[\s\S]*if \(!item \|\| orderID <= 0\)[\s\S]*request\.finish\(\)[\s\S]*setLoading\(false\)[\s\S]*balances: \[\]/u
  )
  assert.match(modal, /当前生效预留/u)
  assert.match(modal, /已出货/u)
  assert.match(modal, /可预留/u)
  assert.match(modal, /defaultSalesOrderReservationQuantity/u)
  assert.match(modal, /<ProductIdentity/u)
  assert.match(modal, /optionRender=\{renderReservationProductOption\}/u)
  assert.match(form, /erp-sales-order-product-summary/u)
  assert.match(form, /productId=\{line\?\.product_id\}/u)
})

test('reservation submit owns its number and safe retry identity', () => {
  assert.match(reservationFlow, /buildSalesOrderReservationPayload/u)
  assert.match(reservationFlow, /createSourceBusinessActionAttemptStore/u)
  assert.match(reservationFlow, /sourceBusinessActionNo/u)
  assert.match(
    reservationFlow,
    /createStockReservationFromSalesOrder\(params\)/u
  )
  assert.doesNotMatch(reservationFlow, /createStockReservation\(params\)/u)
  assert.match(reservationFlow, /validateSalesOrderReservationResult/u)
  assert.doesNotMatch(reservationFlow, /result\.status !==/u)
  assert.match(
    reservationFlow,
    /try \{[\s\S]*attemptsRef\.current\.prepare\(scope, payload\)[\s\S]*sourceBusinessActionNo\([\s\S]*\} catch \(error\) \{[\s\S]*准备库存预留/u
  )
  assert.match(
    reservationFlow,
    /customer_key: activeCustomerKey \|\| undefined/u
  )
  assert.match(
    reservationFlow,
    /暂时无法确认是否处理成功，请保持内容不变后重试，避免重复记录/u
  )
  assert.match(page, /BUSINESS_ROUTE_PATHS\.inventory\) && hasActionPermission\(adminProfile, 'warehouse\.outbound\.read'\)/u)
  assert.match(page, /view: 'reservations', sales_order_id: salesOrderID/u)
  assert.doesNotMatch(page, /consumeStockReservation|shipShipment/u)
})

test('sales order editor keeps create retry identity and isolates post-save effects', () => {
  assert.match(page, /useSalesOrderEditor/u)
  assert.match(editorFlow, /createSourceBusinessActionAttemptStore/u)
  assert.match(editorFlow, /createAttemptsRef\.current\.peek\(CREATE_SCOPE\)/u)
  assert.match(editorFlow, /isMutationResultUnknown\(saveError\)/u)
  assert.match(editorFlow, /isResourceVersionConflict\(saveError\)/u)
  assert.match(editorFlow, /commitSourceDocumentSaveResult/u)
  assert.match(editorFlow, /flushPendingAttachments\(saved\.id\)/u)
  assert.match(editorFlow, /settleSourceDocumentPostSaveEffect/u)
  assert.match(editorFlow, /expected_version: editingOrder\.version/u)
  assert.doesNotMatch(page, /const saveOrder = async/u)
  assert.doesNotMatch(page, /const openEditOrder = async/u)
})

test('reservation form keeps source and stock identities out of visible copy', () => {
  for (const forbiddenCopy of [
    'sales_order_id',
    'sales_order_item_id',
    'product_id',
    'product_sku_id',
    'warehouse_id',
    'lot_id',
    'unit_id',
    'idempotency_key',
  ]) {
    assert.equal(modal.includes(`>${forbiddenCopy}<`), false)
  }
  assert.match(modal, /disabled=\{loading\}/u)
  assert.match(modal, /预留只会锁定可用库存/u)
  assert.match(modal, /label: '产品'/u)
  assert.match(modal, /code=\{sourceSpecificationText\}/u)
  assert.doesNotMatch(modal, /label: 'SKU \/ 规格'/u)
  assert.match(modal, /label: '单位'/u)
})

test('sales lifecycle mutation locks selection and duplicate intent synchronously', () => {
  assert.match(page, /const blocked = loading \|\| Boolean\(queryFailure\)/u)
  assert.match(page, /interactionBlocked=\{blocked\}/u)
  assert.match(page, /const lifecycleInFlightRef = useRef\(false\)/u)
  assert.match(
    page,
    /if \(lifecycleInFlightRef\.current \|\| !action \|\| !order\)/u
  )
  assert.match(page, /lifecycleInFlightRef\.current = true/u)
  assert.match(page, /lifecycleInFlightRef\.current = false/u)
  assert.match(page, /disabled=\{saving\}[\s\S]*当前订单操作完成后可更换选择/u)
  assert.match(page, /getCheckboxProps: \(\) => \(\{ disabled: saving \|\| blocked \}\)/u)
  assert.match(
    page,
    /onChange: \(_keys, selectedRows\) => \{[\s\S]*if \(saving \|\| blocked\) return/u
  )
  assert.match(
    page,
    /onOpenRecord=\{saving \|\| blocked \? undefined : openSalesOrderRecord\}/u
  )
})

test('sales selection actions keep one authorized catalog across record states', () => {
  for (const actionKey of [
    'related-records',
    'view-details',
    'edit',
    'reserve-stock',
  ]) {
    assert.match(
      page,
      new RegExp(`data-business-action-key="${actionKey}"`, 'u')
    )
  }
  assert.match(page, /actionStates: lifecycleActionStates/u)
  assert.match(
    page,
    /<BusinessLifecycleSecondaryAction[\s\S]*?disabled=\{lifecycleActionStates\[action.key\]\?\.disabled\}/u
  )
  assert.match(
    page,
    /disabledReason=\{lifecycleActionStates\[action.key\]\?\.disabledReason\}/u
  )
  assert.match(page, /disabled=\{primaryLifecycleState\.disabled\}/u)
  assert.doesNotMatch(page, /canUpdateOrder\s*&&[\s\S]{0,100}!selectedOrder/u)
  assert.doesNotMatch(
    page,
    /canCreateReservation\s*&&[\s\S]{0,120}selectedOrderLifecycleStatus/u
  )
})

test('工程资料任务展示 BOM 后，可写和只读均不再铺开销售订单头表', () => {
  assert.match(page, /!\(engineeringEntry && engineeringOrderID\) && \(\s*<BusinessDataTable/u)
  assert.match(page, /<SalesOrderEngineeringModal\s+key=\{engineeringOrderID\}/u)
})
