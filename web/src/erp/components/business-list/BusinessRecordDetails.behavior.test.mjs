import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'

test('紧凑出货资料保留字段、额外资料、复制和图片入口，完整单据沿用原布局', async (t) => {
  const harness = await businessFormHarness(t)
  const [{ default: Details }, { buildShipmentColumns }] = await Promise.all([
    import('./BusinessRecordDetails.jsx'),
    import('../shipments/shipmentColumns.jsx'),
  ])
  const labels = ['出货单号', '状态', '财务审批', '销售订单', '客户', '总净重（克）', '备注']
  const columns = buildShipmentColumns({ salesOrdersByID: new Map([[1, { order_no: 'YS8-XD-013' }]]) })
    .filter((column) => labels.includes(column.title) || column.key === 'item_count')
  let opened = 0
  columns.unshift({ key: 'product_gallery', title: '产品图片', taskDetailRole: 'media', render: () => h('button', { onClick: () => { opened += 1 } }, '查看 18 款产品图片') })
  columns.push({ title: '额外参考', dataIndex: 'reference', taskDetailRole: 'unrecognized' })
  const record = { shipment_no: 'TEST-YS-260927V8-CK901', status: 'DRAFT', finance_release_status: 'PENDING', sales_order_id: 1, customer_snapshot: '模拟客户', total_net_weight_g: null, note: '分批出货', items: Array.from({ length: 25 }, () => ({})), reference: '独立业务资料' }
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record }))
  const card = document.querySelector('.mobile-task-facts')
  assert.deepEqual([...card.querySelectorAll('dt')].map((node) => node.textContent).sort(), [...labels, '产品图片', '额外参考'].sort())
  assert.match(card.querySelector('.mobile-task-facts__identity').textContent, /出货单号TEST-YS-260927V8-CK901/u)
  assert.equal(card.querySelector('.mobile-task-facts__state dd').textContent, '草稿')
  assert.deepEqual([...card.querySelectorAll('.mobile-task-facts__grid dt')].map((node) => node.textContent), ['销售订单', '客户', '总净重（克）', '财务审批', '备注', '额外参考'])
  assert.match(card.textContent, /待确认.*待放行.*分批出货.*独立业务资料/su)
  await harness.click(harness.button('查看 18 款产品图片'))
  assert.equal(opened, 1)
  const writes = []
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => { writes.push(value) } } })
  try {
    await harness.click(card.querySelector('[aria-label="复制销售订单"]'))
    assert.deepEqual(writes, ['YS8-XD-013'])
  } finally {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor)
    else delete navigator.clipboard
  }
  await harness.render(h(Details, { columns, record }))
  assert.equal(document.querySelector('.mobile-task-facts') === null, true)
  assert.equal(Boolean(document.querySelector('.ant-descriptions')), true)
  assert.match(document.querySelector('.ant-descriptions').textContent, /额外参考.*独立业务资料/su)
})

test('字段角色不越过显示权限，零值和否保留，切换对象清除旧身份与图片入口', async (t) => {
  const harness = await businessFormHarness(t)
  const { default: Details } = await import('./BusinessRecordDetails.jsx')
  const columns = [
    { title: '单号', dataIndex: 'number', taskDetailRole: 'identity' },
    { title: '状态', dataIndex: 'status', taskDetailRole: 'status' },
    { title: '产品图片', taskDetailRole: 'media', render: () => h('button', null, '查看图片') },
    { title: '数量', dataIndex: 'quantity' },
    { title: '冻结', dataIndex: 'frozen' },
  ]
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: { number: 'SIM-OLD', status: '草稿', quantity: 0, frozen: false } }))
  assert.deepEqual([...document.querySelectorAll('.mobile-task-facts__grid dd')].map((node) => node.textContent), ['0', '否'])
  await harness.render(h(Details, { presentation: 'mobile-task', columns: columns.map((column, index) => index < 3 ? { ...column, hiddenByEffectiveFieldPolicy: true } : column), record: { number: '不可读取的新单号', status: '未放行', quantity: 0, frozen: false } }))
  assert.doesNotMatch(document.querySelector('.mobile-task-facts').textContent, /SIM-OLD|不可读取|未放行|产品图片|查看图片/u)
  assert.equal(document.querySelectorAll('.mobile-task-facts__identity, .mobile-task-facts__state, .mobile-task-facts__media').length, 0)
  assert.deepEqual([...document.querySelectorAll('.mobile-task-facts dd')].map((node) => node.textContent), ['0', '否'])
})

test('任务资料合并已经展示的同一张单号，来源缺失或变化时仍可核对', async (t) => {
  const harness = await businessFormHarness(t)
  const { default: Details } = await import('./BusinessRecordDetails.jsx')
  const columns = [
    { title: '生产单号', dataIndex: 'order_no', taskDetailRole: 'identity' },
    { title: '状态', dataIndex: 'status' },
  ]
  const record = { id: 71, order_no: 'MO-DEMO-71', status: '已发布' }
  const task = { id: 9, source_type: 'production_order', source_id: 71, source_no: 'MO-DEMO-71' }
  const render = (props = {}) => harness.render(h(Details, { presentation: 'mobile-task', columns, record, task, ...props }))
  await render()
  assert.doesNotMatch(document.querySelector('.mobile-task-facts').textContent, /MO-DEMO-71/u)
  assert.match(document.querySelector('.mobile-task-facts').textContent, /已发布/u)
  await render({ task: { ...task, display_context: { available: false } } })
  assert.match(document.querySelector('.mobile-task-facts').textContent, /MO-DEMO-71/u)
  await render({ record: { ...record, order_no: 'MO-DEMO-71-R' } })
  assert.match(document.querySelector('.mobile-task-facts').textContent, /MO-DEMO-71-R/u)
  await render({ columns: columns.slice(0, 1) })
  assert.equal(Boolean(document.querySelector('.mobile-task-facts')), false)
  assert.equal(document.body.textContent.trim(), '无')
})

test('同一来源的产品身份已展示时，单据产品资料直接显示', async (t) => {
  const harness = await businessFormHarness(t)
  const previousObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver')
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: class { observe() {}

 disconnect() {} },
  })
  t.after(() => previousObserver ? Object.defineProperty(globalThis, 'IntersectionObserver', previousObserver) : delete globalThis.IntersectionObserver)
  const [{ default: Details }, { documentProductGalleryColumn }, { BusinessPageContext }] = await Promise.all([
    import('./BusinessRecordDetails.jsx'), import('./BusinessDocumentProductGallery.jsx'), import('../../hooks/useBusinessPageContext.js'),
  ])
  const permissions = [PermissionCode.PRODUCT_READ, PermissionCode.PMC_PLAN_READ]
  const profile = { id: 1, permissions, effective_session: { actions: permissions } }
  const record = { id: 71, order_no: 'MO-DEMO-71' }
  const task = { id: 9, source_type: 'production_order', source_id: 71, display_context: { available: true, items: [{ kind: 'product', product_id: 70, name: '模拟小熊' }] } }
  const columns = documentProductGalleryColumn('production_order', profile, { showIdentity: true })
  const render = (currentTask) => harness.render(h(BusinessPageContext.Provider, { value: { adminProfile: profile } }, h(Details, { presentation: 'mobile-task', columns, record, task: currentTask })))
  await render(task)
  const disclosure = document.querySelector('.mobile-task-facts__product-details')
  assert.equal(disclosure.tagName, 'SECTION')
  assert.equal(disclosure.querySelector('h3').textContent, '单据产品资料')
  assert.equal(Boolean(disclosure.querySelector('[data-gallery-state]')), true)
  await render({ ...task, id: 10, source_id: 72 })
  assert.equal(Boolean(document.querySelector('.mobile-task-facts__product-details')), false)
  assert.equal(Boolean(document.querySelector('.mobile-task-facts [data-gallery-state]')), true)
  await render({ ...task, id: 11, source_type: 'sales_order' })
  assert.equal(Boolean(document.querySelector('.mobile-task-facts__product-details')), false)
  assert.equal(Boolean(document.querySelector('.mobile-task-facts [data-gallery-state]')), true)
})

test('单据图集逐款去重，保留额外产品图和独有款号', async (t) => {
  let preview
  let fullProducts
  let didRead
  const harness = await businessFormHarness(t, {
    rpc: async (method, { document_ids, production_order_id: orderID }) => {
      if (method === 'list_document_product_previews') {
        didRead()
        return { data: { previews: [{ ...preview, document_id: document_ids[0] }] } }
      }
      assert.equal(method, 'get_production_order')
      return { data: {
        production_order: { id: orderID, order_no: `MO-DEMO-${orderID}`, status: 'RELEASED', version: 1 },
        production_order_items: fullProducts.map((product, index) => ({
          ...product,
id: index + 1,
line_no: index + 1,
production_order_id: orderID,
          unit_id: 1,
planned_quantity: '20',
route_code: 'PLUSH_SEW_HAND_V1',
customer_inspection_required: false,
        })),
        production_material_requirements: [],
        material_requirements_state: 'NOT_REQUIRED',
      } }
    },
  })
  const previousObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver')
  let enterViewport
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: class {
      constructor(callback) { this.callback = callback }

      observe(element) {
        if (element.matches('.mobile-task-facts__product-details')) enterViewport = () => this.callback([{ isIntersecting: true }])
      }

      disconnect() {}
    },
  })
  t.after(() => previousObserver ? Object.defineProperty(globalThis, 'IntersectionObserver', previousObserver) : delete globalThis.IntersectionObserver)
  const [{ default: Details }, { documentProductGalleryColumn }, { BusinessPageContext }] = await Promise.all([
    import('./BusinessRecordDetails.jsx'), import('./BusinessDocumentProductGallery.jsx'), import('../../hooks/useBusinessPageContext.js'),
  ])
  const permissions = [PermissionCode.PRODUCT_READ, PermissionCode.PMC_PLAN_READ, PermissionCode.SALES_ORDER_READ, PermissionCode.SALES_ORDER_ITEM_READ, PermissionCode.OUTSOURCING_ORDER_READ]
  const profile = { id: 1, permissions, effective_session: { actions: permissions } }
  const item = { kind: 'product', product_id: 70, image_attachment_id: 123, name: '模拟小熊', code: 'P-70', style_no: 'STYLE-70' }
  const same = { product_count: 1, product_id: item.product_id, product_name: item.name, product_code: item.code, style_no: item.style_no }
  const render = async (id, {
    source = 'production_order', taskSource = source, documentProduct = same, documentProducts = [],
    overviewItems = [item], currentItem = item, covered = false, photo, text, omitted,
  } = {}) => {
    preview = documentProduct
    fullProducts = documentProducts
    enterViewport = undefined
    const record = { id, order_no: `MO-DEMO-${id}` }
    const task = { id, source_type: taskSource, source_id: id, display_context: { available: true, items: [currentItem] } }
    const overviewTask = { ...task, display_context: { available: true, items: overviewItems } }
    const columns = documentProductGalleryColumn(source, profile, { showIdentity: source === 'production_order' })
    await harness.render(h(BusinessPageContext.Provider, { value: { adminProfile: profile } }, h(Details, {
      presentation: 'mobile-task', columns, record, task, overviewTask, inTaskInformation: true,
    })))
    assert.equal(typeof enterViewport, 'function', `${taskSource} 应与同类来源单据比较产品资料`)
    await act(async () => {
      const requested = new Promise((resolve) => { didRead = resolve })
      enterViewport()
      await requested
    })
    await harness.flush()
    const disclosure = document.querySelector('.mobile-task-facts__product-details')
    assert.equal(Boolean(disclosure), !covered)
    if (covered) {
      assert.equal(document.querySelector('[data-field-key="product_gallery"] dd').childElementCount, 0)
    } else {
      assert.equal(disclosure.querySelector('[data-gallery-state]').dataset.galleryState, 'ready')
      const images = [...disclosure.querySelectorAll('.erp-product-gallery__trigger')].map((button) => button.getAttribute('aria-label'))
      assert.deepEqual(images, photo ? [`查看${photo}大图`] : [])
      if (text) assert.ok(disclosure.textContent.includes(text))
      if (omitted) assert.equal(disclosure.textContent.includes(omitted), false)
    }
  }
  const extra = { ...item, product_id: 71, name: '补充小鹿', code: 'P-71', style_no: 'STYLE-71' }
  const multi = {
    taskSource: 'production-orders',
    documentProduct: { ...same, product_count: 2 },
    documentProducts: [item, extra].map((product) => ({
      product_id: product.product_id, product_name_snapshot: product.name, product_code_snapshot: product.code,
    })),
  }
  await render(81, { covered: true })
  await render(82, { ...multi, photo: extra.name, omitted: item.style_no })
  await render(83, { documentProduct: { ...same, customer_style_no: 'CUSTOM-70' }, text: '客户款号 CUSTOM-70', omitted: item.style_no })
  await render(84, { overviewItems: [extra], photo: item.name, text: item.style_no })
  await render(85, { overviewItems: [{ ...item, image_attachment_id: 0 }], photo: item.name, omitted: item.style_no })
  const salesProduct = { ...same, product_code: 'MASTER-70' }
  await render(86, { source: 'sales_order', documentProduct: salesProduct, covered: true })
  await render(87, { source: 'sales_order', documentProduct: salesProduct, currentItem: { ...item, code: 'ORDER-UPDATED' }, text: 'ORDER-UPDATED', omitted: 'MASTER-70' })
  await render(88, { taskSource: 'production-orders', covered: true })
  await render(89, { source: 'sales_order', taskSource: 'sales-orders', documentProduct: salesProduct, covered: true })
  await render(90, { source: 'outsourcing_order', taskSource: 'processing-contracts', covered: true })
  await render(91, { ...multi, overviewItems: [item, extra], covered: true })
  await render(92, { documentProduct: { ...same, style_no: 'STYLE-UPDATED' }, text: '内部款号 STYLE-UPDATED', omitted: item.code })
  await render(93, { source: 'outsourcing_order', documentProduct: { ...same, customer_style_no: 'EXTERNAL-70' }, text: '客户款号 EXTERNAL-70', omitted: item.style_no })
  await render(94, { source: 'outsourcing_order', documentProduct: { ...same, customer_style_no: item.style_no }, covered: true })
})

test('任务来源明细保留质检批次、生产规格和出货数量，省略概况已展示的图和款号', async (t) => {
  const harness = await businessFormHarness(t)
  const observer = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver')
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true,
value: class { observe() {}

 disconnect() {} } })
  t.after(() => {
    if (observer) Object.defineProperty(globalThis, 'IntersectionObserver', observer)
    else delete globalThis.IntersectionObserver
  })
  const [{ WorkflowTaskSourceDetails }, { BusinessPageContext }, { buildQualityInspectionDataColumns },
    { buildOperationalFactColumns }, { buildBOMVersionColumns }, { default: ShipmentTaskItems }, { productOption }] = await Promise.all([
    import('../workflow/WorkflowTaskBusinessViews.jsx'), import('../../hooks/useBusinessPageContext.js'),
    import('../quality-inspections/qualityInspectionColumns.jsx'), import('../operational-facts/operationalFactPageConfig.mjs'),
    import('../bom/BOMVersionColumns.jsx'), import('../shipments/ShipmentTaskItems.jsx'), import('../../utils/referenceSelectOptions.mjs'),
  ])
  const profile = { id: 1, permissions: [PermissionCode.PRODUCT_READ], effective_session: { actions: [PermissionCode.PRODUCT_READ] } }
  const product = { kind: 'product', product_id: 70, name: '模拟小熊', code: 'P-70', style_no: 'STYLE-70', image_attachment_id: 123 }
  const check = async (source, columns, fields, expected, { differentDocument = false, children } = {}) => {
    const task = { id: 1, source_type: source, source_id: 80, display_context: { available: true, items: [product] } }
    const value = { adminProfile: profile, taskBusiness: { task, overviewTask: task, mode: 'source' } }
    await harness.render(h(BusinessPageContext.Provider, { value }, h(WorkflowTaskSourceDetails, { columns, record: { id: differentDocument ? 81 : 80, ...fields } }, children)))
    const host = document.querySelector('[data-testid="mobile-task-business-source"]')
    assert.ok(host && !host.closest('[hidden]'))
    for (const text of expected) assert.ok(host.textContent.includes(text), `${source} 保留 ${text}`)
    if (!differentDocument) {
      assert.equal(host.textContent.includes('P-70'), false, source)
      assert.equal(host.textContent.includes('STYLE-70'), false, source)
      assert.equal(host.querySelectorAll('.erp-product-gallery__trigger').length, 0, source)
    } else {
      assert.ok(host.textContent.includes('P-70'), source)
      assert.equal(host.querySelectorAll('.erp-product-gallery__trigger').length, 1, source)
    }
  }
  const qualityColumns = buildQualityInspectionDataColumns({}).filter((column) => column.dataIndex === 'subject_type')
  const quality = { inspection_type: 'PRODUCTION_STAGE', subject_type: 'WIP', product_id: 70, product_code: 'P-70', product_name: '模拟小熊', wip_batch_no: 'BATCH-70', batch_quantity: '20' }
  await check('quality_inspection', qualityColumns, quality, ['模拟小熊', '20'])
  await check('quality_inspection', qualityColumns, quality, ['模拟小熊', '20'], { differentDocument: true })
  await check('production-progress', buildOperationalFactColumns('production').filter((column) => column.title === '作业对象'), {
    subject_type: 'PRODUCT',
subject_id: 70,
fact_type: 'FINISHED_GOODS_RECEIPT',
    subject_code: 'P-70',
subject_name: '模拟小熊',
sku_code_snapshot: 'SKU-SECURE',
  }, ['模拟小熊', 'SKU-SECURE'])
  await check('bom_header', buildBOMVersionColumns({ productOptions: [productOption({ id: 70, name: '模拟小熊', code: 'P-70' })] })
    .filter((column) => column.dataIndex === 'product_id'), { product_id: 70 }, ['模拟小熊'])
  await check('shipments', [{ title: '备注', dataIndex: 'note' }], { note: '正式出货' }, ['模拟小熊', 'SKU-出货', '数量', '20'], {
    children: h(ShipmentTaskItems, { showImages: false,
shipment: { items: [{
      id: 10,
product_id: 70,
product_code_snapshot: 'STYLE-70',
product_name_snapshot: '模拟小熊',
      product_sku_id: 10,
sku_code: 'SKU-出货',
quantity: '20',
    }] } }),
  })
})

test('短复制值与短缺值提示可并排，长文字和缺值原因完整展示并随新值清除', async (t) => {
  const harness = await businessFormHarness(t)
  const { default: Details } = await import('./BusinessRecordDetails.jsx')
  const columns = [
    { title: '来源单据', dataIndex: 'source', detailCopyable: true },
    { title: '资料确认', dataIndex: 'confirmed', taskDetailEmptyValue: (record) => record.confirmed == null ? { text: '待确认', reason: record.reason } : null },
    { title: '备注', dataIndex: 'note' },
  ]
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: { source: 'SIM-01', confirmed: null } }))
  assert.equal(document.querySelectorAll('.mobile-task-facts__field--wide').length, 0)
  const note = '完整保留收货、包装、唛头和每批出货的核对要求。'.repeat(8)
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: { source: 'SIM-02', confirmed: null, reason: '收货信息尚待确认', note } }))
  assert.equal(document.querySelectorAll('.mobile-task-facts__field--wide').length, 2)
  assert.equal(document.querySelector('[data-field-key="note"] dd').textContent, note)
  assert.equal(document.querySelector('.mobile-task-facts__note').textContent, '收货信息尚待确认')
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: { source: 'SIM-03', confirmed: false } }))
  assert.match(document.querySelector('.mobile-task-facts').textContent, /SIM-03.*资料确认否/su)
  assert.doesNotMatch(document.querySelector('.mobile-task-facts').textContent, /SIM-01|SIM-02|待确认|收货信息/u)
  assert.equal(document.querySelector('[data-field-key="note"] dd').textContent, '无')
})

test('任务资料全空仍展示授权字段，隐藏字段不求值、不显示名称或占位', async (t) => {
  const harness = await businessFormHarness(t)
  const { default: Details } = await import('./BusinessRecordDetails.jsx')
  const columns = [
    { title: '备注', dataIndex: 'note' },
    { title: '交期', dataIndex: 'due' },
    { title: '采购单价', hiddenByEffectiveFieldPolicy: true, dataIndex: 'price', detailValue: () => assert.fail('不可读取隐藏字段') },
  ]
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: { note: '  ', due: null, price: '不可泄露' } }))
  assert.deepEqual([...document.querySelectorAll('.mobile-task-facts__field')].map((node) => node.textContent), ['备注无', '交期无'])
  assert.doesNotMatch(document.body.textContent, /采购单价|不可泄露/u)
  await harness.render(h(Details, { presentation: 'mobile-task', columns, record: null }))
  assert.equal(document.body.textContent.trim(), '无')
})
