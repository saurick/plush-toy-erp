import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import test from 'node:test'
import { createIntegrationSource } from './devIntegrationSource.mjs'
import { extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'
import { RpcMethod, RpcTransport } from '../../common/consts/rpcMethods.generated.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import {
  buildIntegrationEntries,
  filterIntegrationEntries,
  integrationContractLocation,
  integrationFieldRows,
  integrationAccessLabel,
  integrationPermissions,
  readIntegrationScenarios,
  readIntegrationEvidence,
  INTEGRATION_EVIDENCE_API,
  INTEGRATION_GUIDE_DOCUMENT,
  readIntegrationGuide,
  readIntegrationCallDetails,
  readIntegrationNames,
  readIntegrationBoundary,
  buildIntegrationCurl,
} from './devIntegration.mjs'
import { parseIntegrationSearch } from './devIntegrationQuery.mjs'
import { integrationOperations, sequenceType } from './devIntegrationOperations.mjs'
import { buildCallSequence, layoutRequestSequence } from './devIntegrationArchitecture.mjs'
import { renderIntegrationArchitectureSvg } from './devIntegrationArchitectureSvg.mjs'
import { RpcInspection } from './rpcInspection.generated.mjs'
import { buildIntegrationDomainSelectOptions } from './devCatalogSelectOptions.mjs'

const api = readFileSync(
  new URL('../../../../server/docs/api.md', import.meta.url),
  'utf8'
)

test('the domain selector groups every registered domain once with its catalog label', () => {
  const entries = buildIntegrationEntries(RpcMethod, api, RpcInspection)
  const expected = new Map(entries.map(({ domain, domainLabel }) => [domain, domainLabel]))
  const groups = buildIntegrationDomainSelectOptions(entries)
  assert.deepEqual(groups.map(({ key }) => key), ['group:fulfillment', 'group:collaboration', 'group:system'])
  const options = groups.flatMap((group) => group.options)
  assert.equal(options.length, expected.size)
  assert.deepEqual(new Map(options.map(({ value, label }) => [value, label])), expected)
})

test('contract field details distinguish optional values from conditional validation and preserve examples', () => {
  const docs = readIntegrationCallDetails(api, RpcMethod)
  const examples = JSON.parse(readFileSync(new URL('../../../../server/cmd/public-contracts/testdata/rpc_examples.json', import.meta.url), 'utf8'))
  for (const key of ['attachment.download_attachment', 'admin.create', 'admin.audit_logs']) {
    const { request, response, generated } = docs.get(key)
    assert.equal(generated, false)
    assert.deepEqual(request.example.params, examples[key].params)
    assert.deepEqual(response.example.result.data, examples[key].data)
    for (const part of [request, response]) {
      assert.doesNotMatch(part.notesSource, /顶层字段|（续）/u)
      assert(part.fields.every((field) => field.description && !/^(?:依据：|解析器 )/u.test(field.description)))
    }
  }
  assert.equal(docs.get('workflow.urge_task').generated, true)
  const download = docs.get('attachment.download_attachment').request
  assert.deepEqual(download.fields.map(({ name, type, required }) => [name, type, required]), [
    ['id', 'integer', '必填'], ['variant', 'string', '可选'],
  ])
  assert.match(download.fields[1].description, /thumbnail/u)
  const audit = docs.get('admin.audit_logs').request
  assert.equal(audit.fields.filter((field) => field.type === 'string' && field.required === '可选').length, 9)
  assert.match(audit.fields.find((field) => field.name === 'focus').description, /security_anomalies.*masterdata_changes/u)
  assert.match(audit.fields.find((field) => field.name === 'document_id').description, /source = business.*target_type/u)
  assert.equal(docs.get('admin.create').request.fields.find((field) => field.name === 'password').required, '必填')
})

test('response tree only shortens actual descendants and keeps exact copy paths', () => {
  const fields = ['result.data', 'result.data.events', 'result.data.events[]', 'result.data.events[].id', 'result.data.event_id', 'meta.extra.id'].map((name) => ({ name }))
  const rows = integrationFieldRows(fields, true)
  assert.deepEqual(rows.map((row) => row.label), ['result.data', 'events', '[] 数组项', 'id', 'event_id', 'meta.extra.id'])
  assert.deepEqual(rows.map((row) => row.branch), [true, true, true, false, false, false])
  assert.deepEqual(rows[3].ancestors, ['result.data.events[]', 'result.data.events', 'result.data'])
  assert.equal(rows[3].field.name, 'result.data.events[].id')
  assert.deepEqual(integrationFieldRows(fields, false).map((row) => row.label), fields.map((field) => field.name))
})

test('integration field tables preserve nullable unions, conditions and escaped pipes in descriptions', () => {
  const actual = readIntegrationCallDetails(api, RpcMethod)
  const product = actual.get('masterdata.update_product_sku').request
  const unit = product.fields.find((field) => field.name === 'default_unit_id')
  assert.equal(unit.type, 'integer | null')
  assert.equal(unit.required, '可选')
  assert.match(unit.description, /正 JSON 安全整数/u)
  const source = [
    '#### 示例 `admin.set_disabled`', '', '##### 请求参数', '',
    '| 字段 | 类型 | 必填条件 | 说明 |', '| --- | --- | --- | --- |',
    '| `disabled` | boolean \\| null | 条件必填 | `a \\|\\| b`；必须保留完整说明。 |', '',
    '```json', '{"jsonrpc":"2.0","method":"set_disabled","params":{"disabled":true},"id":"demo"}', '```',
  ].join('\n')
  const parsed = readIntegrationCallDetails(source, RpcMethod).get('admin.set_disabled').request.fields[0]
  assert.deepEqual(parsed, { name: 'disabled', type: 'boolean | null', required: '条件必填', description: '`a || b`；必须保留完整说明。' })
  assert.deepEqual(readIntegrationCallDetails(source.replaceAll('\\|', '&#124;'), RpcMethod).get('admin.set_disabled').request.fields[0], parsed)
})

const specification = readFileSync(new URL(`../../../../${INTEGRATION_GUIDE_DOCUMENT}`, import.meta.url), 'utf8')

test('接入清单的六个步骤、依据和核对标准都来自正式规范，链接指向对应原文', () => {
  const steps = readIntegrationGuide(specification)
  assert.deepEqual(steps.map(({ key }) => key), ['contract', 'input', 'submit', 'readback', 'evidence', 'docs'])
  for (const { title, scope, materials, done, target } of steps) {
    for (const text of [title, scope, materials, done]) assert(specification.includes(text))
    const source = readFileSync(new URL(`../../../../${target.path}`, import.meta.url), 'utf8')
    assert(extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6]).some(({ id, aliases }) =>
      id === target.headingId || aliases.includes(target.headingId)), title)
  }
  assert.deepEqual(steps[3].target, { path: 'docs/architecture/README.md', headingId: 'responsibilities-across-business-chains' })
  assert.deepEqual(steps[4].target, { path: 'server/docs/api.md', headingId: '模拟消费者与接入验证' })
  assert.match(steps[4].materials, /隔离数据库运行回执/u)
  const selection = specification.split('### 接入方式选择 / Integration Selection')[1].split('### 接入任务与责任')[0]
  for (const phrase of ['当前优先保障 ERP 核心业务稳定、可扩展、可维护', '明确业务需求、对接对象和数据交换规则后再实施，不作为当前完成条件',
    '已有实现继续维护', '| 已有实现 |', '| 模拟验证 |', '| 真实接入 |', '尚无真实第三方或上下游系统接入', '不能替代真实联调或验收',
    '直接调用已有 API', '共用接入代码', '增加小型适配器', '授权、状态、数量、并发幂等', '合作方身份、真实联调和验收']) {
    assert(selection.includes(phrase), phrase)
  }
})

test('integration keeps every field across grouped tables and excludes explanatory tables', () => {
  const source = [
    '#### 示例 `admin.set_disabled`', '', '##### 请求参数', '',
    '**账号**', '', '| 字段 | 类型 | 必填条件 | 说明 |', '| --- | --- | --- | --- |',
    '| `id` | integer | 必填 | 账号标识。 |', '',
    '**状态**', '', '| 字段 | 类型 | 必填条件 | 说明 |', '| --- | --- | --- | --- |',
    '| `disabled` | boolean &#124; null | 条件必填 | 新状态。 |', '',
    '| 情况 | 处理 |', '| --- | --- |', '| 停用 | 撤销访问 |', '',
    '```json', '{"jsonrpc":"2.0","method":"set_disabled","params":{"id":1,"disabled":true},"id":"grouped"}', '```',
  ].join('\n')
  const { request } = readIntegrationCallDetails(source, RpcMethod).get('admin.set_disabled')
  assert.deepEqual(request.fields.map(({ name, type }) => ({ name, type })), [
    { name: 'id', type: 'integer' }, { name: 'disabled', type: 'boolean | null' },
  ])
  assert.equal(request.example.params.id, 1)
  assert.match(request.notesSource, /停用.*撤销访问/u)
  assert.doesNotMatch(request.notesSource, /\| `id`/u)
})

test('接入清单遵守章节与围栏，缺步骤、重复标识或无效来源不展示残缺清单', () => {
  const fenced = ['``````md', specification, '``````'].join('\n')
  const steps = readIntegrationGuide(specification)
  assert.deepEqual(readIntegrationGuide(specification.replaceAll('\n', '\r\n')), steps)
  assert.deepEqual(readIntegrationGuide(`${fenced}\n${specification}`), steps)
  assert.equal(readIntegrationGuide(fenced), null)
  assert.equal(readIntegrationGuide('没有对应章节'), null)
  assert.equal(readIntegrationGuide(specification.replace('check-readback', 'check-submit')), null)
  assert.equal(readIntegrationGuide(specification.replace('check-readback', 'check-unknown')), null)
  assert.equal(readIntegrationGuide(specification.replace('#responsibilities-across-business-chains)', ')')), null)
  assert.equal(readIntegrationGuide(specification.replace('### 接入核对步骤 / Integration Checklist', '### 接入核对步骤 / Integration Checklist\n## 其他章节')), null)
})

test('integration scenarios derive unique real methods and tests from the formal table', () => {
  const rows = readIntegrationScenarios(api)
  assert.equal(rows.length, 7)
  assert(rows.some((row) => row.test === 'TestSourceDocumentPostgresIntegrationPartnerReadIsolation' && row.methods.includes('partner.get_sales_order') && row.methods.includes('partner.get_purchase_order')))
  for (const row of rows) {
    assert(row.methods.length > 0 || row.label === 'HTTP 准入')
    for (const key of row.methods) {
      const [domain, method] = key.split('.')
      assert(Object.values(RpcMethod[domain] || {}).includes(method), key)
    }
  }
  assert.equal(
    readIntegrationScenarios(['``````md', api, '``````'].join('\n')).length,
    0
  )
  assert.throws(
    () =>
      readIntegrationScenarios(
        api.replace(
          'TestSourceDocumentPostgresIntegrationDraftDataCorrection',
          'TestSourceDocumentPostgresIntegrationSupplierDelivery'
        )
      ),
    /重复/u
  )
})

test('integration evidence reads only the existing quality gate projection and rejects malformed results', async () => {
  const controller = new AbortController()
  const valid = {
    kind: 'plush.integration-evidence',
    current: false,
    run: null,
    scenarios: [],
  }
  const fetchImpl = async (url, options) => {
    assert.equal(url, INTEGRATION_EVIDENCE_API)
    assert.equal(options.signal, controller.signal)
    assert.equal(options.cache, 'no-store')
    assert.equal(options.credentials, 'same-origin')
    return { ok: true, json: async () => valid }
  }
  assert.deepEqual(
    await readIntegrationEvidence({ fetchImpl, signal: controller.signal }),
    valid
  )
  await assert.rejects(
    readIntegrationEvidence({
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          ...valid,
          scenarios: [{ test: 'unknown', status: 'passed' }],
        }),
      }),
    }),
    /不完整/u
  )
  await assert.rejects(
    readIntegrationEvidence({ fetchImpl: async () => ({ ok: false }) }),
    /读取失败/u
  )
})

test('integration inventory comes only from generated RPC methods, with exact domain association', () => {
  const entries = buildIntegrationEntries(RpcMethod, api)
  const chineseDomainMatches = filterIntegrationEntries(entries, { domain: 'sales_order', q: '销售订单' })
  assert(chineseDomainMatches.length > 0)
  assert(chineseDomainMatches.every((entry) => entry.domain === 'sales_order'))
  const expected = Object.entries(RpcMethod)
    .flatMap(([domain, methods]) =>
      Object.values(methods).map((method) => `${domain}.${method}`)
    )
    .sort()
  assert.deepEqual(entries.map((entry) => entry.key).sort(), expected)
  assert.equal(new Set(entries.map((entry) => entry.key)).size, entries.length)
  const read = entries.find(
    (entry) => entry.key === 'sales_order.get_sales_order'
  )
  assert.equal(read.contract.kind, 'detail')
  assert.match(read.contract.fields, /正整数/u)
  assert.match(read.contract.authorization, /sales_order.read/u)
  assert.match(
    decodeURIComponent(integrationContractLocation(read.contract).hash),
    /查看销售订单/u
  )
  const list = entries.find(
    (entry) => entry.key === 'sales_order.list_sales_orders'
  )
  assert.equal(list.contract.kind, 'chapter')
  assert.equal(list.contract.heading.title, '销售订单 sales_order')
  for (const entry of entries) {
    for (const path of entry.contract?.references || []) {
      assert(existsSync(new URL(`../../../../${path}`, import.meta.url)), path)
    }
  }
})

test('integration contracts ignore fences, removed methods, wrong domains and non-test links', () => {
  const rpc = {
    sales_order: { GET: 'get' },
    purchase_order: { GET: 'get', SAVE: 'save' },
  }
  const source = [
    '# API',
    '## 合同',
    '| 域 / 方法 | 入参 | 授权 | 重试 | 来源 |',
    '| --- | --- | --- | --- | --- |',
    '| `sales_order / get` | `id` | `sales.read` | 只读 | [测试](../internal/service/sales_test.go) [外部](https://example.com/test.go) |',
    '| `sales_order / removed` | `id` | 读 | 只读 | |',
    '### 读取 `sales_order.get`',
    '同一方法的后续章节不覆盖已登记明细。',
    '### 采购 `purchase_order`',
    '`get` 为只读。',
    '```md',
    '### 销售 `sales_order`',
    '`save` 不是真实合同。',
    '```',
  ].join('\n')
  const entries = buildIntegrationEntries(rpc, source)
  assert.equal(entries.length, 3)
  assert.equal(
    entries.find((entry) => entry.key === 'purchase_order.get').contract.kind,
    'chapter'
  )
  assert.equal(
    entries.find((entry) => entry.key === 'purchase_order.save').contract,
    null
  )
  assert.deepEqual(
    entries.find((entry) => entry.key === 'sales_order.get').contract
      .references,
    ['server/internal/service/sales_test.go']
  )
})

test('integration permissions invert existing exact method registrations without inferring grants', () => {
  const registration = {
    permission_key: PermissionCode.SALES_ORDER_READ,
    name: '查看销售订单',
    usage: {
      backend_methods: [
        { domain: 'sales_order', method: 'get_sales_order' },
        { domain: 'sales_order', method: 'get_sales_order' },
      ],
      pages: [
        { name: '订单', section_name: '销售订单', control_name: '查看', backend_methods: [{ domain: 'sales_order', method: 'get_sales_order' }] },
        { name: '合作方', backend_methods: [{ domain: 'partner', method: 'get_sales_order' }] },
        { name: '取消订单', backend_methods: [{ domain: 'sales_order', method: 'cancel_sales_order' }] },
        { name: '无对应方法' },
      ],
      conditions: ['受对象范围限制'],
    },
  }
  const mapped = integrationPermissions([
    registration,
    { permission_key: 'unrelated', usage: { backend_methods: null } },
  ])
  assert.deepEqual(mapped.get('sales_order.get_sales_order'), [
    {
      key: PermissionCode.SALES_ORDER_READ,
      name: '查看销售订单',
      pages: ['订单 → 销售订单 → 查看'],
      conditions: ['受对象范围限制'],
    },
  ])
  assert.equal(mapped.has('purchase_order.get_sales_order'), false)
  assert.equal(mapped.has('sales_order.cancel_sales_order'), false)
  assert.deepEqual(integrationPermissions().size, 0)
  assert.throws(() => integrationPermissions([null]), /权限标识/u)
  assert.throws(
    () =>
      integrationPermissions([
        {
          ...registration,
          usage: { backend_methods: [null] },
        },
      ]),
    /方法关联/u
  )
  assert.equal(registration.usage.backend_methods.length, 2)
})

test('integration search combines domain and case-insensitive method words and keeps missing matches empty', () => {
  const entries = buildIntegrationEntries(RpcMethod, api)
  const result = filterIntegrationEntries(entries, {
    domain: 'sales_order',
    q: 'CANCEL sales',
  })
  assert.deepEqual(
    result.map((entry) => entry.key),
    ['sales_order.cancel_sales_order']
  )
  assert.deepEqual(
    filterIntegrationEntries(entries, { domain: '__proto__' }),
    []
  )
  assert.deepEqual(
    filterIntegrationEntries(entries, { q: 'method-that-does-not-exist' }),
    []
  )
  assert.equal(filterIntegrationEntries(entries, {}).length, entries.length)
  assert.deepEqual(
    parseIntegrationSearch(
      '?domain=sales_order&q=cancel&page=2&rpc=sales_order.cancel_sales_order'
    ),
    {
      domain: 'sales_order',
      q: 'cancel',
      view: 'inventory',
      page: 2,
      rpc: 'sales_order.cancel_sales_order',
      timing: 'all',
      detail: 'request',
      section: '',
      format: 'json',
      node: '',
    }
  )
  assert.deepEqual(
    parseIntegrationSearch(
      '?domain=sales_order&domain=inventory&q=x&q=y&page=-1&rpc=a&rpc=b&node=x&node=y'
    ),
    {
      domain: '',
      q: '',
      view: 'inventory',
      page: 1,
      rpc: '',
      timing: 'all',
      detail: 'request',
      section: '',
      format: 'json',
      node: '',
    }
  )
})

test('integration view selection preserves explicit tabs and direct graph links', () => {
  for (const [search, view] of [
    ['', 'inventory'],
    ['?view=inventory', 'inventory'],
    ['?view=guide', 'guide'],
    ['?view=evidence', 'evidence'],
    ['?view=unknown', 'inventory'],
    ['?view=guide&view=inventory', 'inventory'],
    ['?node=access', 'guide'],
    ['?view=inventory&node=access', 'inventory'],
  ]) {
    assert.equal(parseIntegrationSearch(search).view, view, search)
  }
  assert.deepEqual(
    parseIntegrationSearch('?view=guide&domain=sales_order&q=cancel&page=2&node=access'),
    { view: 'guide', domain: 'sales_order', q: 'cancel', page: 2, node: 'access', rpc: '', timing: 'all', detail: 'request', section: '', format: 'json' }
  )
})

test('all registered methods have complete call documentation and preserve production decimal strings', () => {
  const details = readIntegrationCallDetails(api, RpcMethod)
  assert.equal(details.size, Object.values(RpcMethod).reduce((count, methods) => count + Object.keys(methods).length, 0))
  for (const [key, value] of details) {
    assert.equal(value.request.example.method, key.split('.')[1])
    assert.equal(value.request.invalidExample, false)
    assert.equal(value.response.invalidExample, false)
    assert.doesNotMatch(value.request.source, /```json/u)
    assert.doesNotMatch(value.response.source, /```json/u)
  }
  const save = details.get('production_order.save_production_order')
  assert(save.request.fields.some((field) => field.name === 'items[].planned_quantity' && field.type === 'string'))
  assert.doesNotMatch(save.request.notesSource, /\| 字段 \|/u)
  assert.match(save.response.notesSource, /投影/u)
  assert.equal(save.request.example.params.items[0].planned_quantity, '10.5')
  assert.equal(save.request.example.params.expected_version, 1)
  assert.match(save.request.source, /line_no/u)
  assert.match(save.response.source, /production_order_items/u)
  const entries = buildIntegrationEntries(RpcMethod, api)
  assert.equal(
    filterIntegrationEntries(entries, { q: '保存生产订单' })[0].key,
    'production_order.save_production_order'
  )
  const get = entries.find((entry) => entry.key === 'production_order.get_production_order')
  assert.equal(get.domainLabel, '生产订单')
  assert.deepEqual(get.contract.documentation.request.fields, [{
    name: 'include_material_review',
    type: 'boolean | null',
    required: '可选',
    description: '解析器 `getOptionalJSONRPCBool`；调用 `getOptionalJSONRPCBool(pm, "include_material_review")`。 依据：`server/internal/service/jsonrpc_production_order.go#jsonrpcDispatcher.getProductionOrder`。',
  }, {
    name: 'production_order_id',
    type: 'integer',
    required: '必填',
    description: '正 JSON 安全整数；不接受 id 别名或额外字段。',
  }])
  assert.equal(get.contract.kind, 'detail')
  assert.match(decodeURIComponent(integrationContractLocation(get.contract).hash), /查看生产订单/u)
  const curl = buildIntegrationCurl(get, RpcTransport)
  assert.match(curl, /POST/u)
  assert.match(curl, /<服务地址>\/rpc\/production_order/u)
  assert.match(curl, /Bearer <访问令牌>/u)
  assert.match(curl, /"production_order_id":1/u)
})

test('接口的公开范围与分发器一致，权限关联缺失不降低访问条件', () => {
  const entries = buildIntegrationEntries(RpcMethod, api, RpcInspection)
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  const guards = readFileSync(new URL('../../../../server/internal/service/jsonrpc_dispatch_guards.go', import.meta.url), 'utf8')
  const body = guards.split('isPublic(url, method string) bool {')[1].split('\n}')[0]
  const declared = [...body.matchAll(/url == "(\w+)" && (.+)/gu)].flatMap(([, domain, clause]) =>
    [...clause.matchAll(/method == "(\w+)"/gu)].map(([, method]) => `${domain}.${method}`))
  assert.deepEqual(entries.filter((entry) => integrationAccessLabel(entry).startsWith('公开')).map((e) => e.key).sort(), declared.sort())
  for (const key of ['admin.me', 'admin.change_password', 'admin.list_my_sessions', 'admin.legal_notice_status',
    'admin.acknowledge_legal_notice', 'auth.report_client_error', 'customer_config.get_effective_session']) {
    assert.equal(integrationAccessLabel(byKey.get(key)), '登录会话可用', key)
  }
  for (const key of ['admin.effective_role_access', 'debug.capabilities', 'masterdata.suggest_business_number', 'workflow.list_workbench_role_tasks', 'workflow.get_workbench']) {
    assert.equal(integrationAccessLabel(byKey.get(key)), '需岗位授权', key)
  }
  assert.equal(integrationAccessLabel(byKey.get('auth.me')), '员工登录会话')
  assert.equal(integrationAccessLabel(byKey.get('partner.me')), '合作方登录会话')
  assert.equal(integrationAccessLabel(byKey.get('auth.partner_login')), '公开认证入口')
  assert.equal(integrationAccessLabel({ domain: 'other', method: 'me' }), '未登记')
  for (const entry of entries) {
    assert.match(entry.operationLabel, /^(查询|写入)$/u, entry.key)
    assert.notEqual(integrationAccessLabel(entry), '未登记', entry.key)
  }
  for (const key of ['admin.me', 'sales_order.export_sales_orders', 'masterdata.suggest_business_number', 'customer_config.validate_customer_config']) {
    assert.equal(byKey.get(key).operationLabel, '查询')
  }
  for (const key of ['auth.logout', 'admin.change_password', 'admin.record_list_export', 'production_wip.prepare_production_outsourcing_order']) {
    assert.equal(byKey.get(key).operationLabel, '写入')
  }
})

test('all current interfaces have independent Chinese names, purposes and exact source entries', () => {
  const entries = buildIntegrationEntries(RpcMethod, api, RpcInspection)
  const names = readIntegrationNames(api, RpcMethod)
  assert.equal(names.size, entries.length)
  for (const entry of entries) {
    assert.match(entry.label, /\p{Script=Han}/u, entry.key)
    assert(entry.domain === 'bom' || /\p{Script=Han}/u.test(entry.domainLabel), entry.domain)
    assert(entry.description.length > entry.label.length, entry.key)
    assert.match(entry.inspection.entry.path, /^server\/internal\/service\/.+\.go$/u)
    assert.match(entry.inspection.entry.symbol, /^[\p{L}\w]+(?:\.[\p{L}\w]+)?$/u, entry.key)
    assert(!Object.hasOwn(entry.inspection.entry, 'line'), entry.key)
  }
  const password = entries.find((entry) => entry.key === 'admin.change_password')
  assert.equal(password.label, '修改本人密码')
  assert.equal(password.contract.documentation.response.example.result.data, null)
  assert.deepEqual(password.inspection.parameters.map((field) => field.name), ['new_password', 'old_password'])
  const workflow = entries.find((entry) => entry.key === 'workflow.urge_task')
  assert.equal(workflow.label, '催办任务')
  assert.equal(workflow.contract.documentation.request.example.method, RpcMethod.workflow.URGE_TASK)
  assert(workflow.contract.documentation.request.fields.some((field) => field.name === 'task_id' && field.type === 'integer'))
  assert(workflow.contract.references.includes('server/internal/service/jsonrpc_workflow_test.go'))
  assert(workflow.inspection.parameters.length > 0)
  assert(workflow.inspection.parameters.some((field) => field.name === 'task_id'))
  assert(!workflow.inspection.parameters.some((field) => field.name === 'id'))
  assert.throws(() => readIntegrationNames(api.replace('| `change_password` | 修改本人密码 |', '| `removed_method` | 修改本人密码 |'), RpcMethod), /不一致/u)
})

test('name and purpose tables do not become field contracts or hide a precise existing chapter', () => {
  const source = [
    '### 账号与权限 `admin`', '',
    '| 方法 | 中文名称 | 用途 |', '| --- | --- | --- |',
    '| `read` | 查看资料 | 查询本人资料。 |',
    '| `write` | 保存资料 | 保存当前编辑。 |', '',
    '#### 资料读取规则', '', '`read` 按当前身份读取资料。',
  ].join('\n')
  const entries = buildIntegrationEntries({ admin: { READ: 'read', WRITE: 'write' } }, source)
  assert.equal(entries.find((entry) => entry.method === 'read').contract.heading.title, '资料读取规则')
  assert.equal(entries.find((entry) => entry.method === 'write').contract, null)
  assert.equal(entries.find((entry) => entry.method === 'write').label, '保存资料')
})

test('call details reject incorrect examples and ignore fenced headings and removed methods', () => {
  const source = [
    '```md', '#### 伪标题 `production_order.get`', '##### 请求参数', '```',
    '#### 查询 `production_order.get`', '',
    '##### 请求参数', '', '| 字段 | 类型 |', '| --- | --- |', '| production_order_id | integer |', '',
    '```json', '{"jsonrpc":"2.0","id":"example","method":"wrong","params":{}}', '```', '',
    '##### 返回结果', '', '```json', '{"jsonrpc":"2.0","id":"example","result":{"code":"0","data":{}}}', '```', '',
    '#### 已移除 `production_order.removed`', '##### 请求参数', '不会进入清单',
  ].join('\n')
  const details = readIntegrationCallDetails(source, { production_order: { GET: 'get' } })
  assert.equal(details.size, 1)
  assert.equal(details.get('production_order.get').request.example, null)
  assert.equal(details.get('production_order.get').request.invalidExample, true)
  assert.equal(details.get('production_order.get').response.example, null)
  const valid = [
    '#### 查询 `production_order.get`',
    '##### 请求参数', '字段说明',
    '~~~~json', '{"jsonrpc":"2.0","id":"example","method":"get","params":{}}', '~~~~',
    '##### 返回结果', '投影说明',
    '~~~~json', '{"jsonrpc":"2.0","id":"example","result":{"code":0,"data":{}}}', '~~~~',
  ].join('\n')
  const wideFence = readIntegrationCallDetails(valid, { production_order: { GET: 'get' } }).get('production_order.get')
  assert.equal(wideFence.request.example.method, 'get')
  assert.equal(wideFence.request.source, '字段说明')
  assert.equal(wideFence.response.source, '投影说明')
  assert.equal(
    readIntegrationCallDetails(
      valid.replace('"data":{}', '"data":[]'), { production_order: { GET: 'get' } }
    ).get('production_order.get').response.invalidExample,
    true
  )
  assert.equal(readIntegrationCallDetails('# 没有调用资料', RpcMethod).size, 0)
  assert.equal(buildIntegrationCurl({ contract: null }, RpcTransport), '')
})

test('integration access and future examples reuse formal sources without invented actual adapters', () => {
  const boundary = readIntegrationBoundary(api)
  assert.match(boundary, /员工业务接口与合作方订单只读入口分别鉴权/u)
  assert.match(boundary, /没有合作方业务写入、外部小系统或真实第三方联调/u)
  assert.doesNotMatch(boundary, /Swagger/u)
  assert.equal(readIntegrationBoundary('# 缺失'), '')
  assert.match(specification, /接入关系展示 \/ Integration Relationships/u)
  assert.match(specification, /均未实施/u)
  assert.match(specification, /入站适配器/u)
  assert.doesNotMatch(JSON.stringify(readIntegrationGuide(specification)), /入站适配器/u)
  assert.equal(parseIntegrationSearch('?detail=response').detail, 'response')
  assert.equal(parseIntegrationSearch('?detail=response&detail=governance').detail, 'request')
  assert.equal(parseIntegrationSearch('?detail=unknown').detail, 'request')
})

test('接口目录按真实调用证据分类，业务图优先，缺失证据不补造调用', () => {
  const entries = buildIntegrationEntries(RpcMethod, api, RpcInspection)
  const groups = Object.groupBy(entries, sequenceType)
  assert.deepEqual(groups.business.map((entry) => entry.key).sort(), integrationOperations.map((item) => item.rpc).sort())
  assert.equal(groups.call.length + groups.business.length, entries.length)
  assert.equal(sequenceType({ key: 'other.change_password' }), 'missing')
  assert.equal(sequenceType({ key: 'admin.change_password', inspection: { entry: { symbol: 'handleAdmin' } } }), 'missing')
  for (const item of groups.call) {
    const diagram = buildCallSequence(item)
    assert.equal(diagram.activation, null, item.key)
    assert.deepEqual(diagram.outcomes, [])
    assert(diagram.messages[0].detail.includes(item.key))
    for (const call of item.inspection.sequence.calls || []) {
      assert(diagram.messages.some(({ detail }) => detail.includes(call.target)), item.key)
      for (const target of call.access || []) assert(diagram.messages.some(({ detail }) => detail.includes(target)), target)
    }
    for (const view of [diagram, layoutRequestSequence(diagram, true)]) {
      const svg = renderIntegrationArchitectureSvg(view)
      assert.doesNotMatch(svg, /NaN|undefined|Infinity|class="ia-transaction"/u)
      assert.equal(svg.match(/data-architecture-item=/gu).length, view.messages.length)
      assert(view.lanes.every(({ x }) => x > 0 && x < view.width))
      assert(view.messages.at(-1).y < view.lifeEnd && view.lifeEnd < view.height)
    }
  }
  assert.equal(parseIntegrationSearch('?timing=business').timing, 'business')
  assert.equal(parseIntegrationSearch('?timing=call&timing=business').timing, 'all')
  assert.equal(parseIntegrationSearch('?timing=unknown').timing, 'all')
})

test('接口目录的操作时序按完整方法定位，与架构图和请求参数分别选择', () => {
  const query = parseIntegrationSearch('?rpc=operational_fact.post_production_fact&detail=sequence')
  assert.equal(query.view, 'inventory')
  assert.equal(query.rpc, 'operational_fact.post_production_fact')
  assert.equal(query.detail, 'sequence')
  assert.equal(parseIntegrationSearch('?architecture=sequence').detail, 'request')
  assert.equal(parseIntegrationSearch('?detail=sequence&detail=request').detail, 'request')
})

test('integration detail links validate section and format and reject obsolete example choices', () => {
  const selected = parseIntegrationSearch('?detail=governance&section=evidence&format=curl&example=适配后调用')
  assert.equal(selected.section, 'evidence')
  assert.equal(selected.format, 'curl')
  assert(!Object.hasOwn(selected, 'example'))
  assert.equal(parseIntegrationSearch('?detail=relations').detail, 'governance')
  for (const section of ['access', 'permissions', 'contract', 'evidence', 'example']) {
    assert.equal(parseIntegrationSearch(`?section=${section}`).section, section)
  }
  for (const search of [
    '?section=unknown&format=unknown',
    '?section=contract&section=evidence&format=json&format=curl&example=a&example=b',
  ]) {
    const parsed = parseIntegrationSearch(search)
    assert.equal(parsed.section, '')
    assert.equal(parsed.format, 'json')
  }
})

test('接口与审查共用正文，审查不加载字段，读取失败后可重试', async () => {
  let reads = 0
  let inspections = 0
  const loader = createIntegrationSource(async () => {
    reads++
    if (reads === 1) throw new Error('unavailable')
    return api
  }, async () => {
    inspections++
    return RpcInspection
  })
  await assert.rejects(loader.document(), /unavailable/u)
  const first = loader.document()
  assert.equal(loader.document(), first)
  const document = await first
  assert.equal(inspections, 0)
  const pending = loader.catalog()
  assert.equal(loader.catalog(), pending)
  const catalog = await pending
  assert.equal(catalog.scenarios, document.scenarios)
  assert.equal(catalog.methodContracts.size, catalog.entries.length)
  assert(catalog.entries.length > 0)
  assert.equal(await loader.catalog(), catalog)
  assert.equal(reads, 2)
  assert.equal(inspections, 1)
})
