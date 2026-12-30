import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPurchaseInboundReplaySequence,
  filterPurchaseCaseLibrary,
  normalizePurchaseCasePlan,
  readPurchaseCaseLibraryFilters,
  readPurchaseCasePlan,
  savePurchaseCasePlan,
} from './devPurchaseInboundChecks.mjs'

const firstReadback = { quantity: 10, transactions: 1 }

test('用例库复用跨模块用例，并可叠加层级与执行方式', () => {
  const purchase = filterPurchaseCaseLibrary({ module: 'purchase' })
  const inventory = filterPurchaseCaseLibrary({ module: 'inventory' })
  const [finance] = filterPurchaseCaseLibrary({ module: 'finance' })
  assert.equal(purchase.find(({ key }) => key === 'replay'), inventory.find(({ key }) => key === 'replay'))
  assert.equal(purchase.find(({ key }) => key === 'acceptance')?.document,
    '/__dev/testing?view=coverage&coverage=rules&rule=purchase-inbound')
  assert.equal(purchase.find(({ key }) => key === finance.key), finance)
  assert.equal(finance.test.name, 'TestPurchaseReceiptPendingLineCanPassAndPostAfterPartialInbound')

  const filters = readPurchaseCaseLibraryFilters(new URLSearchParams(
    'case-library-module=inventory&case-library-level=integration&case-library-mode=manual&inbound-status=failed',
  ))
  assert.deepEqual(filterPurchaseCaseLibrary(filters).map(({ key }) => key), ['partial-readback'])
  assert.equal(readPurchaseCaseLibraryFilters(new URLSearchParams('case-library-module=finance&case-library-module=inventory')).module, '')
})

test('本轮草稿只保存已登记的用例标识，已加入项与待加入项不重复', () => {
  const saved = new Map()
  const storage = { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) }
  const plan = { selected: ['missing', 'replay', 'replay'], draft: ['replay', 'partial-readback', 'missing'] }
  assert.deepEqual(normalizePurchaseCasePlan(plan), { selected: ['replay'], draft: ['partial-readback'] })
  savePurchaseCasePlan(plan, storage)
  assert.deepEqual(readPurchaseCasePlan(storage), { selected: ['replay'], draft: ['partial-readback'] })
  assert.deepEqual(readPurchaseCasePlan({ getItem: () => '?' }), { selected: [], draft: [] })
})

test('入库时序按已记录的两次请求与实际读回绘制', () => {
  const sequence = buildPurchaseInboundReplaySequence({
    firstRequestID: 'first',
    initial: firstReadback,
    replayStarted: true,
    replayRequestID: 'repeat',
    replayCode: 0,
    after: { quantity: 20, transactions: 2 },
  })

  assert.deepEqual(sequence.split('\n').slice(5), [
    'Page->>API: 首次确认',
    'API-->>Page: 返回成功',
    'Runner->>Ledger: 首次确认后读回',
    'Ledger-->>Runner: 库存 10 件，流水 1 笔',
    'Runner->>API: 再次确认同一入库单',
    'API-->>Runner: 业务返回码 0',
    'Runner->>Ledger: 再次确认后读回',
    'Ledger-->>Runner: 库存 20 件，流水 2 笔',
  ])
})

test('入库时序显示未执行、未关联和缺少返回或读回的证据', () => {
  const initialEvidence = {
    firstRequestID: null,
    initial: firstReadback,
    replayStarted: false,
    replayRequestID: null,
    replayCode: null,
    after: null,
  }
  const unstarted = buildPurchaseInboundReplaySequence(initialEvidence)
  assert.match(unstarted, /首次请求未取得关联编号/)
  assert.match(unstarted, /再次确认未执行/)
  assert.doesNotMatch(unstarted, /Page->>API|Runner->>API|再次确认后读回/)

  const unlinked = buildPurchaseInboundReplaySequence({ ...initialEvidence, replayStarted: true })
  assert.match(unlinked, /未取得请求编号/)
  assert.doesNotMatch(unlinked, /Runner->>API/)

  const started = { ...initialEvidence, replayStarted: true, replayRequestID: 'repeat' }
  const noResponse = buildPurchaseInboundReplaySequence(started)
  assert.match(noResponse, /未取得返回结果/)
  assert.doesNotMatch(noResponse, /API-->>Runner|再次确认后读回/)

  const noReadback = buildPurchaseInboundReplaySequence({ ...started, replayCode: 0 })
  assert.match(noReadback, /未取得重放后的库存读回/)
  assert.doesNotMatch(noReadback, /再次确认后读回/)
})
