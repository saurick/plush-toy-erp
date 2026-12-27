import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import { checkAdminPages } from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./bomApi.mjs')
const url = '/rpc/bom'
const methods = [
  ['listBOMVersions', 'list_bom_versions'],
  ['exportBOMUsage', 'export_bom_usage'],
  ['getBOMVersion', 'get_bom_version'],
  ['saveBOMWithItems', 'save_bom_with_items'],
  ['copyBOMVersion', 'copy_bom_version'],
  ['activateBOMVersion', 'activate_bom_version'],
  ['archiveBOMVersion', 'archive_bom_version'],
]

test('BOM 只公开版本管理与用量查询，不提供单行写入或跨领域动作', () => {
  assert.deepEqual(
    Object.keys(api).sort(),
    [...methods.map(([name]) => name), 'listAllBOMVersions'].sort()
  )
})

for (const [name, method] of methods) {
  test(`BOM ${name} 只发送 ${method} 并读取对应结果`, async (t) => {
    const setResponse = mockRpc(t)
    const calls = []
    const data = { bom_version: { id: 12, version: 4 } }
    const { signal } = new AbortController()
    setResponse((name, params, request) => {
      calls.push({
        method: name,
        params,
        url: request.url,
        cancellable: request.init.signal === signal,
      })
      return { data }
    })
    const listOrExport = ['listBOMVersions', 'exportBOMUsage'].includes(name)
    const result =
      listOrExport || name === 'getBOMVersion'
        ? await api[name]({ id: 12 }, { signal })
        : await api[name]({ id: 12 })
    assert.deepEqual(result, listOrExport ? data : data.bom_version)
    assert.deepEqual(calls, [
      {
        method,
        params: { id: 12 },
        url,
        cancellable: listOrExport || name === 'getBOMVersion',
      },
    ])
  })
}

test('BOM 复制来源保留产品筛选和后台授权，跨页读全且拒绝重复页', (t) =>
  checkAdminPages({
    setResponse: mockRpc(t),
    load: api.listAllBOMVersions,
    url,
    method: 'list_bom_versions',
    key: 'bom_versions',
    filters: { product_id: 12 },
  }))
