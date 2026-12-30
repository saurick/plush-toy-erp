import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { verifyErpSources } from '../../../../scripts/qa/lib/model-erp-parity.mjs'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { PermissionCode, PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { RpcMethod } from '../../common/consts/rpcMethods.generated.mjs'
import { RpcInspection } from './rpcInspection.generated.mjs'
import { registeredCommandRequests } from './devBusinessCommandBindings.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { modelLibrary as library } from './devModelLibrary.mjs'
import { composition } from './devModelIndex.mjs'
import { resolveNodeErpBinding, summarizeModelErpParity } from './devModelErpBindings.mjs'

const read = (path) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
const report = summarizeModelErpParity(catalog, library, composition)
const find = (id) => report.bindings.find((b) => b.id === id)

test('落点表只展示一次单项权限，同时保留任选、另需、来源读取与条件', async () => {
  registerJSXTestLoader()
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: Table } = await import('../pages/modeling/ErpBindingTable.jsx')
  const render = (id) => renderToStaticMarkup(createElement(Table, { binding: find(id) }))
  const receipt = render('step:purchase_accepted:posts_fact:purchase_lot')
  assert.match(receipt, /erp-model-bridge__svg/u)
  assert.match(receipt, /六维落点已齐备/u)
  assert.doesNotMatch(receipt, /--erp-parity 六维校验已锁/u)
  assert.doesNotMatch(receipt, /<a\b|href=/u)
  assert.match(receipt, /data-erp-link-state="coordinate-only"/u)
  assert.match(receipt, /In·Guard·Exec·Commit·Out/u)
  assert.match(receipt, /inbound/u)
  assert.match(receipt, /确认采购或成品入库 · warehouse\.inbound\.confirm/u)
  assert.equal(receipt.split('warehouse.inbound.confirm').length - 1, 1)
  const preparation = render('step:released_production_order:derives:production_preparation')
  assert.match(preparation, /data-binding-kind="read-only-action"/u)
  assert.match(preparation, /只读查询/u)
  assert.match(preparation, /pmc\.plan\.read 或 production\.wip\.read/u)
  assert.match(render('step:released_production_order:creates_source:production_plan_request'),
    /另需 pmc\.plan\.update，申请换料还需物料读取权限/u)
  assert.match(render('step:production_preparation:creates_fact_draft:production_material_issue'),
    /来源读取 pmc\.plan\.read/u)
  assert.match(render('step:production_preparation:creates_source:production_plan_adjustment'),
    /换料另需物料读取权限/u)
})

test('目录、ERP 路由、授权、分发、Go 接收者和 Ent 表逐项双向核对', async () => {
  assert.deepEqual(report.problems, [])
  assert.deepEqual(
    [report.nodes, report.actions, report.chainsMapped, report.standardActionsMapped, report.objectsMapped],
    [285, 132, 11, 118, 69]
  )
  assert.equal(report.rpcTotal, report.rpcVerified)
  assert.equal(report.permissionsTotal, report.permissionsVerified)
  const source = await verifyErpSources(report)
  assert.deepEqual(source.problems, [])
  const codes = new Set(Object.values(PermissionCode))
  const requests = registeredCommandRequests()
  for (const { id } of library.nodes) {
    const binding = find(id)
    assert.ok(binding.erpEntry.length && binding.storage.schemas.length, id)
    for (const { path, title } of binding.erpEntry) {
      assert.ok(title && path.startsWith('/erp/'), id)
      assert.ok(report.reverse[path].includes(id))
    }
    for (const { code, label } of binding.rbac) {
      assert.ok(codes.has(code) && label && label === PermissionLabel[code], id)
      assert.ok(report.reverse[code].includes(id))
    }
    for (const { path } of binding.storage.schemas) {
      assert.match(path, /^server\/internal\/data\/model\/schema\/\w+\.go$/u)
      assert.match(read(path), /ent\.Schema/u)
    }
    if (binding.action) assert.ok(binding.complete, id)
    else assert.equal(binding.rpc.length + binding.goTarget.length + binding.rbac.length, 0, id)
    requests.push(...binding.requests)
  }
  for (const { key, target } of requests) {
    const [domain, method] = key.split('.')
    assert.ok(Object.values(RpcMethod[domain]).includes(method), key)
    assert.ok(
      RpcInspection[domain][method].sequence.calls.some((c) => c.target === target),
      key
    )
    assert.ok(report.reverse[key]?.length && report.reverse[target]?.length, target)
    assert.match(source.goSources[target], /^server\/internal\/biz\//u)
    assert.ok(read(source.goSources[target]).includes(`) ${target.split('.')[1]}(`), target)
  }
})

test('同一账本的单据、自动触发和审批引用保留各自的动作边界', () => {
  assert.equal(find('document:invoice:draft').erpEntry[0].path, '/erp/finance/invoices')
  assert.equal(find('document:receivable:draft').erpEntry[0].path, '/erp/finance/receivables')
  const settled = find('step:finance_allocation:derives:settled_finance_fact')
  assert.deepEqual(settled.erpEntry, find('node:settled_finance_fact').erpEntry)
  assert.deepEqual(settled.rpc, [])
  const inbound = find('step:purchase_accepted:posts_fact:purchase_lot')
  assert.deepEqual(
    inbound.erpEntry.map((item) => item.path),
    ['/erp/warehouse/inbound']
  )
  assert.deepEqual(inbound.goTarget, ['InventoryUsecase.PostPurchaseReceiptForAccess'])
  assert.ok(inbound.storage.schemas.some((s) => s.table === 'purchase_receipts'))
  assert.equal(inbound.verification.count, 9)
  assert.equal(
    find('step:released_production_order:derives:production_preparation').goTarget[0],
    'ProductionOrderUsecase.GetProductionOrderPreparation'
  )
  assert.match(find('step:purchase_receipt:creates_fact_draft:purchase_quality').trigger, /收货行/u)
  const ref = find('action:finance_payment_process:calls_domain_command:finance_payment:DRAFT->APPROVED')
  assert.deepEqual(ref.rpc, ['workflow.complete_task_action'])
  assert.ok(ref.goTarget.includes('ProcessRuntimeUsecase.ExecuteDomainCommandNode'))
  assert.ok(!ref.rpc.includes('customer_config.execute_finance_payment_post'))
})

test('不存在的页面、同名错误接收者、表名、权限和契约缺失都阻断', async () => {
  const id = 'step:purchase_accepted:posts_fact:purchase_lot'
  const entry = composition.get(id)
  const b = resolveNodeErpBinding(entry, catalog, library)
  const corrupt = {
    ...b,
    erpEntry: [{ path: '/erp/unknown' }],
    goTarget: ['ProductionOrderUsecase.PostPurchaseReceiptForAccess'],
    storage: { ...b.storage, schemas: [{ ...b.storage.schemas[0], table: 'missing' }] },
  }
  const errors = (await verifyErpSources({
    ...report,
    bindings: report.bindings.map((item) => (item.id === id ? corrupt : item)),
  })).problems.join(' ')
  assert.match(errors, /未挂载 ERP 页面/u)
  assert.match(errors, /未找到 Go 方法/u)
  assert.match(errors, /Ent 表不符/u)
  const changed = new Map(composition)
  changed.set(id, {
    ...entry,
    contract: {
      ...entry.contract,
      permissions: ['unknown'],
      fiveTuple: null,
      actions: [...entry.contract.actions, 'purchase.missing'],
    },
  })
  const invalid = summarizeModelErpParity(catalog, library, changed)
  assert.equal(invalid.standardActionsMapped, 117)
  assert.ok(invalid.permissionsVerified < invalid.permissionsTotal)
  assert.ok(invalid.problems.some((p) => p.includes(id)))
})

test('桌面业务组断开、只剩手机同名路径和错挂出库均阻断', async () => {
  const { desktopRoutes, verifyDesktopRoutes } = await import('../../../scripts/test/erpRoutes.mjs')
  const routes = await desktopRoutes()
  const desktop = routes.find(({ path }) => path === '/erp')
  const inbound = '/erp/warehouse/inbound'
  const missing = await verifyDesktopRoutes([inbound, '/erp/tasks'], routes.map((r) => r === desktop ? { ...r, children: [] } : r))
  assert.ok(missing.includes(`未挂载 ERP 页面：${inbound}`))
  assert.ok(missing.includes('未挂载 ERP 页面：/erp/tasks'))
  const target = desktop.children.find(({ path }) => path === 'warehouse/inbound')
  target.element = desktop.children.find(({ path }) => path === 'warehouse/outbound').element
  assert.ok((await verifyDesktopRoutes([inbound], routes)).includes(`ERP 页面办理入口不符：${inbound}`))
})

test('桌面应收应付互换或销售订单错挂采购单时，路径仍存在也应拒绝', async () => {
  const { desktopRoutes, verifyDesktopRoutes } = await import('../../../scripts/test/erpRoutes.mjs')
  const routes = await desktopRoutes()
  const pages = routes.find(({ path }) => path === '/erp').children
  const route = (key) => pages.find(({ path }) => path === key)
  for (const [target, other] of [['finance/payables', 'finance/receivables'], ['sales/project-orders/sales-orders', 'purchase/accessories']]) {
    route(target).element = route(other).element
    const path = `/erp/${target}`
    const errors = await verifyDesktopRoutes([path], routes)
    assert.ok(errors.includes(`ERP 页面办理入口不符：${path}`))
  }
})
