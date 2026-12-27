import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import { checkAdminPages } from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./qualityApi.mjs')
const url = '/rpc/quality'
const lists = [
  ['QualityWorklist', 'list_quality_worklist'],
  ['QualityInspections', 'list_quality_inspections'],
  [
    'FinishedGoodsQualityInspections',
    'list_finished_goods_quality_inspections',
  ],
  [
    'ProductionStageQualityInspections',
    'list_production_stage_quality_inspections',
  ],
  [
    'OutsourcingReturnQualityInspections',
    'list_outsourcing_return_quality_inspections',
  ],
]
const actions = [
  [
    'createFinishedGoodsQualityInspectionDraft',
    'create_finished_goods_quality_inspection_draft',
  ],
  ['createQualityInspectionDraft', 'create_quality_inspection_draft'],
  [
    'createQualityInspectionFromOutsourcingReturn',
    'create_quality_inspection_from_outsourcing_return',
  ],
  ['submitQualityInspection', 'submit_quality_inspection'],
  ['passQualityInspection', 'pass_quality_inspection'],
  ['rejectQualityInspection', 'reject_quality_inspection'],
  ['cancelQualityInspection', 'cancel_quality_inspection'],
  ['getQualityInspection', 'get_quality_inspection'],
]

test('质检接口只公开质检查询、处置及纠正，不开放生产分段写入或代办库存财务', () => {
  assert.deepEqual(
    Object.keys(api).sort(),
    [
      ...lists.flatMap(([name]) => [`list${name}`, `listAll${name}`]),
      ...actions.map(([name]) => name),
      'correctQualityInspectionResult',
      'listOutsourcingReturnQualityInspectionsForFacts',
    ].sort()
  )
})

for (const [name, method] of lists) {
  test(`${name} 单页查询保留分页位置并使用独立的质检读取方法`, async (t) => {
    const setResponse = mockRpc(t)
    const calls = []
    const { signal } = new AbortController()
    const data = {
      quality_inspections: [{ id: 4 }],
      offset: 3,
      limit: 1,
      total: 4,
    }
    setResponse((method, params, request) => {
      calls.push({
        method,
        params,
        url: request.url,
        cancellable: request.init.signal === signal,
      })
      return { data }
    })
    const result = await api[`list${name}`]({ offset: 3, limit: 1 }, { signal })
    assert.deepEqual(result, data)
    assert.deepEqual(calls, [
      { method, params: { offset: 3, limit: 1 }, url, cancellable: true },
    ])
  })

  test(`${name} 保留筛选条件、授权及取消信号，拒绝不完整的分页结果`, (t) =>
    checkAdminPages({
      setResponse: mockRpc(t),
      load: api[`listAll${name}`],
      url,
      method,
      key: 'quality_inspections',
      filters: { status: 'SUBMITTED' },
    }))
}

for (const [name, method] of actions) {
  test(`${name} 仅调用 ${method} 并读取质检单`, async (t) => {
    const setResponse = mockRpc(t)
    const calls = []
    const { signal } = new AbortController()
    const inspection = { id: 17, inspection_no: 'QC-17' }
    setResponse((name, params, request) => {
      calls.push({
        method: name,
        params,
        url: request.url,
        cancellable: request.init.signal === signal,
      })
      return { data: { quality_inspection: inspection } }
    })
    assert.deepEqual(await api[name]({ id: 17 }, { signal }), inspection)
    assert.deepEqual(calls, [
      {
        method,
        params: { id: 17 },
        url,
        cancellable: name === 'getQualityInspection',
      },
    ])
  })
}

test('委外回货质检按来源去重、分批且不接收批次外的质检结果', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const ids = Array.from({ length: 201 }, (_, i) => i + 1)
  const batches = [ids.slice(0, 200), [201]]
  const { signal } = new AbortController()
  const read = (values) =>
    api.listOutsourcingReturnQualityInspectionsForFacts(
      values,
      { status: 'PASSED' },
      { signal }
    )
  setResponse((method, params, request) => {
    calls.push({
      method,
      params,
      url: request.url,
      cancellable: request.init.signal === signal,
    })
    const quality_inspections = batches[calls.length - 1].map((id) => ({
      id: 1000 + id,
      source_id: id,
    }))
    return {
      data: {
        quality_inspections,
        limit: 200,
        offset: 0,
        total: quality_inspections.length,
      },
    }
  })
  assert.deepEqual(await read([0, -1, 'bad']), { quality_inspections: [] })
  assert.equal(calls.length, 0)
  assert.deepEqual(
    (await read([1, '1', ...ids])).quality_inspections,
    ids.map((id) => ({ id: id + 1000, source_id: id }))
  )
  assert.deepEqual(
    calls,
    batches.map((fact_ids) => ({
      method: 'list_outsourcing_return_quality_inspections',
      url,
      cancellable: true,
      params: { fact_ids, status: 'PASSED', limit: 200, offset: 0 },
    }))
  )
  setResponse(() => ({
    data: {
      quality_inspections: [{ id: 82, source_id: 9 }],
      total: 1,
      limit: 200,
      offset: 0,
    },
  }))
  await assert.rejects(read([8]), { isInvalidResponse: true })
})
