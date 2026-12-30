import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const pageSources = [
  {
    name: 'sales order',
    detailsTag: '<SalesOrderDetailsModal',
    editorSource: readFileSync(
      new URL(
        '../components/sales-orders/useSalesOrderEditor.mjs',
        import.meta.url
      ),
      'utf8'
    ),
    source: readFileSync(
      new URL('../pages/SalesOrdersPage.jsx', import.meta.url),
      'utf8'
    ),
    start: 'const saveOrder = async () => {',
    end: '\n  return {',
    saveCall: 'saveSalesOrderWithItems',
    allItemsCall: 'listAllSalesOrderItems',
    detailsItemsSource: readFileSync(new URL('../components/sales-orders/salesOrderDetails.jsx', import.meta.url), 'utf8'),
    bindCall: /setEditingOrder\(savedOrder\)/u,
    openStart: 'const openEditOrder = async (order) => {',
    openEnd: 'const saveOrder = async () => {',
    editBindCall: /setEditingOrder\(order\)/u,
    editModalCall: /setOrderModalOpen\(true\)/u,
    recordOpenCall:
      /const blocked = loading \|\| Boolean\(queryFailure\)[\s\S]*?<BusinessDataTable\s+interactionBlocked=\{blocked\}[\s\S]*?onOpenRecord=\{saving \|\| blocked \? undefined : openSalesOrderRecord\}/u,
    detailsOpenStart: 'const openSalesOrderDetails = (order) => {',
    detailsOpenEnd: 'const openSalesOrderRecord = (order) => {',
    detailsModalEnd: '{columnOrderModal}',
    detailsOpenCall: /openSalesOrderDetails\(order\)/u,
    recordOpenStart: 'const openSalesOrderRecord = (order) => {',
    recordOpenEnd: 'const runLifecycleAction',
    recordOpenEditCall: /openEditOrder\(order\)/u,
    recordSource: 'page',
    detailsSource: 'page',
    detailsInvalidationCall: /invalidatePendingEdit\(\)/u,
    invalidationPattern: /openEditController\.invalidate\(\)/gu,
    invalidatePendingCall:
      /invalidatePending:\s*openEditController\.invalidate/u,
    openControllerCall: /openEditController\.open\(/u,
  },
  {
    name: 'purchase order',
    source: readFileSync(
      new URL('../pages/PurchaseOrdersPage.jsx', import.meta.url),
      'utf8'
    ),
    start: 'const handleSave = async () => {',
    end: 'const runLifecycleAction',
    saveCall: 'savePurchaseOrderWithItems',
    allItemsCall: 'listAllPurchaseOrderItems',
    detailsItemsLoader: 'loadPurchaseOrderDetailsItems',
    bindCall: /setEditingOrder\(savedOrder\)/u,
    openStart: 'const openEditModal = async (record) => {',
    openEnd: 'const resolveSupplierSnapshot',
    editBindCall: /setEditingOrder\(record\)/u,
    editModalCall: /setModalOpen\(true\)/u,
    recordOpenCall:
      /onOpenRecord=\{\s*recordActionBusy \? undefined : \(record\) => openPurchaseOrderRecordRef\.current\(record\)\s*\}/u,
    detailsOpenStart: 'const openPurchaseOrderDetails = (record) => {',
    detailsOpenEnd: 'const openPurchaseOrderRecord = (record) => {',
    detailsModalEnd: '{columnOrderModal}',
    detailsOpenCall: /openPurchaseOrderDetails\(record\)/u,
    recordOpenStart: 'const openPurchaseOrderRecord = (record) => {',
    recordOpenEditCall: /openEditModal\(record\)/u,
  },
  {
    name: 'outsourcing order',
    editorSource: readFileSync(
      new URL(
        '../components/outsourcing-orders/useOutsourcingOrderEditor.mjs',
        import.meta.url
      ),
      'utf8'
    ),
    source: readFileSync(
      new URL('../pages/OutsourcingOrdersPage.jsx', import.meta.url),
      'utf8'
    ),
    start: 'const submitForm = async () => {',
    end: '\n  return {',
    saveCall: 'saveOutsourcingOrderWithItems',
    allItemsCall: 'listAllOutsourcingOrderItems',
    detailsItemsLoader: 'loadOutsourcingOrderDetailsItems',
    bindCall: /setEditingRow\(savedOrder\)/u,
    openStart: 'const openEdit = async (record) => {',
    openEnd: 'const closeModal',
    editBindCall: /setEditingRow\(record\)/u,
    editModalCall: /setModalOpen\(true\)/u,
    recordOpenCall: /openOutsourcingOrderRecordRef\.current = openOutsourcingOrderRecord[\s\S]*?onOpenRecord=\{blocked \? undefined : \(record\) => openOutsourcingOrderRecordRef\.current\(record\)\}/u,
    detailsOpenStart: 'const openOutsourcingOrderDetails = (record) => {',
    detailsOpenEnd: 'const openOutsourcingOrderRecord = (record) => {',
    detailsModalEnd: '{columnOrderModal}',
    detailsOpenCall: /openOutsourcingOrderDetails\(record\)/u,
    recordOpenStart: 'const openOutsourcingOrderRecord = (record) => {',
    recordOpenEditCall: /openEdit\(record\)/u,
  },
]

const purchaseOperationPanelSource = readFileSync(
  new URL(
    '../components/purchase-orders/PurchaseOrderOperationPanel.jsx',
    import.meta.url
  ),
  'utf8'
)
const purchaseContractPrintSource = readFileSync(
  new URL(
    '../components/purchase-orders/usePurchaseOrderContractPrint.mjs',
    import.meta.url
  ),
  'utf8'
)

function functionSlice(source, start, end) {
  const startIndex = source.indexOf(start)
  const endIndex = source.indexOf(end, startIndex + start.length)
  assert(startIndex >= 0 && endIndex > startIndex)
  return source.slice(startIndex, endIndex)
}

for (const page of pageSources) {
  test(`${page.name} opens editing only after the full item read succeeds`, () => {
    const editorSource = page.editorSource || page.source
    const recordSource = page.recordSource === 'page' ? page.source : editorSource
    const detailsSource =
      page.detailsSource === 'page' ? page.source : editorSource
    if (page.name === 'purchase order') {
      assert.match(page.source, /useRef\(openPurchaseOrderRecord\)/u)
      assert.match(page.source, /openPurchaseOrderRecordRef\.current = openPurchaseOrderRecord/u)
    }
    const openEdit = functionSlice(
      editorSource,
      page.openStart,
      page.openEnd
    )
    assert.match(
      openEdit,
      page.openControllerCall || /sourceDocumentOpenEditController\.open\(/u
    )
    assert.match(openEdit, /openSourceDocumentEditWithAccessGate\(/u)
    assert.match(openEdit, /canUpdate(?:\s*:|\s*,)/u)
    assert.match(
      openEdit,
      page.invalidatePendingCall ||
        /invalidatePending:[\s\S]*?sourceDocumentOpenEditController\.invalidate\(\)/u
    )
    assert.match(openEdit, /isEditable:/u)
    assert.match(openEdit, /loadItems:[\s\S]*?signal/u)
    assert.match(editorSource, /expected_version/u)
    assert.match(openEdit, /enterEditing: \((?:nextItems|lines|items)\) =>/u)
    assert.match(openEdit, /selectOpenSourceDocumentItems\(/u)
    assert.match(openEdit, page.editBindCall)
    assert.match(openEdit, page.editModalCall)
    assert.match(openEdit, /status === 'load_failed'/u)
    assert.match(openEdit, /getActionErrorMessage\(\s*editResult\.error/u)
    assert.match(openEdit, /未进入编辑/u)

    const enterEditingIndex = openEdit.indexOf('enterEditing:')
    const beforeEnterEditing = openEdit.slice(0, enterEditingIndex)
    assert.doesNotMatch(beforeEnterEditing, page.editBindCall)
    assert.doesNotMatch(beforeEnterEditing, page.editModalCall)

    assert.match(
      editorSource,
      /createSourceDocumentOpenEditController\(/u
    )
    assert.match(page.source, page.recordOpenCall)
    const recordOpen = functionSlice(
      recordSource,
      page.recordOpenStart,
      page.recordOpenEnd || page.openEnd
    )
    assert.match(recordOpen, page.recordOpenEditCall)
    assert.match(recordOpen, page.detailsOpenCall)
    const detailsOpen = functionSlice(
      detailsSource,
      page.detailsOpenStart,
      page.detailsOpenEnd
    )
    assert.match(
      detailsOpen,
      page.detailsInvalidationCall ||
        /sourceDocumentOpenEditController\.invalidate\(\)/u
    )
    const invalidationCount = (
      editorSource.match(
        page.invalidationPattern ||
          /sourceDocumentOpenEditController\.invalidate\(\)/gu
      ) || []
    ).length
    assert(
      invalidationCount >= 2,
      `${page.name} must invalidate open-edit on create and close`
    )
  })

  test(`${page.name} separates save failure from accepted post-save work`, () => {
    const editorSource = page.editorSource || page.source
    const mutation = functionSlice(
      editorSource,
      page.start,
      page.end
    )
    assert.match(mutation, /validateFields\(\)/u)
    assert.match(
      mutation,
      /if \(!error\?\.errorFields\) \{[\s\S]*?getActionErrorMessage/u,
      `${page.name} must handle form validation rejection without an unhandled page error`
    )
    assert.match(
      editorSource,
      new RegExp(page.allItemsCall)
    )
    assert.match(mutation, /expected_version/u)
    assert.match(mutation, new RegExp(`${page.saveCall}\\(`))
    assert.match(
      mutation,
      /保存结果尚未确认，请先核对该单据的最新状态，不要连续重复提交。/u
    )
    assert.match(
      mutation,
      /该单据已被其他人更新，本次内容没有覆盖最新数据。请核对最新单据后再保存。/u
    )
    assert.match(mutation, /commitSourceDocumentSaveResult\(/u)
    assert.match(mutation, /settleSourceDocumentPostSaveEffect\(/u)
    assert.match(mutation, page.bindCall)
    assert.match(mutation, /saveResult\.status === 'save_failed'/u)
    assert.match(mutation, /isMutationResultUnknown\(saveError\)/u)
    assert.doesNotMatch(
      mutation,
      /isMutationResultUnknown\((?:attachmentEffect|detailEffect|refreshEffect)/u
    )

    const saveIndex = mutation.indexOf(`${page.saveCall}(`)
    const saveFailureIndex = mutation.indexOf(
      "saveResult.status === 'save_failed'"
    )
    const uploadIndex = mutation.indexOf('flushPendingAttachments', saveIndex)
    const postSaveIndex = mutation.indexOf(
      'settleSourceDocumentPostSaveEffect',
      saveFailureIndex
    )
    assert(saveIndex >= 0 && saveFailureIndex > saveIndex)
    assert(postSaveIndex > saveFailureIndex && uploadIndex > postSaveIndex)
  })
}

test('sales and purchase edit actions expose item-read loading and disable repeat clicks', () => {
  const salesPage = pageSources.find((page) => page.name === 'sales order')
  const purchasePage = pageSources.find(
    (page) => page.name === 'purchase order'
  )
  const outsourcingPage = pageSources.find(
    (page) => page.name === 'outsourcing order'
  )
  assert.match(salesPage.source, /loading=\{itemLoading\}/u)
  assert.match(
    salesPage.source,
    /disabled=\{!selectedOrderCanEdit \|\| itemLoading \|\| saving\}/u
  )
  assert.match(salesPage.source, /openEditOrder\(selectedOrder\)/u)
  assert.match(purchaseOperationPanelSource, /loading=\{itemsLoading\}/u)
  assert.match(
    purchaseOperationPanelSource,
    /disabled=\{\s*!selectedOrderCanEdit \|\|\s*!referenceDataReady \|\|\s*recordActionBusy\s*\}/u
  )
  assert.match(
    purchaseOperationPanelSource,
    /openEditModal\(singleSelectedOrder\)/u
  )
  assert.match(
    purchasePage.source,
    /key === 'order-items'[\s\S]*?openPurchaseOrderDetails\(singleSelectedOrder\)/u
  )
  assert.match(outsourcingPage.source, /openEdit\(selectedRow\)/u)
})

test('source-document read-only modals load complete line items', () => {
  for (const page of pageSources) {
    const detailsModal = functionSlice(
      page.source,
      page.detailsTag || '<BusinessDetailsModal',
      page.detailsModalEnd
    )
    assert.match(detailsModal, /lineItems=\{/u)
    if (page.detailsItemsSource) {
      const summary = readFileSync(new URL('../components/workbench/SalesOrderSummaryPanel.jsx', import.meta.url), 'utf8')
      assert.match(detailsModal, /lineItems=\{buildSalesOrderLineItems\(adminProfile, unitOptions\)\}/u)
      assert.match(summary, /lineItems=\{buildSalesOrderLineItems\(adminProfile\)\}/u)
      assert.match(page.detailsItemsSource, /PermissionCode\.SALES_ORDER_ITEM_READ\)\) return null/u)
      assert.match(page.detailsItemsSource, /load: unitOptions \? loadSalesOrderDetailsItems : loadSalesOrderDetailsWithUnits/u)
      assert.match(page.detailsItemsSource, /listAllSalesOrderItems\(\s*\{\s*sales_order_id: order.id,\s*expected_version: order.version,/u)
      assert.match(page.detailsItemsSource, /loadSalesOrderDetailsItems\(order, options\),\s*listAllUnits\(\{\}, options\)/u)
      assert.match(page.detailsItemsSource, /key: salesOrderLineGroupKey\(item\)/u)
    } else {
      assert.match(detailsModal, new RegExp(`load: ${page.detailsItemsLoader}`))
    }
    assert.doesNotMatch(detailsModal, /列表首列展开/u)
  }

  const salesDetails = readFileSync(new URL('../components/sales-orders/SalesOrderDetailsModal.jsx', import.meta.url), 'utf8')
  assert.match(salesDetails, /<BusinessDetailsModal\b[^>]*lineItems=\{lineItems\}/u)

  const receiptSource = readFileSync(
    new URL('../pages/PurchaseReceiptsPage.jsx', import.meta.url),
    'utf8'
  )
  const receiptDetailsModal = functionSlice(
    receiptSource,
    '<BusinessDetailsModal',
    '<PurchaseReceiptExceptionModal'
  )
  assert.match(receiptDetailsModal, /lineItems=\{/u)
  assert.match(receiptDetailsModal, /items: detailReceipt\?\.items/u)
  assert.doesNotMatch(receiptDetailsModal, /列表首列展开/u)
})

test('outsourcing order excludes canceled rows from editing and save parameters', () => {
  const { editorSource: source } = pageSources.find(
    (page) => page.name === 'outsourcing order'
  )
  const openEdit = functionSlice(
    source,
    'const openEdit = async (record) => {',
    'const closeModal'
  )
  const submit = functionSlice(
    source,
    'const submitForm = async () => {',
    '\n  return {'
  )

  assert.match(openEdit, /selectOpenSourceDocumentItems\(items\)/u)
  assert.match(submit, /buildSourceDocumentItemSaveParams\(/u)
  assert.match(submit, /buildOutsourcingOrderItemParams/u)
})

test('source-document edit and print failures keep using the shared user-facing error helper', () => {
  assert.match(
    purchaseContractPrintSource,
    /getActionErrorMessage\(error, '打开采购合同打印模板失败'\)/u
  )
  const outsourcingPage = pageSources.find(
    (page) => page.name === 'outsourcing order'
  ).source
  assert.match(
    outsourcingPage,
    /getActionErrorMessage\(error, '打开加工合同打印失败'\)/u
  )
  assert.match(
    outsourcingPage,
    /getActionErrorMessage\(error, '打开作业指导书打印失败'\)/u
  )
})
