import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PermissionCode as P,
  PermissionLabel,
} from '../../common/consts/permissions.generated.mjs'
import { TASK_HANDLING_ROWS } from './devTaskHandling.mjs'
import { roleTasks, reviewPermissions } from './devPermissionReview.mjs'
import {
  buildPermissionRelationshipDetailRows,
  buildPermissionCapabilityGroups,
  getPermissionRelationshipContext,
  PERMISSION_RELATIONSHIP_DETAIL_SCOPE,
} from './devPermissionRelationshipGraph.mjs'
import {
  buildPermissionRelationshipNavigationModel,
  permissionMenuPages,
} from './devPermissionNavigation.mjs'

test('办理事项按本岗具体动作核对，仓库收发和成品确认不继承生产返工权限', () => {
  const roles = new Set(TASK_HANDLING_ROWS.flatMap((row) => row.roleKeys))
  for (const role of roles) {
    for (const { keys, key } of roleTasks(role, [])) {
      assert(keys.length > 0, key)
      assert(
        keys.every((id) => PermissionLabel[id]),
        key
      )
    }
  }
  const warehouse = roleTasks('warehouse', [])
  for (const row of warehouse) {
    assert(!row.keys.includes(P.PRODUCTION_FACT_POST))
    assert(!row.keys.includes(P.PRODUCTION_WIP_EXECUTE))
    if (row.key.endsWith('_issue'))
      { assert.deepEqual(row.keys, [P.OUTSOURCING_MATERIAL_ISSUE_CREATE]) }
    if (row.key.endsWith('_return'))
      { assert.deepEqual(row.keys, [P.OUTSOURCING_RETURN_RECEIPT_CREATE]) }
  }
  const finishedInbound = [P.PRODUCTION_COMPLETION_CREATE, P.WAREHOUSE_INBOUND_CONFIRM]
  assert.deepEqual(
    Object.fromEntries(warehouse.filter(({ key }) => key.endsWith('_inbound')).map(({ key, keys }) => [key, keys])),
    {
      material_inbound: [P.WAREHOUSE_INBOUND_CONFIRM],
      finished_goods_inbound: finishedInbound,
      finished_inbound: finishedInbound,
    }
  )
  const finance = roleTasks('finance', []).flatMap((task) => task.keys)
  for (const key of [
    P.FINANCE_RECEIVABLE_CONFIRM,
    P.FINANCE_PAYABLE_CONFIRM,
    P.FINANCE_INVOICE_CONFIRM,
    P.FINANCE_RECONCILIATION_CONFIRM,
    P.FINANCE_PAYMENT_CREATE,
  ]) {
    assert(finance.includes(key))
  }
})

function fixture() {
  const ids = [
    P.FINANCE_PAYMENT_CREATE,
    P.FINANCE_PAYMENT_APPROVE,
    P.FINANCE_INVOICE_CONFIRM,
    P.FINANCE_PAYABLE_CONFIRM,
    P.PURCHASE_ORDER_UPDATE,
    P.PURCHASE_ORDER_READ,
  ]
  const roles = [
    {
      role_key: 'finance',
      name: '财务',
      permissions: [ids[0], ids[2], ids[3], ids[4], ids[5]],
    },
    { role_key: 'boss', name: '老板', permissions: [ids[1]] },
  ]
  const page = {
    key: 'invoices',
    label: '发票管理',
    path: '/erp/finance/invoices',
    required_any: [ids[2]],
  }
  return {
    viewMode: 'account',
    targetKey: '1',
    accounts: [{ id: 1, roles, account_status: 'active' }],
    roles,
    permissions: ids.map((id) => ({
      permission_key: id,
      module: id.split('.')[0],
      name: PermissionLabel[id],
      action: id.split('.').at(-1),
      assignable: true,
      usage: { pages: id === ids[3] ? [page] : [] },
    })),
    accessByRoleKey: Object.fromEntries(
      roles.map((role) => [
        role.role_key,
        {
          role_key: role.role_key,
          is_final: true,
          pages: [{ ...page, effective: true }],
          permissions: role.permissions
            .filter((id) => id !== ids[3])
            .map((id) => ({
              permission_key: id,
              rbac_granted: true,
              effective: id !== ids[2],
            })),
        },
      ])
    ),
    detailScope: PERMISSION_RELATIONSHIP_DETAIL_SCOPE.ALL,
  }
}

test('跨岗审批冲突与敏感项列为候选，逐岗缺项不被合并结果掩盖', () => {
  const input = fixture()
  const context = getPermissionRelationshipContext(input)
  assert(context.projectionOnly)
  const rows = buildPermissionRelationshipDetailRows(input)
  const items = reviewPermissions(context, input.permissions, rows)
  const match = (category, key) =>
    items.some(
      (item) => item.category === category && item.permissionKey === key
    )
  assert(match('职责冲突候选'))
  assert(match('敏感权限', P.FINANCE_PAYMENT_APPROVE))
  assert(match('已选受限', P.FINANCE_INVOICE_CONFIRM))
  assert(match('依据不足', P.FINANCE_PAYABLE_CONFIRM))
  assert(match('冗余候选', P.PURCHASE_ORDER_UPDATE))
  assert(!match('冗余候选', P.PURCHASE_ORDER_READ))
  const list = (options) =>
    buildPermissionCapabilityGroups(rows, options).flatMap(
      (group) => group.items
    )
  assert.deepEqual(
    list({ statusFilter: '待核对' }).map((item) => item.key),
    [P.FINANCE_PAYABLE_CONFIRM]
  )
  assert.deepEqual(
    list({ sourceRole: 'boss' }).map((item) => item.key),
    [P.FINANCE_PAYMENT_APPROVE]
  )
  assert.equal(list({ sourceRole: 'boss' })[0].grants.length, 2)
  assert.equal(list({ statusFilter: '受限', keyword: '采购' }).length, 0)
  input.roles[0].permissions = input.roles[0].permissions.filter(
    (id) => id !== P.FINANCE_PAYMENT_CREATE
  )
  input.accessByRoleKey.finance.permissions =
    input.accessByRoleKey.finance.permissions.filter(
      (item) => item.permission_key !== P.FINANCE_PAYMENT_CREATE
    )
  input.accessByRoleKey.boss.permissions.push({
    permission_key: P.FINANCE_PAYMENT_CREATE,
    effective: true,
  })
  const changed = reviewPermissions(
    context,
    input.permissions,
    buildPermissionRelationshipDetailRows(input)
  )
  assert(
    changed.some(
      (item) =>
        item.source === '财务' &&
        item.category === '缺少权限' &&
        item.permissionKey === P.FINANCE_PAYMENT_CREATE
    )
  )
  assert(
    changed.some(
      (item) => item.source === '老板' && item.category === '规则不一致'
    )
  )
  for (const state of [
    { ready: false },
    { blocked: true },
    { special: true },
  ]) {
    assert.deepEqual(
      reviewPermissions({ ...context, ...state }, input.permissions, rows),
      []
    )
  }
})

test('菜单下钻合并页面门槛和功能登记，保留未开放原因，排除停用岗', () => {
  const input = fixture()
  const { finance } = input.accessByRoleKey
  finance.pages.push({
    key: 'inventory',
    path: '/erp/warehouse/inventory',
    label: '库存',
    effective: false,
    reasons: [{ label: '范围未开放' }],
  })
  input.roles[1].disabled = true
  input.accessByRoleKey.boss.pages.push({
    ...finance.pages[1],
    effective: true,
  })
  const context = getPermissionRelationshipContext(input)
  const rows = buildPermissionRelationshipDetailRows(input)
  const model = buildPermissionRelationshipNavigationModel(input)
  const menu = permissionMenuPages(model, input, context, rows)
  assert.equal(menu.pages.length, 2)
  assert.deepEqual(
    [...menu.pages[0].keys],
    [P.FINANCE_INVOICE_CONFIRM, P.FINANCE_PAYABLE_CONFIRM]
  )
  assert.equal(menu.pages[1].visible, false)
  assert.match(menu.pages[1].reasons[0], /范围未开放/u)
  assert(
    menu.sections.some((group) =>
      group.items.some((item) => item.pages.includes(menu.pages[0]))
    )
  )
})
