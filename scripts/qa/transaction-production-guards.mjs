import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { RpcErrorCode as CODE } from '../../web/src/common/consts/errorCodes.generated.js'
import { PermissionCode } from '../../web/src/common/consts/permissions.generated.mjs'
import { PRODUCTION_WIP_ROUTE_CODE } from '../../web/src/erp/utils/productionWipModel.mjs'
import { createTransactionClient, prepareTransactionRoles } from './transaction-real-backend-fixture.mjs'

export const PRODUCTION_GUARD_SCOPE = 'production-order-guards'
export const PRODUCTION_GUARD_FILE = 'guard-readback.json'
export const RELEASE_REPLAY_SCOPE = 'production-release-replay'
export const RELEASE_REPLAY_FILE = 'release-replay.json'
const releaseMethod = 'release_production_order'
export const PRODUCTION_GUARDS = [
  { key: 'stale-release', actor: 'pmc', domain: 'production_order', method: 'release_production_order', code: CODE.RESOURCE_VERSION_CONFLICT },
  { key: 'wip-permission', actor: 'engineering', domain: 'production_wip', method: 'get_production_wip', code: CODE.PERMISSION_DENIED },
]

function readProductionRows(client, orderID) {
  assert.ok(Number.isSafeInteger(orderID) && orderID > 0)
  return client.query(`
    SELECT json_build_object('capturedAt', clock_timestamp(), 'rows', json_build_object(
      'order', json_build_object('id', o.id, 'number', o.order_no, 'status', o.status, 'version', o.version,
                                 'releasedBy', o.released_by, 'releasedAt', o.released_at, 'updatedAt', o.updated_at),
      'items', (SELECT json_agg(json_build_array(i.id, i.planned_quantity, i.updated_at) ORDER BY i.id)
                FROM production_order_items i WHERE i.production_order_id = o.id),
      'operations', (SELECT json_agg(json_build_array(p.id, p.production_order_item_id, p.operation_code) ORDER BY p.id)
                     FROM production_order_operations p WHERE p.production_order_id = o.id),
      'batches', (SELECT json_agg(json_build_array(b.id, b.production_order_item_id, b.production_order_operation_id,
                                b.batch_no, b.status, b.version, b.quantity, b.updated_at) ORDER BY b.id)
                  FROM production_wip_batches b WHERE b.production_order_id = o.id)))
    FROM production_orders o WHERE o.id = ${orderID}`)
}

async function prepareProductionDraft(client, runID) {
  const prefix = `SIM-E2E-${runID.toUpperCase()}-GUARD`
  const master = (method, params) => client.rpc('admin', 'masterdata', method, params)
  const { units } = await master('list_units', { limit: 100 })
  const { materials } = await master('list_materials', { limit: 100 })
  const unit = units.find((row) => row.is_active && row.code === 'EA')
  const material = materials.find((row) => row.is_active && row.default_unit_id)
  assert.ok(unit && material, '隔离核心数据应提供产品单位和模拟材料')
  const { product } = await master('create_product', { code: `${prefix}-P`, name: '模拟生产拦截产品', default_unit_id: unit.id })
  const { bom_version: draftBOM } = await client.rpc('admin', 'bom', 'save_bom_with_items', {
    product_id: product.id,
    items: [{ material_id: material.id, unit_id: material.default_unit_id, quantity: '1', loss_rate: '0', position: '模拟材料' }],
  })
  const { bom_version: bom } = await client.rpc('admin', 'bom', 'activate_bom_version', { id: draftBOM.id })
  const { production_order: draft } = await client.rpc('pmc', 'production_order', 'create_production_order', {
    order_no: `${prefix}-MO`,
    idempotency_key: `${prefix}:create`,
    items: [{ line_no: 1, product_id: product.id, unit_id: unit.id, bom_header_id: bom.id, planned_quantity: '2', route_code: PRODUCTION_WIP_ROUTE_CODE }],
  })
  assert.equal(draft.status, 'DRAFT')
  const params = {
    production_order_id: draft.id, expected_version: draft.version, idempotency_key: `${prefix}:release`,
  }
  return { prefix, draft, params }
}

// One SELECT per observation keeps the order, its command receipt and both effects in the same snapshot.
function readReleaseEffects(client, orderID) {
  assert.ok(Number.isSafeInteger(orderID) && orderID > 0)
  return client.query(`
    SELECT json_build_object('capturedAt', clock_timestamp(), 'rows', json_build_object(
      'order', json_build_object('id', o.id, 'number', o.order_no, 'status', o.status, 'version', o.version),
      'batches', COALESCE((SELECT json_agg(json_build_object('id', b.id, 'number', b.batch_no,
        'status', b.status, 'line', b.production_order_item_id, 'operation', b.production_order_operation_id,
        'quantity', b.quantity, 'version', b.version) ORDER BY b.id)
        FROM production_wip_batches b WHERE b.production_order_id = o.id), '[]'),
      'tasks', COALESCE((SELECT json_agg(json_build_object('id', t.id, 'number', t.task_no,
        'owner', t.owner_role_key, 'group', t.task_group, 'status', t.task_status_key, 'version', t.version,
        'createdEvents', (SELECT count(*) FROM workflow_task_events e WHERE e.task_id=t.id AND e.event_type='created'))
        ORDER BY t.id) FROM workflow_tasks t WHERE t.source_type='production-orders' AND t.source_id=o.id), '[]'),
      'receipts', COALESCE((SELECT json_agg(json_build_object('id', r.id, 'key', r.idempotency_key,
        'version', r.order_version, 'actor', r.actor_id) ORDER BY r.id)
        FROM production_order_events r WHERE r.production_order_id=o.id AND r.command_key='RELEASE'), '[]')))
    FROM production_orders o WHERE o.id = ${orderID}`)
}

export function verifyReleaseReplay({ runID, before, calls }) {
  assert.match(runID, /^[a-f0-9]{12}$/u)
  const { order } = before.rows
  assert.ok(order.number.startsWith(`SIM-E2E-${runID.toUpperCase()}-`))
  assert.equal(order.status, 'DRAFT')
  assert.equal(calls.length, 2)
  const [first, retry] = calls
  assert.deepEqual(first.params, retry.params)
  assert.equal(first.params.production_order_id, order.id)
  assert.equal(first.params.expected_version, order.version)
  assert.ok(first.params.idempotency_key)
  assert.notEqual(first.http.requestID, retry.http.requestID)
  const results = calls.map(({ actor, method, http }) => {
    assert.equal(actor, 'pmc')
    assert.equal(method, releaseMethod)
    assert.equal(http.status, 200)
    assert.match(http.requestID, /^[a-f0-9]{32}$/u)
    const { result } = JSON.parse(http.body)
    assert.equal(result.code, 0)
    return result
  })
  assert.deepEqual(results[1], results[0], '同键重试必须返回首次下达结果')
  const { production_order: released, production_order_items: items } = results[0].data
  const rows = first.after.rows
  assert.deepEqual(rows, retry.after.rows, '重试后订单、在制批次、排程任务和命令回执应一致')
  assert.deepEqual(rows.order, { ...order, version: order.version + 1, status: 'RELEASED' })
  assert.deepEqual([released.id, released.order_no, released.version, released.status],
    [order.id, order.number, rows.order.version, rows.order.status])
  for (const key of ['batches', 'tasks', 'receipts']) {
    assert.deepEqual(before.rows[key], [])
    assert.equal(rows[key].length, 1, key)
    assert.ok(rows[key][0].id > 0)
  }
  const [batch] = rows.batches
  assert.equal(items.length, 1)
  assert.equal(batch.line, items[0].id)
  assert.equal(batch.status, 'PLANNED')
  assert.equal(batch.quantity, Number(items[0].planned_quantity))
  const [task] = rows.tasks
  assert.deepEqual([task.group, task.owner, task.status, task.createdEvents], ['production_scheduling', 'pmc', 'ready', 1])
  const [receipt] = rows.receipts
  assert.deepEqual([receipt.key, receipt.version, receipt.actor], [first.params.idempotency_key, released.version, released.released_by])
  return calls.map(({ method, http }) => ({ method, code: 0, requestID: http.requestID }))
}

async function runReleaseReplay(client, params, result, save) {
  const read = () => readReleaseEffects(client, params.production_order_id)
  result.before = read()
  for (let attempt = 0; attempt < 2; attempt++) {
    const call = { actor: 'pmc', method: releaseMethod, params }
    result.calls.push(call)
    const response = await client.raw(call.actor, 'production_order', call.method, params, (http) => { call.http = http })
    call.after = read()
    await save()
    assert.equal(response.code, 0)
  }
  verifyReleaseReplay(result)
}

export async function runProductionGuards(options) {
  assert.equal(options.apiOnly, true)
  const client = createTransactionClient(options)
  const replay = options.productionCase === 'release-replay'
  const result = {
    ...(replay ? { scope: RELEASE_REPLAY_SCOPE, calls: [] } : { scope: PRODUCTION_GUARD_SCOPE, guards: [] }),
    runID: options.runID, simulatedOnly: true, status: 'running',
  }
  const save = () => fs.writeFile(options.reportPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 })
  try {
    await client.verify()
    await prepareTransactionRoles(client, options)
    const { prefix, draft, params } = await prepareProductionDraft(client, options.runID)
    if (replay) {
      await runReleaseReplay(client, params, result, save)
      result.status = 'passed'
      return
    }
    const { production_order: released } = await client.rpc('pmc', 'production_order', releaseMethod, params)
    assert.equal(released.id, draft.id)
    assert.equal(released.status, 'RELEASED')
    assert.equal(released.version, draft.version + 1)
    const engineering = await client.rpc('engineering', 'auth', 'me')
    assert.equal(Boolean(engineering.is_super_admin), false)
    assert.ok(engineering.roles.some(({ role_key }) => role_key === 'engineering'))
    assert.ok(Array.isArray(engineering.permissions) && !engineering.permissions.includes(PermissionCode.PRODUCTION_WIP_READ))
    result.order = { id: released.id, number: released.order_no, draftVersion: draft.version, releasedVersion: released.version }
    const read = () => readProductionRows(client, released.id)
    for (const guard of PRODUCTION_GUARDS) {
      const params = { production_order_id: released.id }
      if (guard.key === 'stale-release') {
        params.expected_version = draft.version
        params.idempotency_key = `${prefix}:stale-release`
      }
      const before = read()
      assert.equal(before.rows.order.version, released.version)
      assert.equal(before.rows.order.status, 'RELEASED')
      assert.ok(before.rows.items.length && before.rows.operations.length && before.rows.batches.length)
      const entry = { ...guard, params, before }
      result.guards.push(entry)
      let response
      try {
        response = await client.raw(guard.actor, guard.domain, guard.method, params, (http) => { entry.http = http })
      } finally {
        entry.after = read()
        await save()
      }
      assert.equal(response.code, guard.code)
      assert.ok(response.data == null, '业务拒绝不得返回生产单或在制数据')
      assert.deepEqual(entry.after.rows, before.rows, `${guard.key} 拦截前后业务记录应一致`)
    }
    result.status = 'passed'
  } catch (error) {
    result.status = 'failed'
    throw error
  } finally {
    await save()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert.equal(process.argv.length, 4)
  assert.equal(process.argv[2], '--environment')
  await runProductionGuards(JSON.parse(await fs.readFile(process.argv[3], 'utf8')))
}
