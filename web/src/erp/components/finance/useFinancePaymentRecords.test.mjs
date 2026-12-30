import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_BUSINESS_PAGE_SIZE } from '../../utils/businessPagination.mjs'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('收付款筛选传到服务端，失败时不保留上一筛选的金额与行', async (t) => {
  let fail = false
  const queries = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    if (method === 'list_finance_payments') {
      queries.push(params)
      if (fail) throw new Error('读取失败')
      return { data: { payments: [{ id: 1 }], total: 1, totals: [{ currency: 'USD', amount: '25', status: 'POSTED', direction: 'RECEIPT', count: 1 }] } }
    }
    return { data: { credit_notes: [], customers: [], suppliers: [], total: 0, limit: 200, offset: 0 } }
  } })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatestRequestCoordinator }] = await Promise.all([import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js')])
  let controls
  function Records() {
    controls = useRecords({ beginLatestRequest: useLatestRequestCoordinator() })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Records)))
  await act(async () => controls.setPaymentFilters({ currency: 'USD', kind: 'ADVANCE', party: 'CUSTOMER:3', dateFrom: '2026-09-01', dateTo: '2026-09-30' }))
  assert.equal(controls.paymentTotals[0].amount, '25')
  const query = queries.at(-1)
  assert.deepEqual([query.currency, query.kind, query.counterparty_type, query.counterparty_id, query.date_from, query.date_to, query.include_totals], ['USD', 'ADVANCE', 'CUSTOMER', 3, '2026-09-01', '2026-09-30', true])
  fail = true
  await act(async () => controls.setPaymentFilters({ currency: 'CNY' }))
  assert.equal(controls.paymentTotals, null)
  assert.deepEqual(controls.payments, [])
  assert.equal(controls.paymentTotal, 0)
})

test('收付款重读失败保留对象与恢复提示，重试成功后回到最新记录', async (t) => {
  let fail = true
  const reads = []
  const ui = await businessFormHarness(t, {
    rpc(method, params) {
      if (method === 'get_finance_payment') {
        reads.push(params.id)
        if (fail) throw new Error('读取失败')
        return { data: { payment: { id: params.id, payment_no: 'PAY-RETRY', status: 'POSTED', version: 2 } } }
      }
      assert(['list_finance_payments', 'list_finance_credit_notes', 'list_customers', 'list_suppliers'].includes(method), method)
      return { data: { payments: [], credit_notes: [], customers: [], suppliers: [], total: 0, limit: 200, offset: 0 } }
    },
  })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatestRequestCoordinator }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
  ])
  let controls
  function Records() {
    const beginLatestRequest = useLatestRequestCoordinator()
    controls = useRecords({ beginLatestRequest })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Records)))
  await act(async () => controls.rememberPayment({ id: 17, status: 'APPROVED', version: 1 }))
  await act(async () => assert.equal(await controls.recoverPayment(17, true), null))
  assert.equal(controls.currentPayment.id, 17)
  assert.equal(controls.currentPayment.status, 'APPROVED')
  assert.equal(controls.paymentRecovery.id, 17)
  assert(controls.paymentRecovery.message)
  fail = false
  await act(async () => controls.recoverPayment(17, true))
  assert.equal(controls.paymentRecovery, null)
  assert.equal(controls.currentPayment.status, 'POSTED')
  assert.equal(controls.currentPayment.version, 2)
  assert.deepEqual(reads, [17, 17])
})

test('账款调整独立加载和刷新，候选账款按读取权限查询', async (t) => {
  const calls = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    calls.push({ method, params })
    if (method === 'list_finance_credit_notes') { return { data: {
      credit_notes: [
        { id: 1, finance_fact_type: 'RECEIVABLE', status: 'POSTED' },
        { id: 2, finance_fact_type: 'PAYABLE', status: 'POSTED' },
      ],
      total: 2,
limit: params.limit,
offset: params.offset,
    } } }
    assert.equal(method, 'list_finance_facts')
    return { data: { finance_facts: [], total: 0 } }
  } })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatestRequestCoordinator }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
  ])
  let controls
  const financeFactTypes = ['PAYABLE']
  function Records() {
    controls = useRecords({ beginLatestRequest: useLatestRequestCoordinator(), recordType: 'credits', financeFactTypes })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Records)))
  await act(async () => controls.loadReferences())
  assert.deepEqual(calls.map((call) => call.method), ['list_finance_credit_notes', 'list_finance_credit_notes'])
  assert.deepEqual(controls.creditNotes.map((row) => row.id), [2])
  assert.deepEqual(controls.creditStatusCounts, { POSTED: 1 })
  assert.equal(controls.creditTotal, 1)
  await act(async () => { await controls.loadFinanceFactReferences(9) })
  assert.equal(calls.at(-1).params.credit_eligible, true)
  assert.equal(calls.at(-1).params.id, 9)
  assert.equal(calls.at(-1).params.limit, 1)
  assert.equal(calls.at(-1).params.fact_type, 'PAYABLE')
  assert.equal(calls.filter((call) => call.method === 'list_finance_facts').length, 1)
})

test('核销候选仅属于打开时的收付款及版本，切单、刷新和取消后不复用', async (t) => {
  const pending = []
  const ui = await businessFormHarness(t, {
    rpc(method, params, options) {
      if (method === 'list_finance_payment_allocation_candidates') {
        return new Promise((resolve) => pending.push({ id: params.id, resolve, signal: options.signal }))
      }
      return { data: { payments: [], credit_notes: [], customers: [], suppliers: [], total: 0, limit: 200, offset: 0 } }
    },
  })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }, { default: useAllocation }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'),
    import('../../hooks/useLatestRequestCoordinator.js'), import('./useFinancePaymentAllocation.mjs'),
  ])
  let records
  let editor
  function View() {
    records = useRecords({ beginLatestRequest: useLatest() })
    editor = useAllocation({ ...records, attemptsRef: { current: { peek: () => null } } })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
  const select = (id, version = 1) => act(async () => {
    records.rememberPayment({ id, version, status: 'APPROVED', direction: 'RECEIPT', currency: 'CNY', amount: '20', counterparty_id: 3 })
  })
  const open = () => act(async () => { editor.openAllocation() })
  const reply = (i, id) => act(async () => {
    pending[i].resolve({ data: { facts: [{ id, fact_type: 'RECEIVABLE', status: 'POSTED', currency: 'CNY', counterparty_id: 3, outstanding_amount: '20' }] } })
  })
  await select(17)
  await open()
  await select(18)
  assert.equal(pending[0].signal.aborted, true)
  await reply(0, 91)
  assert.equal(editor.allocationOpen, false)
  assert.equal(records.allocationCandidates.length, 0)
  await open()
  await select(18, 2)
  await open()
  await reply(2, 93)
  await reply(1, 92)
  assert.equal(editor.allocationOpen, true)
  assert.deepEqual(records.allocationCandidates.map((row) => row.id), [93])
  await select(18, 3)
  assert.equal(editor.allocationOpen, false)
  await open()
  await act(async () => editor.closeAllocation())
  await reply(3, 94)
  assert.equal(editor.allocationOpen, false)
  assert.equal(editor.allocationLoading, false)
})

test('抵扣和收付款读回必须属于本单，错误回执保留原抵扣意图', async (t) => {
  let payment = null
  await businessFormHarness(t, { rpc() { return { data: { payment } } } })
  const { allocateFinancePayment, getFinancePayment } = await import('../../api/operationalFactApi.mjs')
  const { createSourceBusinessActionAttemptStore } = await import('../../utils/sourceBusinessAction.mjs')
  const store = createSourceBusinessActionAttemptStore()
  const scope = 'finance-allocation:17'
  const attempt = store.prepare(scope, { id: 17, expected_version: 3, allocations: [{ finance_fact_id: 91, amount: '20' }] })
  for (payment of [null, { id: 18 }]) {
    await assert.rejects(getFinancePayment({ id: 17 }), { isInvalidResponse: true, message: '来源资料已变化，请刷新单据后重试' })
    await assert.rejects(allocateFinancePayment(attempt.params), (error) => {
      assert.equal(error.message, '操作结果暂未核对，请刷新单据后确认')
      return store.settle(scope, attempt, error)
    })
    assert.equal(store.peek(scope).params.idempotency_key, attempt.params.idempotency_key)
  }
  payment = { id: 17, version: 4 }
  assert.equal((await allocateFinancePayment(attempt.params)).id, 17)
})

test('重新读单的迟到响应不能覆盖改选或清空后的状态', async (t) => {
  let reply
  const ui = await businessFormHarness(t, { rpc(method) {
    if (method === 'get_finance_payment') return new Promise((resolve) => { reply = resolve })
    return { data: { payments: [], customers: [], suppliers: [], total: 0 } }
  } })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
  ])
  let records
  function View() {
    records = useRecords({ beginLatestRequest: useLatest(), storageKey: 'review-payment' })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
  const switchWhileReading = async (next) => {
    let read
    await act(async () => records.rememberPayment({ id: 17 }))
    await act(async () => { read = records.recoverPayment(17) })
    await act(async () => next ? records.rememberPayment({ id: next }) : records.clearPaymentSelection())
    await act(async () => {
      reply({ data: { payment: { id: 17, version: 3 } } })
      assert.equal(await read, null)
    })
    assert.equal(records.currentPayment?.id ?? null, next)
    assert.equal(window.sessionStorage.getItem('review-payment'), next ? String(next) : null)
  }
  await switchWhileReading(18)
  await switchWhileReading(null)
})

for (const lost of [false, true]) {
  test(`首款执行发出后切单，原单${lost ? '回执丢失' : '成功'}仍核对列表且不覆盖新单`, async (t) => {
    const payment = { id: 17, payment_no: 'PAY-017', kind: 'ADVANCE', version: 1, status: 'APPROVED', direction: 'RECEIPT', currency: 'CNY', amount: '20', counterparty_id: 3, counterparty_type: 'CUSTOMER' }
    const next = { ...payment, id: 18, payment_no: 'PAY-018' }
    let resolvePost
    let posted = false
    let reads = 0
    let writes = 0
    const result = () => {
      const node = { id: 92, process_instance_id: 88, node_type: 'domain_command', node_key: 'post_finance_payment', version: posted ? 2 : 1, status: posted ? 'completed' : 'active' }
      return {
        source_readback: posted ? { ...payment, version: 2, status: 'POSTED', allocations: [] } : payment,
        process_context: {
          process_instance: { id: 88, process_key: 'finance_payment_approval', business_ref_type: 'finance_payment', business_ref_id: 17, status: posted ? 'completed' : 'active' },
          nodes: [node],
          active_nodes: posted ? [] : [node],
          settled_nodes: posted ? [node] : [],
        },
        completed_node: posted ? node : undefined,
      }
    }
    const ui = await businessFormHarness(t, { rpc(method, params) {
      if (method === 'get_finance_payment_approval_process') {
        assert.equal(params.finance_payment_id, 17)
        reads++
        return { data: result() }
      }
      if (method === 'execute_finance_payment_post') {
        assert.equal(params.finance_payment_id, 17)
        writes++
        return new Promise((resolve) => { resolvePost = resolve })
      }
      if (method === 'list_finance_payments') return { data: { payments: [result().source_readback, next], total: 2 } }
      return { data: { customers: [], suppliers: [], total: 0 } }
    } })
    const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }, { default: useAllocation }] = await Promise.all([
      import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'), import('./useFinancePaymentAllocation.mjs'),
    ])
    let records
    let editor
    let post
    function View() {
      records = useRecords({ beginLatestRequest: useLatest() })
      editor = useAllocation({ ...records, setLoading: () => {}, attemptsRef: { current: { peek: () => null } } })
      return null
    }
    await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
    await act(async () => records.rememberPayment(payment))
    await act(async () => { post = editor.postPayment(true) })
    assert.equal(writes, 1)
    await act(async () => records.rememberPayment(next))
    posted = true
    await act(async () => {
      resolvePost({ data: lost ? {} : result() })
      await post
    })
    assert.equal(records.currentPayment.id, 18)
    assert.equal(records.payments[0].status, 'POSTED')
    assert.equal(reads, lost ? 2 : 1)
    assert.equal(writes, 1)
  })
}

test('点读与列表先后返回时同单版本不倒退，退出页面后迟到的点读不恢复选中', async (t) => {
  let reply
  let records
  let listVersion = 1
  const ui = await businessFormHarness(t, { rpc(method) {
    if (method === 'get_finance_payment') return new Promise((resolve) => { reply = resolve })
    if (method === 'list_finance_payments') {
      return { data: { payments: [{ id: 17, version: listVersion }], total: 1 } }
    }
    return { data: { customers: [], suppliers: [], total: 0 } }
  } })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
  ])
  function View() {
    records = useRecords({ beginLatestRequest: useLatest(), storageKey: 'review-versions' })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
  await act(async () => records.rememberPayment({ id: 17, version: 1 }))
  let read
  await act(async () => { read = records.recoverPayment(17) })
  listVersion = 2
  await act(async () => records.loadReferences())
  await act(async () => {
    reply({ data: { payment: { id: 17, version: 1 } } })
    await read
  })
  assert.equal(records.currentPayment.version, 2)
  await act(async () => records.rememberPayment({ id: 17, version: 3 }))
  await act(async () => records.loadReferences())
  assert.equal(records.currentPayment.version, 3)
  assert.equal(records.payments[0].version, 3)
  await act(async () => { read = records.recoverPayment(17) })
  await ui.render(null)
  window.sessionStorage.setItem('review-versions', '18')
  await act(async () => {
    reply({ data: { payment: { id: 17, version: 4 } } })
    assert.equal(await read, null)
  })
  assert.equal(window.sessionStorage.getItem('review-versions'), '18')
})

for (const recordType of ['payments', 'credits']) {
  test(`${recordType} 换页未命中或读取失败时普通选择失效`, async (t) => {
    const payment = recordType === 'payments'
    const pageSize = DEFAULT_BUSINESS_PAGE_SIZE
    const rows = Array.from({ length: pageSize + 1 }, (_, index) => ({
      id: index + 1, version: 1, ...(payment ? {} : { finance_fact_type: 'PAYABLE' }),
    }))
    let fail = false
    const ui = await businessFormHarness(t, { rpc(method, params) {
      if (method === 'list_finance_payments' || method === 'list_finance_credit_notes') {
        if (fail) throw new Error('offline')
        const { offset, limit } = params
        const key = payment ? 'payments' : 'credit_notes'
        return { data: { [key]: rows.slice(offset, offset + limit), total: rows.length, offset, limit } }
      }
      return { data: { customers: [], suppliers: [], total: 0, limit: 200, offset: 0 } }
    } })
    const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }] = await Promise.all([
      import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
    ])
    let controls
    function View() {
      controls = useRecords({ beginLatestRequest: useLatest(), storageKey: 'selection-test', recordType })
      return null
    }
    await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
    const current = () => payment ? controls.currentPayment : controls.currentCredit
    const records = () => payment ? controls.payments : controls.creditNotes
    const turn = (current) => act(async () => {
      const setPage = payment ? controls.setPaymentPagination : controls.setCreditPagination
      setPage({ current, pageSize })
    })
    const selectFirst = async (id) => {
      const row = records()[0]
      assert.equal(row?.id, id, '当前页应有对应首行')
      await act(async () => {
        if (payment) controls.rememberPayment(row)
        else controls.setCurrentCredit(row)
      })
      assert.equal(current()?.id, id)
    }
    await selectFirst(1)
    await turn(2)
    assert.equal(current(), null)
    await selectFirst(pageSize + 1)
    await turn(3)
    assert.deepEqual(records(), [])
    assert.equal(controls.listFailed, false)
    assert.equal(current(), null)
    await turn(2)
    await selectFirst(pageSize + 1)
    fail = true
    await act(async () => { await controls.loadReferences() })
    assert.equal(controls.listFailed, true)
    assert.equal(current(), null)
    assert.deepEqual(records(), [])
    if (payment) assert.equal(window.sessionStorage.getItem('selection-test'), null)
  })
}

test('收付款深链点读可恢复页外单据，改选普通行后不再豁免', async (t) => {
  let rows = [{ id: 8, version: 1 }]
  const ui = await businessFormHarness(t, { rpc(method) {
    if (method === 'get_finance_payment') return { data: { payment: { id: 7, version: 2 } } }
    return { data: { payments: rows, customers: [], suppliers: [], total: method === 'list_finance_payments' ? rows.length : 0 } }
  } })
  const [{ MemoryRouter }, { default: useRecords }, { default: useLatest }] = await Promise.all([
    import('react-router-dom'), import('./useFinancePaymentRecords.mjs'), import('../../hooks/useLatestRequestCoordinator.js'),
  ])
  let records
  function View() {
    records = useRecords({ beginLatestRequest: useLatest(), linkedFinancePaymentID: 7 })
    return null
  }
  await ui.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(View)))
  await act(async () => { await records.loadReferences() })
  assert.equal(records.currentPayment.id, 7)
  await act(async () => records.rememberPayment(rows[0]))
  rows = []
  await act(async () => { await records.loadReferences() })
  assert.equal(records.currentPayment, null)
})

test('切换关联账款时重查收付款和汇总，清空后解除精确条件', async (t) => {
  const requests = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    assert.equal(method, 'list_finance_payments')
    requests.push(params)
    return { data: { payments: [{ id: 12 }], total: 1 } }
  } })
  const { MemoryRouter } = await import('react-router-dom')
  const { default: useRecords } = await import('./useFinancePaymentRecords.mjs')
  const { default: useLatest } = await import('../../hooks/useLatestRequestCoordinator.js')
  let records
  function Records({ id }) {
    records = useRecords({ beginLatestRequest: useLatest(), linkedFinanceFactID: id })
    return null
  }
  const render = (id) => ui.render(createElement(MemoryRouter, null, createElement(Records, { id })))
  await render(87)
  await act(async () => records.rememberPayment({ id: 12 }))
  await render(91)
  assert.equal(records.currentPayment, null)
  await render(0)
  assert.deepEqual(requests.map((item) => item.finance_fact_id), [87, 91, undefined])
  assert.equal(Object.hasOwn(requests.at(-1), 'finance_fact_id'), false)
  assert.ok(requests.every((item) => item.include_totals && item.include_status_counts && item.offset === 0))
})
