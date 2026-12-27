import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { RpcErrorCode } from '../../common/consts/errorCodes.generated.js'
import {
  erpDesignPreviewLocation,
  erpDesignPreviewParams,
  ERP_DESIGN_PREVIEW_ENTRIES,
  ERP_DESIGN_PREVIEW_ROLES,
  normalizeERPDesignPath,
} from './devERPDesignPreview.mjs'
import {
  blocksERPDesignPreviewRequest,
  erpDesignPreviewHeaders,
} from '../../../dev-server/erpDesignPreviewPage.mjs'
import {
  createPreviewTransport,
  previewRPCResult,
} from '../erp-preview/offlineTransport.mjs'
import { readPreviewUnits } from '../erp-preview/previewUnits.mjs'
import { unitExamples } from '../erp-preview/unitExamples.generated.mjs'

test('工作中心在预览中使用分段切换，独立运行仍遵循 ERP 导航样式', async (t) => {
  const view = await createReactTestHarness(t)
  const { default: Tabs, EmbeddedWorkCenter } = await import('../../erp/components/WorkCenterSecondaryTabs.jsx')
  const props = {
    'aria-label': '待办显示方式',
    options: [{ value: 'list', label: '列表' }, { value: 'calendar', label: '日历' }],
    value: 'list',
  }
  for (const embedded of [false, true, false]) {
    await view.render(h(EmbeddedWorkCenter.Provider, { value: embedded }, h(Tabs, props)))
    const tabs = view.container.querySelector('[role="tablist"][aria-label="待办显示方式"]')
    assert.equal(tabs.classList.contains('erp-navigation-tabs--boxed'), embedded)
    assert.equal(tabs.classList.contains('erp-navigation-tabs'), !embedded)
  }
})

test('the three bookmarks accept ERP paths and preserve query strings and legal return sources', () => {
  const roleKeys = ERP_DESIGN_PREVIEW_ROLES.map(({ value }) => value)
  assert.deepEqual(
    ERP_DESIGN_PREVIEW_ENTRIES.map(({ value }) => value),
    ['desktop', 'mobile-tasks', 'login']
  )
  assert.equal(roleKeys.length, new Set(roleKeys).size)
  const page = (query) => erpDesignPreviewLocation(new URLSearchParams(query))
  const purchasePath = '/erp/purchase/accessories?purchase_order_id=2#detail'
  const loginPath = '/admin-login?review=desktop#source'
  assert.equal(page({ page: 'desktop', erp: purchasePath }).path, purchasePath)
  assert.equal(
    page({ page: 'mobile-tasks', role: 'quality' }).path,
    '/m/quality/tasks'
  )
  assert.equal(
    page({ page: 'mobile-tasks', role: 'unknown' }).path,
    '/m/warehouse/tasks'
  )
  assert.equal(
    page({ page: 'desktop', erp: '/m/warehouse/tasks' }).path,
    '/erp/dashboard'
  )
  assert.deepEqual(
    page({
      page: 'login',
      erp: '/legal/privacy',
      from: purchasePath,
      legalFrom: loginPath,
    }),
    {
      mode: 'login',
      path: '/legal/privacy',
      from: purchasePath,
      legalFrom: loginPath,
    }
  )
  assert.deepEqual(erpDesignPreviewParams('mobile-tasks', '/m/quality/tasks'), {
    page: 'mobile-tasks',
    role: 'quality',
    erp: null,
    from: null,
    legalFrom: null,
  })
  for (const path of [
    '/__dev/api',
    '//example.invalid',
    '/\\example.invalid',
    '/%2fexample.invalid',
    'https://example.invalid',
    '/m/inactive/tasks',
  ]) {
    assert.equal(normalizeERPDesignPath(path), '', path)
  }
})

test('preview documents allow React submit events and block network and native form submissions', () => {
  const csp = erpDesignPreviewHeaders['content-security-policy']
  assert.match(csp, /connect-src 'none'/u)
  assert.match(csp, /form-action 'none'/u)
  assert.match(csp, /sandbox allow-scripts allow-same-origin allow-forms/u)
  const referer =
    'http://127.0.0.1:15271/erp-design-preview.html/m/warehouse/tasks'
  const request = (method, mode) => ({
    method,
    headers: { referer, 'sec-fetch-mode': mode },
  })
  assert.equal(
    blocksERPDesignPreviewRequest(request('GET'), '/src/App.jsx'),
    false
  )
  assert.equal(
    blocksERPDesignPreviewRequest(
      request('GET', 'navigate'),
      '/erp/warehouse/inbound'
    ),
    true
  )
  assert.equal(
    blocksERPDesignPreviewRequest(
      request('POST'),
      '/__dev/api/qa/quality-gates/actions'
    ),
    true
  )
  assert.equal(
    blocksERPDesignPreviewRequest(request('GET'), '/rpc/attachment'),
    true
  )
  assert.equal(
    blocksERPDesignPreviewRequest(
      request('GET', 'navigate'),
      '/erp-design-preview.html/admin-login'
    ),
    false
  )
})

test('fixture fallback is local and unsupported requests or writes fail closed', async () => {
  const preview = createPreviewTransport('http://127.0.0.1')
  const send = (path, method) =>
    preview.fetch(path, {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 'fixture', method }),
    })
  await preview.page.route('**/rpc/purchase', async (route) => {
    const { id, method } = route.request().postDataJSON()
    if (method === 'list')
      { return route.fulfill({ json: previewRPCResult(id, { items: [] }) }) }
  })
  await preview.page.route('**/rpc/purchase', (route) => route.fallback())
  assert.deepEqual(
    (await (await send('/rpc/purchase', 'list')).json()).result.data,
    { items: [] }
  )
  assert.notEqual(
    (await (await send('/rpc/purchase', 'unknown_write')).json()).result.code,
    0
  )
  assert.equal(
    (await send('https://example.invalid/rpc/purchase', 'list')).status,
    403
  )
  assert.equal((await send('/templates/render-pdf', 'print')).status, 403)
})

test('preview unit reads filter and page the contract sample and retain production references', () => {
  const permissions = [PermissionCode.PRODUCTION_WIP_READ]
  const actor = { permissions, effective_session: { actions: permissions } }
  const sample = unitExamples[0]
  const productionUnit = { id: 501, code: 'PIECE', name: '只', is_active: false }
  const list = (params) => readPreviewUnits(actor, params, productionUnit)

  assert.deepEqual(list({ ids: [sample.id], keyword: sample.code.toLowerCase() }).data, {
    units: [sample], total: 1, limit: 50, offset: 0,
  })
  assert.deepEqual(list({ ids: [501], lifecycle_scope: 'history', active_only: true }).data.units, [productionUnit])
  assert.deepEqual(list({ ids: [501], active_only: true }).data.units, [])
  assert.deepEqual(list({ keyword: '不匹配任何单位', limit: 1 }).data, {
    units: [], total: 0, limit: 1, offset: 0,
  })
  assert.deepEqual(list({ ids: [sample.id, productionUnit.id], limit: 1, offset: 1 }).data, {
    units: [sample], total: 2, limit: 1, offset: 1,
  })
  assert.equal(list({ limit: 500 }).data.limit, 500)
  assert.equal(list({ ids: [] }).code, RpcErrorCode.INVALID_PARAM)
  assert.equal(readPreviewUnits({ permissions, effective_session: { actions: [] } }, {}, productionUnit).code, RpcErrorCode.PERMISSION_DENIED)
  assert.equal(readPreviewUnits({ permissions: [] }, {}, productionUnit).code, RpcErrorCode.PERMISSION_DENIED)
})
