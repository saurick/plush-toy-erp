import assert from 'node:assert/strict'
import test from 'node:test'
import { installRpcCallHarness } from '../../../../scripts/test/rpcApiTestHarness.mjs'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

let loadQualityInspectionList
let loadQualityInspectionExport

function query(filters = {}, context = {}) {
  return {
    customerKey: 'query-fixture',
    pagination: { current: 2, pageSize: 100 },
    filters: {
      dateFilterEnd: '',
      dateFilterField: 'inspected_at',
      dateFilterStart: '',
      inspectionTypeFilter: 'INCOMING',
      keyword: '',
      lotFilter: '',
      materialFilter: '',
      purchaseReceiptFilter: '',
      resultFilter: '',
      statusFilter: '',
      warehouseFilter: '',
      ...filters,
    },
    context: {
      linkedKeyword: '',
      routePurchaseOrderID: 0,
      routePurchaseReceiptID: 0,
      routeQualityInspectionID: 0,
      routeSourceID: 0,
      routeSourceType: '',
      ...context,
    },
  }
}

async function rpcHarness(t, handler) {
  await createReactTestHarness(t)
  ;({ loadQualityInspectionList, loadQualityInspectionExport } =
    await import('./qualityInspectionQueries.mjs'))
  const calls = []
  const setHandler = installRpcCallHarness((cleanup) => t.after(cleanup))
  setHandler(async (method, params, request) => {
    calls.push({ method, params, signal: request.init.signal })
    const data = handler
      ? await handler(method, params)
      : {
          quality_inspections: [],
          total: 0,
          limit: params.limit,
          offset: params.offset,
        }
    return { code: 0, data }
  })
  return calls
}

test('incoming exact-source lists retain structured filters without adding a conflicting keyword', async (t) => {
  const calls = await rpcHarness(t)
  const controller = new AbortController()
  await loadQualityInspectionList({
    ...query(
      {
        inspectionTypeFilter: 'INCOMING',
        statusFilter: 'SUBMITTED',
        resultFilter: 'PASS',
        keyword: 'needle',
        warehouseFilter: 4,
        lotFilter: 5,
        materialFilter: 6,
        dateFilterStart: '2026-10-01',
        dateFilterEnd: '2026-10-17',
        dateFilterField: 'created_at',
      },
      { routePurchaseOrderID: 7, routePurchaseReceiptID: 8 }
    ),
    signal: controller.signal,
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'list_quality_inspections')
  assert.deepEqual(calls[0].params, {
    include_status_counts: true,
    include_superseded: false,
    status: 'SUBMITTED',
    result: 'PASS',
    date_from: '2026-10-01',
    date_to: '2026-10-17',
    limit: 100,
    offset: 100,
    warehouse_id: 4,
    inventory_lot_id: 5,
    inspection_type: 'INCOMING',
    date_field: 'created_at',
    purchase_receipt_id: 8,
    purchase_order_id: 7,
    material_id: 6,
  })
  assert.equal(calls[0].signal, controller.signal)
  assert.equal(calls[0].params.keyword, undefined)
})

test('ordinary list search keeps the operator keyword', async (t) => {
  const calls = await rpcHarness(t)
  await loadQualityInspectionList(query({ keyword: 'needle' }))
  assert.equal(calls[0].params.keyword, 'needle')
})

test('each inspection family uses its owning read contract', async (t) => {
  const calls = await rpcHarness(t)
  await loadQualityInspectionList(
    query(
      { inspectionTypeFilter: 'OUTSOURCING_RETURN', warehouseFilter: 4 },
      { routeSourceType: 'OUTSOURCING_FACT', routeSourceID: 25 }
    )
  )
  await loadQualityInspectionList(
    query(
      { inspectionTypeFilter: 'FINISHED_GOODS', lotFilter: 5 },
      { routeSourceType: 'SHIPMENT', routeSourceID: 26 }
    )
  )
  await loadQualityInspectionList(
    query({
      inspectionTypeFilter: 'PRODUCTION_STAGE',
      keyword: 'WIP',
      warehouseFilter: 4,
      materialFilter: 6,
    })
  )
  assert.deepEqual(
    calls.map(({ method }) => method),
    [
      'list_outsourcing_return_quality_inspections',
      'list_finished_goods_quality_inspections',
      'list_production_stage_quality_inspections',
    ]
  )
  assert.equal(calls[0].params.fact_id, 25)
  assert.equal(calls[0].params.customer_key, 'query-fixture')
  assert.equal(calls[1].params.source_type, 'SHIPMENT')
  assert.equal(calls[1].params.source_id, 26)
  assert.equal(calls[2].params.keyword, 'WIP')
  assert.equal(calls[2].params.warehouse_id, undefined)
  assert.equal(calls[2].params.material_id, undefined)
})

test('export retains list filters and fetches all batches with the same cancellation signal', async (t) => {
  const calls = await rpcHarness(t, (_method, params) => ({
    quality_inspections: Array.from(
      { length: Math.min(params.limit, 201 - params.offset) },
      (_, index) => ({ id: params.offset + index + 1 })
    ),
    total: 201,
    limit: params.limit,
    offset: params.offset,
  }))
  const controller = new AbortController()
  const result = await loadQualityInspectionExport(
    query({ statusFilter: 'PASSED', warehouseFilter: 4 }),
    { signal: controller.signal }
  )
  assert.equal(result.length, 201)
  assert.deepEqual(
    calls.map(({ params }) => params.offset),
    [0, 200]
  )
  for (const call of calls) {
    assert.equal(call.params.status, 'PASSED')
    assert.equal(call.params.warehouse_id, 4)
    assert.equal(call.params.include_status_counts, undefined)
    assert.equal(call.signal, controller.signal)
  }
})

test('an exact inspection export reads that record without broadening the list', async (t) => {
  const calls = await rpcHarness(t, () => ({
    quality_inspection: { id: 77, inspection_no: 'QI-77' },
  }))
  const rows = await loadQualityInspectionExport(
    query({}, { routeQualityInspectionID: 77 })
  )
  assert.deepEqual(rows, [{ id: 77, inspection_no: 'QI-77' }])
  assert.deepEqual(
    calls.map(({ method, params }) => ({ method, params })),
    [{ method: 'get_quality_inspection', params: { id: 77 } }]
  )
})

test('production-stage exact exports use the source-authorized detail read', async (t) => {
  const calls = await rpcHarness(t, () => ({ quality_inspection: { id: 77 } }))
  const rows = await loadQualityInspectionExport(
    query(
      { inspectionTypeFilter: 'PRODUCTION_STAGE' },
      { routeQualityInspectionID: 77 }
    )
  )
  assert.deepEqual(rows, [{ id: 77 }])
  assert.equal(calls[0].method, 'get_quality_inspection')
})

test('an exact task reads its inspection once without unrelated incoming-list permissions', async (t) => {
  const calls = await rpcHarness(t, () => ({ quality_inspection: { id: 77, inspection_type: 'PRODUCTION_STAGE' } }))
  const controller = new AbortController()
  const data = await loadQualityInspectionList({ ...query({}, { routeQualityInspectionID: 77 }), signal: controller.signal })
  assert.deepEqual(data, { quality_inspections: [{ id: 77, inspection_type: 'PRODUCTION_STAGE' }], total: 1 })
  assert.deepEqual(calls.map(({ method, params }) => ({ method, params })), [{ method: 'get_quality_inspection', params: { id: 77 } }])
  assert.equal(calls[0].signal, controller.signal)
})

test('failed reads remain errors instead of successful empty lists', async (t) => {
  await rpcHarness(t, () => {
    throw new Error('connection closed')
  })
  await assert.rejects(loadQualityInspectionList(query()))
  await assert.rejects(loadQualityInspectionList(query({}, { routeQualityInspectionID: 77 })))
})

test('list, summary and export share the explicitly selected historical scope for every type', async (t) => {
  const calls = await rpcHarness(t)
  for (const [inspectionTypeFilter, method] of [
    ['INCOMING', 'list_quality_inspections'],
    ['OUTSOURCING_RETURN', 'list_outsourcing_return_quality_inspections'],
    ['FINISHED_GOODS', 'list_finished_goods_quality_inspections'],
    ['PRODUCTION_STAGE', 'list_production_stage_quality_inspections'],
  ]) {
    for (const includeSuperseded of [false, true]) {
      const input = query({ inspectionTypeFilter, includeSuperseded })
      await loadQualityInspectionList(input)
      assert.equal(calls.at(-1).method, method)
      assert.equal(calls.at(-1).params.include_superseded, includeSuperseded)
      assert.equal(calls.at(-1).params.include_status_counts, true)
      await loadQualityInspectionExport(input)
      assert.equal(calls.at(-1).method, method)
      assert.equal(calls.at(-1).params.include_superseded, includeSuperseded)
    }
  }
})

test('classification, filters, pagination and export share the same authorized worklist', async (t) => {
  const calls = await rpcHarness(t)
  for (const inspectionGroup of ['ALL', 'INCOMING', 'OUTSOURCING_RETURN', 'PROCESS', 'FINAL', 'FINISHED_GOODS']) {
    const input = query({
      inspectionGroup,
      gateFilter: inspectionGroup === 'PROCESS' ? 'SHELL' : 'SAMPLING',
      supplierFilter: 12,
      materialFilter: 7,
      warehouseFilter: 4,
      purchaseReceiptFilter: 9,
      lotFilter: 5,
      includeSuperseded: true,
    })
    await loadQualityInspectionList(input)
    await loadQualityInspectionExport(input)
    const [page, exported] = calls.slice(-2)
    assert.equal(page.params.offset, 100)
    assert.equal(page.params.include_status_counts, true)
    assert.equal(exported.params.include_status_counts, undefined)
    for (const { method, params } of [page, exported]) {
      assert.equal(method, 'list_quality_worklist')
      assert.equal(params.inspection_group, inspectionGroup)
      assert.equal(params.supplier_id, ['INCOMING', 'OUTSOURCING_RETURN'].includes(inspectionGroup) ? 12 : undefined)
      assert.equal(params.include_superseded, true)
      assert.equal(params.gate_code, ({ PROCESS: 'SHELL', FINAL: 'SAMPLING' })[inspectionGroup])
      assert.equal(params.purchase_receipt_id, inspectionGroup === 'INCOMING' ? 9 : undefined)
      assert.equal(params.material_id, inspectionGroup === 'INCOMING' ? 7 : undefined)
      const stock = ['INCOMING', 'OUTSOURCING_RETURN', 'FINISHED_GOODS'].includes(inspectionGroup)
      assert.equal(params.warehouse_id, stock ? 4 : undefined)
      assert.equal(params.inventory_lot_id, stock ? 5 : undefined)
    }
  }
})

test('exact inspection opens its own tab even when production and shipment use the same code', async () => {
  const { inspectionGroupForRecord } = await import('./qualityInspectionGroups.mjs')
  assert.equal(inspectionGroupForRecord({ inspection_type: 'FINISHED_GOODS' }), 'FINISHED_GOODS')
  for (const [gate_code, expected] of Object.entries({ CUT_PIECE: 'PROCESS', SHELL: 'PROCESS', FINISHED_GOODS: 'FINAL', SAMPLING: 'FINAL', CUSTOMER_ACCEPTANCE: 'FINAL', NEEDLE: 'FINAL' })) {
    assert.equal(inspectionGroupForRecord({ inspection_type: 'PRODUCTION_STAGE', gate_code }), expected)
  }
})

test('筛选导出只补读缺失的库存批次号，不拼接供应商批次和状态', async (t) => {
  const rows = [{ id: 1, inventory_lot_id: 11 }, { id: 2, inventory_lot_id: 22 }, { id: 3, inventory_lot_id: 22 }]
  const calls = await rpcHarness(t, (method, params) => {
    const page = { limit: params.limit, offset: params.offset }
    if (method === 'list_inventory_lots') {
      return { ...page, total: 1, inventory_lots: [{ id: 22, lot_no: 'LOT 22', supplier_lot_no: 'S-22', status: 'HOLD' }] }
    }
    return { ...page, total: rows.length, quality_inspections: rows }
  })
  const { signal } = new AbortController()
  const records = await loadQualityInspectionExport(query(), { signal, lotNumbers: new Map([[11, 'LOT 11']]) })
  assert.deepEqual(calls.map((call) => call.method), ['list_quality_inspections', 'list_inventory_lots'])
  assert.deepEqual(calls[1].params.ids, [22])
  assert.equal(calls[1].signal, signal)
  assert.deepEqual(records, [rows[0], { ...rows[1], lot_no: 'LOT 22' }, { ...rows[2], lot_no: 'LOT 22' }])
  assert.deepEqual(await loadQualityInspectionExport(query(), { signal }), rows)
  assert.equal(calls.length, 3)
})
