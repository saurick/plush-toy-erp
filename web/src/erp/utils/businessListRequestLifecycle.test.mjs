import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createLatestRequestCoordinator } from '../hooks/useLatestRequestCoordinator.js'
import { getRequestScopeCancellation, RequestScopeOwner, RequestScopeCancellationCause } from '../../common/utils/requestScopeCancellation.mjs'

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

function readSource(relativePath) {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8'
  )
}

const pageCases = [
  {
    title: '销售订单',
    path: '../pages/SalesOrdersPage.jsx',
    loader: 'loadOrders',
    requestKey: 'orders',
    listFunction: 'listSalesOrders',
  },
  {
    title: '采购订单',
    path: '../pages/PurchaseOrdersPage.jsx',
    loader: 'loadOrders',
    requestKey: 'orders',
    listFunction: 'listPurchaseOrders',
  },
  {
    title: '委外订单',
    path: '../components/outsourcing-orders/useOutsourcingOrderQuery.mjs',
    loader: 'loadOrders',
    requestKey: 'orders',
    listFunction: 'listOutsourcingOrders',
  },
  {
    title: '采购入库',
    path: '../pages/PurchaseReceiptsPage.jsx',
    loader: 'loadRows',
    requestKey: 'rows',
    listFunction: 'listPurchaseReceipts',
  },
  {
    title: '出货',
    path: '../pages/ShipmentsPage.jsx',
    loader: 'loadRows',
    requestKey: 'rows',
    listFunction: 'listShipments',
  },
  {
    title: '来料质检',
    path: '../pages/QualityInspectionsPage.jsx',
    loader: 'loadRows',
    requestKey: 'rows',
    listFunction: 'loadQualityInspectionList',
  },
  {
    title: '物料清单',
    path: '../pages/BOMVersionsPage.jsx',
    loader: 'loadVersions',
    requestKey: 'versions',
    listFunction: 'listBOMVersions',
  },
]

test('business list request lifecycle: shared hook delegates begin and unmount cleanup', () => {
  const source = readSource('../hooks/useLatestRequestCoordinator.js')

  assert.match(source, /createLatestRequestCoordinator\(\)/)
  assert.match(source, /coordinatorRef\.current\.begin\(key\)/)
  assert.match(source, /coordinatorRef\.current\.abortAll\(\)/)
  assert.match(source, /return beginLatestRequest/)
})

test('business list request lifecycle: delayed stale response cannot overwrite latest rows or loading', async () => {
  const coordinator = createLatestRequestCoordinator()
  const firstDeferred = createDeferred()
  const secondDeferred = createDeferred()
  const appliedRows = []
  const visibleErrors = []
  let loading = true
  let loadingFinishes = 0

  const runRequest = async (request, deferred) => {
    try {
      const rows = await deferred.promise
      if (!request.isCurrent()) return
      appliedRows.push(rows)
    } catch (error) {
      if (request.signal.aborted || !request.isCurrent()) return
      visibleErrors.push(error.message)
    } finally {
      if (request.isCurrent()) {
        loading = false
        loadingFinishes += 1
        request.finish()
      }
    }
  }

  const firstRequest = coordinator.begin('rows')
  const firstRun = runRequest(firstRequest, firstDeferred)
  const secondRequest = coordinator.begin('rows')
  const secondRun = runRequest(secondRequest, secondDeferred)

  assert.equal(firstRequest.signal.aborted, true)
  assert.deepEqual(getRequestScopeCancellation(firstRequest.signal.reason), {
    owner: RequestScopeOwner.LATEST_REQUEST,
    cause: RequestScopeCancellationCause.SUPERSEDED,
    generation: 1,
    nextGeneration: 2,
  })
  assert.equal(firstRequest.isCurrent(), false)
  assert.equal(secondRequest.isCurrent(), true)

  secondDeferred.resolve(['latest'])
  await secondRun
  firstDeferred.reject(new Error('stale request failed'))
  await firstRun

  assert.deepEqual(appliedRows, [['latest']])
  assert.deepEqual(visibleErrors, [])
  assert.equal(loading, false)
  assert.equal(loadingFinishes, 1)

  const refreshRequest = coordinator.begin('rows')
  const anotherKeyRequest = coordinator.begin('sources')
  coordinator.abortAll()
  assert.equal(refreshRequest.signal.aborted, true)
  assert.equal(anotherKeyRequest.signal.aborted, true)
  assert.equal(getRequestScopeCancellation(refreshRequest.signal.reason).cause, RequestScopeCancellationCause.DISPOSED)
  assert.equal(getRequestScopeCancellation(anotherKeyRequest.signal.reason).cause, RequestScopeCancellationCause.DISPOSED)
  assert.equal(refreshRequest.isCurrent(), false)
})

for (const pageCase of pageCases) {
  test(`business list request lifecycle: ${pageCase.title} only applies the latest list response`, () => {
    const source = readSource(pageCase.path)
    const loaderStart = source.indexOf(
      `const ${pageCase.loader} = useCallback(async () =>`
    )

    assert.ok(loaderStart >= 0, `${pageCase.path} must keep its list loader`)
    const loaderSource = source.slice(loaderStart)

    assert.match(
      source,
      /import useLatestRequestCoordinator from ['"](?:\.\.\/)+hooks\/useLatestRequestCoordinator\.js['"]/
    )
    assert.match(
      source,
      /const beginLatestRequest = useLatestRequestCoordinator\(\)/
    )
    assert.doesNotMatch(source, /const requestControllersRef = useRef/)
    assert.match(
      loaderSource,
      new RegExp(
        `const request = beginLatestRequest\\('${pageCase.requestKey}'\\)`
      )
    )
    assert.match(
      loaderSource,
      new RegExp(
        `${pageCase.listFunction}\\([\\s\\S]*?\\{ signal: request\\.signal \\}`
      )
    )
    assert.match(loaderSource, /if \(!request\.isCurrent\(\)\) \{\s*return/u)
    assert.match(
      loaderSource,
      /if \(isRpcAbortError\(error\) \|\| !request\.isCurrent\(\)\) \{\s*return/u
    )
    assert.match(
      loaderSource,
      /finally \{\s*if \(request\.isCurrent\(\)\) \{\s*setLoading\(false\)\s*request\.finish\(\)/u
    )
  })
}

test('business list request lifecycle: 审计日志只应用最新响应并正确收口 loading', () => {
  const source = readSource('../pages/AuditLogsPage.jsx')
  const loaderStart = source.indexOf('const loadData = useCallback(async () =>')

  assert.ok(loaderStart >= 0, 'AuditLogsPage must keep its list loader')
  const loaderSource = source.slice(loaderStart)

  assert.match(
    source,
    /import useLatestRequestCoordinator from ['"](?:\.\.\/)+hooks\/useLatestRequestCoordinator\.js['"]/
  )
  assert.match(
    source,
    /import \{ isRpcAbortError, JsonRpc \} from ['"]@\/common\/utils\/jsonRpc['"]/
  )
  assert.match(
    source,
    /const beginLatestRequest = useLatestRequestCoordinator\(\)/
  )
  assert.match(
    loaderSource,
    /const request = beginLatestRequest\('audit-logs'\)/
  )
  assert.match(
    loaderSource,
    /adminRpc\.call\([\s\S]*?'audit_logs'[\s\S]*?\{ signal: request\.signal \}\s*\)/u
  )
  assert.match(
    loaderSource,
    /if \(!request\.isCurrent\(\)\) \{\s*return false/u
  )
  assert.match(
    loaderSource,
    /if \(isRpcAbortError\(err\) \|\| !request\.isCurrent\(\)\) \{\s*return false/u
  )
  assert.match(
    loaderSource,
    /finally \{\s*if \(request\.isCurrent\(\)\) \{\s*setLoading\(false\)\s*request\.finish\(\)/u
  )
  assert.match(loaderSource, /\[\s*adminRpc,\s*beginLatestRequest,/u)
})

test('business list request lifecycle: role access preview uses an independent abortable request scope', () => {
  const source = readSource(
    '../components/permission-center/usePermissionRoleSettings.jsx'
  )
  assert.match(
    source,
    /const request = beginLatestRequest\('effective-role-access'\)/u
  )
  assert.match(
    source,
    /adminRpc\.call\([\s\S]*?'effective_role_access'[\s\S]*?\{ signal: request\.signal \}[\s\S]*?\)/u
  )
  assert.doesNotMatch(source, /effectiveRoleAccessRequestRef/u)
})

test('business list request lifecycle: BOM detail only applies the latest selection', () => {
  const source = readSource('../pages/BOMVersionsPage.jsx')
  const loaderStart = source.indexOf('const loadDetail = useCallback')
  const loaderEnd = source.indexOf('const loadVersions = useCallback', loaderStart)

  assert.ok(loaderStart >= 0, 'BOMVersionsPage must keep its detail loader')
  assert.ok(loaderEnd > loaderStart, 'BOM detail loader must stay bounded')
  const view = source.slice(source.indexOf('const openView = async'), source.indexOf('const openEdit = async'))
  assert.match(view, /const detail = await pending[\s\S]*!detail \|\| detail\.id !== record\.id[\s\S]*intent !== detailIntent\.current[\s\S]*selectedRowKeysRef\.current\[0\] !== record\.id\) return[\s\S]*setHeaderMode\('view'\)/u)
  assert.match(source, /const applySelectedRowKeys = useCallback[^]*?cancelDetail\(\)[^]*?setSelectedRowKeys\(normalizedKeys\)/u)
  const loaderSource = source.slice(loaderStart, loaderEnd)

  assert.match(loaderSource, /const request = beginLatestRequest\('detail'\)/u)
  assert.match(
    loaderSource,
    /getBOMVersion\([\s\S]*?\{ id \},[\s\S]*?\{ signal: request\.signal \}[\s\S]*?\)/u
  )
  assert.match(loaderSource, /if \(!request\.isCurrent\(\)\) \{\s*return null/u)
  assert.match(
    loaderSource,
    /if \(isRpcAbortError\(error\) \|\| !request\.isCurrent\(\)\) \{\s*return null/u
  )
  assert.match(
    loaderSource,
    /finally \{\s*if \(request\.isCurrent\(\)\) \{\s*setDetailLoading\(false\)\s*request\.finish\(\)/u
  )
})

test('business list request lifecycle: list API wrappers forward abort options to JSON-RPC', () => {
  const purchaseApi = readSource('../api/purchaseApi.mjs')
  assert.match(purchaseApi, /import \{[^}]*\blistPurchaseReceipts\b[^}]*\} from '\.\.\/\.\.\/common\/api\/purchaseReceiptReadApi\.mjs'/u)
  assert.match(purchaseApi, /export \{[^}]*\blistPurchaseReceipts\b[^}]*\}/u)
  const apiCases = [
    {
      path: '../api/masterDataOrderApi.mjs',
      functions: [
        'listSalesOrders',
        'listPurchaseOrders',
        'listOutsourcingOrders',
      ],
    },
    {
      path: '../../common/api/purchaseReceiptReadApi.mjs',
      functions: ['listPurchaseReceipts'],
    },
    {
      path: '../api/operationalFactApi.mjs',
      functions: ['listShipments'],
    },
    {
      path: '../api/qualityApi.mjs',
      functions: ['listQualityInspections'],
    },
  ]

  for (const apiCase of apiCases) {
    const source = readSource(apiCase.path)
    for (const functionName of apiCase.functions) {
      const functionStart = source.indexOf(
        `export async function ${functionName}`
      )
      assert.ok(
        functionStart >= 0,
        `${apiCase.path} must export ${functionName}`
      )
      const functionSource = source.slice(functionStart, functionStart + 360)
      assert.match(functionSource, /params = \{\}, options = \{\}/)
      assert.match(functionSource, /\.call\([\s\S]*?params,\s*options\s*\)/u)
    }
  }
})
